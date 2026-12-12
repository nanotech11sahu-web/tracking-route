package com.fieldtrack.app.feature.update

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.provider.Settings
import androidx.core.content.FileProvider
import com.fieldtrack.app.BuildConfig
import com.fieldtrack.app.core.network.ApiResult
import com.fieldtrack.app.core.network.AppVersionDto
import com.fieldtrack.app.core.network.FieldTrackApi
import com.fieldtrack.app.core.network.safeCall
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.tracking.TrackingNotifications
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.first
import java.io.File
import java.security.MessageDigest
import javax.inject.Inject
import javax.inject.Singleton

sealed interface UpdateProgress {
    data class Downloading(val percent: Int) : UpdateProgress
    data object Verifying : UpdateProgress
    data class Ready(val apk: File) : UpdateProgress
    data object ChecksumFailed : UpdateProgress
    data object Failed : UpdateProgress
}

@Singleton
class AppUpdater @Inject constructor(
    @ApplicationContext private val context: Context,
    private val api: FieldTrackApi,
    private val prefs: AppPrefs,
    private val notifications: TrackingNotifications,
) {
    /** Returns the newer version if there is one, and remembers it for the Home banner. */
    suspend fun check(notify: Boolean): AppVersionDto? {
        val latest = (safeCall { api.latestAppVersion() } as? ApiResult.Success)?.data
        prefs.setLastUpdateCheck(System.currentTimeMillis())
        val newer = latest?.takeIf { it.versionCode > BuildConfig.VERSION_CODE }
        val previous = prefs.availableUpdate.first()
        prefs.setAvailableUpdate(newer)
        if (notify && newer != null && previous?.versionCode != newer.versionCode) notifications.showUpdate(newer.versionName)
        return newer
    }

    fun isMandatory(update: AppVersionDto?, minSupportedFromConfig: Int): Boolean =
        minSupportedFromConfig > BuildConfig.VERSION_CODE ||
            (update != null && (update.forceUpdate || update.minSupportedCode > BuildConfig.VERSION_CODE))

    fun canInstall(): Boolean = context.packageManager.canRequestPackageInstalls()

    fun installPermissionIntent(): Intent =
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    fun download(update: AppVersionDto): Flow<UpdateProgress> = flow {
        val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: context.filesDir
        val target = File(dir, "fieldtrack-${update.versionCode}.apk")
        if (target.exists() && sha256(target).equals(update.sha256, ignoreCase = true)) {
            emit(UpdateProgress.Ready(target))
            return@flow
        }
        target.delete()
        val dm = context.getSystemService(DownloadManager::class.java)
        val id = dm.enqueue(
            DownloadManager.Request(Uri.parse(update.downloadUrl))
                .setTitle("PMC SMART TRACK ${update.versionName}")
                .setMimeType(APK_MIME)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                .setDestinationUri(Uri.fromFile(target)),
        )
        while (true) {
            val (status, percent) = dm.query(DownloadManager.Query().setFilterById(id)).use { c ->
                if (!c.moveToFirst()) DownloadManager.STATUS_FAILED to 0 else {
                    val st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                    val done = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
                    val total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
                    st to if (total > 0) ((done * 100) / total).toInt() else 0
                }
            }
            when (status) {
                DownloadManager.STATUS_SUCCESSFUL -> break
                DownloadManager.STATUS_FAILED -> {
                    emit(UpdateProgress.Failed)
                    return@flow
                }
                else -> emit(UpdateProgress.Downloading(percent))
            }
            delay(700)
        }
        emit(UpdateProgress.Verifying)
        if (!sha256(target).equals(update.sha256, ignoreCase = true)) {
            target.delete()
            emit(UpdateProgress.ChecksumFailed)
            return@flow
        }
        emit(UpdateProgress.Ready(target))
    }.flowOn(Dispatchers.IO)

    fun installIntent(apk: File): Intent {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", apk)
        return Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, APK_MIME)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }

    private fun sha256(file: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n <= 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private companion object {
        const val APK_MIME = "application/vnd.android.package-archive"
    }
}
