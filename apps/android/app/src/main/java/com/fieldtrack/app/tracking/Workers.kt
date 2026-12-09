package com.fieldtrack.app.tracking

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import androidx.hilt.work.HiltWorker
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.fieldtrack.app.feature.update.AppUpdater
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import dagger.hilt.android.qualifiers.ApplicationContext
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

@HiltWorker
class SyncWorker @AssistedInject constructor(
    @Assisted context: Context,
    @Assisted params: WorkerParameters,
    private val engine: SyncEngine,
) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result =
        if (engine.syncAll() == SyncEngine.Outcome.DONE) Result.success() else Result.retry()
}

@HiltWorker
class WatchdogWorker @AssistedInject constructor(
    @Assisted context: Context,
    @Assisted params: WorkerParameters,
    private val watchdog: Watchdog,
) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        watchdog.check(source = "worker")
        return Result.success()
    }
}

@HiltWorker
class UpdateCheckWorker @AssistedInject constructor(
    @Assisted context: Context,
    @Assisted params: WorkerParameters,
    private val updater: AppUpdater,
) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        updater.check(notify = true)
        return Result.success()
    }
}

@Singleton
class UploadScheduler @Inject constructor(@ApplicationContext private val context: Context) {
    private val wm get() = WorkManager.getInstance(context)
    private val connected = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Queue a sync that runs as soon as there is a network; retries with exponential backoff. */
    fun requestSync(expedited: Boolean = false) {
        val request = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(connected)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .apply { if (expedited) setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST) }
            .build()
        wm.enqueueUniqueWork(WORK_SYNC, ExistingWorkPolicy.KEEP, request)
    }

    fun schedulePeriodic() {
        wm.enqueueUniquePeriodicWork(
            WORK_WATCHDOG,
            ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<WatchdogWorker>(15, TimeUnit.MINUTES).build(),
        )
        wm.enqueueUniquePeriodicWork(
            WORK_UPDATE,
            ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<UpdateCheckWorker>(24, TimeUnit.HOURS).setConstraints(connected).build(),
        )
        wm.enqueueUniquePeriodicWork(
            WORK_SYNC_PERIODIC,
            ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<SyncWorker>(1, TimeUnit.HOURS).setConstraints(connected).build(),
        )
    }

    /** Inexact 5-minute alarm that survives Doze; reschedules itself from the receiver while a session is active. */
    fun scheduleWatchdogAlarm() {
        val am = context.getSystemService(AlarmManager::class.java) ?: return
        am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 5 * 60_000L, watchdogIntent())
    }

    fun cancelWatchdogAlarm() {
        context.getSystemService(AlarmManager::class.java)?.cancel(watchdogIntent())
    }

    private fun watchdogIntent(): PendingIntent = PendingIntent.getBroadcast(
        context, 20, Intent(context, WatchdogReceiver::class.java),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    private companion object {
        const val WORK_SYNC = "ft_sync"
        const val WORK_SYNC_PERIODIC = "ft_sync_periodic"
        const val WORK_WATCHDOG = "ft_watchdog"
        const val WORK_UPDATE = "ft_update_check"
    }
}
