package com.fieldtrack.app.feature.update

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.fieldtrack.app.R
import com.fieldtrack.app.core.network.AppVersionDto
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.ui.components.PrimaryButton
import com.fieldtrack.app.ui.components.SecondaryButton
import com.fieldtrack.app.ui.components.StatusBanner
import com.fieldtrack.app.ui.theme.LocalStatusColors
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class UpdateViewModel @Inject constructor(
    private val updater: AppUpdater,
    private val installer: UpdateInstaller,
    private val prefs: AppPrefs,
) : ViewModel() {
    val update = MutableStateFlow<AppVersionDto?>(null)
    val mandatory = MutableStateFlow(false)
    val progress = MutableStateFlow<UpdateProgress?>(null)
    val message = MutableStateFlow<Int?>(null)

    init {
        viewModelScope.launch {
            update.value = prefs.availableUpdate.first() ?: updater.check(notify = false)
            mandatory.value = updater.isMandatory(update.value, prefs.currentConfig().minSupportedVersionCode)
            if (update.value == null) message.value = R.string.update_no_info
        }
    }

    fun start(launchIntent: (android.content.Intent) -> Unit) {
        val u = update.value ?: return run {
            viewModelScope.launch {
                update.value = updater.check(notify = false)
                if (update.value == null) message.value = R.string.update_no_info
            }
        }
        val permission = installer.permissionIntent()
        if (permission != null) {
            message.value = R.string.update_allow_install
            launchIntent(permission)
            return
        }
        message.value = null
        viewModelScope.launch {
            installer.download(u).collect { p ->
                progress.value = p
                when (p) {
                    is UpdateProgress.Open -> launchIntent(p.intent)
                    UpdateProgress.ChecksumFailed -> message.value = R.string.update_checksum_failed
                    UpdateProgress.Failed -> message.value = R.string.update_failed
                    else -> Unit
                }
            }
        }
    }
}

@Composable
fun UpdateScreen(onLater: () -> Unit, vm: UpdateViewModel = hiltViewModel()) {
    val update by vm.update.collectAsStateWithLifecycle()
    val mandatory by vm.mandatory.collectAsStateWithLifecycle()
    val progress by vm.progress.collectAsStateWithLifecycle()
    val message by vm.message.collectAsStateWithLifecycle()
    val context = LocalContext.current
    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Spacer(Modifier.padding(16.dp))
        Text(stringResource(if (mandatory) R.string.update_required_title else R.string.update_available_title), style = MaterialTheme.typography.headlineMedium)
        Text(if (mandatory) stringResource(R.string.update_required_body) else stringResource(R.string.update_available_body, update?.versionName.orEmpty()), style = MaterialTheme.typography.bodyLarge)
        update?.releaseNotes?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        when (val p = progress) {
            is UpdateProgress.Downloading -> {
                Text(stringResource(R.string.update_downloading, p.percent))
                LinearProgressIndicator(progress = { p.percent / 100f }, modifier = Modifier.fillMaxWidth())
            }
            UpdateProgress.Verifying -> Text(stringResource(R.string.update_verifying))
            else -> Unit
        }
        message?.let { StatusBanner(stringResource(it), LocalStatusColors.current.warnContainer, MaterialTheme.colorScheme.onSurface, Icons.Filled.Warning) }
        Spacer(Modifier.weight(1f))
        val downloading = progress is UpdateProgress.Downloading || progress == UpdateProgress.Verifying
        PrimaryButton(stringResource(R.string.update_download), onClick = { vm.start { context.startActivity(it) } }, loading = downloading)
        if (!mandatory) SecondaryButton(stringResource(R.string.update_later), onClick = onLater)
    }
}

@Composable
fun TamperedScreen() {
    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(24.dp), verticalArrangement = Arrangement.Center) {
        StatusBanner(stringResource(R.string.error_tampered), LocalStatusColors.current.badContainer, MaterialTheme.colorScheme.onSurface, Icons.Filled.Warning)
    }
}
