package com.fieldtrack.app.core.device

import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import android.provider.Settings
import com.fieldtrack.app.BuildConfig
import com.fieldtrack.app.core.network.DeviceInfoDto
import com.fieldtrack.app.core.prefs.AppPrefs
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class DeviceIdentity @Inject constructor(
    @ApplicationContext private val context: Context,
    private val prefs: AppPrefs,
) {
    /** ANDROID_ID is stable per signing key + user + device, survives reinstall. */
    @get:SuppressLint("HardwareIds")
    val deviceId: String by lazy {
        val raw = Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID).orEmpty()
        if (raw.length >= 4) "and-$raw" else "and-unknown-${Build.MODEL.hashCode()}"
    }

    val appVersion: String get() = BuildConfig.VERSION_NAME

    suspend fun deviceInfo(fcmToken: String?): DeviceInfoDto = DeviceInfoDto(
        deviceId = deviceId,
        installId = prefs.installId(),
        manufacturer = Build.MANUFACTURER.take(60),
        model = Build.MODEL.take(80),
        osVersion = "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})".take(30),
        appVersion = appVersion.take(30),
        fcmToken = fcmToken,
    )
}
