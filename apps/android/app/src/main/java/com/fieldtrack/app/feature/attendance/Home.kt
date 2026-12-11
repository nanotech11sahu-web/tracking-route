package com.fieldtrack.app.feature.attendance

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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.ExitToApp
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.fieldtrack.app.R
import com.fieldtrack.app.core.database.ActionDao
import com.fieldtrack.app.core.database.PointDao
import com.fieldtrack.app.core.database.VisitEntity
import com.fieldtrack.app.core.network.ApiResult
import com.fieldtrack.app.core.network.MobileConfig
import com.fieldtrack.app.core.permissions.PermissionChecker
import com.fieldtrack.app.core.permissions.SetupItem
import com.fieldtrack.app.core.prefs.ActiveSession
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.core.prefs.EmployeeProfile
import com.fieldtrack.app.core.util.TimeUtil
import com.fieldtrack.app.domain.AttendanceRepository
import com.fieldtrack.app.domain.PunchResult
import com.fieldtrack.app.domain.SessionManager
import com.fieldtrack.app.domain.VisitRepository
import com.fieldtrack.app.tracking.KmEstimator
import com.fieldtrack.app.tracking.TrackingState
import com.fieldtrack.app.tracking.TrackingStatus
import com.fieldtrack.app.ui.components.BigActionButton
import com.fieldtrack.app.ui.components.PrimaryButton
import com.fieldtrack.app.ui.components.SectionCard
import com.fieldtrack.app.ui.components.StatusBanner
import com.fieldtrack.app.ui.theme.LocalStatusColors
import com.fieldtrack.app.ui.theme.LocalSurfaces
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.util.Locale
import javax.inject.Inject

data class DayMark(val date: LocalDate, val present: Boolean)

@HiltViewModel
class HomeViewModel @Inject constructor(
    private val prefs: AppPrefs,
    private val sessionManager: SessionManager,
    private val attendance: AttendanceRepository,
    private val visitsRepo: VisitRepository,
    private val permissions: PermissionChecker,
    private val pointDao: PointDao,
    actionDao: ActionDao,
    status: TrackingStatus,
) : ViewModel() {
    val employee = prefs.employee.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    val config = prefs.config.stateIn(viewModelScope, SharingStarted.Eagerly, MobileConfig())
    val session = prefs.activeSession.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    val tracking = status.state
    val pending = combine(pointDao.pendingCount(), actionDao.pendingCount()) { p, a -> p + a }.stateIn(viewModelScope, SharingStarted.Eagerly, 0)
    val openVisit = visitsRepo.openVisit.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    val visitsToday = visitsRepo.visitCountToday().stateIn(viewModelScope, SharingStarted.Eagerly, 0)
    val update = prefs.availableUpdate.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    val serverKm = prefs.serverKmToday.stateIn(viewModelScope, SharingStarted.Eagerly, null)

    val localKm = MutableStateFlow(0.0)
    val week = MutableStateFlow<List<DayMark>>(emptyList())
    val setupMissing = MutableStateFlow(0)
    val busy = MutableStateFlow(false)
    val message = MutableStateFlow<Int?>(null)

    init {
        viewModelScope.launch {
            while (true) {
                session.value?.let { localKm.value = KmEstimator.totalMetres(pointDao.kmPoints(it.clientSessionId)) }
                delay(60_000)
            }
        }
    }

    fun refresh() {
        setupMissing.value = permissions.snapshot().let { s -> SetupItem.entries.count { it.mandatory && !s.isGranted(it, true) } }
        viewModelScope.launch {
            session.value?.let { localKm.value = KmEstimator.totalMetres(pointDao.kmPoints(it.clientSessionId)) }
            attendance.today()
            if (session.value != null) runCatching { visitsRepo.syncCurrent() }
            val history = attendance.history(7)
            if (history is ApiResult.Success) {
                val zone = ZoneId.systemDefault()
                val days = history.data.mapNotNull { s -> TimeUtil.isoToMillis(s.punchInAt)?.let { java.time.Instant.ofEpochMilli(it).atZone(zone).toLocalDate() } }.toSet()
                val today = LocalDate.now()
                week.value = (6 downTo 0).map { today.minusDays(it.toLong()) }.map { DayMark(it, it in days) }
            }
        }
    }

    /** Returns true when the camera may open. */
    fun canPunchIn(onAllowed: () -> Unit) {
        viewModelScope.launch {
            val blocked = sessionManager.preflight()
            if (blocked != null) message.value = blocked else onAllowed()
        }
    }

    fun punchOut() {
        if (busy.value) return
        busy.value = true
        viewModelScope.launch {
            when (val r = sessionManager.punchOut(null)) {
                is PunchResult.Done -> message.value = if (r.queued) R.string.punch_queued else R.string.punch_success_out
                is PunchResult.Blocked -> message.value = r.message
                is PunchResult.Failed -> message.value = com.fieldtrack.app.domain.ErrorMessages.forError(r.error)
            }
            busy.value = false
            refresh()
        }
    }

    fun resume() = sessionManager.resumeTracking()
    fun clearMessage() {
        message.value = null
    }
}

@Composable
fun HomeScreen(
    reauth: Boolean,
    onPunchIn: () -> Unit,
    onPunchOutSelfie: () -> Unit,
    onVisitIn: () -> Unit,
    onVisitOut: () -> Unit,
    onToday: () -> Unit,
    onSettings: () -> Unit,
    onChecklist: () -> Unit,
    onReauth: () -> Unit,
    onUpdate: () -> Unit,
    vm: HomeViewModel = hiltViewModel(),
) {
    val employee by vm.employee.collectAsStateWithLifecycle()
    val config by vm.config.collectAsStateWithLifecycle()
    val session by vm.session.collectAsStateWithLifecycle()
    val tracking by vm.tracking.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    val openVisit by vm.openVisit.collectAsStateWithLifecycle()
    val visits by vm.visitsToday.collectAsStateWithLifecycle()
    val update by vm.update.collectAsStateWithLifecycle()
    val serverKm by vm.serverKm.collectAsStateWithLifecycle()
    val localKm by vm.localKm.collectAsStateWithLifecycle()
    val week by vm.week.collectAsStateWithLifecycle()
    val missing by vm.setupMissing.collectAsStateWithLifecycle()
    val busy by vm.busy.collectAsStateWithLifecycle()
    val message by vm.message.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val context = LocalContext.current
    var confirmOut by remember { mutableStateOf(false) }

    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { vm.refresh() }
    LaunchedEffect(message) {
        message?.let {
            snackbar.showSnackbar(context.getString(it))
            vm.clearMessage()
        }
    }

    val active = session
    val todayIso = LocalDate.now().toString()
    val kmMetres = serverKm?.takeIf { it.first == todayIso && tracking.online }?.second?.takeIf { it > 0 || active == null } ?: localKm
    val kmIsEstimate = serverKm?.first != todayIso || !tracking.online
    val kmText = String.format(Locale.getDefault(), "%.1f", kmMetres / 1000.0)

    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(greeting(employee), style = MaterialTheme.typography.titleLarge)
                    Text(
                        stringResource(R.string.home_shift, employee?.shiftStart ?: config.shiftStart, employee?.shiftEnd ?: config.shiftEnd),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                IconButton(onClick = onToday) { Icon(Icons.Filled.DateRange, contentDescription = stringResource(R.string.home_today_history)) }
                IconButton(onClick = onSettings) { Icon(Icons.Filled.Settings, contentDescription = stringResource(R.string.home_settings)) }
            }

            val status = LocalStatusColors.current
            if (reauth) StatusBanner(stringResource(R.string.home_reauth), status.warnContainer, MaterialTheme.colorScheme.onSurface, Icons.Filled.Warning, onClick = onReauth)
            update?.let { StatusBanner(stringResource(R.string.home_update_banner), MaterialTheme.colorScheme.primaryContainer, MaterialTheme.colorScheme.onPrimaryContainer, Icons.Filled.Refresh, onClick = onUpdate) }

            if (active == null) {
                OffDuty(week, missing, busy, onPunchIn = { vm.canPunchIn(onPunchIn) }, onChecklist = onChecklist)
            } else {
                OnDuty(
                    session = active,
                    tracking = tracking,
                    pending = pending,
                    kmText = kmText,
                    kmEstimate = kmIsEstimate,
                    visits = visits,
                    openVisit = openVisit,
                    busy = busy,
                    onResume = vm::resume,
                    onVisitIn = onVisitIn,
                    onVisitOut = onVisitOut,
                    onPunchOut = { confirmOut = true },
                )
            }
        }
        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).safeDrawingPadding())
    }

    if (confirmOut && active != null) {
        AlertDialog(
            onDismissRequest = { confirmOut = false },
            title = { Text(stringResource(R.string.punch_out_confirm_title)) },
            text = { Text(stringResource(R.string.punch_out_confirm_body, TimeUtil.formatDuration(System.currentTimeMillis() - active.startedAt), kmText, visits)) },
            confirmButton = {
                TextButton(onClick = {
                    confirmOut = false
                    if (config.selfieRequiredOnPunchOut) onPunchOutSelfie() else vm.punchOut()
                }) { Text(stringResource(R.string.punch_out_confirm)) }
            },
            dismissButton = { TextButton(onClick = { confirmOut = false }) { Text(stringResource(R.string.action_cancel)) } },
        )
    }
}

@Composable
private fun greeting(employee: EmployeeProfile?): String {
    val name = employee?.name?.substringBefore(' ').orEmpty()
    val hour = LocalTime.now().hour
    return stringResource(
        when {
            hour < 12 -> R.string.home_greeting_morning
            hour < 17 -> R.string.home_greeting_afternoon
            else -> R.string.home_greeting_evening
        },
        name,
    )
}

@Composable
private fun OffDuty(week: List<DayMark>, missing: Int, busy: Boolean, onPunchIn: () -> Unit, onChecklist: () -> Unit) {
    val status = LocalStatusColors.current
    SectionCard {
        Text(stringResource(R.string.home_off_duty), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(6.dp))
        BigActionButton(stringResource(R.string.home_punch_in), Icons.Filled.PlayArrow, onPunchIn, status.ok, status.onOk, loading = busy)
    }
    if (week.isNotEmpty()) {
        SectionCard {
            Text(stringResource(R.string.home_last_7_days), style = MaterialTheme.typography.titleMedium)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                week.forEach { d ->
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(d.date.dayOfWeek.getDisplayName(java.time.format.TextStyle.NARROW, Locale.getDefault()), style = MaterialTheme.typography.labelMedium)
                        Spacer(Modifier.height(4.dp))
                        Surface(
                            shape = CircleShape,
                            color = if (d.present) status.ok else MaterialTheme.colorScheme.surfaceVariant,
                            modifier = Modifier.size(28.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Text(
                                    d.date.dayOfMonth.toString(),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (d.present) status.onOk else MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
    if (missing == 0) {
        StatusBanner(stringResource(R.string.checklist_summary_ok), status.okContainer, MaterialTheme.colorScheme.onSurface, Icons.Filled.CheckCircle, onClick = onChecklist)
    } else {
        StatusBanner(stringResource(R.string.checklist_summary_bad, missing), status.badContainer, MaterialTheme.colorScheme.onSurface, Icons.Filled.Warning, onClick = onChecklist)
    }
}

@Composable
private fun OnDuty(
    session: ActiveSession,
    tracking: TrackingState,
    pending: Int,
    kmText: String,
    kmEstimate: Boolean,
    visits: Int,
    openVisit: VisitEntity?,
    busy: Boolean,
    onResume: () -> Unit,
    onVisitIn: () -> Unit,
    onVisitOut: () -> Unit,
    onPunchOut: () -> Unit,
) {
    val status = LocalStatusColors.current
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            now = System.currentTimeMillis()
            delay(30_000)
        }
    }
    val weak = tracking.lastAccuracyM?.let { it > 50 } == true
    val (text, container, icon, click) = when {
        !tracking.running -> StatusLine(R.string.home_tracking_stopped, status.badContainer, Icons.Filled.Warning, onResume)
        !tracking.gpsEnabled -> StatusLine(R.string.home_gps_off, status.badContainer, Icons.Filled.Warning, null)
        !tracking.online -> StatusLine(R.string.home_offline, status.warnContainer, Icons.Filled.Info, null)
        weak -> StatusLine(R.string.home_gps_weak, status.warnContainer, Icons.Filled.LocationOn, null)
        else -> StatusLine(R.string.home_tracking_active, status.okContainer, Icons.Filled.CheckCircle, null)
    }
    StatusBanner(stringResource(text), container, MaterialTheme.colorScheme.onSurface, icon, onClick = click)
    Text(
        if (pending == 0) stringResource(R.string.home_all_synced) else stringResource(R.string.home_waiting_sync, pending),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Metric(stringResource(R.string.home_duration), TimeUtil.formatDuration(now - session.startedAt), Modifier.weight(1f))
        Metric(stringResource(R.string.home_km_today), stringResource(R.string.km_value, kmText) + if (kmEstimate) "*" else "", Modifier.weight(1f))
        Metric(stringResource(R.string.home_visits_today), visits.toString(), Modifier.weight(1f))
    }
    if (kmEstimate) Text("* " + stringResource(R.string.home_local_estimate), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    if (openVisit == null) {
        PrimaryButton(stringResource(R.string.home_check_in_client), onClick = onVisitIn)
    } else {
        SectionCard(container = LocalSurfaces.current.accentSoft, borderColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.3f)) {
            Text(stringResource(R.string.home_at_shop), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
            Text(openVisit.clientName, style = MaterialTheme.typography.titleLarge)
            Text(stringResource(R.string.visit_since, TimeUtil.formatClock(openVisit.checkInAt), TimeUtil.formatDuration(now - openVisit.checkInAt)), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(4.dp))
            PrimaryButton(stringResource(R.string.visit_check_out), onClick = onVisitOut)
        }
    }
    Spacer(Modifier.height(8.dp))
    BigActionButton(stringResource(R.string.home_punch_out), Icons.Filled.ExitToApp, onPunchOut, status.bad, status.onBad, loading = busy)
    if (busy) Text(stringResource(R.string.punch_out_working), style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
}

private data class StatusLine(val text: Int, val container: androidx.compose.ui.graphics.Color, val icon: androidx.compose.ui.graphics.vector.ImageVector, val onClick: (() -> Unit)?)

@Composable
private fun Metric(label: String, value: String, modifier: Modifier = Modifier) {
    SectionCard(modifier) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.titleLarge)
    }
}
