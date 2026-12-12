package com.fieldtrack.app.feature.update

import android.content.Intent
import com.fieldtrack.app.BuildConfig
import com.fieldtrack.app.core.network.ApiResult
import com.fieldtrack.app.core.network.AppVersionDto
import com.fieldtrack.app.core.network.FieldTrackApi
import com.fieldtrack.app.core.network.safeCall
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.tracking.TrackingNotifications
import kotlinx.coroutines.flow.first
import javax.inject.Inject
import javax.inject.Singleton

sealed interface UpdateProgress {
    data class Downloading(val percent: Int) : UpdateProgress
    data object Verifying : UpdateProgress
    /** The next step is another screen: the package installer, or the Play Store page. */
    data class Open(val intent: Intent) : UpdateProgress
    data object ChecksumFailed : UpdateProgress
    data object Failed : UpdateProgress
}

@Singleton
class AppUpdater @Inject constructor(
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
}
