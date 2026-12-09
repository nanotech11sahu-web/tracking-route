package com.fieldtrack.app.core.database

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

@Dao
interface PointDao {
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insert(point: LocationPointEntity)

    @Query("SELECT DISTINCT clientSessionId FROM location_points WHERE syncState = 0")
    suspend fun sessionsWithPending(): List<String>

    @Query("SELECT * FROM location_points WHERE syncState = 0 AND clientSessionId = :sessionId ORDER BY recordedAt LIMIT :limit")
    suspend fun pendingForSession(sessionId: String, limit: Int): List<LocationPointEntity>

    @Query("SELECT COUNT(*) FROM location_points WHERE syncState IN (0, 1)")
    fun pendingCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM location_points WHERE syncState IN (0, 1)")
    suspend fun pendingCountNow(): Int

    @Query("SELECT COUNT(*) FROM location_points WHERE syncState IN (0, 1) AND clientSessionId = :sessionId")
    suspend fun pendingCountForSession(sessionId: String): Int

    @Query("UPDATE location_points SET syncState = :state WHERE clientPointId IN (:ids)")
    suspend fun setState(ids: List<String>, state: Int)

    @Query("UPDATE location_points SET syncState = 3, rejectCode = :code WHERE clientPointId = :id")
    suspend fun reject(id: String, code: String)

    @Query("UPDATE location_points SET syncState = 0 WHERE syncState = 1")
    suspend fun resetSending()

    @Query("UPDATE location_points SET syncState = 3, rejectCode = :code WHERE clientSessionId = :sessionId AND syncState IN (0, 1)")
    suspend fun rejectSession(sessionId: String, code: String)

    @Query("SELECT lat, lng, accuracyM, recordedAt, isMock FROM location_points WHERE clientSessionId = :sessionId ORDER BY recordedAt")
    suspend fun kmPoints(sessionId: String): List<KmPoint>

    @Query("SELECT COUNT(*) FROM location_points WHERE clientSessionId = :sessionId")
    fun countForSession(sessionId: String): Flow<Int>

    @Query("SELECT * FROM location_points WHERE clientSessionId = :sessionId ORDER BY recordedAt DESC LIMIT 1")
    suspend fun lastForSession(sessionId: String): LocationPointEntity?

    @Query("DELETE FROM location_points WHERE syncState IN (2, 3) AND deviceTimeAt < :before")
    suspend fun pruneSyncedBefore(before: Long)

    @Query("SELECT COUNT(*) FROM location_points")
    suspend fun totalCount(): Int

    @Query("DELETE FROM location_points WHERE clientPointId IN (SELECT clientPointId FROM location_points WHERE syncState IN (2, 3) ORDER BY deviceTimeAt LIMIT :count)")
    suspend fun deleteOldestSynced(count: Int)

    @Query("DELETE FROM location_points WHERE clientPointId IN (SELECT clientPointId FROM location_points ORDER BY deviceTimeAt LIMIT :count)")
    suspend fun deleteOldest(count: Int)
}

@Dao
interface EventDao {
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insert(event: DeviceEventEntity)

    @Query("SELECT * FROM device_events WHERE syncState = 0 ORDER BY occurredAt LIMIT :limit")
    suspend fun pending(limit: Int): List<DeviceEventEntity>

    @Query("UPDATE device_events SET syncState = :state WHERE clientEventId IN (:ids)")
    suspend fun setState(ids: List<String>, state: Int)

    @Query("UPDATE device_events SET syncState = 0 WHERE syncState = 1")
    suspend fun resetSending()

    @Query("SELECT COUNT(*) FROM device_events WHERE syncState IN (0, 1)")
    suspend fun pendingCountNow(): Int

    @Query("DELETE FROM device_events WHERE syncState IN (2, 3) AND occurredAt < :before")
    suspend fun pruneSyncedBefore(before: Long)
}

@Dao
interface SessionDao {
    @Upsert
    suspend fun upsert(session: SessionEntity)

    @Query("SELECT * FROM sessions WHERE clientSessionId = :id")
    suspend fun get(id: String): SessionEntity?

    @Query("UPDATE sessions SET serverSessionId = :serverId WHERE clientSessionId = :id")
    suspend fun setServerId(id: String, serverId: String)

    @Query("UPDATE sessions SET state = :state, endedAt = COALESCE(endedAt, :endedAt) WHERE clientSessionId = :id")
    suspend fun setState(id: String, state: String, endedAt: Long?)

    @Query("DELETE FROM sessions WHERE endedAt IS NOT NULL AND endedAt < :before AND clientSessionId NOT IN (SELECT clientSessionId FROM location_points WHERE syncState IN (0, 1)) AND clientSessionId NOT IN (SELECT clientSessionId FROM pending_actions)")
    suspend fun pruneEndedBefore(before: Long)
}

@Dao
interface ActionDao {
    @Insert
    suspend fun insert(action: PendingActionEntity): Long

    @Query("SELECT * FROM pending_actions WHERE state = 'PENDING' ORDER BY id")
    suspend fun pending(): List<PendingActionEntity>

    @Query("SELECT COUNT(*) FROM pending_actions WHERE state = 'PENDING'")
    fun pendingCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM pending_actions WHERE state = 'PENDING' AND type = :type AND clientSessionId = :sessionId")
    suspend fun pendingOfType(type: String, sessionId: String): Int

    @Query("DELETE FROM pending_actions WHERE id = :id")
    suspend fun delete(id: Long)

    @Query("UPDATE pending_actions SET attempts = attempts + 1, lastError = :error WHERE id = :id")
    suspend fun recordAttempt(id: Long, error: String?)

    @Query("UPDATE pending_actions SET state = 'FAILED', lastError = :error WHERE id = :id")
    suspend fun markFailed(id: Long, error: String)

    @Query("UPDATE pending_actions SET fieldsJson = :fieldsJson WHERE id = :id")
    suspend fun updateFields(id: Long, fieldsJson: String)

    @Query("SELECT * FROM pending_actions WHERE state = 'FAILED' ORDER BY id DESC LIMIT 20")
    suspend fun failed(): List<PendingActionEntity>

    @Query("DELETE FROM pending_actions WHERE state = 'FAILED' AND createdAt < :before")
    suspend fun pruneFailedBefore(before: Long)
}

@Dao
interface VisitDao {
    @Upsert
    suspend fun upsert(visit: VisitEntity)

    @Query("SELECT * FROM visits WHERE clientVisitId = :id")
    suspend fun get(id: String): VisitEntity?

    @Query("SELECT * FROM visits WHERE state = 'OPEN' ORDER BY checkInAt DESC LIMIT 1")
    fun openVisit(): Flow<VisitEntity?>

    @Query("SELECT * FROM visits WHERE state = 'OPEN' ORDER BY checkInAt DESC LIMIT 1")
    suspend fun openVisitNow(): VisitEntity?

    @Query("UPDATE visits SET serverVisitId = :serverId WHERE clientVisitId = :id")
    suspend fun setServerId(id: String, serverId: String)

    @Query("UPDATE visits SET state = :state WHERE clientVisitId = :id")
    suspend fun setState(id: String, state: String)

    @Query("UPDATE visits SET state = 'CLOSED' WHERE clientSessionId = :sessionId AND state = 'OPEN'")
    suspend fun closeAllForSession(sessionId: String)

    @Query("SELECT COUNT(*) FROM visits WHERE checkInAt >= :since AND state != 'FAILED'")
    fun countSince(since: Long): Flow<Int>

    @Query("SELECT * FROM visits WHERE checkInAt >= :since ORDER BY checkInAt")
    fun visitsSince(since: Long): Flow<List<VisitEntity>>

    @Query("DELETE FROM visits WHERE checkInAt < :before AND state != 'OPEN'")
    suspend fun pruneBefore(before: Long)
}
