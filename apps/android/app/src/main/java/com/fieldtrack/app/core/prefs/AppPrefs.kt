package com.fieldtrack.app.core.prefs

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.fieldtrack.app.core.network.AppVersionDto
import com.fieldtrack.app.core.network.MobileConfig
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "fieldtrack")

@Serializable
data class EmployeeProfile(
    val id: String,
    val employeeCode: String,
    val name: String,
    val shiftStart: String? = null,
    val shiftEnd: String? = null,
)

/**
 * The single source of truth for "should be tracking". Exists from Punch In until Punch Out.
 * [serverSessionId] is null until the punch-in reaches the server.
 */
@Serializable
data class ActiveSession(
    val clientSessionId: String,
    val startedAt: Long,
    val startedElapsedMs: Long,
    val serverSessionId: String? = null,
    val config: MobileConfig = MobileConfig(),
)

enum class ThemeMode { SYSTEM, LIGHT, DARK }

@Singleton
class AppPrefs @Inject constructor(@ApplicationContext private val context: Context) {

    private val store = context.dataStore
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private object K {
        val installId = stringPreferencesKey("install_id")
        val employee = stringPreferencesKey("employee")
        val config = stringPreferencesKey("config")
        val consentVersion = stringPreferencesKey("consent_version")
        val setupDone = booleanPreferencesKey("setup_done")
        val theme = stringPreferencesKey("theme")
        val activeSession = stringPreferencesKey("active_session")
        val refreshToken = stringPreferencesKey("refresh_token_enc")
        val lastTickAt = longPreferencesKey("last_tick_at")
        val baseUrlOverride = stringPreferencesKey("base_url_override")
        val lastUpdateCheck = longPreferencesKey("last_update_check")
        val availableUpdate = stringPreferencesKey("available_update")
        val authExpired = booleanPreferencesKey("auth_expired")
        val fcmToken = stringPreferencesKey("fcm_token")
        val fcmTokenSent = booleanPreferencesKey("fcm_token_sent")
        val serverKmToday = stringPreferencesKey("server_km_today")
        val oemConfirmed = booleanPreferencesKey("oem_confirmed")
    }

    val employee: Flow<EmployeeProfile?> = store.data.map { p -> p[K.employee]?.let { decode<EmployeeProfile>(it) } }.distinctUntilChanged()
    val config: Flow<MobileConfig> = store.data.map { p -> p[K.config]?.let { decode<MobileConfig>(it) } ?: MobileConfig() }.distinctUntilChanged()
    val activeSession: Flow<ActiveSession?> = store.data.map { p -> p[K.activeSession]?.let { decode<ActiveSession>(it) } }.distinctUntilChanged()
    val consentVersion: Flow<String?> = store.data.map { it[K.consentVersion] }.distinctUntilChanged()
    val setupDone: Flow<Boolean> = store.data.map { it[K.setupDone] ?: false }.distinctUntilChanged()
    val theme: Flow<ThemeMode> = store.data.map { p -> p[K.theme]?.let { runCatching { ThemeMode.valueOf(it) }.getOrNull() } ?: ThemeMode.SYSTEM }.distinctUntilChanged()
    val availableUpdate: Flow<AppVersionDto?> = store.data.map { p -> p[K.availableUpdate]?.let { decode<AppVersionDto>(it) } }.distinctUntilChanged()
    val authExpired: Flow<Boolean> = store.data.map { it[K.authExpired] ?: false }.distinctUntilChanged()
    val oemConfirmed: Flow<Boolean> = store.data.map { it[K.oemConfirmed] ?: false }.distinctUntilChanged()
    val baseUrlOverride: Flow<String?> = store.data.map { it[K.baseUrlOverride] }.distinctUntilChanged()
    val serverKmToday: Flow<Pair<String, Double>?> = store.data.map { p ->
        p[K.serverKmToday]?.split('|')?.takeIf { it.size == 2 }?.let { it[0] to (it[1].toDoubleOrNull() ?: 0.0) }
    }.distinctUntilChanged()

    suspend fun installId(): String {
        store.data.first()[K.installId]?.let { return it }
        val id = UUID.randomUUID().toString()
        store.edit { if (it[K.installId] == null) it[K.installId] = id }
        return store.data.first()[K.installId] ?: id
    }

    suspend fun currentEmployee(): EmployeeProfile? = employee.first()
    suspend fun currentConfig(): MobileConfig = config.first()
    suspend fun currentSession(): ActiveSession? = activeSession.first()

    suspend fun setEmployee(value: EmployeeProfile?) = put(K.employee, value?.let { json.encodeToString(EmployeeProfile.serializer(), it) })
    suspend fun setConfig(value: MobileConfig) = put(K.config, json.encodeToString(MobileConfig.serializer(), value))
    suspend fun setConsentVersion(value: String?) = put(K.consentVersion, value)
    suspend fun setSetupDone(value: Boolean) = store.edit { it[K.setupDone] = value }.let { }
    suspend fun setOemConfirmed(value: Boolean) = store.edit { it[K.oemConfirmed] = value }.let { }
    suspend fun setTheme(value: ThemeMode) = put(K.theme, value.name)
    suspend fun setActiveSession(value: ActiveSession?) = put(K.activeSession, value?.let { json.encodeToString(ActiveSession.serializer(), it) })
    suspend fun setAvailableUpdate(value: AppVersionDto?) = put(K.availableUpdate, value?.let { json.encodeToString(AppVersionDto.serializer(), it) })
    suspend fun setAuthExpired(value: Boolean) = store.edit { it[K.authExpired] = value }.let { }
    suspend fun setBaseUrlOverride(value: String?) = put(K.baseUrlOverride, value?.takeIf { it.isNotBlank() })
    suspend fun setServerKmToday(date: String, metres: Double) = put(K.serverKmToday, "$date|$metres")

    suspend fun updateActiveSession(transform: (ActiveSession) -> ActiveSession) {
        store.edit { p ->
            val current = p[K.activeSession]?.let { decode<ActiveSession>(it) } ?: return@edit
            p[K.activeSession] = json.encodeToString(ActiveSession.serializer(), transform(current))
        }
    }

    suspend fun encryptedRefreshToken(): String? = store.data.first()[K.refreshToken]
    suspend fun setEncryptedRefreshToken(value: String?) = put(K.refreshToken, value)

    suspend fun lastTickAt(): Long = store.data.first()[K.lastTickAt] ?: 0L
    suspend fun setLastTickAt(value: Long) = store.edit { it[K.lastTickAt] = value }.let { }

    suspend fun lastUpdateCheck(): Long = store.data.first()[K.lastUpdateCheck] ?: 0L
    suspend fun setLastUpdateCheck(value: Long) = store.edit { it[K.lastUpdateCheck] = value }.let { }

    suspend fun fcmToken(): String? = store.data.first()[K.fcmToken]
    suspend fun fcmTokenSent(): Boolean = store.data.first()[K.fcmTokenSent] ?: false
    suspend fun setFcmToken(token: String, sent: Boolean) = store.edit {
        it[K.fcmToken] = token
        it[K.fcmTokenSent] = sent
    }.let { }

    /** Clears everything tied to the signed-in employee. Keeps install id, theme and debug overrides. */
    suspend fun clearAccount() {
        store.edit {
            it.remove(K.employee)
            it.remove(K.consentVersion)
            it.remove(K.activeSession)
            it.remove(K.refreshToken)
            it.remove(K.authExpired)
            it.remove(K.fcmTokenSent)
            it.remove(K.serverKmToday)
            it.remove(K.availableUpdate)
        }
    }

    private suspend fun put(key: Preferences.Key<String>, value: String?) {
        store.edit { if (value == null) it.remove(key) else it[key] = value }
    }

    private inline fun <reified T> decode(raw: String): T? = runCatching { json.decodeFromString<T>(raw) }.getOrNull()
}
