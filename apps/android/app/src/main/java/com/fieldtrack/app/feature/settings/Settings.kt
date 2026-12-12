package com.fieldtrack.app.feature.settings

import android.content.Intent
import androidx.appcompat.app.AppCompatDelegate
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Info
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.core.os.LocaleListCompat
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.fieldtrack.app.BuildConfig
import com.fieldtrack.app.R
import com.fieldtrack.app.core.logging.FileLogTree
import com.fieldtrack.app.core.network.ApiResult
import com.fieldtrack.app.core.network.BaseUrlProvider
import com.fieldtrack.app.core.network.FieldTrackApi
import com.fieldtrack.app.core.network.safeCall
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.core.prefs.ThemeMode
import com.fieldtrack.app.domain.AuthRepository
import com.fieldtrack.app.feature.update.AppUpdater
import com.fieldtrack.app.ui.components.BackTopBar
import com.fieldtrack.app.ui.components.PrimaryButton
import com.fieldtrack.app.ui.components.SecondaryButton
import com.fieldtrack.app.ui.components.SectionCard
import com.fieldtrack.app.ui.components.StatusBanner
import com.fieldtrack.app.ui.theme.LocalStatusColors
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class SettingsViewModel @Inject constructor(
    private val prefs: AppPrefs,
    private val auth: AuthRepository,
    private val updater: AppUpdater,
) : ViewModel() {
    val theme = prefs.theme.stateIn(viewModelScope, SharingStarted.Eagerly, ThemeMode.SYSTEM)
    val employee = prefs.employee.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    val session = prefs.activeSession.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    val message = MutableStateFlow<Int?>(null)
    val updateFound = MutableStateFlow(false)
    val loggedOut = MutableStateFlow(false)
    val busy = MutableStateFlow(false)

    fun setTheme(mode: ThemeMode) = viewModelScope.launch { prefs.setTheme(mode) }

    fun checkUpdate() = viewModelScope.launch {
        busy.value = true
        val u = updater.check(notify = false)
        busy.value = false
        if (u != null) updateFound.value = true else message.value = R.string.settings_up_to_date
    }

    fun logout() {
        if (session.value != null) {
            message.value = R.string.settings_logout_blocked
            return
        }
        viewModelScope.launch {
            busy.value = true
            auth.logout()
            busy.value = false
            loggedOut.value = true
        }
    }

    fun consumeMessage() {
        message.value = null
    }
}

@Composable
fun SettingsScreen(onBack: () -> Unit, onChecklist: () -> Unit, onDebug: () -> Unit, onUpdate: () -> Unit, onLoggedOut: () -> Unit, vm: SettingsViewModel = hiltViewModel()) {
    val theme by vm.theme.collectAsStateWithLifecycle()
    val employee by vm.employee.collectAsStateWithLifecycle()
    val message by vm.message.collectAsStateWithLifecycle()
    val updateFound by vm.updateFound.collectAsStateWithLifecycle()
    val loggedOut by vm.loggedOut.collectAsStateWithLifecycle()
    val busy by vm.busy.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val web = LocalUriHandler.current
    val snackbar = remember { SnackbarHostState() }
    var confirmLogout by remember { mutableStateOf(false) }
    LaunchedEffect(message) { message?.let { snackbar.showSnackbar(context.getString(it)); vm.consumeMessage() } }
    LaunchedEffect(updateFound) { if (updateFound) onUpdate() }
    LaunchedEffect(loggedOut) { if (loggedOut) onLoggedOut() }
    val currentLang = AppCompatDelegate.getApplicationLocales().toLanguageTags()

    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        BackTopBar(stringResource(R.string.settings_title), onBack)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            employee?.let { Text(stringResource(R.string.settings_signed_in_as, it.name, it.employeeCode), style = MaterialTheme.typography.bodyLarge) }
            SectionCard {
                Text(stringResource(R.string.settings_language), style = MaterialTheme.typography.titleMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("" to R.string.settings_language_system, "en" to R.string.settings_language_en, "hi" to R.string.settings_language_hi).forEach { (tag, label) ->
                        FilterChip(selected = currentLang == tag, onClick = {
                            AppCompatDelegate.setApplicationLocales(if (tag.isEmpty()) LocaleListCompat.getEmptyLocaleList() else LocaleListCompat.forLanguageTags(tag))
                        }, label = { Text(stringResource(label)) })
                    }
                }
            }
            SectionCard {
                Text(stringResource(R.string.settings_theme), style = MaterialTheme.typography.titleMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(ThemeMode.SYSTEM to R.string.settings_theme_system, ThemeMode.LIGHT to R.string.settings_theme_light, ThemeMode.DARK to R.string.settings_theme_dark).forEach { (mode, label) ->
                        FilterChip(selected = theme == mode, onClick = { vm.setTheme(mode) }, label = { Text(stringResource(label)) })
                    }
                }
            }
            SecondaryButton(stringResource(R.string.settings_checklist), onClick = onChecklist)
            SecondaryButton(stringResource(R.string.settings_check_update), onClick = { vm.checkUpdate() }, enabled = !busy)
            SecondaryButton(stringResource(R.string.privacy_policy), onClick = { web.openUri(BuildConfig.PRIVACY_URL) })
            SecondaryButton(stringResource(R.string.settings_send_logs), onClick = {
                val file = FileLogTree.export(context)
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
                context.startActivity(
                    Intent.createChooser(
                        Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
                        context.getString(R.string.settings_send_logs),
                    ),
                )
            })
            if (BuildConfig.DEBUG) SecondaryButton(stringResource(R.string.settings_debug), onClick = onDebug)
            Text(stringResource(R.string.settings_version, BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Column(Modifier.padding(20.dp)) {
            PrimaryButton(stringResource(R.string.settings_logout), onClick = { confirmLogout = true }, containerColor = LocalStatusColors.current.bad, loading = busy)
        }
        SnackbarHost(snackbar)
    }
    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            text = { Text(stringResource(R.string.settings_logout_confirm)) },
            confirmButton = { TextButton(onClick = { confirmLogout = false; vm.logout() }) { Text(stringResource(R.string.settings_logout)) } },
            dismissButton = { TextButton(onClick = { confirmLogout = false }) { Text(stringResource(R.string.action_cancel)) } },
        )
    }
}

@HiltViewModel
class DebugViewModel @Inject constructor(
    private val api: FieldTrackApi,
    private val prefs: AppPrefs,
    val baseUrl: BaseUrlProvider,
) : ViewModel() {
    val override = prefs.baseUrlOverride.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    val result = MutableStateFlow<String?>(null)
    val ok = MutableStateFlow(false)

    fun save(url: String) = viewModelScope.launch { prefs.setBaseUrlOverride(url.takeIf { it.isNotBlank() }?.let(BaseUrlProvider::normalise)) }

    fun check() = viewModelScope.launch {
        result.value = null
        when (val r = safeCall { api.healthReady() }) {
            is ApiResult.Success -> { ok.value = true; result.value = r.data.toString() }
            is ApiResult.Failure -> { ok.value = false; result.value = "${r.error.code}: ${r.error.message}" }
        }
    }
}

@Composable
fun DebugScreen(onBack: () -> Unit, vm: DebugViewModel = hiltViewModel()) {
    val override by vm.override.collectAsStateWithLifecycle()
    val result by vm.result.collectAsStateWithLifecycle()
    val ok by vm.ok.collectAsStateWithLifecycle()
    var url by remember(override) { mutableStateOf(override.orEmpty()) }
    val status = LocalStatusColors.current
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        BackTopBar(stringResource(R.string.debug_title), onBack)
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(stringResource(R.string.debug_build_url, BuildConfig.BASE_URL), style = MaterialTheme.typography.bodyMedium)
            OutlinedTextField(url, { url = it.trim() }, label = { Text(stringResource(R.string.debug_base_url)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            PrimaryButton(stringResource(R.string.action_save), onClick = { vm.save(url) })
            SecondaryButton(stringResource(R.string.debug_reset), onClick = { url = ""; vm.save("") })
            SecondaryButton(stringResource(R.string.debug_check), onClick = { vm.check() })
            result?.let {
                StatusBanner(
                    if (ok) stringResource(R.string.debug_result_ok) + "\n" + it.take(300) else stringResource(R.string.debug_result_fail, it),
                    if (ok) status.okContainer else status.badContainer, MaterialTheme.colorScheme.onSurface, Icons.Filled.Info,
                )
            }
        }
    }
}
