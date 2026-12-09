package com.fieldtrack.app.core.security

import android.content.Context
import android.util.Base64
import com.fieldtrack.app.core.prefs.AppPrefs
import com.google.crypto.tink.Aead
import com.google.crypto.tink.KeyTemplates
import com.google.crypto.tink.RegistryConfiguration
import com.google.crypto.tink.aead.AeadConfig
import com.google.crypto.tink.integration.android.AndroidKeysetManager
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import timber.log.Timber
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Access token lives only in memory. The refresh token is encrypted with an AEAD key that is itself
 * wrapped by an Android Keystore master key, then stored in DataStore.
 */
@Singleton
class TokenStore @Inject constructor(
    @ApplicationContext private val context: Context,
    private val prefs: AppPrefs,
) {
    @Volatile private var accessToken: String? = null
    @Volatile private var accessExpiresAt: Long = 0L
    @Volatile private var cachedRefresh: String? = null

    val refreshMutex = Mutex()
    private val aeadLock = Mutex()
    private var aead: Aead? = null

    fun currentAccessToken(): String? = accessToken?.takeIf { System.currentTimeMillis() < accessExpiresAt - 30_000 }

    suspend fun save(access: String, refresh: String, expiresInSec: Long) {
        accessToken = access
        accessExpiresAt = System.currentTimeMillis() + expiresInSec * 1000
        cachedRefresh = refresh
        prefs.setEncryptedRefreshToken(encrypt(refresh))
    }

    suspend fun refreshToken(): String? {
        cachedRefresh?.let { return it }
        val enc = prefs.encryptedRefreshToken() ?: return null
        return decrypt(enc).also { cachedRefresh = it }
    }

    suspend fun hasSession(): Boolean = prefs.encryptedRefreshToken() != null

    fun invalidateAccess() {
        accessToken = null
        accessExpiresAt = 0
    }

    suspend fun clear() {
        accessToken = null
        accessExpiresAt = 0
        cachedRefresh = null
        prefs.setEncryptedRefreshToken(null)
    }

    private suspend fun aead(): Aead = aeadLock.withLock {
        aead ?: run {
            AeadConfig.register()
            val handle = AndroidKeysetManager.Builder()
                .withSharedPref(context, KEYSET_NAME, KEYSET_PREFS)
                .withKeyTemplate(KeyTemplates.get("AES256_GCM"))
                .withMasterKeyUri(MASTER_KEY_URI)
                .build()
                .keysetHandle
            handle.getPrimitive(RegistryConfiguration.get(), Aead::class.java).also { aead = it }
        }
    }

    private suspend fun encrypt(plain: String): String {
        val bytes = aead().encrypt(plain.toByteArray(Charsets.UTF_8), ASSOCIATED)
        return Base64.encodeToString(bytes, Base64.NO_WRAP)
    }

    private suspend fun decrypt(encoded: String): String? = try {
        String(aead().decrypt(Base64.decode(encoded, Base64.NO_WRAP), ASSOCIATED), Charsets.UTF_8)
    } catch (e: Exception) {
        Timber.w(e, "Refresh token could not be decrypted")
        null
    }

    private companion object {
        const val KEYSET_NAME = "ft_token_keyset"
        const val KEYSET_PREFS = "ft_token_keyset_prefs"
        const val MASTER_KEY_URI = "android-keystore://ft_token_master_key"
        val ASSOCIATED = "fieldtrack-refresh".toByteArray()
    }
}
