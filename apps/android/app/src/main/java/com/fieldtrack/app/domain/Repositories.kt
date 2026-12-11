package com.fieldtrack.app.domain

import com.fieldtrack.app.core.database.ActionDao
import com.fieldtrack.app.core.database.ActionType
import com.fieldtrack.app.core.database.AppDatabase
import com.fieldtrack.app.core.database.PendingActionEntity
import com.fieldtrack.app.core.database.VisitDao
import com.fieldtrack.app.core.database.VisitEntity
import com.fieldtrack.app.core.database.VisitState
import com.fieldtrack.app.core.device.DeviceIdentity
import com.fieldtrack.app.core.device.DeviceStateCollector
import com.fieldtrack.app.core.network.ApiError
import com.fieldtrack.app.core.network.ApiResult
import com.fieldtrack.app.core.network.BusinessDto
import com.fieldtrack.app.core.network.BusinessSearchResult
import com.fieldtrack.app.core.network.NewBusinessRequest
import com.fieldtrack.app.core.network.ConsentRequest
import com.fieldtrack.app.core.network.FcmTokenRequest
import com.fieldtrack.app.core.network.FieldTrackApi
import com.fieldtrack.app.core.network.LoginRequest
import com.fieldtrack.app.core.network.LogoutRequest
import com.fieldtrack.app.core.network.MeDto
import com.fieldtrack.app.core.network.SessionDto
import com.fieldtrack.app.core.network.TodayDto
import com.fieldtrack.app.core.network.safeCall
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.core.prefs.EmployeeProfile
import com.fieldtrack.app.core.security.TokenStore
import com.fieldtrack.app.core.util.Geo
import com.fieldtrack.app.core.util.Ids
import com.fieldtrack.app.core.util.TimeUtil
import com.fieldtrack.app.tracking.LocationCollector
import com.fieldtrack.app.tracking.Multipart
import com.fieldtrack.app.tracking.SyncEngine
import com.fieldtrack.app.tracking.UploadScheduler
import com.fieldtrack.app.tracking.mock
import android.content.Context
import com.google.firebase.FirebaseApp
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.first
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.File
import java.time.LocalDate
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthRepository @Inject constructor(
    @ApplicationContext private val context: Context,
    private val api: FieldTrackApi,
    private val tokens: TokenStore,
    private val prefs: AppPrefs,
    private val identity: DeviceIdentity,
    private val deviceState: DeviceStateCollector,
    private val db: AppDatabase,
    private val engine: SyncEngine,
) {
    suspend fun isSignedIn(): Boolean = tokens.hasSession() && prefs.currentEmployee() != null

    suspend fun login(employeeCode: String, password: String): ApiResult<Unit> {
        val fcm = fcmToken()
        val request = LoginRequest(employeeCode, password, identity.deviceInfo(fcm), deviceState.collect())
        return when (val r = safeCall { api.login(request) }) {
            is ApiResult.Success -> {
                val d = r.data
                val previous = prefs.currentEmployee()
                if (previous != null && previous.id != d.employee.id && prefs.currentSession() == null) {
                    withContext(Dispatchers.IO) { db.clearAllTables() }
                    prefs.clearAccount()
                }
                tokens.save(d.accessToken, d.refreshToken, d.expiresIn)
                prefs.setEmployee(EmployeeProfile(d.employee.id, d.employee.employeeCode, d.employee.name, d.employee.shiftStart, d.employee.shiftEnd))
                d.config?.let { prefs.setConfig(it) }
                prefs.setAuthExpired(false)
                if (fcm != null) prefs.setFcmToken(fcm, sent = true)
                ApiResult.Success(Unit)
            }
            is ApiResult.Failure -> r
        }
    }

    /** Off duty only. Flushes what it can, revokes the refresh token and wipes local data. */
    suspend fun logout() {
        withTimeoutOrNull(20_000) { engine.syncAll() }
        tokens.refreshToken()?.let { safeCall { api.logout(LogoutRequest(it)) } }
        tokens.clear()
        prefs.clearAccount()
        prefs.setSetupDone(false)
        withContext(Dispatchers.IO) { db.clearAllTables() }
    }

    /** Server unbound this phone: stop everything and forget the account. */
    suspend fun forceSignOut() {
        tokens.clear()
        prefs.clearAccount()
        prefs.setSetupDone(false)
        withContext(Dispatchers.IO) { db.clearAllTables() }
    }

    suspend fun syncFcmToken(token: String? = null) {
        val t = token ?: fcmToken() ?: return
        if (!tokens.hasSession()) {
            prefs.setFcmToken(t, sent = false)
            return
        }
        val sent = safeCall { api.fcmToken(FcmTokenRequest(t)) } is ApiResult.Success
        prefs.setFcmToken(t, sent)
    }

    private suspend fun fcmToken(): String? {
        if (FirebaseApp.getApps(context).isEmpty()) return prefs.fcmToken()
        return withTimeoutOrNull(5_000) { runCatching { FirebaseMessaging.getInstance().token.await() }.getOrNull() } ?: prefs.fcmToken()
    }
}

@Singleton
class ProfileRepository @Inject constructor(
    private val api: FieldTrackApi,
    private val prefs: AppPrefs,
) {
    /** Refreshes config and profile; returns the profile when online. */
    suspend fun refresh(): MeDto? {
        (safeCall { api.config() } as? ApiResult.Success)?.data?.let { prefs.setConfig(it) }
        val me = (safeCall { api.me() } as? ApiResult.Success)?.data ?: return null
        prefs.setEmployee(EmployeeProfile(me.id, me.employeeCode, me.name, me.shiftStart, me.shiftEnd))
        prefs.setConsentVersion(if (me.consentAccepted) me.consentVersion else null)
        return me
    }

    suspend fun needsConsent(): Boolean {
        val required = prefs.currentConfig().consentVersion
        return prefs.consentVersion.first() != required
    }

    suspend fun acceptConsent(): ApiResult<Unit> {
        val version = prefs.currentConfig().consentVersion
        return when (val r = safeCall { api.consent(ConsentRequest(version, System.currentTimeMillis())) }) {
            is ApiResult.Success -> {
                prefs.setConsentVersion(version)
                ApiResult.Success(Unit)
            }
            is ApiResult.Failure -> r
        }
    }
}

@Singleton
class AttendanceRepository @Inject constructor(
    private val api: FieldTrackApi,
    private val prefs: AppPrefs,
) {
    suspend fun today(): ApiResult<TodayDto> = safeCall { api.today() }.also { r ->
        if (r is ApiResult.Success) prefs.setServerKmToday(r.data.date, r.data.totalDistanceM)
    }

    suspend fun history(days: Long): ApiResult<List<SessionDto>> {
        val to = LocalDate.now()
        val from = to.minusDays(days - 1)
        return safeCall { api.history(TimeUtil.isoDate(from), TimeUtil.isoDate(to)) }
    }
}

@Singleton
class VisitRepository @Inject constructor(
    private val api: FieldTrackApi,
    private val prefs: AppPrefs,
    private val visits: VisitDao,
    private val actions: ActionDao,
    private val engine: SyncEngine,
    private val scheduler: UploadScheduler,
    private val collector: LocationCollector,
    private val deviceState: DeviceStateCollector,
) {
    val openVisit = visits.openVisit()

    fun visitsToday() = visits.visitsSince(TimeUtil.startOfToday())
    fun visitCountToday() = visits.countSince(TimeUtil.startOfToday())

    suspend fun currentFix(): android.location.Location? = collector.bestFix(50f, 20_000)

    /** Search the company's businesses; with blank text the server returns the ones this employee visited lately. */
    suspend fun search(text: String): ApiResult<BusinessSearchResult> = safeCall { api.searchBusinesses(text.trim().ifBlank { null }) }

    /** Saves a shop the employee is standing at. Location is taken from the phone; the server fills the address if it is blank. */
    suspend fun addBusiness(name: String, contactName: String, sameAsName: Boolean, mobile: String, address: String, fix: android.location.Location): ApiResult<BusinessDto> =
        safeCall {
            api.createBusiness(
                NewBusinessRequest(
                    name = name.trim(),
                    contactName = contactName.trim().takeUnless { sameAsName || it.isBlank() },
                    sameAsName = sameAsName,
                    mobile = mobile.trim(),
                    address = address.trim().takeIf { it.isNotBlank() }?.take(255),
                    lat = Geo.round7(fix.latitude),
                    lng = Geo.round7(fix.longitude),
                ),
            )
        }

    sealed interface Outcome {
        data class Ok(val queued: Boolean) : Outcome
        data class Blocked(val message: Int) : Outcome
        data class Failed(val error: ApiError) : Outcome
    }

    /**
     * Brings the local open visit in line with the server, e.g. after reinstalling or when the office closed the day.
     * Only runs when nothing is waiting to upload, so a queued check-in or check-out is never overwritten.
     */
    suspend fun syncCurrent() {
        if (actions.pending().isNotEmpty()) return
        val r = safeCall { api.currentVisit() }
        if (r !is ApiResult.Success) return
        val server = r.data.visit
        val local = visits.openVisitNow()
        if (server == null) {
            if (local?.serverVisitId != null) visits.setState(local.clientVisitId, VisitState.CLOSED)
            return
        }
        if (local?.serverVisitId == server.id) return
        val session = prefs.currentSession() ?: return
        val id = server.clientVisitId ?: Ids.uuid()
        visits.upsert(VisitEntity(id, session.clientSessionId, server.id, server.businessName ?: server.clientName ?: "", TimeUtil.isoToMillis(server.checkInAt) ?: System.currentTimeMillis(), null, null, VisitState.OPEN))
    }

    /** Check in at a business. Needs: punched in, no other open visit, a location, a photo and the purpose. */
    suspend fun checkIn(business: BusinessDto, purpose: String, photo: File?, fix: android.location.Location?, note: String? = null): Outcome {
        val session = prefs.currentSession() ?: return Outcome.Blocked(com.fieldtrack.app.R.string.error_SESSION_NOT_OPEN)
        if (visits.openVisitNow() != null) return Outcome.Blocked(com.fieldtrack.app.R.string.error_VISIT_OPEN)
        if (purpose !in PURPOSES) return Outcome.Blocked(com.fieldtrack.app.R.string.visit_pick_purpose)
        if (photo == null || !photo.exists()) return Outcome.Blocked(com.fieldtrack.app.R.string.visit_photo_required)
        if (fix == null || !Geo.isValidCoordinate(fix.latitude, fix.longitude)) return Outcome.Blocked(com.fieldtrack.app.R.string.punch_location_failed)
        if (fix.mock || deviceState.mockApps().isNotEmpty()) return Outcome.Blocked(com.fieldtrack.app.R.string.punch_blocked_mock)
        val clientVisitId = Ids.uuid()
        val fields = buildMap {
            put("clientVisitId", clientVisitId)
            put("businessId", business.id)
            put("purpose", purpose)
            put("lat", Geo.round7(fix.latitude).toString())
            put("lng", Geo.round7(fix.longitude).toString())
            put("accuracyM", fix.accuracy.toString())
            put("recordedAt", minOf(fix.time, System.currentTimeMillis()).toString())
            note?.takeIf { it.isNotBlank() }?.let { put("note", it.take(500)) }
        }
        visits.upsert(VisitEntity(clientVisitId, session.clientSessionId, null, business.name, System.currentTimeMillis(), null, null, VisitState.OPEN))
        actions.insert(PendingActionEntity(type = ActionType.VISIT_CHECK_IN, clientSessionId = session.clientSessionId, refId = clientVisitId, idempotencyKey = Ids.uuid(), fieldsJson = Multipart.encodeFields(fields), filePath = photo.absolutePath, createdAt = System.currentTimeMillis()))
        return flush(clientVisitId)
    }

    /** Check out of the open visit. followUpDate is yyyy-MM-dd. */
    suspend fun checkOut(result: String, remarks: String?, followUpDate: String?): Outcome {
        val visit = visits.openVisitNow() ?: return Outcome.Blocked(com.fieldtrack.app.R.string.error_GENERIC)
        if (result !in RESULTS) return Outcome.Blocked(com.fieldtrack.app.R.string.visit_pick_result)
        if (result in FOLLOW_UP_REQUIRED && followUpDate.isNullOrBlank()) return Outcome.Blocked(com.fieldtrack.app.R.string.visit_follow_up_required)
        if (result in REMARKS_REQUIRED && remarks.isNullOrBlank()) return Outcome.Blocked(com.fieldtrack.app.R.string.visit_remarks_required)
        val fix = collector.bestFix(50f, 15_000)
        val fields = buildMap {
            put("result", result)
            remarks?.takeIf { it.isNotBlank() }?.let { put("remarks", it.trim().take(500)) }
            followUpDate?.takeIf { it.isNotBlank() }?.let { put("followUpDate", it) }
            if (fix != null && Geo.isValidCoordinate(fix.latitude, fix.longitude)) {
                put("lat", Geo.round7(fix.latitude).toString())
                put("lng", Geo.round7(fix.longitude).toString())
                put("accuracyM", fix.accuracy.toString())
            }
            put("recordedAt", System.currentTimeMillis().toString())
        }
        visits.upsert(visit.copy(checkOutAt = System.currentTimeMillis(), outcome = result, state = VisitState.CLOSED))
        actions.insert(PendingActionEntity(type = ActionType.VISIT_CHECK_OUT, clientSessionId = visit.clientSessionId, refId = visit.clientVisitId, idempotencyKey = Ids.uuid(), fieldsJson = Multipart.encodeFields(fields), filePath = null, createdAt = System.currentTimeMillis()))
        return flush(visit.clientVisitId)
    }

    private suspend fun flush(clientVisitId: String): Outcome {
        if (deviceState.isOnline()) withTimeoutOrNull(30_000) { engine.syncAll() }
        val v = visits.get(clientVisitId)
        if (v?.state == VisitState.FAILED) {
            return Outcome.Failed(ApiError(actions.failed().firstOrNull { it.refId == clientVisitId }?.lastError ?: "VALIDATION_FAILED", ""))
        }
        val queued = actions.pending().any { it.refId == clientVisitId }
        if (queued) scheduler.requestSync(expedited = true)
        return Outcome.Ok(queued)
    }

    companion object {
        /** Keep in step with VISIT_PURPOSES / VISIT_RESULTS in packages/shared/src/enums.ts. */
        val PURPOSES = listOf("NEW_LEAD", "FOLLOW_UP", "ORDER_COLLECTION", "PAYMENT_COLLECTION", "PRODUCT_DEMO", "SERVICE_COMPLAINT", "OTHER")
        val RESULTS = listOf("INTERESTED", "NOT_INTERESTED", "OWNER_NOT_AVAILABLE", "CALL_SCHEDULED", "ORDER_RECEIVED", "SHOP_CLOSED", "OTHER")
        val FOLLOW_UP_REQUIRED = setOf("INTERESTED", "OWNER_NOT_AVAILABLE", "CALL_SCHEDULED")
        val REMARKS_REQUIRED = setOf("OTHER")
        const val MAX_FOLLOW_UP_DAYS = 365L
    }
}

