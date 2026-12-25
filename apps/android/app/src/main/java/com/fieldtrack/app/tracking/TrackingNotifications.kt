package com.fieldtrack.app.tracking

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.fieldtrack.app.BuildConfig
import com.fieldtrack.app.R
import com.fieldtrack.app.ui.MainActivity
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class TrackingNotifications @Inject constructor(@ApplicationContext private val context: Context) {

    companion object {
        const val CHANNEL_TRACKING = "on_duty_tracking"
        const val CHANNEL_ALERTS = "tracking_alerts"
        const val CHANNEL_UPDATES = "app_updates"
        const val CHANNEL_MESSAGES = "messages"
        const val ID_TRACKING = 1001
        const val ID_STOPPED = 1002
        const val ID_GPS_OFF = 1003
        const val ID_PERMISSION = 1004
        const val ID_INFO = 1005
        const val ID_UPDATE = 1006
        const val ID_REAUTH = 1007
        const val EXTRA_DESTINATION = "destination"
        const val DEST_HOME = "home"
        const val DEST_VISIT = "visit"
        const val DEST_RESUME = "resume"
        const val DEST_LOGIN = "login"
    }

    fun ensureChannels() {
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_TRACKING, context.getString(R.string.notif_channel_tracking), NotificationManager.IMPORTANCE_LOW).apply {
                setShowBadge(false)
            },
        )
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_ALERTS, context.getString(R.string.notif_channel_alerts), NotificationManager.IMPORTANCE_HIGH),
        )
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_MESSAGES, context.getString(R.string.notif_channel_messages), NotificationManager.IMPORTANCE_HIGH),
        )
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_UPDATES, context.getString(R.string.notif_channel_updates), NotificationManager.IMPORTANCE_DEFAULT),
        )
    }

    private fun openApp(destination: String, requestCode: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra(EXTRA_DESTINATION, destination)
        return PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    /** A message sent from the dashboard (reminder, announcement). */
    fun notice(id: Int, title: String, body: String): Notification {
        ensureChannels()
        return NotificationCompat.Builder(context, CHANNEL_MESSAGES)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(openApp(DEST_HOME, 2))
            .build()
    }

    fun tracking(durationText: String, pending: Int): Notification {
        ensureChannels()
        val sync = if (pending == 0) context.getString(R.string.notif_synced) else context.getString(R.string.notif_pending, pending)
        return NotificationCompat.Builder(context, CHANNEL_TRACKING)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.notif_tracking_title, BuildConfig.COMPANY_NAME))
            .setContentText(context.getString(R.string.notif_tracking_text, durationText, sync))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(openApp(DEST_HOME, 1))
            .addAction(0, context.getString(R.string.notif_open_app), openApp(DEST_HOME, 2))
            .addAction(0, context.getString(R.string.notif_check_in), openApp(DEST_VISIT, 3))
            .build()
    }

    fun showTrackingStopped() = alert(ID_STOPPED, R.string.notif_stopped_title, R.string.notif_stopped_text, openApp(DEST_RESUME, 4), ongoing = true)

    fun cancelTrackingStopped() = cancel(ID_STOPPED)

    fun showGpsOff() {
        val pi = PendingIntent.getActivity(
            context, 5, Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        alert(ID_GPS_OFF, R.string.notif_gps_off_title, R.string.notif_gps_off_text, pi, ongoing = true)
    }

    fun cancelGpsOff() = cancel(ID_GPS_OFF)

    fun showPermissionRevoked() = alert(ID_PERMISSION, R.string.notif_permission_title, R.string.notif_permission_text, openApp(DEST_RESUME, 6), ongoing = false)

    fun cancelPermissionRevoked() = cancel(ID_PERMISSION)

    fun showForcedOut() = alert(ID_INFO, R.string.notif_force_out_title, R.string.notif_force_out_text, openApp(DEST_HOME, 7), ongoing = false)

    fun showAutoOut() = alert(ID_INFO, R.string.punch_success_out, R.string.notif_auto_out_text, openApp(DEST_HOME, 8), ongoing = false)

    fun showReauth() = alert(ID_REAUTH, R.string.notif_reauth_title, R.string.notif_reauth_text, openApp(DEST_LOGIN, 9), ongoing = false)

    fun cancelReauth() = cancel(ID_REAUTH)

    fun showUpdate(versionName: String) {
        if (!canPost()) return
        val n = NotificationCompat.Builder(context, CHANNEL_UPDATES)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.notif_update_title))
            .setContentText(context.getString(R.string.notif_update_text, versionName))
            .setContentIntent(openApp(DEST_HOME, 10))
            .setAutoCancel(true)
            .build()
        NotificationManagerCompat.from(context).notify(ID_UPDATE, n)
    }

    private fun alert(id: Int, title: Int, text: Int, intent: PendingIntent, ongoing: Boolean) {
        ensureChannels()
        if (!canPost()) return
        val n = NotificationCompat.Builder(context, CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(title))
            .setContentText(context.getString(text))
            .setStyle(NotificationCompat.BigTextStyle().bigText(context.getString(text)))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ERROR)
            .setOngoing(ongoing)
            .setAutoCancel(!ongoing)
            .setContentIntent(intent)
            .build()
        NotificationManagerCompat.from(context).notify(id, n)
    }

    private fun canPost() = NotificationManagerCompat.from(context).areNotificationsEnabled()

    private fun cancel(id: Int) = NotificationManagerCompat.from(context).cancel(id)
}
