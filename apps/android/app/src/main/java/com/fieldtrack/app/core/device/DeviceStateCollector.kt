package com.fieldtrack.app.core.device

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build
import com.fieldtrack.app.BuildConfig
import com.fieldtrack.app.core.network.DeviceStateDto
import com.fieldtrack.app.core.permissions.PermissionChecker
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.core.security.IntegrityChecker
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

data class BatteryInfo(val pct: Int?, val charging: Boolean?)

@Singleton
class DeviceStateCollector @Inject constructor(
    @ApplicationContext private val context: Context,
    private val permissions: PermissionChecker,
    private val integrity: IntegrityChecker,
    private val prefs: AppPrefs,
) {
    fun battery(): BatteryInfo {
        val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val pct = if (level >= 0 && scale > 0) (level * 100 / scale).coerceIn(0, 100) else null
        val charging = if (status == -1) null else status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        return BatteryInfo(pct, charging)
    }

    fun networkType(): String {
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return "unknown"
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return "none"
        return when {
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
            else -> "unknown"
        }
    }

    fun isOnline(): Boolean {
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return false
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    suspend fun mockApps(): List<String> = integrity.installedMockApps(prefs.currentConfig().mockPackageList)

    suspend fun collect(): DeviceStateDto {
        val p = permissions.snapshot()
        val b = battery()
        return DeviceStateDto(
            manufacturer = Build.MANUFACTURER.take(60),
            model = Build.MODEL.take(80),
            androidVersion = "${Build.VERSION.RELEASE} (${Build.VERSION.SDK_INT})".take(30),
            appVersion = BuildConfig.VERSION_NAME.take(30),
            appBuild = BuildConfig.VERSION_CODE,
            isRooted = integrity.isRooted,
            isEmulator = integrity.isEmulator,
            devOptionsEnabled = integrity.devOptionsEnabled(),
            adbEnabled = integrity.adbEnabled(),
            autoTimeEnabled = integrity.autoTimeEnabled(),
            mockAppDetected = mockApps(),
            locationEnabled = p.locationEnabled,
            backgroundLocationGranted = p.background,
            preciseLocationGranted = p.precise,
            notificationsGranted = p.notifications,
            batteryOptimizationIgnored = p.batteryOptimizationIgnored,
            batteryPct = b.pct,
            isCharging = b.charging,
            networkType = networkType().take(12),
            signatureMismatch = integrity.signatureMismatch,
        )
    }
}
