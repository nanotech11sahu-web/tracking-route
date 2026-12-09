package com.fieldtrack.app.core.permissions

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import android.os.PowerManager
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import androidx.core.app.NotificationManagerCompat
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

enum class SetupItem(val mandatory: Boolean) {
    LOCATION(true),
    PRECISE_LOCATION(true),
    BACKGROUND_LOCATION(true),
    NOTIFICATIONS(true),
    CAMERA(true),
    BATTERY_OPTIMIZATION(true),
    OEM_AUTOSTART(false),
    LOCATION_SERVICES(true),
}

data class PermissionSnapshot(
    val location: Boolean,
    val precise: Boolean,
    val background: Boolean,
    val notifications: Boolean,
    val camera: Boolean,
    val batteryOptimizationIgnored: Boolean,
    val locationEnabled: Boolean,
) {
    fun isGranted(item: SetupItem, oemConfirmed: Boolean): Boolean = when (item) {
        SetupItem.LOCATION -> location
        SetupItem.PRECISE_LOCATION -> precise
        SetupItem.BACKGROUND_LOCATION -> background
        SetupItem.NOTIFICATIONS -> notifications
        SetupItem.CAMERA -> camera
        SetupItem.BATTERY_OPTIMIZATION -> batteryOptimizationIgnored
        SetupItem.OEM_AUTOSTART -> oemConfirmed
        SetupItem.LOCATION_SERVICES -> locationEnabled
    }

    val canTrack: Boolean get() = location && precise && background && locationEnabled
    val allMandatory: Boolean get() = SetupItem.entries.filter { it.mandatory }.all { isGranted(it, true) }
}

@Singleton
class PermissionChecker @Inject constructor(@ApplicationContext private val context: Context) {

    fun snapshot(): PermissionSnapshot = PermissionSnapshot(
        location = hasLocation(),
        precise = hasPrecise(),
        background = hasBackground(),
        notifications = hasNotifications(),
        camera = granted(Manifest.permission.CAMERA),
        batteryOptimizationIgnored = isIgnoringBatteryOptimizations(),
        locationEnabled = isLocationEnabled(),
    )

    fun hasLocation(): Boolean = granted(Manifest.permission.ACCESS_FINE_LOCATION) || granted(Manifest.permission.ACCESS_COARSE_LOCATION)
    fun hasPrecise(): Boolean = granted(Manifest.permission.ACCESS_FINE_LOCATION)
    fun hasBackground(): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION) else hasLocation()

    fun hasNotifications(): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) granted(Manifest.permission.POST_NOTIFICATIONS)
        else NotificationManagerCompat.from(context).areNotificationsEnabled()

    fun isIgnoringBatteryOptimizations(): Boolean =
        context.getSystemService(PowerManager::class.java)?.isIgnoringBatteryOptimizations(context.packageName) ?: false

    fun isLocationEnabled(): Boolean {
        val lm = context.getSystemService(LocationManager::class.java) ?: return false
        return LocationManagerCompat.isLocationEnabled(lm)
    }

    private fun granted(permission: String) =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
}
