package com.fieldtrack.app.tracking

import android.os.SystemClock
import com.fieldtrack.app.core.database.DeviceEventEntity
import com.fieldtrack.app.core.database.EventDao
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.core.util.Ids
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import timber.log.Timber
import javax.inject.Inject
import javax.inject.Singleton

object EventType {
    const val GPS_OFF = "GPS_OFF"
    const val GPS_ON = "GPS_ON"
    const val PERMISSION_REVOKED = "PERMISSION_REVOKED"
    const val PERMISSION_RESTORED = "PERMISSION_RESTORED"
    const val MOCK_DETECTED = "MOCK_DETECTED"
    const val AIRPLANE_ON = "AIRPLANE_ON"
    const val AIRPLANE_OFF = "AIRPLANE_OFF"
    const val NETWORK_LOST = "NETWORK_LOST"
    const val NETWORK_RESTORED = "NETWORK_RESTORED"
    const val LOW_BATTERY = "LOW_BATTERY"
    const val TIME_TAMPER = "TIME_TAMPER"
    const val DEV_OPTIONS_ON = "DEV_OPTIONS_ON"
    const val SERVICE_KILLED = "SERVICE_KILLED"
    const val SERVICE_RESTARTED = "SERVICE_RESTARTED"
    const val REBOOT = "REBOOT"
    const val SHUTDOWN = "SHUTDOWN"
    const val APP_UPDATED = "APP_UPDATED"
}

/** Queues a device event for the current session. Events outside a session are not recorded. */
@Singleton
class EventRecorder @Inject constructor(
    private val events: EventDao,
    private val prefs: AppPrefs,
) {
    suspend fun record(type: String, payload: Map<String, Any?> = emptyMap(), requireSession: Boolean = true) {
        val session = prefs.currentSession()
        if (requireSession && session == null) return
        val json = if (payload.isEmpty()) null else JsonObject(payload.filterValues { it != null }.mapValues { (_, v) ->
            when (v) {
                is Number -> JsonPrimitive(v)
                is Boolean -> JsonPrimitive(v)
                else -> JsonPrimitive(v.toString())
            }
        }).toString()
        events.insert(
            DeviceEventEntity(
                clientEventId = Ids.uuid(),
                clientSessionId = session?.clientSessionId,
                type = type,
                payloadJson = json,
                occurredAt = System.currentTimeMillis(),
                elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos(),
            ),
        )
        Timber.i("Event %s %s", type, json.orEmpty())
    }
}
