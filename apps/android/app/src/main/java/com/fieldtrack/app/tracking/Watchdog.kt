package com.fieldtrack.app.tracking

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.content.ContextCompat
import com.fieldtrack.app.core.permissions.PermissionChecker
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.core.util.TimeUtil
import dagger.hilt.android.AndroidEntryPoint
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import timber.log.Timber
import javax.inject.Inject
import javax.inject.Singleton

/** Restarts tracking when a session is active but the service is not running. */
@Singleton
class Watchdog @Inject constructor(
    @ApplicationContext private val context: Context,
    private val prefs: AppPrefs,
    private val permissions: PermissionChecker,
    private val recorder: EventRecorder,
    private val notifications: TrackingNotifications,
    private val scheduler: UploadScheduler,
) {
    suspend fun check(source: String) {
        prefs.currentSession() ?: return
        scheduler.scheduleWatchdogAlarm()
        if (TrackingService.isRunning) return
        Timber.w("Watchdog(%s): session active but service not running", source)
        if (!permissions.hasLocation() || !permissions.hasBackground()) {
            recorder.record(EventType.PERMISSION_REVOKED, mapOf("source" to source))
            notifications.showPermissionRevoked()
        }
        if (!startService(TrackingService.REASON_WATCHDOG)) {
            recorder.record(EventType.SERVICE_KILLED, mapOf("source" to source, "gapMs" to (System.currentTimeMillis() - prefs.lastTickAt())))
            notifications.showTrackingStopped()
        }
        scheduler.requestSync()
    }

    /** Returns false when Android refuses to start a foreground service from the current context. */
    fun startService(reason: String): Boolean = try {
        ContextCompat.startForegroundService(context, TrackingService.intent(context, reason))
        true
    } catch (e: Exception) {
        Timber.w(e, "Could not start tracking service (%s)", reason)
        false
    }

    fun scheduleRestartSoon() {
        val am = context.getSystemService(AlarmManager::class.java) ?: return
        val pi = PendingIntent.getBroadcast(
            context, 21, Intent(context, WatchdogReceiver::class.java).putExtra(WatchdogReceiver.EXTRA_SOURCE, "task_removed"),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, android.os.SystemClock.elapsedRealtime() + 3_000, pi)
    }

    /** Local auto punch-out at config.autoPunchOutAt today. The server has its own fallback. */
    suspend fun scheduleAutoPunchOut() {
        val cfg = prefs.currentConfig()
        val at = TimeUtil.parseHhMm(cfg.autoPunchOutAt)?.let { TimeUtil.todayAt(it) } ?: return
        val am = context.getSystemService(AlarmManager::class.java) ?: return
        val pi = autoPunchOutIntent()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        }
    }

    fun cancelAutoPunchOut() {
        context.getSystemService(AlarmManager::class.java)?.cancel(autoPunchOutIntent())
    }

    private fun autoPunchOutIntent() = PendingIntent.getBroadcast(
        context, 22, Intent(context, AutoPunchOutReceiver::class.java),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
}

private val receiverScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

private fun BroadcastReceiver.runAsync(block: suspend () -> Unit) {
    val pending = goAsync()
    receiverScope.launch {
        try {
            block()
        } catch (e: Exception) {
            Timber.e(e, "Receiver failed")
        } finally {
            pending.finish()
        }
    }
}

@AndroidEntryPoint
class WatchdogReceiver : BroadcastReceiver() {
    @Inject lateinit var watchdog: Watchdog

    override fun onReceive(context: Context, intent: Intent) = runAsync {
        watchdog.check(intent.getStringExtra(EXTRA_SOURCE) ?: "alarm")
    }

    companion object {
        const val EXTRA_SOURCE = "source"
    }
}

@AndroidEntryPoint
class BootReceiver : BroadcastReceiver() {
    @Inject lateinit var prefs: AppPrefs
    @Inject lateinit var watchdog: Watchdog
    @Inject lateinit var recorder: EventRecorder
    @Inject lateinit var notifications: TrackingNotifications
    @Inject lateinit var scheduler: UploadScheduler

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_LOCKED_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        runAsync {
            scheduler.schedulePeriodic()
            if (prefs.currentSession() == null) return@runAsync
            recorder.record(if (action == Intent.ACTION_MY_PACKAGE_REPLACED) EventType.APP_UPDATED else EventType.REBOOT, mapOf("action" to action))
            if (!watchdog.startService(TrackingService.REASON_BOOT)) notifications.showTrackingStopped()
            watchdog.scheduleAutoPunchOut()
            scheduler.scheduleWatchdogAlarm()
        }
    }
}

@AndroidEntryPoint
class AutoPunchOutReceiver : BroadcastReceiver() {
    @Inject lateinit var sessionManager: com.fieldtrack.app.domain.SessionManager

    override fun onReceive(context: Context, intent: Intent) = runAsync {
        sessionManager.autoPunchOut()
    }
}
