package com.fieldtrack.app.tracking

import com.fieldtrack.app.core.database.ActionDao
import com.fieldtrack.app.core.database.ActionType
import com.fieldtrack.app.core.database.EventDao
import com.fieldtrack.app.core.database.LocationPointEntity
import com.fieldtrack.app.core.database.PendingActionEntity
import com.fieldtrack.app.core.database.PointDao
import com.fieldtrack.app.core.database.SessionDao
import com.fieldtrack.app.core.database.SessionState
import com.fieldtrack.app.core.database.SyncState
import com.fieldtrack.app.core.database.VisitDao
import com.fieldtrack.app.core.database.VisitState
import com.fieldtrack.app.core.device.DeviceStateCollector
import com.fieldtrack.app.core.network.ApiError
import com.fieldtrack.app.core.network.ApiResult
import com.fieldtrack.app.core.network.AppJson
import com.fieldtrack.app.core.network.BatchResult
import com.fieldtrack.app.core.network.EventBatchRequest
import com.fieldtrack.app.core.network.EventDto
import com.fieldtrack.app.core.network.FieldTrackApi
import com.fieldtrack.app.core.network.HeartbeatRequest
import com.fieldtrack.app.core.network.LocationBatchRequest
import com.fieldtrack.app.core.network.PointDto
import com.fieldtrack.app.core.network.safeCall
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.core.util.Ids
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.JsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import timber.log.Timber
import java.io.File
import javax.inject.Inject
import javax.inject.Singleton

object Multipart {
    private val TEXT = "text/plain".toMediaType()
    private val JPEG = "image/jpeg".toMediaType()
    private val fieldsSerializer = MapSerializer(String.serializer(), String.serializer())

    fun encodeFields(fields: Map<String, String>): String = AppJson.encodeToString(fieldsSerializer, fields)
    fun decodeFields(json: String): Map<String, String> = AppJson.decodeFromString(fieldsSerializer, json)

    fun parts(fields: Map<String, String>): Map<String, RequestBody> = fields.mapValues { it.value.toRequestBody(TEXT) }

    fun file(name: String, path: String?): MultipartBody.Part? {
        val f = path?.let(::File)?.takeIf { it.exists() && it.length() > 0 } ?: return null
        return MultipartBody.Part.createFormData(name, f.name, f.asRequestBody(JPEG))
    }
}

/**
 * Sends everything queued on the device, strictly in order:
 * pending create calls (punch in, visits, punch out) FIFO, then points per session, then events.
 * Points are never dropped locally unless the server explicitly rejects them.
 */
@Singleton
class SyncEngine @Inject constructor(
    private val api: FieldTrackApi,
    private val points: PointDao,
    private val events: EventDao,
    private val sessions: SessionDao,
    private val actions: ActionDao,
    private val visits: VisitDao,
    private val prefs: AppPrefs,
    private val deviceState: DeviceStateCollector,
) {
    enum class Outcome { DONE, RETRY }

    private val mutex = Mutex()

    suspend fun syncAll(): Outcome = mutex.withLock {
        points.resetSending()
        events.resetSending()
        val ok = processActions() && uploadAllPoints() && uploadEvents()
        housekeeping()
        if (ok) Outcome.DONE else Outcome.RETRY
    }

    /** Sends one action now if it is first in the queue. Used to give immediate feedback on punch in. */
    suspend fun trySendNow(): Outcome = syncAll()

    private suspend fun processActions(): Boolean {
        for (action in actions.pending()) {
            val proceed = when (action.type) {
                ActionType.PUNCH_IN -> sendPunchIn(action)
                ActionType.VISIT_CHECK_IN -> sendVisitCheckIn(action)
                ActionType.VISIT_CHECK_OUT -> sendVisitCheckOut(action)
                ActionType.PUNCH_OUT -> sendPunchOut(action)
                else -> {
                    actions.markFailed(action.id, "UNKNOWN_TYPE")
                    true
                }
            }
            if (!proceed) return false
        }
        return true
    }

    private suspend fun sendPunchIn(action: PendingActionEntity): Boolean {
        val fields = Multipart.decodeFields(action.fieldsJson)
        val result = safeCall { api.punchIn(action.idempotencyKey, Multipart.parts(fields), Multipart.file("selfie", action.filePath)) }
        return when (result) {
            is ApiResult.Success -> {
                val serverId = result.data.session.id
                bindServerSession(action.clientSessionId, serverId)
                result.data.config?.let { prefs.setConfig(it) }
                finish(action)
                true
            }
            is ApiResult.Failure -> {
                val e = result.error
                when {
                    e.isRetryable -> retryLater(action, e)
                    e.code == "ALREADY_ON_DUTY" -> {
                        val open = (safeCall { api.me() } as? ApiResult.Success)?.data?.openSessionId
                        if (open != null) {
                            bindServerSession(action.clientSessionId, open)
                            finish(action)
                            true
                        } else retryLater(action, e)
                    }
                    else -> {
                        failSession(action, e)
                        true
                    }
                }
            }
        }
    }

    private suspend fun sendVisitCheckIn(action: PendingActionEntity): Boolean {
        val serverSession = serverSessionFor(action) ?: return actionBlocked(action)
        val fields = Multipart.decodeFields(action.fieldsJson) + ("sessionId" to serverSession)
        val result = safeCall {
            if (fields.containsKey("businessId")) api.visitStart(action.idempotencyKey, Multipart.parts(fields), Multipart.file("photo", action.filePath))
            else api.visitCheckIn(action.idempotencyKey, Multipart.parts(fields), Multipart.file("photo", action.filePath))
        }
        return when (result) {
            is ApiResult.Success -> {
                action.refId?.let { visits.setServerId(it, result.data.visit.id) }
                finish(action)
                true
            }
            is ApiResult.Failure -> if (result.error.isRetryable) retryLater(action, result.error) else {
                actions.markFailed(action.id, result.error.code)
                action.refId?.let { visits.setState(it, VisitState.FAILED) }
                true
            }
        }
    }

    private suspend fun sendVisitCheckOut(action: PendingActionEntity): Boolean {
        val visit = action.refId?.let { visits.get(it) }
        val serverVisitId = visit?.serverVisitId
        if (serverVisitId == null) {
            if (visit == null || visit.state == VisitState.FAILED) {
                actions.markFailed(action.id, "VISIT_NOT_SYNCED")
                return true
            }
            return false
        }
        val fields = Multipart.decodeFields(action.fieldsJson)
        val result = safeCall {
            if (fields.containsKey("result")) api.visitEnd(serverVisitId, action.idempotencyKey, Multipart.parts(fields))
            else api.visitCheckOut(serverVisitId, action.idempotencyKey, Multipart.parts(fields), Multipart.file("photo", action.filePath))
        }
        return when (result) {
            is ApiResult.Success -> {
                finish(action)
                true
            }
            is ApiResult.Failure -> if (result.error.isRetryable) retryLater(action, result.error) else {
                actions.markFailed(action.id, result.error.code)
                true
            }
        }
    }

    private suspend fun sendPunchOut(action: PendingActionEntity): Boolean {
        val serverSession = serverSessionFor(action) ?: return actionBlocked(action)
        if (!uploadPointsFor(action.clientSessionId, serverSession)) return false
        val fields = Multipart.decodeFields(action.fieldsJson) + ("sessionId" to serverSession)
        val result = safeCall { api.punchOut(action.idempotencyKey, Multipart.parts(fields), Multipart.file("selfie", action.filePath)) }
        return when (result) {
            is ApiResult.Success -> {
                sessions.setState(action.clientSessionId, SessionState.CLOSED, System.currentTimeMillis())
                finish(action)
                true
            }
            is ApiResult.Failure -> {
                val e = result.error
                when {
                    e.isRetryable -> retryLater(action, e)
                    e.code == "SESSION_NOT_OPEN" -> {
                        finish(action)
                        true
                    }
                    else -> {
                        actions.markFailed(action.id, e.code)
                        true
                    }
                }
            }
        }
    }

    /** Server session id for the action's session; null while the punch-in has not synced yet. */
    private suspend fun serverSessionFor(action: PendingActionEntity): String? =
        sessions.get(action.clientSessionId)?.serverSessionId

    /** The punch-in this action depends on is still queued (wait) or failed for good (give up on this action). */
    private suspend fun actionBlocked(action: PendingActionEntity): Boolean {
        val session = sessions.get(action.clientSessionId)
        return if (session == null || session.state == SessionState.FAILED) {
            actions.markFailed(action.id, "SESSION_NOT_SYNCED")
            action.refId?.let { visits.setState(it, VisitState.FAILED) }
            true
        } else false
    }

    private suspend fun bindServerSession(clientSessionId: String, serverId: String) {
        sessions.setServerId(clientSessionId, serverId)
        prefs.updateActiveSession { if (it.clientSessionId == clientSessionId) it.copy(serverSessionId = serverId) else it }
    }

    private suspend fun failSession(action: PendingActionEntity, e: ApiError) {
        Timber.w("Punch-in rejected: %s %s", e.code, e.message)
        actions.markFailed(action.id, e.code)
        sessions.setState(action.clientSessionId, SessionState.FAILED, System.currentTimeMillis())
        points.rejectSession(action.clientSessionId, "PUNCH_IN_REJECTED")
    }

    private suspend fun finish(action: PendingActionEntity) {
        actions.delete(action.id)
        action.filePath?.let { runCatching { File(it).delete() } }
    }

    private suspend fun retryLater(action: PendingActionEntity, e: ApiError): Boolean {
        actions.recordAttempt(action.id, e.code)
        return false
    }

    private suspend fun uploadAllPoints(): Boolean {
        var ok = true
        for (clientSessionId in points.sessionsWithPending()) {
            val session = sessions.get(clientSessionId)
            val serverId = session?.serverSessionId
            if (serverId == null) {
                if (session == null || session.state == SessionState.FAILED) points.rejectSession(clientSessionId, "NO_SESSION")
                continue
            }
            if (!uploadPointsFor(clientSessionId, serverId)) ok = false
        }
        return ok
    }

    private suspend fun uploadPointsFor(clientSessionId: String, serverSessionId: String): Boolean {
        val batchSize = prefs.currentConfig().maxBatchSize.coerceIn(10, 500)
        while (true) {
            val batch = points.pendingForSession(clientSessionId, batchSize)
            if (batch.isEmpty()) return true
            val ids = batch.map { it.clientPointId }
            points.setState(ids, SyncState.SENDING)
            val request = LocationBatchRequest(serverSessionId, batch.map { it.toDto(serverSessionId) })
            when (val r = safeCall { api.locations(Ids.uuid(), request) }) {
                is ApiResult.Success -> applyPointResult(ids, r.data)
                is ApiResult.Failure -> {
                    if (r.error.isRetryable) {
                        points.setState(ids, SyncState.PENDING)
                        return false
                    }
                    Timber.w("Point batch rejected: %s", r.error.code)
                    ids.forEach { points.reject(it, r.error.code) }
                }
            }
        }
    }

    private suspend fun applyPointResult(ids: List<String>, r: BatchResult) {
        val synced = (r.accepted + r.duplicates).toSet()
        points.setState(synced.toList(), SyncState.SYNCED)
        r.rejected.forEach { points.reject(it.id, it.code) }
        val untouched = ids.filter { it !in synced && r.rejected.none { rej -> rej.id == it } }
        if (untouched.isNotEmpty()) points.setState(untouched, SyncState.PENDING)
        if (r.rejected.isNotEmpty()) Timber.w("Server rejected %d points: %s", r.rejected.size, r.rejected.map { it.code }.distinct())
    }

    private suspend fun uploadEvents(): Boolean {
        while (true) {
            val pending = events.pending(200)
            if (pending.isEmpty()) return true
            val sendable = mutableListOf<EventDto>()
            for (e in pending) {
                val sessionId = e.clientSessionId?.let { sid ->
                    val s = sessions.get(sid)
                    when {
                        s?.serverSessionId != null -> s.serverSessionId
                        s == null || s.state == SessionState.FAILED -> null
                        else -> return true
                    }
                }
                sendable += EventDto(
                    clientEventId = e.clientEventId,
                    sessionId = sessionId,
                    type = e.type,
                    payload = e.payloadJson?.let { runCatching { AppJson.decodeFromString(JsonObject.serializer(), it) }.getOrNull() },
                    occurredAt = e.occurredAt,
                    elapsedRealtimeNanos = e.elapsedRealtimeNanos,
                )
            }
            val ids = sendable.map { it.clientEventId }
            events.setState(ids, SyncState.SENDING)
            when (val r = safeCall { api.events(Ids.uuid(), EventBatchRequest(sendable)) }) {
                is ApiResult.Success -> {
                    events.setState(r.data.accepted + r.data.duplicates, SyncState.SYNCED)
                    events.setState(r.data.rejected.map { it.id }, SyncState.REJECTED)
                    val done = (r.data.accepted + r.data.duplicates + r.data.rejected.map { it.id }).toSet()
                    ids.filter { it !in done }.takeIf { it.isNotEmpty() }?.let { events.setState(it, SyncState.PENDING) }
                }
                is ApiResult.Failure -> {
                    if (r.error.isRetryable) {
                        events.setState(ids, SyncState.PENDING)
                        return false
                    }
                    events.setState(ids, SyncState.REJECTED)
                }
            }
        }
    }

    suspend fun heartbeat(): Boolean {
        val session = prefs.currentSession() ?: return true
        val request = HeartbeatRequest(session.serverSessionId, deviceState.collect(), points.pendingCountNow())
        return safeCall { api.heartbeat(request) } is ApiResult.Success
    }

    private suspend fun housekeeping() {
        val now = System.currentTimeMillis()
        val week = 7L * 24 * 3600 * 1000
        points.pruneSyncedBefore(now - week)
        events.pruneSyncedBefore(now - week)
        actions.pruneFailedBefore(now - week)
        sessions.pruneEndedBefore(now - 4 * week)
        visits.pruneBefore(now - 5 * week)
        val total = points.totalCount()
        if (total > MAX_ROWS) {
            points.deleteOldestSynced(total - MAX_ROWS)
            val after = points.totalCount()
            if (after > HARD_MAX_ROWS) points.deleteOldest(after - HARD_MAX_ROWS)
        }
    }

    private fun LocationPointEntity.toDto(serverSessionId: String) = PointDto(
        clientPointId = clientPointId,
        sessionId = serverSessionId,
        lat = lat,
        lng = lng,
        accuracyM = accuracyM?.coerceIn(0.0, 5000.0),
        altitudeM = altitudeM?.coerceIn(-1000.0, 10000.0),
        speedMps = speedMps?.coerceIn(0.0, 100.0),
        bearingDeg = bearingDeg?.coerceIn(0.0, 360.0),
        provider = provider,
        recordedAt = recordedAt,
        elapsedRealtimeNanos = elapsedRealtimeNanos,
        deviceTimeAt = deviceTimeAt,
        isMock = isMock,
        lowAccuracy = lowAccuracy,
        batteryPct = batteryPct,
        isCharging = isCharging,
        networkType = networkType,
    )

    private companion object {
        const val MAX_ROWS = 50_000
        const val HARD_MAX_ROWS = 60_000
    }
}
