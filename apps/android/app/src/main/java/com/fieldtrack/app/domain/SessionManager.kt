package com.fieldtrack.app.domain

import android.content.Context
import android.location.Location
import androidx.annotation.StringRes
import androidx.core.content.ContextCompat
import com.fieldtrack.app.R
import com.fieldtrack.app.core.database.ActionDao
import com.fieldtrack.app.core.database.ActionType
import com.fieldtrack.app.core.database.PendingActionEntity
import com.fieldtrack.app.core.database.SessionDao
import com.fieldtrack.app.core.database.SessionEntity
import com.fieldtrack.app.core.database.SessionState
import com.fieldtrack.app.core.database.VisitDao
import com.fieldtrack.app.core.device.DeviceStateCollector
import com.fieldtrack.app.core.network.ApiError
import com.fieldtrack.app.core.network.ApiResult
import com.fieldtrack.app.core.network.AppJson
import com.fieldtrack.app.core.network.DeviceStateDto
import com.fieldtrack.app.core.network.FieldTrackApi
import com.fieldtrack.app.core.network.safeCall
import com.fieldtrack.app.core.permissions.PermissionChecker
import com.fieldtrack.app.core.prefs.ActiveSession
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.core.util.Geo
import com.fieldtrack.app.core.util.Ids
import com.fieldtrack.app.core.util.TimeUtil
import com.fieldtrack.app.tracking.LocationCollector
import com.fieldtrack.app.tracking.Multipart
import com.fieldtrack.app.tracking.SyncEngine
import com.fieldtrack.app.tracking.TrackingNotifications
import com.fieldtrack.app.tracking.TrackingService
import com.fieldtrack.app.tracking.UploadScheduler
import com.fieldtrack.app.tracking.Watchdog
import com.fieldtrack.app.tracking.mock
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import javax.inject.Inject
import javax.inject.Singleton

sealed interface PunchResult {
    data class Done(val queued: Boolean) : PunchResult
    data class Blocked(@StringRes val message: Int) : PunchResult
    data class Failed(val error: ApiError) : PunchResult
}

data class FaceCheck(val faces: Int, val blinkPassed: Boolean)

/** Owns the work-session lifecycle: punch in, punch out, auto/forced stop and reconciliation with the server. */
@Singleton
class SessionManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val api: FieldTrackApi,
    private val prefs: AppPrefs,
    private val sessions: SessionDao,
    private val actions: ActionDao,
    private val visits: VisitDao,
    private val engine: SyncEngine,
    private val scheduler: UploadScheduler,
    private val permissions: PermissionChecker,
    private val deviceState: DeviceStateCollector,
    private val collector: LocationCollector,
    private val notifications: TrackingNotifications,
    private val watchdog: Watchdog,
) {
    private val lock = Mutex()

    /** Checks that must pass before the camera even opens. */
    suspend fun preflight(): Int? = when {
        prefs.currentSession() != null -> R.string.punch_blocked_on_duty
        !permissions.snapshot().allMandatory -> R.string.punch_blocked_setup
        deviceState.mockApps().isNotEmpty() -> R.string.punch_blocked_mock
        else -> null
    }

    suspend fun punchIn(selfie: File?, fix: Location?, face: FaceCheck): PunchResult = lock.withLock {
        preflight()?.let { return PunchResult.Blocked(it) }
        if (fix == null || !Geo.isValidCoordinate(fix.latitude, fix.longitude)) return PunchResult.Blocked(R.string.punch_location_failed)
        if (fix.mock) return PunchResult.Blocked(R.string.punch_blocked_mock)
        if (!face.blinkPassed || face.faces != 1) return PunchResult.Blocked(R.string.error_FACE_CHECK_FAILED)

        val clientSessionId = Ids.uuid()
        val idempotencyKey = Ids.uuid()
        val state = deviceState.collect()
        val online = deviceState.isOnline()
        fun fields(offline: Boolean) = mapOf(
            "clientSessionId" to clientSessionId,
            "lat" to Geo.round7(fix.latitude).toString(),
            "lng" to Geo.round7(fix.longitude).toString(),
            "accuracyM" to fix.accuracy.toString(),
            "recordedAt" to fix.time.toString(),
            "elapsedRealtimeNanos" to fix.elapsedRealtimeNanos.toString(),
            "isMock" to "false",
            "faceCheck" to """{"faces":${face.faces},"blinkPassed":${face.blinkPassed}}""",
            "deviceState" to AppJson.encodeToString(DeviceStateDto.serializer(), state),
            "offline" to offline.toString(),
        )

        var serverId: String? = null
        var queued = true
        if (online) {
            val result = safeCall { api.punchIn(idempotencyKey, Multipart.parts(fields(false)), Multipart.file("selfie", selfie?.absolutePath)) }
            when (result) {
                is ApiResult.Success -> {
                    serverId = result.data.session.id
                    result.data.config?.let { prefs.setConfig(it) }
                    queued = false
                }
                is ApiResult.Failure -> {
                    val e = result.error
                    when {
                        e.code == "ALREADY_ON_DUTY" -> {
                            val open = (safeCall { api.me() } as? ApiResult.Success)?.data?.openSessionId
                                ?: return PunchResult.Failed(e).also { selfie?.delete() }
                            serverId = open
                            queued = false
                        }
                        e.code == "APP_VERSION_UNSUPPORTED" || !e.isRetryable -> {
                            selfie?.delete()
                            return PunchResult.Failed(e)
                        }
                    }
                }
            }
        }

        val now = System.currentTimeMillis()
        sessions.upsert(SessionEntity(clientSessionId, serverId, fix.time, null, SessionState.OPEN))
        if (queued) {
            actions.insert(
                PendingActionEntity(
                    type = ActionType.PUNCH_IN,
                    clientSessionId = clientSessionId,
                    refId = null,
                    idempotencyKey = idempotencyKey,
                    fieldsJson = Multipart.encodeFields(fields(true)),
                    filePath = selfie?.absolutePath,
                    createdAt = now,
                ),
            )
            scheduler.requestSync(expedited = true)
        } else {
            selfie?.delete()
        }
        prefs.setActiveSession(
            ActiveSession(
                clientSessionId = clientSessionId,
                startedAt = fix.time.coerceAtMost(now),
                startedElapsedMs = android.os.SystemClock.elapsedRealtime(),
                serverSessionId = serverId,
                config = prefs.currentConfig(),
            ),
        )
        prefs.setLastTickAt(now)
        startService(TrackingService.REASON_PUNCH_IN)
        PunchResult.Done(queued)
    }

    /**
     * Ends the session. The punch-out is queued first so nothing is lost, tracking stops immediately,
     * then the queue is flushed (points before punch-out) if online.
     */
    suspend fun punchOut(selfie: File?, reason: String = REASON_MANUAL): PunchResult = lock.withLock {
        val session = prefs.currentSession() ?: return PunchResult.Blocked(R.string.error_SESSION_NOT_OPEN)
        if (reason == REASON_MANUAL && visits.openVisitNow() != null) return PunchResult.Blocked(R.string.punch_out_close_visit_first)
        val fix = if (permissions.hasLocation()) collector.bestFix(50f, if (reason == REASON_MANUAL) 20_000 else 10_000) else null
        val online = deviceState.isOnline()
        val fields = buildMap {
            if (fix != null && Geo.isValidCoordinate(fix.latitude, fix.longitude)) {
                put("lat", Geo.round7(fix.latitude).toString())
                put("lng", Geo.round7(fix.longitude).toString())
                put("accuracyM", fix.accuracy.toString())
                put("elapsedRealtimeNanos", fix.elapsedRealtimeNanos.toString())
            }
            put("recordedAt", System.currentTimeMillis().toString())
            put("reason", reason)
            put("deviceState", AppJson.encodeToString(DeviceStateDto.serializer(), deviceState.collect()))
            put("offline", (!online).toString())
        }
        actions.insert(
            PendingActionEntity(
                type = ActionType.PUNCH_OUT,
                clientSessionId = session.clientSessionId,
                refId = null,
                idempotencyKey = Ids.uuid(),
                fieldsJson = Multipart.encodeFields(fields),
                filePath = selfie?.absolutePath,
                createdAt = System.currentTimeMillis(),
            ),
        )
        endLocally(session.clientSessionId)
        if (online) withTimeoutOrNull(45_000) { engine.syncAll() }
        val stillQueued = actions.pendingOfType(ActionType.PUNCH_OUT, session.clientSessionId) > 0
        if (stillQueued) scheduler.requestSync(expedited = true)
        PunchResult.Done(stillQueued)
    }

    suspend fun autoPunchOut() {
        if (prefs.currentSession() == null) return
        val result = punchOut(null, REASON_AUTO)
        if (result is PunchResult.Done) notifications.showAutoOut()
    }

    /** Admin closed the session (FCM FORCE_PUNCH_OUT) or the server says it is not open any more. */
    suspend fun onServerClosedSession(serverSessionId: String?, notify: Boolean): Unit = lock.withLock {
        val session = prefs.currentSession() ?: return
        if (serverSessionId != null && session.serverSessionId != null && session.serverSessionId != serverSessionId) return
        endLocally(session.clientSessionId)
        scheduler.requestSync()
        if (notify) notifications.showForcedOut()
    }

    /** Called when the app opens online: adopt a server-side open session or drop one the server closed. */
    suspend fun reconcile() {
        val today = (safeCall { api.today() } as? ApiResult.Success)?.data ?: return
        prefs.setServerKmToday(today.date, today.totalDistanceM)
        val local = prefs.currentSession()
        val open = today.openSession
        when {
            local == null && open != null && permissions.snapshot().canTrack -> lock.withLock {
                if (prefs.currentSession() != null) return
                val clientId = open.clientSessionId ?: Ids.uuid()
                val startedAt = TimeUtil.isoToMillis(open.punchInAt) ?: System.currentTimeMillis()
                sessions.upsert(SessionEntity(clientId, open.id, startedAt, null, SessionState.OPEN))
                prefs.setActiveSession(ActiveSession(clientId, startedAt, android.os.SystemClock.elapsedRealtime(), open.id, prefs.currentConfig()))
                startService(TrackingService.REASON_RESUME)
            }
            local?.serverSessionId != null && (open == null || open.id != local.serverSessionId) &&
                actions.pendingOfType(ActionType.PUNCH_IN, local.clientSessionId) == 0 ->
                onServerClosedSession(local.serverSessionId, notify = true)
        }
    }

    fun resumeTracking() {
        startService(TrackingService.REASON_RESUME)
        notifications.cancelTrackingStopped()
    }

    private suspend fun endLocally(clientSessionId: String) {
        sessions.setState(clientSessionId, SessionState.CLOSED, System.currentTimeMillis())
        visits.closeAllForSession(clientSessionId)
        prefs.setActiveSession(null)
        watchdog.cancelAutoPunchOut()
        scheduler.cancelWatchdogAlarm()
        context.stopService(android.content.Intent(context, TrackingService::class.java))
        notifications.cancelTrackingStopped()
        notifications.cancelGpsOff()
    }

    private fun startService(reason: String) {
        runCatching { ContextCompat.startForegroundService(context, TrackingService.intent(context, reason)) }
    }

    companion object {
        const val REASON_MANUAL = "MANUAL"
        const val REASON_AUTO = "AUTO_SHIFT_END"
    }
}
