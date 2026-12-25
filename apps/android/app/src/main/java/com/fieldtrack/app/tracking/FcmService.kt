package com.fieldtrack.app.tracking

import android.content.Intent
import androidx.core.content.ContextCompat
import com.fieldtrack.app.core.AppScope
import com.fieldtrack.app.core.network.AuthEvents
import com.fieldtrack.app.core.network.AuthSignal
import com.fieldtrack.app.domain.AuthRepository
import com.fieldtrack.app.domain.ProfileRepository
import com.fieldtrack.app.domain.SessionManager
import com.fieldtrack.app.feature.update.AppUpdater
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import timber.log.Timber
import javax.inject.Inject

/** Server-triggered commands. All are data messages with a "type" key. */
@AndroidEntryPoint
class FcmService : FirebaseMessagingService() {

    @Inject lateinit var profile: ProfileRepository
    @Inject lateinit var sessionManager: SessionManager
    @Inject lateinit var auth: AuthRepository
    @Inject lateinit var updater: AppUpdater
    @Inject lateinit var events: AuthEvents
    @Inject lateinit var watchdog: Watchdog
    @Inject lateinit var notifications: TrackingNotifications
    @Inject @AppScope lateinit var appScope: CoroutineScope

    override fun onNewToken(token: String) {
        appScope.launch { auth.syncFcmToken(token) }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val type = message.data["type"] ?: return
        Timber.i("Push %s", type)
        appScope.launch {
            when (type) {
                "CONFIG_UPDATED" -> profile.refresh()
                "FORCE_PUNCH_OUT" -> sessionManager.onServerClosedSession(message.data["sessionId"], notify = true)
                "LOCATE_NOW" -> if (TrackingService.isRunning) {
                    runCatching {
                        ContextCompat.startForegroundService(
                            this@FcmService,
                            Intent(this@FcmService, TrackingService::class.java).setAction(TrackingService.ACTION_LOCATE_NOW),
                        )
                    }
                } else watchdog.check("push")
                "DEVICE_UNBOUND" -> {
                    sessionManager.onServerClosedSession(null, notify = false)
                    auth.forceSignOut()
                    events.emit(AuthSignal.DEVICE_UNBOUND)
                }
                "NOTICE" -> {
                    val title = message.data["title"]?.takeIf { it.isNotBlank() } ?: return@launch
                    val body = message.data["body"].orEmpty()
                    runCatching {
                        androidx.core.app.NotificationManagerCompat.from(this@FcmService)
                            .notify((System.currentTimeMillis() % Int.MAX_VALUE).toInt(), notifications.notice(0, title, body))
                    }
                }
                "UPDATE_AVAILABLE" -> updater.check(notify = true)
            }
        }
    }
}
