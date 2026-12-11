package com.fieldtrack.app.core.network

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

@Serializable
data class Envelope<T>(
    val success: Boolean,
    val data: T? = null,
    val error: ErrorBody? = null,
)

@Serializable
data class ErrorBody(
    val code: String = "INTERNAL",
    val message: String = "",
    val details: List<FieldErrorDto>? = null,
)

@Serializable
data class FieldErrorDto(val field: String = "", val code: String = "", val message: String = "")

@Serializable
data class DeviceInfoDto(
    val deviceId: String,
    val installId: String,
    val manufacturer: String,
    val model: String,
    val osVersion: String,
    val appVersion: String,
    val fcmToken: String? = null,
)

@Serializable
data class DeviceStateDto(
    val manufacturer: String? = null,
    val model: String? = null,
    val androidVersion: String? = null,
    val appVersion: String? = null,
    val appBuild: Int? = null,
    val isRooted: Boolean? = null,
    val isEmulator: Boolean? = null,
    val devOptionsEnabled: Boolean? = null,
    val adbEnabled: Boolean? = null,
    val autoTimeEnabled: Boolean? = null,
    val mockAppDetected: List<String>? = null,
    val locationEnabled: Boolean? = null,
    val backgroundLocationGranted: Boolean? = null,
    val preciseLocationGranted: Boolean? = null,
    val notificationsGranted: Boolean? = null,
    val batteryOptimizationIgnored: Boolean? = null,
    val batteryPct: Int? = null,
    val isCharging: Boolean? = null,
    val networkType: String? = null,
    val signatureMismatch: Boolean? = null,
)

@Serializable
data class LoginRequest(
    val employeeCode: String,
    val password: String,
    val device: DeviceInfoDto,
    val deviceState: DeviceStateDto,
)

@Serializable
data class EmployeeDto(
    val id: String,
    val employeeCode: String,
    val name: String,
    val team: String? = null,
    val shiftStart: String? = null,
    val shiftEnd: String? = null,
)

@Serializable
data class LoginResponse(
    val accessToken: String,
    val refreshToken: String,
    val expiresIn: Long = 900,
    val employee: EmployeeDto,
    val config: MobileConfig? = null,
)

@Serializable
data class RefreshRequest(val refreshToken: String, val deviceId: String)

@Serializable
data class TokenResponse(val accessToken: String, val refreshToken: String, val expiresIn: Long = 900)

@Serializable
data class LogoutRequest(val refreshToken: String)

@Serializable
data class MeDto(
    val id: String,
    val employeeCode: String,
    val name: String,
    val phone: String? = null,
    val email: String? = null,
    val team: String? = null,
    val managerName: String? = null,
    val shiftStart: String? = null,
    val shiftEnd: String? = null,
    val workDays: String? = null,
    val consentVersion: String = "1",
    val consentAccepted: Boolean = false,
    val consentAcceptedAt: String? = null,
    val openSessionId: String? = null,
)

@Serializable
data class MobileConfig(
    val trackingIntervalSec: Int = 60,
    val stationaryIntervalSec: Int = 180,
    val minDisplacementM: Int = 20,
    val uploadIntervalSec: Int = 120,
    val maxBatchSize: Int = 200,
    val maxAccuracyM: Int = 50,
    val shiftStart: String = "09:30",
    val shiftEnd: String = "18:30",
    val autoPunchOutAt: String = "21:00",
    val selfieRequiredOnPunchOut: Boolean = false,
    val visitRadiusM: Int = 100,
    val minSupportedVersionCode: Int = 1,
    val mockPackageList: List<String> = emptyList(),
    val consentVersion: String = "1",
)

@Serializable
data class ConsentRequest(val consentVersion: String, val acceptedAt: Long)

@Serializable
data class FcmTokenRequest(val fcmToken: String)

@Serializable
data class SessionDto(
    val id: String,
    val sessionId: String? = null,
    val clientSessionId: String? = null,
    val status: String,
    val punchInAt: String? = null,
    val punchOutAt: String? = null,
    val punchOutReason: String? = null,
    val totalDistanceM: Double = 0.0,
    val movingTimeS: Long? = null,
    val stoppedTimeS: Long? = null,
    val pointCount: Int? = null,
    val offlinePunchIn: Boolean = false,
    val flags: List<String> = emptyList(),
)

@Serializable
data class PunchResponse(val session: SessionDto, val replayed: Boolean = false, val config: MobileConfig? = null)

@Serializable
data class TodayDto(
    val date: String,
    val openSession: SessionDto? = null,
    val sessions: List<SessionDto> = emptyList(),
    val totalDistanceM: Double = 0.0,
    val visits: Int = 0,
)

@Serializable
data class PointDto(
    val clientPointId: String,
    val sessionId: String,
    val lat: Double,
    val lng: Double,
    val accuracyM: Double? = null,
    val altitudeM: Double? = null,
    val speedMps: Double? = null,
    val bearingDeg: Double? = null,
    val provider: String,
    val recordedAt: Long,
    val elapsedRealtimeNanos: Long,
    val deviceTimeAt: Long,
    val isMock: Boolean,
    val lowAccuracy: Boolean,
    val batteryPct: Int? = null,
    val isCharging: Boolean? = null,
    val networkType: String,
)

@Serializable
data class LocationBatchRequest(val sessionId: String, val points: List<PointDto>)

@Serializable
data class EventDto(
    val clientEventId: String,
    val sessionId: String? = null,
    val type: String,
    val payload: JsonObject? = null,
    val occurredAt: Long,
    val elapsedRealtimeNanos: Long,
)

@Serializable
data class EventBatchRequest(val events: List<EventDto>)

@Serializable
data class RejectedDto(val id: String, val code: String)

@Serializable
data class BatchResult(
    val accepted: List<String> = emptyList(),
    val duplicates: List<String> = emptyList(),
    val rejected: List<RejectedDto> = emptyList(),
)

@Serializable
data class HeartbeatRequest(val sessionId: String?, val deviceState: DeviceStateDto, val pendingPoints: Int)

@Serializable
data class ClientDto(
    val id: String,
    val name: String,
    val phone: String? = null,
    val type: String? = null,
    val address: String? = null,
    val lat: Double,
    val lng: Double,
    val radiusM: Int? = null,
    val verified: Boolean = false,
    val distanceM: Int = 0,
)

@Serializable
data class VisitDto(
    val id: String,
    val sessionId: String? = null,
    val clientId: String? = null,
    val clientName: String? = null,
    val clientVisitId: String? = null,
    val checkInAt: String? = null,
    val checkOutAt: String? = null,
    val durationS: Long? = null,
    val outcome: String? = null,
    val note: String? = null,
    val flags: List<String> = emptyList(),
    val businessId: String? = null,
    val businessName: String? = null,
    val purpose: String? = null,
    val result: String? = null,
    val followUpDate: String? = null,
    val remarks: String? = null,
    val open: Boolean = false,
)

@Serializable
data class CurrentVisitResponse(val visit: VisitDto? = null)

/** A shop or company from the office list or added from the app. */
@Serializable
data class BusinessDto(
    val id: String,
    val name: String,
    val contactName: String? = null,
    val mobile: String? = null,
    val address: String? = null,
    val city: String? = null,
    val category: String? = null,
    val lastVisitAt: String? = null,
)

@Serializable
data class BusinessSearchResult(val recent: Boolean = false, val items: List<BusinessDto> = emptyList())

@Serializable
data class NewBusinessRequest(
    val name: String,
    val contactName: String? = null,
    val sameAsName: Boolean = false,
    val mobile: String,
    val address: String? = null,
    val lat: Double,
    val lng: Double,
)

@Serializable
data class VisitResponse(val visit: VisitDto, val replayed: Boolean = false)

@Serializable
data class AppVersionDto(
    val versionCode: Int,
    val versionName: String,
    val downloadUrl: String,
    val sha256: String,
    val sizeBytes: Long? = null,
    val minSupportedCode: Int = 1,
    val forceUpdate: Boolean = false,
    val releaseNotes: String? = null,
)

