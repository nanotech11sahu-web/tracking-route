package com.fieldtrack.app

import android.app.Application
import android.util.Log
import androidx.hilt.work.HiltWorkerFactory
import androidx.work.Configuration
import com.fieldtrack.app.core.AppScope
import com.fieldtrack.app.core.logging.FileLogTree
import com.fieldtrack.app.tracking.TrackingNotifications
import com.fieldtrack.app.tracking.UploadScheduler
import com.fieldtrack.app.tracking.Watchdog
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import dagger.hilt.android.HiltAndroidApp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import timber.log.Timber
import javax.inject.Inject

@HiltAndroidApp
class FieldTrackApp : Application(), Configuration.Provider {

    @Inject lateinit var workerFactory: HiltWorkerFactory
    @Inject lateinit var notifications: TrackingNotifications
    @Inject lateinit var scheduler: UploadScheduler
    @Inject lateinit var watchdog: Watchdog
    @Inject @AppScope lateinit var appScope: CoroutineScope

    override val workManagerConfiguration: Configuration
        get() = Configuration.Builder()
            .setWorkerFactory(workerFactory)
            .setMinimumLoggingLevel(if (BuildConfig.DEBUG) Log.INFO else Log.ERROR)
            .build()

    override fun onCreate() {
        super.onCreate()
        if (BuildConfig.DEBUG) Timber.plant(Timber.DebugTree())
        Timber.plant(FileLogTree(this))
        initFirebase()
        notifications.ensureChannels()
        scheduler.schedulePeriodic()
        appScope.launch { watchdog.check("app_start") }
    }

    /** Firebase is configured from build properties so no google-services.json is needed; push is off when unset. */
    private fun initFirebase() {
        if (BuildConfig.FCM_APP_ID.isBlank() || FirebaseApp.getApps(this).isNotEmpty()) return
        runCatching {
            FirebaseApp.initializeApp(
                this,
                FirebaseOptions.Builder()
                    .setApplicationId(BuildConfig.FCM_APP_ID)
                    .setApiKey(BuildConfig.FCM_API_KEY)
                    .setProjectId(BuildConfig.FCM_PROJECT_ID)
                    .setGcmSenderId(BuildConfig.FCM_SENDER_ID)
                    .build(),
            )
        }.onFailure { Timber.w(it, "Firebase init failed") }
    }
}
