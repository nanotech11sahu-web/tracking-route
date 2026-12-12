package com.fieldtrack.app.core.security

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import com.fieldtrack.app.BuildConfig
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.File
import java.security.MessageDigest
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class IntegrityChecker @Inject constructor(@ApplicationContext private val context: Context) {

    val isRooted: Boolean by lazy { detectRoot() }
    val isEmulator: Boolean by lazy { detectEmulator() }

    /** True only when an expected certificate is configured (release) and the running APK is signed by another key. */
    val signatureMismatch: Boolean by lazy {
        val expected = BuildConfig.SIGNING_CERT_SHA256.replace(":", "").lowercase()
        if (BuildConfig.PLAY_BUILD || expected.isBlank()) false else currentSigningCertSha256().none { it == expected }
    }

    fun devOptionsEnabled(): Boolean =
        Settings.Global.getInt(context.contentResolver, Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) == 1

    fun adbEnabled(): Boolean = Settings.Global.getInt(context.contentResolver, Settings.Global.ADB_ENABLED, 0) == 1

    fun autoTimeEnabled(): Boolean = Settings.Global.getInt(context.contentResolver, Settings.Global.AUTO_TIME, 1) == 1

    /** Installed packages from [candidates] (config list + built-in list). Visibility comes from the manifest <queries>. */
    fun installedMockApps(candidates: Collection<String>): List<String> {
        val pm = context.packageManager
        return (candidates + KNOWN_MOCK_APPS).distinct().filter { pkg ->
            runCatching {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0))
                else @Suppress("DEPRECATION") pm.getPackageInfo(pkg, 0)
                true
            }.getOrDefault(false)
        }
    }

    fun currentSigningCertSha256(): List<String> = runCatching {
        val pm = context.packageManager
        val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val info = pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            val si = info.signingInfo ?: return@runCatching emptyList()
            if (si.hasMultipleSigners()) si.apkContentsSigners else si.signingCertificateHistory
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES).signatures
        }
        signatures.orEmpty().map { sig ->
            MessageDigest.getInstance("SHA-256").digest(sig.toByteArray()).joinToString("") { "%02x".format(it) }
        }
    }.getOrDefault(emptyList())

    private fun detectRoot(): Boolean {
        if (Build.TAGS?.contains("test-keys") == true) return true
        val paths = listOf(
            "/system/bin/su", "/system/xbin/su", "/sbin/su", "/system/su", "/system/bin/.ext/su",
            "/system/usr/we-need-root/su", "/data/local/su", "/data/local/bin/su", "/data/local/xbin/su",
            "/su/bin/su", "/system/app/Superuser.apk", "/sbin/.magisk", "/data/adb/magisk", "/cache/.disable_magisk",
            "/data/adb/modules", "/system/xbin/daemonsu",
        )
        if (paths.any { runCatching { File(it).exists() }.getOrDefault(false) }) return true
        val rootApps = listOf("com.topjohnwu.magisk", "eu.chainfire.supersu", "com.koushikdutta.superuser", "com.noshufou.android.su", "me.weishu.kernelsu")
        return installedPackages(rootApps).isNotEmpty()
    }

    private fun installedPackages(pkgs: List<String>): List<String> = pkgs.filter {
        runCatching { @Suppress("DEPRECATION") context.packageManager.getPackageInfo(it, 0); true }.getOrDefault(false)
    }

    private fun detectEmulator(): Boolean {
        val fp = Build.FINGERPRINT.orEmpty()
        val model = Build.MODEL.orEmpty()
        val product = Build.PRODUCT.orEmpty()
        val hardware = Build.HARDWARE.orEmpty()
        return fp.startsWith("generic") || fp.startsWith("unknown") || fp.contains("emulator") ||
            model.contains("google_sdk") || model.contains("Emulator") || model.contains("Android SDK built for") ||
            Build.MANUFACTURER.contains("Genymotion") || hardware == "goldfish" || hardware == "ranchu" || hardware.contains("vbox") ||
            product.contains("sdk_gphone") || product == "google_sdk" || product.contains("vbox") || product.contains("emulator") ||
            (Build.BRAND.startsWith("generic") && Build.DEVICE.startsWith("generic"))
    }

    companion object {
        /** Must match the <queries> list in AndroidManifest.xml so the packages are visible on Android 11+. */
        val KNOWN_MOCK_APPS = listOf(
            "com.lexa.fakegps",
            "com.incorporateapps.fakegps.fre",
            "com.incorporateapps.fakegps_route",
            "com.blogspot.newapphorizons.fakegps",
            "com.theappninjas.fakegpsjoystick",
            "com.theappninjas.gpsjoystick",
            "com.fakegps.mock",
            "com.gsmartstudio.fakegps",
            "com.hopefactory2021.fakegpslocation",
            "com.evezzon.fakegps",
            "com.just4funtools.fakegpslocationprofessional",
            "com.rosteam.gpsemulator",
            "com.lkr.fakelocation",
            "com.ltp.pro.fakelocation",
            "com.usefullapps.fakegpslocationpro",
            "com.divi.fakeGPS",
            "fake.gps.location",
            "com.marlon.floating.fake.location",
            "com.dreams.studio.apps.fake.gps.location",
            "ru.gavrikov.mocklocations",
        )
    }
}
