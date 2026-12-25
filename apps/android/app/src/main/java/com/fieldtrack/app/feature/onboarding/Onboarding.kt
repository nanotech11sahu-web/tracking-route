package com.fieldtrack.app.feature.onboarding

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Face
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.fieldtrack.app.BuildConfig
import com.fieldtrack.app.R
import com.fieldtrack.app.core.network.ApiResult
import com.fieldtrack.app.core.oem.OemSettings
import com.fieldtrack.app.core.permissions.PermissionChecker
import com.fieldtrack.app.core.permissions.PermissionSnapshot
import com.fieldtrack.app.core.permissions.SetupItem
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.domain.ErrorMessages
import com.fieldtrack.app.domain.ProfileRepository
import com.fieldtrack.app.ui.SecureScreen
import com.fieldtrack.app.ui.components.BackTopBar
import com.fieldtrack.app.ui.components.PrimaryButton
import com.fieldtrack.app.ui.components.SecondaryButton
import com.fieldtrack.app.ui.components.SectionCard
import com.fieldtrack.app.ui.components.StatusBanner
import com.fieldtrack.app.ui.theme.LocalStatusColors
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

// ---------- Consent ----------

@HiltViewModel
class ConsentViewModel @Inject constructor(
    private val profile: ProfileRepository,
    prefs: AppPrefs,
) : ViewModel() {
    val version = prefs.config.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    val loading = MutableStateFlow(false)
    val error = MutableStateFlow<Int?>(null)
    val done = MutableStateFlow(false)

    fun accept() {
        if (loading.value) return
        loading.value = true
        error.value = null
        viewModelScope.launch {
            when (val r = profile.acceptConsent()) {
                is ApiResult.Success -> done.value = true
                is ApiResult.Failure -> error.value = ErrorMessages.forError(r.error)
            }
            loading.value = false
        }
    }
}

@Composable
fun ConsentScreen(onAccepted: () -> Unit, vm: ConsentViewModel = hiltViewModel()) {
    SecureScreen()
    val loading by vm.loading.collectAsStateWithLifecycle()
    val error by vm.error.collectAsStateWithLifecycle()
    val done by vm.done.collectAsStateWithLifecycle()
    val cfg by vm.version.collectAsStateWithLifecycle()
    var checked by remember { mutableStateOf(false) }
    if (done) LaunchedEffect(Unit) { onAccepted() }

    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(stringResource(R.string.consent_title), style = MaterialTheme.typography.headlineMedium)
            Text(stringResource(R.string.consent_intro, BuildConfig.COMPANY_NAME), style = MaterialTheme.typography.bodyLarge)
            ConsentBlock(Icons.Filled.LocationOn, R.string.consent_what_title, R.string.consent_what_body)
            ConsentBlock(Icons.Filled.Notifications, R.string.consent_when_title, R.string.consent_when_body)
            ConsentBlock(Icons.Filled.Lock, R.string.consent_who_title, R.string.consent_who_body)
            ConsentBlock(Icons.Filled.Info, R.string.consent_retention_title, R.string.consent_retention_body)
            val web = LocalUriHandler.current
            TextButton(onClick = { web.openUri(BuildConfig.PRIVACY_URL) }) { Text(stringResource(R.string.privacy_policy)) }
            cfg?.let { Text(stringResource(R.string.consent_version, it.consentVersion), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
        Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = checked, onCheckedChange = { checked = it })
                Text(stringResource(R.string.consent_checkbox), style = MaterialTheme.typography.bodyMedium)
            }
            error?.let { StatusBanner(stringResource(it), LocalStatusColors.current.badContainer, MaterialTheme.colorScheme.onSurface, Icons.Filled.Warning) }
            PrimaryButton(stringResource(R.string.consent_agree), onClick = vm::accept, enabled = checked, loading = loading)
        }
    }
}

@Composable
private fun ConsentBlock(icon: ImageVector, title: Int, body: Int) {
    SectionCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.width(10.dp))
            Text(stringResource(title), style = MaterialTheme.typography.titleMedium)
        }
        Text(stringResource(body), style = MaterialTheme.typography.bodyMedium)
    }
}

// ---------- Shared setup state ----------

@HiltViewModel
class SetupViewModel @Inject constructor(
    private val checker: PermissionChecker,
    private val prefs: AppPrefs,
) : ViewModel() {
    private val _snapshot = MutableStateFlow(checker.snapshot())
    val snapshot = _snapshot.asStateFlow()
    val oemConfirmed = prefs.oemConfirmed.stateIn(viewModelScope, SharingStarted.Eagerly, false)

    val steps: List<SetupItem> = SetupItem.entries.filter { item ->
        when (item) {
            SetupItem.NOTIFICATIONS -> Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU || !checker.hasNotifications()
            SetupItem.OEM_AUTOSTART -> OemSettings.needsOemStep
            else -> true
        }
    }

    fun refresh() {
        _snapshot.value = checker.snapshot()
    }

    fun confirmOem() = viewModelScope.launch { prefs.setOemConfirmed(true) }
    fun finishSetup() = viewModelScope.launch { prefs.setSetupDone(true) }
}

/** Returns a handler that performs the system action for a setup item. */
@Composable
fun rememberSetupAction(onResult: () -> Unit): (SetupItem) -> Unit {
    val context = LocalContext.current
    val appDetails = { context.startActivity(OemSettings.appDetails(context)) }
    val locationLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        if (result.values.none { it }) appDetails()
        onResult()
    }
    val single = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted) appDetails()
        onResult()
    }
    val settings = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { onResult() }
    // Android 11+ opens the app's location permission page (with "Allow all the time") for this request.
    var backgroundAskedAt by remember { mutableLongStateOf(0L) }
    val background = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        // Returning at once without a choice means the system will not ask again: send the user to the settings page.
        if (!granted && System.currentTimeMillis() - backgroundAskedAt < 400) appDetails()
        onResult()
    }
    return { item ->
        when (item) {
            SetupItem.LOCATION, SetupItem.PRECISE_LOCATION ->
                locationLauncher.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
            SetupItem.BACKGROUND_LOCATION ->
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    if (ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                        locationLauncher.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
                    } else {
                        backgroundAskedAt = System.currentTimeMillis()
                        background.launch(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                    }
                } else onResult()
            SetupItem.NOTIFICATIONS ->
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) single.launch(Manifest.permission.POST_NOTIFICATIONS)
                else settings.launch(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
            SetupItem.CAMERA -> single.launch(Manifest.permission.CAMERA)
            SetupItem.BATTERY_OPTIMIZATION -> runCatching {
                settings.launch(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            }.onFailure { appDetails() }
            SetupItem.OEM_AUTOSTART -> runCatching { settings.launch(OemSettings.autostartIntent(context)) }.onFailure { appDetails() }
            SetupItem.LOCATION_SERVICES -> settings.launch(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
        }
    }
}

private data class StepContent(val icon: ImageVector, val title: Int, val body: Int, val action: Int)

private fun content(item: SetupItem) = when (item) {
    SetupItem.LOCATION -> StepContent(Icons.Filled.LocationOn, R.string.perm_location_title, R.string.perm_location_body, R.string.perm_location_action)
    SetupItem.PRECISE_LOCATION -> StepContent(Icons.Filled.Place, R.string.perm_precise_title, R.string.perm_precise_body, R.string.perm_precise_action)
    SetupItem.BACKGROUND_LOCATION -> StepContent(Icons.Filled.LocationOn, R.string.perm_background_title, R.string.perm_background_body, R.string.perm_background_action)
    SetupItem.NOTIFICATIONS -> StepContent(Icons.Filled.Notifications, R.string.perm_notifications_title, R.string.perm_notifications_body, R.string.perm_notifications_action)
    SetupItem.CAMERA -> StepContent(Icons.Filled.Face, R.string.perm_camera_title, R.string.perm_camera_body, R.string.perm_camera_action)
    SetupItem.BATTERY_OPTIMIZATION -> StepContent(Icons.Filled.Refresh, R.string.perm_battery_title, R.string.perm_battery_body, R.string.perm_battery_action)
    SetupItem.OEM_AUTOSTART -> StepContent(Icons.Filled.Settings, R.string.perm_oem_title, R.string.perm_oem_body, R.string.perm_oem_action)
    SetupItem.LOCATION_SERVICES -> StepContent(Icons.Filled.LocationOn, R.string.perm_gps_title, R.string.perm_gps_body, R.string.perm_gps_action)
}

private fun label(item: SetupItem) = when (item) {
    SetupItem.LOCATION -> R.string.checklist_item_location
    SetupItem.PRECISE_LOCATION -> R.string.checklist_item_precise
    SetupItem.BACKGROUND_LOCATION -> R.string.checklist_item_background
    SetupItem.NOTIFICATIONS -> R.string.checklist_item_notifications
    SetupItem.CAMERA -> R.string.checklist_item_camera
    SetupItem.BATTERY_OPTIMIZATION -> R.string.checklist_item_battery
    SetupItem.OEM_AUTOSTART -> R.string.checklist_item_oem
    SetupItem.LOCATION_SERVICES -> R.string.checklist_item_gps
}

private fun PermissionSnapshot.done(item: SetupItem, oem: Boolean): Boolean = when (item) {
    SetupItem.PRECISE_LOCATION -> precise
    SetupItem.BACKGROUND_LOCATION -> background
    else -> isGranted(item, oem)
}

// ---------- Wizard (all permissions on one page) ----------

@Composable
fun PermissionWizardScreen(onDone: () -> Unit, vm: SetupViewModel = hiltViewModel()) {
    val snapshot by vm.snapshot.collectAsStateWithLifecycle()
    val oem by vm.oemConfirmed.collectAsStateWithLifecycle()
    var tick by remember { mutableIntStateOf(0) }
    var auto by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    val tried = remember { mutableSetOf<SetupItem>() }
    val action = rememberSetupAction {
        vm.refresh()
        busy = false
        tick++
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { vm.refresh() }
    val status = LocalStatusColors.current
    val pending = vm.steps.filter { it.mandatory && !snapshot.done(it, oem) }

    if (pending.isEmpty()) {
        LaunchedEffect(Unit) {
            vm.finishSetup()
            onDone()
        }
    }
    // "Allow all permissions" walks through the missing items one after another.
    LaunchedEffect(auto, busy, tick, snapshot) {
        if (!auto || busy) return@LaunchedEffect
        val next = pending.firstOrNull { it !in tried }
        if (next == null) {
            auto = false
            return@LaunchedEffect
        }
        tried += next
        busy = true
        action(next)
    }

    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(stringResource(R.string.perm_all_title), style = MaterialTheme.typography.headlineMedium)
            Text(stringResource(R.string.perm_all_intro), style = MaterialTheme.typography.bodyLarge)
            if (snapshot.location && !snapshot.background) {
                StatusBanner(stringResource(R.string.perm_all_required), status.badContainer, MaterialTheme.colorScheme.onSurface, Icons.Filled.Warning)
            }
            vm.steps.forEach { item ->
                val ok = snapshot.done(item, oem)
                SectionCard(container = if (ok) status.okContainer else MaterialTheme.colorScheme.surface) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            if (ok) Icons.Filled.CheckCircle else content(item).icon,
                            contentDescription = stringResource(if (ok) R.string.status_ok else R.string.status_missing),
                            tint = if (ok) status.ok else MaterialTheme.colorScheme.primary,
                        )
                        Spacer(Modifier.width(12.dp))
                        Text(stringResource(label(item)), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                        if (!ok) TextButton(onClick = {
                            if (item == SetupItem.OEM_AUTOSTART) vm.confirmOem()
                            auto = false
                            busy = true
                            action(item)
                        }) { Text(stringResource(R.string.checklist_fix)) }
                    }
                }
            }
        }
        Column(Modifier.padding(24.dp)) {
            PrimaryButton(stringResource(R.string.perm_all_action), onClick = {
                tried.clear()
                busy = false
                auto = true
                tick++
            }, enabled = pending.isNotEmpty())
        }
    }
}

// ---------- Checklist ----------

@Composable
fun ChecklistScreen(onContinue: () -> Unit, onBack: (() -> Unit)?, vm: SetupViewModel = hiltViewModel()) {
    val snapshot by vm.snapshot.collectAsStateWithLifecycle()
    val oem by vm.oemConfirmed.collectAsStateWithLifecycle()
    val action = rememberSetupAction { vm.refresh() }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { vm.refresh() }
    val status = LocalStatusColors.current
    val allOk = vm.steps.filter { it.mandatory }.all { snapshot.done(it, oem) }

    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        BackTopBar(stringResource(R.string.checklist_title), onBack)
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(stringResource(R.string.checklist_subtitle), style = MaterialTheme.typography.bodyLarge)
            vm.steps.forEach { item ->
                val ok = snapshot.done(item, oem)
                SectionCard(container = if (ok) status.okContainer else if (item.mandatory) status.badContainer else status.warnContainer) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            if (ok) Icons.Filled.CheckCircle else Icons.Filled.Warning,
                            contentDescription = stringResource(if (ok) R.string.status_ok else R.string.status_missing),
                            tint = if (ok) status.ok else if (item.mandatory) status.bad else status.warn,
                        )
                        Spacer(Modifier.width(12.dp))
                        Text(stringResource(label(item)), style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                        if (!ok) TextButton(onClick = {
                            if (item == SetupItem.OEM_AUTOSTART) vm.confirmOem()
                            action(item)
                        }) { Text(stringResource(R.string.checklist_fix)) }
                    }
                }
            }
        }
        Column(Modifier.padding(20.dp)) {
            PrimaryButton(stringResource(R.string.action_continue), onClick = {
                vm.finishSetup()
                onContinue()
            }, enabled = allOk)
        }
    }
}
