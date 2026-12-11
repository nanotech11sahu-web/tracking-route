package com.fieldtrack.app.feature.visits

import android.content.Context
import android.graphics.BitmapFactory
import android.location.Geocoder
import android.location.Location
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AddCircle
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.RadioButton
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.fieldtrack.app.R
import com.fieldtrack.app.core.network.ApiResult
import com.fieldtrack.app.core.network.BusinessDto
import com.fieldtrack.app.core.util.TimeUtil
import com.fieldtrack.app.domain.ErrorMessages
import com.fieldtrack.app.domain.PhotoProcessor
import com.fieldtrack.app.domain.Validators
import com.fieldtrack.app.domain.VisitRepository
import com.fieldtrack.app.feature.attendance.CameraController
import com.fieldtrack.app.feature.attendance.CameraPreview
import com.fieldtrack.app.ui.components.BackTopBar
import com.fieldtrack.app.ui.components.PrimaryButton
import com.fieldtrack.app.ui.components.SectionCard
import com.fieldtrack.app.ui.components.SectionLabel
import com.fieldtrack.app.ui.components.StatusBanner
import com.fieldtrack.app.ui.theme.LocalStatusColors
import com.fieldtrack.app.ui.theme.LocalSurfaces
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale
import javax.inject.Inject

enum class VisitStep { SEARCH, ADD, CHECK_IN, CAMERA }

data class VisitUiState(
    val step: VisitStep = VisitStep.SEARCH,
    val query: String = "",
    val searching: Boolean = false,
    val recent: Boolean = true,
    val results: List<BusinessDto> = emptyList(),
    val searchFailed: Boolean = false,
    val selected: BusinessDto? = null,
    val purpose: String? = null,
    val photo: File? = null,
    val locating: Boolean = true,
    val detectedAddress: String? = null,
    val working: Boolean = false,
    val message: Int? = null,
    val messageText: String? = null,
    val error: Boolean = false,
    val done: Boolean = false,
)

@HiltViewModel
class VisitViewModel @Inject constructor(
    private val repo: VisitRepository,
    private val photos: PhotoProcessor,
    @ApplicationContext private val context: Context,
) : ViewModel() {
    val state = MutableStateFlow(VisitUiState())
    val openVisit = repo.openVisit.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    private var fix: Location? = null
    private var searchJob: Job? = null

    /** Starts the GPS fix and loads the recently visited shops. */
    fun start() {
        search("")
        viewModelScope.launch {
            state.update { it.copy(locating = true) }
            fix = repo.currentFix()
            state.update { it.copy(locating = false) }
            fix?.let { f -> state.update { it.copy(detectedAddress = reverseGeocode(f)) } }
        }
    }

    fun search(text: String) {
        state.update { it.copy(query = text) }
        searchJob?.cancel()
        searchJob = viewModelScope.launch {
            if (text.isNotBlank()) delay(300)
            if (text.isNotBlank() && text.trim().length < 2) return@launch
            state.update { it.copy(searching = true) }
            when (val r = repo.search(text)) {
                is ApiResult.Success -> state.update { it.copy(searching = false, results = r.data.items, recent = r.data.recent, searchFailed = false) }
                is ApiResult.Failure -> state.update { it.copy(searching = false, searchFailed = true) }
            }
        }
    }

    fun pick(b: BusinessDto) = state.update { it.copy(selected = b, step = VisitStep.CHECK_IN, message = null, messageText = null) }
    fun showAdd() = state.update { it.copy(step = VisitStep.ADD, message = null, messageText = null) }
    fun backToSearch() = state.update { it.copy(step = VisitStep.SEARCH, message = null, messageText = null) }
    fun setPurpose(p: String) = state.update { it.copy(purpose = p) }
    fun openCamera() = state.update { it.copy(step = VisitStep.CAMERA) }
    fun closeCamera() = state.update { it.copy(step = VisitStep.CHECK_IN) }
    fun newCaptureFile() = photos.newCaptureFile()

    fun onPhoto(raw: File) {
        viewModelScope.launch {
            val out = runCatching { photos.compress(raw) }.getOrNull()
            state.update { it.copy(photo = out ?: it.photo, step = VisitStep.CHECK_IN) }
        }
    }

    fun addBusiness(name: String, contact: String, sameAsName: Boolean, mobile: String, address: String) {
        if (state.value.working) return
        state.update { it.copy(working = true, message = null, messageText = null) }
        viewModelScope.launch {
            val f = fix ?: repo.currentFix().also { fix = it }
            if (f == null) {
                state.update { it.copy(working = false, message = R.string.punch_location_failed, error = true) }
                return@launch
            }
            when (val r = repo.addBusiness(name, contact, sameAsName, mobile, address, f)) {
                is ApiResult.Success -> state.update { it.copy(working = false, selected = r.data, step = VisitStep.CHECK_IN, message = R.string.visit_shop_saved, error = false) }
                is ApiResult.Failure -> state.update {
                    it.copy(working = false, error = true, message = ErrorMessages.forError(r.error), messageText = r.error.message.takeIf { _ -> r.error.code == "DUPLICATE" })
                }
            }
        }
    }

    fun checkIn(note: String) {
        val s = state.value
        if (s.working || s.selected == null) return
        state.update { it.copy(working = true, message = null, messageText = null) }
        viewModelScope.launch {
            val location = fix?.takeIf { System.currentTimeMillis() - it.time < 120_000 } ?: repo.currentFix().also { fix = it }
            finish(repo.checkIn(s.selected, s.purpose ?: "", s.photo, location, note), R.string.visit_checked_in_short)
        }
    }

    fun checkOut(result: String, remarks: String, followUpDate: String?) {
        if (state.value.working) return
        state.update { it.copy(working = true, message = null, messageText = null) }
        viewModelScope.launch { finish(repo.checkOut(result, remarks, followUpDate), R.string.visit_checked_out) }
    }

    private fun finish(result: VisitRepository.Outcome, success: Int) {
        when (result) {
            is VisitRepository.Outcome.Ok -> state.update { it.copy(working = false, done = true, message = if (result.queued) R.string.visit_saved_offline else success, error = false) }
            is VisitRepository.Outcome.Blocked -> state.update { it.copy(working = false, message = result.message, error = true) }
            is VisitRepository.Outcome.Failed -> state.update { it.copy(working = false, message = ErrorMessages.forCode(result.error.code), error = true) }
        }
    }

    @Suppress("DEPRECATION")
    private suspend fun reverseGeocode(f: Location): String? = withContext(Dispatchers.IO) {
        if (!Geocoder.isPresent()) return@withContext null
        runCatching {
            Geocoder(context, Locale.getDefault()).getFromLocation(f.latitude, f.longitude, 1)?.firstOrNull()?.let { a ->
                a.getAddressLine(0) ?: listOfNotNull(a.subThoroughfare, a.thoroughfare, a.subLocality, a.locality).joinToString(", ")
            }
        }.getOrNull()?.take(255)
    }
}

/** Search the shop, add it if missing, then check in with the purpose and a photo. */
@Composable
fun VisitCheckInScreen(onDone: () -> Unit, vm: VisitViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { vm.start() }
    LaunchedEffect(state.done) {
        if (state.done) {
            delay(900)
            onDone()
        }
    }
    BackHandler(enabled = state.step != VisitStep.SEARCH && !state.working) {
        if (state.step == VisitStep.CAMERA) vm.closeCamera() else vm.backToSearch()
    }
    when (state.step) {
        VisitStep.SEARCH -> SearchStep(state, vm, onDone)
        VisitStep.ADD -> AddStep(state, vm)
        VisitStep.CHECK_IN -> CheckInStep(state, vm)
        VisitStep.CAMERA -> PhotoCapture(vm, onBack = vm::closeCamera)
    }
}

@Composable
private fun SearchStep(state: VisitUiState, vm: VisitViewModel, onBack: () -> Unit) {
    val surfaces = LocalSurfaces.current
    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
        BackTopBar(stringResource(R.string.visit_search_title), onBack)
        Column(Modifier.padding(horizontal = 16.dp)) {
            OutlinedTextField(
                value = state.query,
                onValueChange = { vm.search(it.take(80)) },
                placeholder = { Text(stringResource(R.string.visit_search_hint)) },
                leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                trailingIcon = { if (state.query.isNotEmpty()) IconButton(onClick = { vm.search("") }) { Icon(Icons.Filled.Clear, contentDescription = stringResource(R.string.visit_search_clear)) } },
                singleLine = true,
                shape = RoundedCornerShape(10.dp),
                colors = OutlinedTextFieldDefaults.colors(unfocusedContainerColor = MaterialTheme.colorScheme.surface, focusedContainerColor = MaterialTheme.colorScheme.surface, unfocusedBorderColor = surfaces.lineStrong),
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                SectionLabel(stringResource(if (state.recent) R.string.visit_recent_shops else R.string.visit_search_results), Modifier.weight(1f))
                if (state.searching) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
            }
        }
        LazyColumn(
            Modifier.weight(1f).padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 8.dp),
        ) {
            if (state.searchFailed) item { StatusBanner(stringResource(R.string.visit_search_offline), LocalStatusColors.current.warnContainer, MaterialTheme.colorScheme.onSurface, Icons.Filled.Warning) }
            if (!state.searching && !state.searchFailed && state.results.isEmpty()) {
                item {
                    Text(
                        stringResource(if (state.recent) R.string.visit_no_recent else R.string.visit_not_found, state.query.trim()),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(vertical = 8.dp),
                    )
                }
            }
            items(state.results, key = { it.id }) { b -> BusinessRow(b, onClick = { vm.pick(b) }) }
        }
        Column(Modifier.padding(16.dp)) {
            PrimaryButtonWithIcon(stringResource(R.string.visit_add_shop), Icons.Filled.Add, onClick = vm::showAdd, outlined = state.results.isNotEmpty())
        }
    }
}

@Composable
private fun BusinessRow(b: BusinessDto, onClick: () -> Unit) {
    val surfaces = LocalSurfaces.current
    SectionCard(Modifier.clip(RoundedCornerShape(14.dp)).clickable(onClick = onClick)) {
        Text(b.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
        val who = listOfNotNull(b.contactName?.takeIf { it != b.name }, b.mobile).joinToString(" · ")
        if (who.isNotBlank()) Text(who, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        b.address?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = surfaces.ink3, maxLines = 2, overflow = TextOverflow.Ellipsis) }
        b.lastVisitAt?.let { iso ->
            TimeUtil.isoToMillis(iso)?.let { Text(stringResource(R.string.visit_last_visited, dayLabel(it)), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary) }
        }
    }
}

@Composable
private fun AddStep(state: VisitUiState, vm: VisitViewModel) {
    var name by remember { mutableStateOf(state.query.trim().takeUnless { it.all(Char::isDigit) } ?: "") }
    var contact by remember { mutableStateOf("") }
    var same by remember { mutableStateOf(false) }
    var mobile by remember { mutableStateOf(state.query.filter(Char::isDigit).takeIf { it.length >= 6 }?.take(10) ?: "") }
    var address by remember { mutableStateOf("") }
    var addressTouched by remember { mutableStateOf(false) }
    var touched by remember { mutableStateOf(false) }
    LaunchedEffect(state.detectedAddress) { if (!addressTouched && address.isBlank()) state.detectedAddress?.let { address = it } }
    val nameOk = name.trim().length in 2..120
    val contactOk = same || contact.trim().length in 2..120
    val mobileOk = Validators.isValidPhone(mobile)
    val status = LocalStatusColors.current

    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
        BackTopBar(stringResource(R.string.visit_add_shop_title), if (state.working) null else vm::backToSearch)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Field(stringResource(R.string.visit_business_name), name, { name = it.take(120) }, touched && !nameOk, stringResource(R.string.visit_name_invalid))
            Field(stringResource(R.string.visit_contact_name), if (same) name else contact, { contact = it.take(120) }, touched && !contactOk, stringResource(R.string.visit_contact_invalid), enabled = !same)
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).selectable(same, role = Role.Checkbox, onClick = { same = !same }).padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = same, onCheckedChange = null)
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.visit_same_as_name), style = MaterialTheme.typography.bodyMedium)
            }
            Field(stringResource(R.string.visit_mobile), mobile, { mobile = it.filter(Char::isDigit).take(10) }, touched && !mobileOk, stringResource(R.string.visit_phone_invalid), keyboard = KeyboardType.Phone, leading = Icons.Filled.Phone)
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Field(stringResource(R.string.visit_address), address, { address = it.take(255); addressTouched = true }, false, "", minLines = 2, leading = Icons.Filled.LocationOn)
                Text(
                    stringResource(if (state.locating) R.string.visit_address_locating else if (state.detectedAddress != null) R.string.visit_address_from_gps else R.string.visit_address_server),
                    style = MaterialTheme.typography.bodySmall,
                    color = LocalSurfaces.current.ink3,
                )
            }
            Message(state)
        }
        Column(Modifier.padding(16.dp)) {
            PrimaryButton(stringResource(R.string.visit_save_shop), onClick = {
                touched = true
                if (nameOk && contactOk && mobileOk) vm.addBusiness(name, contact, same, mobile, address)
            }, loading = state.working, enabled = !state.locating || state.detectedAddress != null || !state.working)
            if (state.locating) Text(stringResource(R.string.visit_waiting_gps), style = MaterialTheme.typography.bodySmall, color = status.warn, modifier = Modifier.padding(top = 6.dp))
        }
    }
}

@Composable
private fun CheckInStep(state: VisitUiState, vm: VisitViewModel) {
    val b = state.selected ?: return
    var note by remember { mutableStateOf("") }
    var touched by remember { mutableStateOf(false) }
    val surfaces = LocalSurfaces.current
    val status = LocalStatusColors.current
    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
        BackTopBar(stringResource(R.string.visit_check_in_title), if (state.working || state.done) null else vm::backToSearch)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            SectionCard(container = surfaces.accentSoft, borderColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.25f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(b.name, style = MaterialTheme.typography.titleLarge)
                        val who = listOfNotNull(b.contactName?.takeIf { it != b.name }, b.mobile).joinToString(" · ")
                        if (who.isNotBlank()) Text(who, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        b.address?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = surfaces.ink3) }
                    }
                    if (!state.working && !state.done) TextButton(onClick = vm::backToSearch) { Text(stringResource(R.string.visit_change_shop)) }
                }
            }

            SectionLabel(stringResource(R.string.visit_purpose))
            if (touched && state.purpose == null) Text(stringResource(R.string.visit_pick_purpose), color = status.bad, style = MaterialTheme.typography.bodySmall)
            SectionCard(Modifier, borderColor = if (touched && state.purpose == null) status.bad else null) {
                VisitRepository.PURPOSES.forEach { p -> RadioLine(selected = state.purpose == p, text = stringResource(purposeLabel(p)), onClick = { vm.setPurpose(p) }) }
            }

            SectionLabel(stringResource(R.string.visit_shop_photo))
            PhotoBox(state.photo, error = touched && state.photo == null, onClick = vm::openCamera)

            OutlinedTextField(
                note, { note = it.take(500) },
                label = { Text(stringResource(R.string.visit_note)) },
                minLines = 2,
                shape = RoundedCornerShape(10.dp),
                colors = OutlinedTextFieldDefaults.colors(unfocusedContainerColor = MaterialTheme.colorScheme.surface, focusedContainerColor = MaterialTheme.colorScheme.surface, unfocusedBorderColor = surfaces.lineStrong),
                modifier = Modifier.fillMaxWidth(),
            )
            Message(state)
        }
        Column(Modifier.padding(16.dp)) {
            PrimaryButton(stringResource(R.string.visit_check_in), onClick = {
                touched = true
                if (state.purpose != null && state.photo != null && Validators.isValidNote(note)) vm.checkIn(note)
            }, loading = state.working, enabled = !state.done)
            if (state.locating) Text(stringResource(R.string.visit_waiting_gps), style = MaterialTheme.typography.bodySmall, color = status.warn, modifier = Modifier.padding(top = 6.dp))
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VisitCheckOutScreen(onDone: () -> Unit, vm: VisitViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val open by vm.openVisit.collectAsStateWithLifecycle()
    var result by remember { mutableStateOf<String?>(null) }
    var remarks by remember { mutableStateOf("") }
    var followUp by remember { mutableStateOf<LocalDate?>(null) }
    var picking by remember { mutableStateOf(false) }
    var touched by remember { mutableStateOf(false) }
    LaunchedEffect(state.done) {
        if (state.done) {
            delay(900)
            onDone()
        }
    }
    val status = LocalStatusColors.current
    val surfaces = LocalSurfaces.current
    val needsDate = result in VisitRepository.FOLLOW_UP_REQUIRED
    val needsRemarks = result in VisitRepository.REMARKS_REQUIRED
    val dateOk = !needsDate || followUp != null
    val remarksOk = (!needsRemarks || remarks.isNotBlank()) && Validators.isValidNote(remarks)

    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
        BackTopBar(stringResource(R.string.visit_check_out_title), if (state.working) null else onDone)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            open?.let { v ->
                SectionCard(container = surfaces.accentSoft, borderColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.25f)) {
                    Text(v.clientName, style = MaterialTheme.typography.titleLarge)
                    Text(stringResource(R.string.visit_since, TimeUtil.formatClock(v.checkInAt), TimeUtil.formatDuration(System.currentTimeMillis() - v.checkInAt)), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            SectionLabel(stringResource(R.string.visit_result))
            if (touched && result == null) Text(stringResource(R.string.visit_pick_result), color = status.bad, style = MaterialTheme.typography.bodySmall)
            SectionCard(borderColor = if (touched && result == null) status.bad else null) {
                VisitRepository.RESULTS.forEach { r -> RadioLine(selected = result == r, text = stringResource(resultLabel(r)), onClick = { result = r }) }
            }

            SectionLabel(stringResource(if (needsDate) R.string.visit_follow_up_required_label else R.string.visit_follow_up_optional_label))
            Surface(
                onClick = { picking = true },
                shape = RoundedCornerShape(10.dp),
                color = MaterialTheme.colorScheme.surface,
                border = androidx.compose.foundation.BorderStroke(1.dp, if (touched && !dateOk) status.bad else surfaces.lineStrong),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(Modifier.padding(horizontal = 14.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.DateRange, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.width(12.dp))
                    Text(followUp?.format(DateTimeFormatter.ofPattern("EEE, d MMM yyyy", Locale.getDefault())) ?: stringResource(R.string.visit_pick_date), Modifier.weight(1f), color = if (followUp == null) surfaces.ink3 else MaterialTheme.colorScheme.onSurface)
                    if (followUp != null) IconButton(onClick = { followUp = null }) { Icon(Icons.Filled.Clear, contentDescription = stringResource(R.string.visit_clear_date)) }
                }
            }
            if (touched && !dateOk) Text(stringResource(R.string.visit_follow_up_required), color = status.bad, style = MaterialTheme.typography.bodySmall)

            OutlinedTextField(
                remarks, { remarks = it.take(520) },
                label = { Text(stringResource(if (needsRemarks) R.string.visit_remarks_required_label else R.string.visit_remarks)) },
                minLines = 3,
                isError = touched && !remarksOk,
                supportingText = { Text(if (touched && needsRemarks && remarks.isBlank()) stringResource(R.string.visit_remarks_required) else if (!Validators.isValidNote(remarks)) stringResource(R.string.visit_note_invalid) else "${remarks.length}/500") },
                shape = RoundedCornerShape(10.dp),
                colors = OutlinedTextFieldDefaults.colors(unfocusedContainerColor = MaterialTheme.colorScheme.surface, focusedContainerColor = MaterialTheme.colorScheme.surface, unfocusedBorderColor = surfaces.lineStrong),
                modifier = Modifier.fillMaxWidth(),
            )
            Message(state)
        }
        Column(Modifier.padding(16.dp)) {
            PrimaryButton(
                stringResource(R.string.visit_check_out),
                onClick = {
                    touched = true
                    val r = result
                    if (r != null && dateOk && remarksOk) vm.checkOut(r, remarks, followUp?.toString())
                },
                enabled = open != null && !state.done,
                loading = state.working,
            )
        }
    }

    if (picking) {
        val today = LocalDate.now()
        val max = today.plusDays(VisitRepository.MAX_FOLLOW_UP_DAYS)
        val picker = rememberDatePickerState(
            initialSelectedDateMillis = (followUp ?: today.plusDays(1)).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
            selectableDates = object : SelectableDates {
                override fun isSelectableDate(utcTimeMillis: Long): Boolean {
                    val d = Instant.ofEpochMilli(utcTimeMillis).atZone(ZoneOffset.UTC).toLocalDate()
                    return !d.isBefore(today) && !d.isAfter(max)
                }
            },
        )
        DatePickerDialog(
            onDismissRequest = { picking = false },
            confirmButton = {
                TextButton(onClick = {
                    picker.selectedDateMillis?.let { followUp = Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate() }
                    picking = false
                }) { Text(stringResource(R.string.visit_set_date)) }
            },
            dismissButton = { TextButton(onClick = { picking = false }) { Text(stringResource(R.string.action_cancel)) } },
        ) { DatePicker(state = picker) }
    }
}

@Composable
private fun RadioLine(selected: Boolean, text: String, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).selectable(selected = selected, role = Role.RadioButton, onClick = onClick).padding(vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RadioButton(selected = selected, onClick = null)
        Spacer(Modifier.width(10.dp))
        Text(text, style = MaterialTheme.typography.bodyLarge)
    }
}

@Composable
private fun Field(label: String, value: String, onChange: (String) -> Unit, error: Boolean, errorText: String, enabled: Boolean = true, keyboard: KeyboardType = KeyboardType.Text, minLines: Int = 1, leading: androidx.compose.ui.graphics.vector.ImageVector? = null) {
    val surfaces = LocalSurfaces.current
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        enabled = enabled,
        singleLine = minLines == 1,
        minLines = minLines,
        isError = error,
        leadingIcon = leading?.let { { Icon(it, contentDescription = null) } },
        supportingText = if (error) ({ Text(errorText) }) else null,
        keyboardOptions = KeyboardOptions(keyboardType = keyboard),
        shape = RoundedCornerShape(10.dp),
        colors = OutlinedTextFieldDefaults.colors(unfocusedContainerColor = MaterialTheme.colorScheme.surface, focusedContainerColor = MaterialTheme.colorScheme.surface, disabledContainerColor = surfaces.surface, unfocusedBorderColor = surfaces.lineStrong),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun PhotoBox(photo: File?, error: Boolean, onClick: () -> Unit) {
    val surfaces = LocalSurfaces.current
    val status = LocalStatusColors.current
    val bitmap = remember(photo) {
        photo?.let { f -> runCatching { BitmapFactory.decodeFile(f.absolutePath, BitmapFactory.Options().apply { inSampleSize = 4 })?.asImageBitmap() }.getOrNull() }
    }
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surface,
        border = androidx.compose.foundation.BorderStroke(1.dp, if (error) status.bad else surfaces.lineStrong),
        modifier = Modifier.fillMaxWidth(),
    ) {
        if (bitmap != null) {
            Box {
                Image(bitmap, contentDescription = stringResource(R.string.visit_photo_added), contentScale = ContentScale.Crop, modifier = Modifier.fillMaxWidth().aspectRatio(4f / 3f))
                Surface(shape = RoundedCornerShape(50), color = MaterialTheme.colorScheme.surface.copy(alpha = 0.92f), modifier = Modifier.align(Alignment.BottomEnd).padding(10.dp)) {
                    Text(stringResource(R.string.visit_retake_photo), style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
                }
            }
        } else {
            Column(Modifier.fillMaxWidth().padding(vertical = 28.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(Icons.Filled.AddCircle, contentDescription = null, tint = if (error) status.bad else MaterialTheme.colorScheme.primary, modifier = Modifier.size(30.dp))
                Text(stringResource(R.string.visit_add_photo), style = MaterialTheme.typography.titleSmall)
                Text(stringResource(if (error) R.string.visit_photo_required else R.string.visit_photo_hint), style = MaterialTheme.typography.bodySmall, color = if (error) status.bad else surfaces.ink3)
            }
        }
    }
}

@Composable
private fun Message(state: VisitUiState) {
    val status = LocalStatusColors.current
    val text = state.messageText ?: state.message?.let { stringResource(it) } ?: return
    StatusBanner(text, if (state.error) status.badContainer else status.okContainer, MaterialTheme.colorScheme.onSurface, if (state.error) Icons.Filled.Warning else Icons.Filled.CheckCircle)
}

@Composable
private fun PrimaryButtonWithIcon(text: String, icon: androidx.compose.ui.graphics.vector.ImageVector, onClick: () -> Unit, outlined: Boolean) {
    if (outlined) {
        androidx.compose.material3.OutlinedButton(
            onClick = onClick,
            modifier = Modifier.fillMaxWidth().height(52.dp),
            shape = RoundedCornerShape(10.dp),
            border = androidx.compose.foundation.BorderStroke(1.dp, LocalSurfaces.current.lineStrong),
            colors = androidx.compose.material3.ButtonDefaults.outlinedButtonColors(containerColor = MaterialTheme.colorScheme.surface),
        ) {
            Icon(icon, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text(text, style = MaterialTheme.typography.labelLarge)
        }
    } else {
        androidx.compose.material3.Button(onClick = onClick, modifier = Modifier.fillMaxWidth().height(52.dp), shape = RoundedCornerShape(10.dp)) {
            Icon(icon, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text(text, style = MaterialTheme.typography.labelLarge)
        }
    }
}

@Composable
private fun PhotoCapture(vm: VisitViewModel, onBack: () -> Unit) {
    val controller = remember { CameraController() }
    var error by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        BackTopBar(stringResource(R.string.visit_photo_title), onBack)
        Box(Modifier.padding(16.dp).fillMaxWidth().aspectRatio(3f / 4f).clip(RoundedCornerShape(14.dp))) {
            if (!error) CameraPreview(controller, front = false, faceDetection = false, onFaces = { _, _, _ -> }, onError = { error = true }, modifier = Modifier.fillMaxSize())
            else Text(stringResource(R.string.punch_camera_error), Modifier.padding(16.dp))
        }
        Spacer(Modifier.weight(1f))
        Column(Modifier.padding(16.dp)) {
            PrimaryButton(stringResource(R.string.visit_take_photo), onClick = {
                busy = true
                controller.capture(vm.newCaptureFile(), { vm.onPhoto(it); busy = false }) { error = true; busy = false }
            }, enabled = !error, loading = busy)
        }
    }
}

private fun dayLabel(millis: Long): String {
    val d = Instant.ofEpochMilli(millis).atZone(ZoneId.systemDefault()).toLocalDate()
    return d.format(DateTimeFormatter.ofPattern("d MMM", Locale.getDefault()))
}

fun purposeLabel(code: String) = when (code) {
    "NEW_LEAD" -> R.string.visit_purpose_new_lead
    "FOLLOW_UP" -> R.string.visit_purpose_follow_up
    "ORDER_COLLECTION" -> R.string.visit_purpose_order
    "PAYMENT_COLLECTION" -> R.string.visit_purpose_payment
    "PRODUCT_DEMO" -> R.string.visit_purpose_demo
    "SERVICE_COMPLAINT" -> R.string.visit_purpose_service
    else -> R.string.visit_purpose_other
}

fun resultLabel(code: String) = when (code) {
    "INTERESTED" -> R.string.visit_result_interested
    "NOT_INTERESTED" -> R.string.visit_result_not_interested
    "OWNER_NOT_AVAILABLE" -> R.string.visit_result_owner_away
    "CALL_SCHEDULED" -> R.string.visit_result_call_scheduled
    "ORDER_RECEIVED" -> R.string.visit_result_order
    "SHOP_CLOSED" -> R.string.visit_result_closed
    "ORDER" -> R.string.visit_result_order
    "FOLLOW_UP" -> R.string.visit_result_call_scheduled
    else -> R.string.visit_result_other
}
