package com.fieldtrack.app.core.network

import com.fieldtrack.app.BuildConfig
import com.fieldtrack.app.core.device.DeviceIdentity
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.core.security.TokenStore
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.Json
import okhttp3.Authenticator
import okhttp3.CertificatePinner
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.Route
import okio.BufferedSink
import okio.GzipSink
import okio.buffer
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import timber.log.Timber
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

enum class AuthSignal { LOGGED_OUT, DEVICE_UNBOUND, UPDATE_REQUIRED, AUTH_EXPIRED }

@Singleton
class AuthEvents @Inject constructor() {
    private val _signals = MutableSharedFlow<AuthSignal>(extraBufferCapacity = 8)
    val signals: SharedFlow<AuthSignal> = _signals
    fun emit(signal: AuthSignal) {
        _signals.tryEmit(signal)
    }
}

/** Holds the effective base URL: BuildConfig.BASE_URL, or a debug-only override set on the debug screen. */
@Singleton
class BaseUrlProvider @Inject constructor(prefs: AppPrefs) {
    @Volatile var override: HttpUrl? = null
        private set
    val buildUrl: HttpUrl = BuildConfig.BASE_URL.toHttpUrlOrNull() ?: error("BASE_URL is not a valid URL")

    init {
        if (BuildConfig.DEBUG) {
            prefs.baseUrlOverride
                .onEach { override = it?.let { url -> normalise(url).toHttpUrlOrNull() } }
                .launchIn(CoroutineScope(SupervisorJob() + Dispatchers.IO))
        }
    }

    fun current(): HttpUrl = override ?: buildUrl

    companion object {
        fun normalise(url: String): String = url.trim().let { if (it.endsWith("/")) it else "$it/" }
    }
}

val AppJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    encodeDefaults = true
    isLenient = true
    coerceInputValues = true
}

/** Calls POST /auth/refresh outside the authenticated client. Serialised by [TokenStore.refreshMutex]. */
@Singleton
class TokenRefresher @Inject constructor(
    private val tokens: TokenStore,
    private val identity: DeviceIdentity,
    private val baseUrl: BaseUrlProvider,
    private val prefs: AppPrefs,
    private val events: AuthEvents,
) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .apply { pinner()?.let { certificatePinner(it) } }
        .build()

    enum class Outcome { OK, REJECTED, NETWORK }

    /** Returns a fresh access token, or null. [stale] is the token that just failed, so concurrent callers refresh only once. */
    suspend fun refresh(stale: String?): String? = tokens.refreshMutex.withLock {
        tokens.currentAccessToken()?.takeIf { it != stale }?.let { return it }
        val refresh = tokens.refreshToken() ?: return null
        when (call(refresh)) {
            Outcome.OK -> tokens.currentAccessToken()
            Outcome.REJECTED -> {
                handleRejected()
                null
            }
            Outcome.NETWORK -> null
        }
    }

    private suspend fun call(refresh: String): Outcome {
        val body = AppJson.encodeToString(RefreshRequest.serializer(), RefreshRequest(refresh, identity.deviceId))
            .toRequestBody(JSON_MEDIA)
        val request = Request.Builder()
            .url(baseUrl.current().newBuilder().addPathSegments("auth/refresh").build())
            .header("X-Device-Id", identity.deviceId)
            .header("X-App-Version", identity.appVersion)
            .header("X-Request-Time", System.currentTimeMillis().toString())
            .post(body)
            .build()
        return try {
            client.newCall(request).execute().use { res ->
                val text = res.body.string()
                if (res.isSuccessful) {
                    val env = AppJson.decodeFromString(Envelope.serializer(TokenResponse.serializer()), text)
                    val t = env.data ?: return Outcome.REJECTED
                    tokens.save(t.accessToken, t.refreshToken, t.expiresIn)
                    prefs.setAuthExpired(false)
                    Outcome.OK
                } else if (res.code in 400..499 && res.code != 408 && res.code != 429) {
                    Outcome.REJECTED
                } else {
                    Outcome.NETWORK
                }
            }
        } catch (e: Exception) {
            Timber.w(e, "Token refresh failed")
            Outcome.NETWORK
        }
    }

    /** Off duty: sign out. On duty: keep collecting, flag that the employee must sign in again to sync. */
    private suspend fun handleRejected() {
        tokens.invalidateAccess()
        if (prefs.currentSession() != null) {
            prefs.setAuthExpired(true)
            events.emit(AuthSignal.AUTH_EXPIRED)
        } else {
            tokens.clear()
            events.emit(AuthSignal.LOGGED_OUT)
        }
    }

    companion object {
        val JSON_MEDIA: MediaType = "application/json; charset=utf-8".toMediaType()

        fun pinner(): CertificatePinner? {
            val pins = BuildConfig.CERT_PINS.split(',').map { it.trim() }.filter { it.isNotEmpty() }
            val host = BuildConfig.BASE_URL.toHttpUrlOrNull()?.host
            if (pins.isEmpty() || host == null) return null
            return CertificatePinner.Builder().apply { pins.forEach { add(host, it) } }.build()
        }
    }
}

class HeaderInterceptor(
    private val tokens: TokenStore,
    private val identity: DeviceIdentity,
    private val baseUrl: BaseUrlProvider,
    private val refresher: TokenRefresher,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        val builder = original.newBuilder()
            .removeHeader(HEADER_NO_AUTH)
            .header("X-Device-Id", identity.deviceId)
            .header("X-App-Version", identity.appVersion)
            .header("X-Request-Time", System.currentTimeMillis().toString())
            .header("Accept", "application/json")

        baseUrl.override?.let { o ->
            val built = baseUrl.buildUrl
            val path = original.url.encodedPath.removePrefix(built.encodedPath)
            builder.url(o.newBuilder().encodedPath(o.encodedPath + path).encodedQuery(original.url.encodedQuery).build())
        }

        if (original.header(HEADER_NO_AUTH) == null) {
            val token = tokens.currentAccessToken() ?: runBlocking { refresher.refresh(null) }
            token?.let { builder.header("Authorization", "Bearer $it") }
        }
        return chain.proceed(builder.build())
    }
}

class GzipInterceptor : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val body = request.body
        if (request.header(HEADER_GZIP) == null || body == null) return chain.proceed(request.newBuilder().removeHeader(HEADER_GZIP).build())
        val gzipped = object : RequestBody() {
            override fun contentType() = body.contentType()
            override fun contentLength() = -1L
            override fun writeTo(sink: BufferedSink) {
                GzipSink(sink).buffer().use { body.writeTo(it) }
            }
        }
        return chain.proceed(
            request.newBuilder()
                .removeHeader(HEADER_GZIP)
                .header("Content-Encoding", "gzip")
                .method(request.method, gzipped)
                .build(),
        )
    }
}

class RefreshAuthenticator(private val refresher: TokenRefresher) : Authenticator {
    override fun authenticate(route: Route?, response: Response): Request? {
        val sent = response.request.header("Authorization") ?: return null
        if (response.priorResponse != null) return null
        val fresh = runBlocking { refresher.refresh(sent.removePrefix("Bearer ")) } ?: return null
        return response.request.newBuilder().header("Authorization", "Bearer $fresh").build()
    }
}

/** Device unbound, account off or app too old: announce so the UI can react. */
class SessionGuardInterceptor(private val events: AuthEvents) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val response = chain.proceed(chain.request())
        when (response.code) {
            403 -> {
                val code = peekCode(response)
                if (code == "DEVICE_NOT_BOUND" || code == "ACCOUNT_INACTIVE") events.emit(AuthSignal.DEVICE_UNBOUND)
            }
            426 -> events.emit(AuthSignal.UPDATE_REQUIRED)
        }
        return response
    }

    private fun peekCode(response: Response): String? = runCatching {
        val text = response.peekBody(8 * 1024).string()
        AppJson.decodeFromString(Envelope.serializer(kotlinx.serialization.json.JsonElement.serializer()), text).error?.code
    }.getOrNull()
}

@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {

    @Provides
    @Singleton
    fun okHttp(
        tokens: TokenStore,
        identity: DeviceIdentity,
        baseUrl: BaseUrlProvider,
        refresher: TokenRefresher,
        events: AuthEvents,
    ): OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .callTimeout(60, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .addInterceptor(HeaderInterceptor(tokens, identity, baseUrl, refresher))
        .addInterceptor(SessionGuardInterceptor(events))
        .addInterceptor(GzipInterceptor())
        .authenticator(RefreshAuthenticator(refresher))
        .apply {
            TokenRefresher.pinner()?.let { certificatePinner(it) }
            if (BuildConfig.DEBUG) debugLogging()?.let { addInterceptor(it) }
        }
        .build()

    @Provides
    @Singleton
    fun api(client: OkHttpClient, baseUrl: BaseUrlProvider): FieldTrackApi = Retrofit.Builder()
        .baseUrl(baseUrl.buildUrl)
        .client(client)
        .addConverterFactory(AppJson.asConverterFactory("application/json; charset=utf-8".toMediaType()))
        .build()
        .create(FieldTrackApi::class.java)

    private fun debugLogging(): Interceptor? = runCatching {
        val cls = Class.forName("okhttp3.logging.HttpLoggingInterceptor")
        val loggerCls = Class.forName("okhttp3.logging.HttpLoggingInterceptor\$Logger")
        val logger = java.lang.reflect.Proxy.newProxyInstance(loggerCls.classLoader, arrayOf(loggerCls)) { _, _, args ->
            Timber.tag("HTTP").d(args?.firstOrNull()?.toString())
            null
        }
        val interceptor = cls.getConstructor(loggerCls).newInstance(logger)
        val levelCls = Class.forName("okhttp3.logging.HttpLoggingInterceptor\$Level")
        @Suppress("UNCHECKED_CAST")
        val basic = java.lang.Enum.valueOf(levelCls as Class<out Enum<*>>, "BASIC")
        cls.getMethod("setLevel", levelCls).invoke(interceptor, basic)
        interceptor as Interceptor
    }.getOrNull()
}
