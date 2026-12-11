package com.fieldtrack.app.core.network

import kotlinx.serialization.json.JsonElement
import okhttp3.MultipartBody
import okhttp3.RequestBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.Headers
import retrofit2.http.Multipart
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Part
import retrofit2.http.PartMap
import retrofit2.http.Path
import retrofit2.http.Query

const val HEADER_NO_AUTH = "X-FT-No-Auth"
const val HEADER_GZIP = "X-FT-Gzip"
const val HEADER_IDEMPOTENCY = "X-Idempotency-Key"

interface FieldTrackApi {

    @GET("health/ready")
    @Headers("$HEADER_NO_AUTH: 1")
    suspend fun healthReady(): Response<Envelope<JsonElement>>

    @POST("auth/employee/login")
    @Headers("$HEADER_NO_AUTH: 1")
    suspend fun login(@Body body: LoginRequest): Response<Envelope<LoginResponse>>

    @POST("auth/logout")
    @Headers("$HEADER_NO_AUTH: 1")
    suspend fun logout(@Body body: LogoutRequest): Response<Envelope<JsonElement>>

    @GET("mobile/me")
    suspend fun me(): Response<Envelope<MeDto>>

    @GET("mobile/config")
    suspend fun config(): Response<Envelope<MobileConfig>>

    @POST("mobile/consent")
    suspend fun consent(@Body body: ConsentRequest): Response<Envelope<JsonElement>>

    @PATCH("mobile/fcm-token")
    suspend fun fcmToken(@Body body: FcmTokenRequest): Response<Envelope<JsonElement>>

    @Multipart
    @POST("mobile/attendance/punch-in")
    suspend fun punchIn(
        @Header(HEADER_IDEMPOTENCY) idempotencyKey: String,
        @PartMap fields: Map<String, @JvmSuppressWildcards RequestBody>,
        @Part selfie: MultipartBody.Part?,
    ): Response<Envelope<PunchResponse>>

    @Multipart
    @POST("mobile/attendance/punch-out")
    suspend fun punchOut(
        @Header(HEADER_IDEMPOTENCY) idempotencyKey: String,
        @PartMap fields: Map<String, @JvmSuppressWildcards RequestBody>,
        @Part selfie: MultipartBody.Part?,
    ): Response<Envelope<PunchResponse>>

    @GET("mobile/attendance/today")
    suspend fun today(): Response<Envelope<TodayDto>>

    @GET("mobile/attendance/history")
    suspend fun history(@Query("from") from: String, @Query("to") to: String): Response<Envelope<List<SessionDto>>>

    @POST("mobile/locations/batch")
    @Headers("$HEADER_GZIP: 1")
    suspend fun locations(@Header(HEADER_IDEMPOTENCY) idempotencyKey: String, @Body body: LocationBatchRequest): Response<Envelope<BatchResult>>

    @POST("mobile/events/batch")
    @Headers("$HEADER_GZIP: 1")
    suspend fun events(@Header(HEADER_IDEMPOTENCY) idempotencyKey: String, @Body body: EventBatchRequest): Response<Envelope<BatchResult>>

    @POST("mobile/heartbeat")
    suspend fun heartbeat(@Body body: HeartbeatRequest): Response<Envelope<JsonElement>>

    @GET("mobile/clients")
    suspend fun clients(@Query("lat") lat: Double, @Query("lng") lng: Double, @Query("radiusM") radiusM: Int?): Response<Envelope<List<ClientDto>>>

    @GET("mobile/businesses")
    suspend fun searchBusinesses(@Query("search") search: String?, @Query("limit") limit: Int = 30): Response<Envelope<BusinessSearchResult>>

    @POST("mobile/businesses")
    suspend fun createBusiness(@Body body: NewBusinessRequest): Response<Envelope<BusinessDto>>

    @GET("mobile/visits/current")
    suspend fun currentVisit(): Response<Envelope<CurrentVisitResponse>>

    /** Check in at a business: businessId, purpose, location and a required photo. */
    @Multipart
    @POST("mobile/visits/start")
    suspend fun visitStart(
        @Header(HEADER_IDEMPOTENCY) idempotencyKey: String,
        @PartMap fields: Map<String, @JvmSuppressWildcards RequestBody>,
        @Part photo: MultipartBody.Part?,
    ): Response<Envelope<VisitResponse>>

    /** Check out with the result, remarks and follow-up date. */
    @Multipart
    @POST("mobile/visits/{id}/end")
    suspend fun visitEnd(
        @Path("id") visitId: String,
        @Header(HEADER_IDEMPOTENCY) idempotencyKey: String,
        @PartMap fields: Map<String, @JvmSuppressWildcards RequestBody>,
    ): Response<Envelope<VisitResponse>>

    @Multipart
    @POST("mobile/visits/check-in")
    suspend fun visitCheckIn(
        @Header(HEADER_IDEMPOTENCY) idempotencyKey: String,
        @PartMap fields: Map<String, @JvmSuppressWildcards RequestBody>,
        @Part photo: MultipartBody.Part?,
    ): Response<Envelope<VisitResponse>>

    @Multipart
    @POST("mobile/visits/{id}/check-out")
    suspend fun visitCheckOut(
        @Path("id") visitId: String,
        @Header(HEADER_IDEMPOTENCY) idempotencyKey: String,
        @PartMap fields: Map<String, @JvmSuppressWildcards RequestBody>,
        @Part photo: MultipartBody.Part?,
    ): Response<Envelope<VisitResponse>>

    @GET("mobile/app-version/latest")
    suspend fun latestAppVersion(): Response<Envelope<AppVersionDto?>>
}
