package com.fieldtrack.app.core.database

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

object SyncState {
    const val PENDING = 0
    const val SENDING = 1
    const val SYNCED = 2
    const val REJECTED = 3
}

@Entity(
    tableName = "location_points",
    indices = [Index("syncState"), Index(value = ["clientSessionId", "recordedAt"])],
)
data class LocationPointEntity(
    @PrimaryKey val clientPointId: String,
    val clientSessionId: String,
    val lat: Double,
    val lng: Double,
    val accuracyM: Double?,
    val altitudeM: Double?,
    val speedMps: Double?,
    val bearingDeg: Double?,
    val provider: String,
    val recordedAt: Long,
    val elapsedRealtimeNanos: Long,
    val deviceTimeAt: Long,
    val isMock: Boolean,
    val lowAccuracy: Boolean,
    val batteryPct: Int?,
    val isCharging: Boolean?,
    val networkType: String,
    val syncState: Int = SyncState.PENDING,
    val rejectCode: String? = null,
)

@Entity(tableName = "device_events", indices = [Index("syncState")])
data class DeviceEventEntity(
    @PrimaryKey val clientEventId: String,
    val clientSessionId: String?,
    val type: String,
    val payloadJson: String?,
    val occurredAt: Long,
    val elapsedRealtimeNanos: Long,
    val syncState: Int = SyncState.PENDING,
)

object SessionState {
    const val OPEN = "OPEN"
    const val CLOSED = "CLOSED"
    const val FAILED = "FAILED"
}

@Entity(tableName = "sessions")
data class SessionEntity(
    @PrimaryKey val clientSessionId: String,
    val serverSessionId: String?,
    val startedAt: Long,
    val endedAt: Long?,
    val state: String,
)

object ActionType {
    const val PUNCH_IN = "PUNCH_IN"
    const val PUNCH_OUT = "PUNCH_OUT"
    const val VISIT_CHECK_IN = "VISIT_CHECK_IN"
    const val VISIT_CHECK_OUT = "VISIT_CHECK_OUT"
}

object ActionState {
    const val PENDING = "PENDING"
    const val FAILED = "FAILED"
}

/** A create call (multipart) that has not reached the server yet. Sent strictly in insertion order. */
@Entity(tableName = "pending_actions", indices = [Index("state")])
data class PendingActionEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val type: String,
    val clientSessionId: String,
    val refId: String?,
    val idempotencyKey: String,
    @ColumnInfo(name = "fieldsJson") val fieldsJson: String,
    val filePath: String?,
    val createdAt: Long,
    val attempts: Int = 0,
    val lastError: String? = null,
    val state: String = ActionState.PENDING,
)

object VisitState {
    const val OPEN = "OPEN"
    const val CLOSED = "CLOSED"
    const val FAILED = "FAILED"
}

@Entity(tableName = "visits", indices = [Index("clientSessionId")])
data class VisitEntity(
    @PrimaryKey val clientVisitId: String,
    val clientSessionId: String,
    val serverVisitId: String?,
    val clientName: String,
    val checkInAt: Long,
    val checkOutAt: Long?,
    val outcome: String?,
    val state: String,
)

data class KmPoint(val lat: Double, val lng: Double, val accuracyM: Double?, val recordedAt: Long, val isMock: Boolean)
