package com.fieldtrack.app.feature.update

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.fieldtrack.app.core.network.AppVersionDto
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import javax.inject.Inject
import javax.inject.Singleton

/** Play build: Google Play does the updating, so this only opens the app's store page. */
@Singleton
class UpdateInstaller @Inject constructor(@ApplicationContext private val context: Context) {

    fun permissionIntent(): Intent? = null

    fun download(update: AppVersionDto): Flow<UpdateProgress> = flowOf(
        UpdateProgress.Open(
            Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=${context.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        ),
    )
}
