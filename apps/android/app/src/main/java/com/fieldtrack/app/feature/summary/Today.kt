package com.fieldtrack.app.feature.summary

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.fieldtrack.app.R
import com.fieldtrack.app.core.network.ApiResult
import com.fieldtrack.app.core.network.SessionDto
import com.fieldtrack.app.core.network.TodayDto
import com.fieldtrack.app.core.util.TimeUtil
import com.fieldtrack.app.domain.AttendanceRepository
import com.fieldtrack.app.domain.VisitRepository
import com.fieldtrack.app.ui.components.BackTopBar
import com.fieldtrack.app.ui.components.CenteredLoading
import com.fieldtrack.app.ui.components.SectionCard
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.util.Locale
import javax.inject.Inject

@HiltViewModel
class TodayViewModel @Inject constructor(
    private val attendance: AttendanceRepository,
    visits: VisitRepository,
) : ViewModel() {
    val today = MutableStateFlow<TodayDto?>(null)
    val history = MutableStateFlow<List<SessionDto>?>(null)
    val offline = MutableStateFlow(false)
    val localVisits = visits.visitsToday().stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())

    fun load() {
        viewModelScope.launch {
            when (val t = attendance.today()) {
                is ApiResult.Success -> today.value = t.data
                is ApiResult.Failure -> offline.value = true
            }
            when (val h = attendance.history(30)) {
                is ApiResult.Success -> history.value = h.data.sortedByDescending { it.punchInAt }
                is ApiResult.Failure -> {
                    offline.value = true
                    history.value = emptyList()
                }
            }
        }
    }
}

private fun km(m: Double) = String.format(Locale.getDefault(), "%.1f", m / 1000.0)

@Composable
fun TodayScreen(onBack: () -> Unit, vm: TodayViewModel = hiltViewModel()) {
    var tab by remember { mutableIntStateOf(0) }
    val today by vm.today.collectAsStateWithLifecycle()
    val history by vm.history.collectAsStateWithLifecycle()
    val offline by vm.offline.collectAsStateWithLifecycle()
    val visits by vm.localVisits.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { vm.load() }

    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        BackTopBar(stringResource(R.string.today_title), onBack)
        TabRow(selectedTabIndex = tab) {
            Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text(stringResource(R.string.today_tab_today)) })
            Tab(selected = tab == 1, onClick = { tab = 1 }, text = { Text(stringResource(R.string.today_tab_history)) })
        }
        LazyColumn(Modifier.fillMaxSize().padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item { androidx.compose.foundation.layout.Spacer(Modifier.padding(4.dp)) }
            if (offline) item { Text(stringResource(R.string.history_offline_error), color = MaterialTheme.colorScheme.onSurfaceVariant) }
            if (tab == 0) {
                val sessions = today?.sessions.orEmpty()
                if (sessions.isEmpty() && visits.isEmpty()) item { Text(stringResource(R.string.today_nothing)) }
                items(sessions) { s ->
                    SectionCard {
                        TimeUtil.isoToMillis(s.punchInAt)?.let { Text(stringResource(R.string.today_punch_in_at, TimeUtil.formatClock(it)), style = MaterialTheme.typography.titleMedium) }
                        TimeUtil.isoToMillis(s.punchOutAt)?.let { Text(stringResource(R.string.today_punch_out_at, TimeUtil.formatClock(it))) }
                        Text(stringResource(R.string.km_value, km(s.totalDistanceM)))
                    }
                }
                items(visits) { v ->
                    SectionCard {
                        Text(stringResource(R.string.today_visit_at, TimeUtil.formatClock(v.checkInAt), v.clientName), style = MaterialTheme.typography.bodyLarge)
                        v.checkOutAt?.let { Text(TimeUtil.formatClock(it) + (v.outcome?.let { o -> " · " + androidx.compose.ui.res.stringResource(com.fieldtrack.app.feature.visits.resultLabel(o)) } ?: ""), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    }
                }
            } else {
                val h = history
                if (h == null) item { CenteredLoading(Modifier.padding(32.dp)) }
                else if (h.isEmpty() && !offline) item { Text(stringResource(R.string.history_empty)) }
                else items(h) { s ->
                    val inAt = TimeUtil.isoToMillis(s.punchInAt)
                    val outAt = TimeUtil.isoToMillis(s.punchOutAt)
                    SectionCard {
                        inAt?.let { Text(TimeUtil.formatDay(it), style = MaterialTheme.typography.titleMedium) }
                        Text(
                            stringResource(
                                R.string.history_row,
                                inAt?.let { TimeUtil.formatClock(it) }.orEmpty(),
                                outAt?.let { TimeUtil.formatClock(it) } ?: stringResource(R.string.history_open),
                                km(s.totalDistanceM),
                            ),
                        )
                    }
                }
            }
        }
    }
}
