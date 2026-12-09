package com.fieldtrack.app.tracking

import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.IBinder
import android.os.SystemClock
import android.provider.Settings
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.fieldtrack.app.core.database.LocationPointEntity
import com.fieldtrack.app.core.database.PointDao
import com.fieldtrack.app.core.device.DeviceStateCollector
import com.fieldtrack.app.core.permissions.PermissionChecker
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.core.security.IntegrityChecker
import com.fieldtrack.app.core.util.Geo
import com.fieldtrack.app.core.util.Ids
import com.fieldtrack.app.core.util.TimeUtil
import com.fieldtrack.app.domain.SessionManager
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import timber.log.Timber
import java.time.LocalTime
import javax.inject.Inject
import kotlin.math.abs

@AndroidEntryPoint
class TrackingService : Service() {

    @Inject lateinit var prefs: AppPrefs
    @Inject lateinit var pointDao: PointDao
    @Inject lateinit var collector: LocationCollector
    @Inject lateinit var notifications: TrackingNotifications
    @Inject lateinit var recorder: EventRecorder
    @Inject lateinit var deviceState: DeviceStateCollector
    @Inject lateinit var permissions: PermissionChecker
    @Inject lateinit var integrity: IntegrityChecker
    @Inject lateinit var scheduler: UploadScheduler
    @Inject lateinit var engine: SyncEngine
    @Inject lateinit var watchdog: Watchdog
    @Inject lateinit var status: TrackingStatus
    @Inject lateinit var sessionManager: SessionManager
    @Inject @com.fieldtrack.app.core.AppScope lateinit var appScope: CoroutineScope
    private var autoPunchOutStarted = false

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var locationJob: Job? = null
    private var tickerJob: Job? = null
    private val rate = AdaptiveRateController()
    private val mode = MutableStateFlow(AdaptiveRateController.Mode.MOVING)

    private var stopping = false
    private var started = false
    private var lastUploadAt = 0L
    private var lastHeartbeatAt = 0L
    private var lastWall = 0L
    private var lastElapsed = 0L
    private var gpsOn: Boolean? = null
    private var permissionOk: Boolean? = null
    private var online: Boolean? = null
    private var mockReported = false
    private var devOptionsReported = false
    private val lowBatteryReported = mutableSetOf<Int>()
    private var receiversRegistered = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val reason = intent?.getStringExtra(EXTRA_REASON) ?: REASON_STICKY
        when (intent?.action) {
            ACTION_STOP -> {
                stopTracking()
                return START_NOT_STICKY
            }
            ACTION_LOCATE_NOW -> {
                if (started) {
                    scope.launch { locateNow() }
                    return START_STICKY
                }
            }
        }
        if (!goForeground()) return START_NOT_STICKY
        if (!started) {
            started = true
            isRunning = true
            scope.launch { begin(reason) }
        }
        return START_STICKY
    }

    private fun goForeground(): Boolean = try {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0
        ServiceCompat.startForeground(this, TrackingNotifications.ID_TRACKING, notifications.tracking("0:00", 0), type)
        true
    } catch (e: Exception) {
        Timber.e(e, "startForeground refused")
        scope.launch {
            recorder.record(EventType.SERVICE_KILLED, mapOf("reason" to "start_refused", "error" to e.javaClass.simpleName))
            if (!permissions.hasLocation() || !permissions.hasBackground()) recorder.record(EventType.PERMISSION_REVOKED)
            notifications.showTrackingStopped()
        }
        stopSelf()
        false
    }

    private suspend fun begin(reason: String) {
        val session = prefs.currentSession()
        if (session == null) {
            stopTracking()
            return
        }
        notifications.cancelTrackingStopped()
        val lastTick = prefs.lastTickAt()
        val gap = System.currentTimeMillis() - lastTick
        if (reason != REASON_PUNCH_IN && lastTick > 0 && gap > 2 * 60_000) {
            recorder.record(EventType.SERVICE_RESTARTED, mapOf("gapMs" to gap, "reason" to reason))
        }
        lastWall = System.currentTimeMillis()
        lastElapsed = SystemClock.elapsedRealtime()
        prefs.setLastTickAt(lastWall)
        status.setRunning(true)
        registerReceivers()
        scheduler.scheduleWatchdogAlarm()
        scheduler.schedulePeriodic()
        watchdog.scheduleAutoPunchOut()
        startLocationUpdates()
        startTicker(session.startedAt)
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    private fun startLocationUpdates() {
        locationJob?.cancel()
        locationJob = scope.launch {
            combine(prefs.config, mode) { cfg, m -> cfg to m }
                .map { (cfg, m) -> Triple(AdaptiveRateController.intervalSec(m, cfg.trackingIntervalSec, cfg.stationaryIntervalSec), m == AdaptiveRateController.Mode.MOVING, cfg.minDisplacementM.toFloat()) }
                .distinctUntilChanged()
                .flatMapLatest { (interval, high, minDisp) ->
                    Timber.i("Location updates: every %ds, highAccuracy=%s", interval, high)
                    collector.updates(interval, high, minDisp)
                }
                .collect { onLocation(it) }
        }
        locationJob?.invokeOnCompletion { e -> if (e != null && e !is kotlinx.coroutines.CancellationException) Timber.e(e, "Location updates ended") }
    }

    private suspend fun onLocation(location: Location, forced: Boolean = false) {
        val session = prefs.currentSession() ?: return
        val cfg = prefs.currentConfig()
        val verdict = PointFilter.classify(location.latitude, location.longitude, if (location.hasAccuracy()) location.accuracy.toDouble() else null, cfg.maxAccuracyM)
        if (verdict == PointFilter.Verdict.DISCARD_INVALID) return
        val battery = deviceState.battery()
        val isMock = location.mock
        pointDao.insert(
            LocationPointEntity(
                clientPointId = Ids.uuid(),
                clientSessionId = session.clientSessionId,
                lat = Geo.round7(location.latitude),
                lng = Geo.round7(location.longitude),
                accuracyM = if (location.hasAccuracy()) location.accuracy.toDouble() else null,
                altitudeM = if (location.hasAltitude()) location.altitude else null,
                speedMps = if (location.hasSpeed()) location.speed.toDouble() else null,
                bearingDeg = if (location.hasBearing()) location.bearing.toDouble() else null,
                provider = when (location.provider) {
                    LocationManager.GPS_PROVIDER -> "gps"
                    LocationManager.NETWORK_PROVIDER -> "network"
                    else -> "fused"
                },
                recordedAt = location.time,
                elapsedRealtimeNanos = location.elapsedRealtimeNanos,
                deviceTimeAt = System.currentTimeMillis(),
                isMock = isMock,
                lowAccuracy = verdict == PointFilter.Verdict.STORE_LOW_ACCURACY,
                batteryPct = battery.pct,
                isCharging = battery.charging,
                networkType = deviceState.networkType().let { if (it == "ethernet") "ethernet" else it },
            ),
        )
        status.onFix(location.accuracy.toDouble(), System.currentTimeMillis())
        if (isMock && !mockReported) {
            mockReported = true
            recorder.record(EventType.MOCK_DETECTED, mapOf("lat" to location.latitude, "lng" to location.longitude))
        }
        if (!forced && verdict == PointFilter.Verdict.STORE && rate.onFix(location.latitude, location.longitude, if (location.hasSpeed()) location.speed.toDouble() else null)) {
            mode.value = rate.mode
        }
        maybeUpload(cfg.uploadIntervalSec)
    }

    private fun startTicker(startedAt: Long) {
        tickerJob?.cancel()
        tickerJob = scope.launch {
            while (isActive) {
                tick(startedAt)
                delay(TICK_MS)
            }
        }
    }

    private suspend fun tick(startedAt: Long) {
        if (prefs.currentSession() == null) {
            stopTracking()
            return
        }
        val now = System.currentTimeMillis()
        val elapsed = SystemClock.elapsedRealtime()
        prefs.setLastTickAt(now)
        checkTimeTamper(now, elapsed)
        checkGps()
        checkPermissions()
        checkDevOptions()
        val pending = pointDao.pendingCountNow()
        status.setPending(pending)
        notifications.tracking(TimeUtil.formatDuration(now - startedAt), pending).let {
            androidx.core.app.NotificationManagerCompat.from(this).runCatching { notify(TrackingNotifications.ID_TRACKING, it) }
        }
        val cfg = prefs.currentConfig()
        if (pending >= UPLOAD_THRESHOLD || now - lastUploadAt >= cfg.uploadIntervalSec * 1000L) upload()
        if (now - lastHeartbeatAt >= HEARTBEAT_MS) {
            lastHeartbeatAt = now
            if (deviceState.isOnline()) scope.launch { engine.heartbeat() }
        }
        val autoAt = TimeUtil.parseHhMm(cfg.autoPunchOutAt)
        if (autoAt != null && LocalTime.now() >= autoAt && now - startedAt > 60_000 && isAfterStartDay(startedAt, autoAt)) {
            if (!autoPunchOutStarted) {
                autoPunchOutStarted = true
                appScope.launch { sessionManager.autoPunchOut() }
            }
        }
    }

    /** Only auto punch out when the shift-end time has passed on the day the session started or later. */
    private fun isAfterStartDay(startedAt: Long, autoAt: LocalTime): Boolean {
        val zone = java.time.ZoneId.systemDefault()
        val start = java.time.Instant.ofEpochMilli(startedAt).atZone(zone)
        val cutoff = start.toLocalDate().atTime(autoAt).atZone(zone)
        return java.time.ZonedDateTime.now(zone) >= cutoff && start < cutoff
    }

    private suspend fun maybeUpload(uploadIntervalSec: Int) {
        val pending = pointDao.pendingCountNow()
        status.setPending(pending)
        if (pending >= UPLOAD_THRESHOLD || System.currentTimeMillis() - lastUploadAt >= uploadIntervalSec * 1000L) upload()
    }

    private suspend fun upload() {
        lastUploadAt = System.currentTimeMillis()
        if (!deviceState.isOnline()) {
            scheduler.requestSync()
            return
        }
        if (engine.syncAll() == SyncEngine.Outcome.RETRY) scheduler.requestSync()
        status.setPending(pointDao.pendingCountNow())
    }

    private suspend fun locateNow() {
        val fix = collector.bestFix(50f, 30_000) ?: return
        onLocation(fix, forced = true)
        upload()
    }

    private suspend fun checkTimeTamper(now: Long, elapsed: Long) {
        if (lastElapsed > 0) {
            val drift = (now - lastWall) - (elapsed - lastElapsed)
            if (abs(drift) > TIME_DRIFT_LIMIT_MS) {
                recorder.record(EventType.TIME_TAMPER, mapOf("driftMs" to drift, "autoTime" to integrity.autoTimeEnabled()))
            }
        }
        lastWall = now
        lastElapsed = elapsed
    }

    private suspend fun checkGps() {
        val enabled = permissions.isLocationEnabled()
        status.setGpsEnabled(enabled)
        if (gpsOn == enabled) return
        val previous = gpsOn
        gpsOn = enabled
        if (!enabled) {
            recorder.record(EventType.GPS_OFF)
            notifications.showGpsOff()
        } else {
            if (previous == false) recorder.record(EventType.GPS_ON)
            notifications.cancelGpsOff()
        }
    }

    private suspend fun checkPermissions() {
        val ok = permissions.hasPrecise() && permissions.hasBackground()
        if (permissionOk == ok) return
        val previous = permissionOk
        permissionOk = ok
        if (!ok) {
            recorder.record(EventType.PERMISSION_REVOKED, mapOf("precise" to permissions.hasPrecise(), "background" to permissions.hasBackground()))
            notifications.showPermissionRevoked()
        } else if (previous == false) {
            recorder.record(EventType.PERMISSION_RESTORED)
            notifications.cancelPermissionRevoked()
        }
    }

    private suspend fun checkDevOptions() {
        if (!devOptionsReported && integrity.devOptionsEnabled()) {
            devOptionsReported = true
            recorder.record(EventType.DEV_OPTIONS_ON, mapOf("adb" to integrity.adbEnabled()))
        }
    }

    private val systemReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            scope.launch {
                when (intent.action) {
                    LocationManager.PROVIDERS_CHANGED_ACTION -> checkGps()
                    Intent.ACTION_AIRPLANE_MODE_CHANGED -> {
                        val on = intent.getBooleanExtra("state", Settings.Global.getInt(contentResolver, Settings.Global.AIRPLANE_MODE_ON, 0) == 1)
                        recorder.record(if (on) EventType.AIRPLANE_ON else EventType.AIRPLANE_OFF)
                    }
                    Intent.ACTION_TIME_CHANGED -> {
                        val now = System.currentTimeMillis()
                        val elapsed = SystemClock.elapsedRealtime()
                        val drift = (now - lastWall) - (elapsed - lastElapsed)
                        if (abs(drift) > TIME_DRIFT_LIMIT_MS) {
                            recorder.record(EventType.TIME_TAMPER, mapOf("driftMs" to drift, "autoTime" to integrity.autoTimeEnabled(), "source" to "time_set"))
                        }
                        lastWall = now
                        lastElapsed = elapsed
                    }
                    Intent.ACTION_SHUTDOWN -> {
                        recorder.record(EventType.SHUTDOWN, mapOf("batteryPct" to deviceState.battery().pct))
                    }
                    Intent.ACTION_BATTERY_CHANGED -> {
                        val pct = deviceState.battery().pct ?: return@launch
                        val charging = deviceState.battery().charging == true
                        for (threshold in listOf(15, 5)) {
                            if (pct <= threshold && !charging && threshold !in lowBatteryReported) {
                                lowBatteryReported += threshold
                                recorder.record(EventType.LOW_BATTERY, mapOf("batteryPct" to pct, "threshold" to threshold))
                            }
                        }
                        if (charging || pct > 20) lowBatteryReported.clear()
                    }
                }
            }
        }
    }

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = onNetwork(true)
        override fun onLost(network: Network) = onNetwork(deviceState.isOnline())
    }

    private fun onNetwork(available: Boolean) {
        scope.launch {
            status.setOnline(available)
            if (online == available) return@launch
            val previous = online
            online = available
            if (previous == null) return@launch
            recorder.record(if (available) EventType.NETWORK_RESTORED else EventType.NETWORK_LOST, mapOf("networkType" to deviceState.networkType()))
            if (available) upload()
        }
    }

    private fun registerReceivers() {
        if (receiversRegistered) return
        receiversRegistered = true
        val filter = IntentFilter().apply {
            addAction(LocationManager.PROVIDERS_CHANGED_ACTION)
            addAction(Intent.ACTION_AIRPLANE_MODE_CHANGED)
            addAction(Intent.ACTION_TIME_CHANGED)
            addAction(Intent.ACTION_SHUTDOWN)
            addAction(Intent.ACTION_BATTERY_CHANGED)
        }
        ContextCompat.registerReceiver(this, systemReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
        runCatching { getSystemService(ConnectivityManager::class.java)?.registerDefaultNetworkCallback(networkCallback) }
        online = deviceState.isOnline()
        status.setOnline(online == true)
    }

    private fun unregisterReceivers() {
        if (!receiversRegistered) return
        receiversRegistered = false
        runCatching { unregisterReceiver(systemReceiver) }
        runCatching { getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(networkCallback) }
    }

    private fun stopTracking() {
        stopping = true
        locationJob?.cancel()
        tickerJob?.cancel()
        unregisterReceivers()
        status.setRunning(false)
        isRunning = false
        notifications.cancelGpsOff()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        if (!stopping) watchdog.scheduleRestartSoon()
    }

    override fun onDestroy() {
        isRunning = false
        status.setRunning(false)
        unregisterReceivers()
        if (!stopping) watchdog.scheduleRestartSoon()
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        @Volatile var isRunning: Boolean = false
            private set

        const val EXTRA_REASON = "reason"
        const val REASON_PUNCH_IN = "punch_in"
        const val REASON_WATCHDOG = "watchdog"
        const val REASON_BOOT = "boot"
        const val REASON_RESUME = "resume"
        const val REASON_STICKY = "sticky"
        const val ACTION_STOP = "com.fieldtrack.app.STOP_TRACKING"
        const val ACTION_LOCATE_NOW = "com.fieldtrack.app.LOCATE_NOW"

        private const val TICK_MS = 60_000L
        private const val HEARTBEAT_MS = 5 * 60_000L
        private const val UPLOAD_THRESHOLD = 20
        private const val TIME_DRIFT_LIMIT_MS = 2 * 60_000L

        fun intent(context: Context, reason: String) = Intent(context, TrackingService::class.java).putExtra(EXTRA_REASON, reason)
    }
}
