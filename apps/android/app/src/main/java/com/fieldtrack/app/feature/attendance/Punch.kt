package com.fieldtrack.app.feature.attendance

import android.location.Location
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Face
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.fieldtrack.app.R
import com.fieldtrack.app.domain.ErrorMessages
import com.fieldtrack.app.domain.FaceCheck
import com.fieldtrack.app.domain.PhotoProcessor
import com.fieldtrack.app.domain.PunchResult
import com.fieldtrack.app.domain.SessionManager
import com.fieldtrack.app.tracking.LocationCollector
import com.fieldtrack.app.ui.components.BackTopBar
import com.fieldtrack.app.ui.components.PrimaryButton
import com.fieldtrack.app.ui.components.SecondaryButton
import com.fieldtrack.app.ui.components.StatusBanner
import com.fieldtrack.app.ui.theme.LocalStatusColors
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.File
import javax.inject.Inject

data class PunchUiState(
    val stage: BlinkDetector.Stage = BlinkDetector.Stage.NO_FACE,
    val photo: File? = null,
    val working: Boolean = false,
    val workingText: Int? = null,
    val message: Int? = null,
    val messageIsError: Boolean = false,
    val weakAccuracyM: Int? = null,
    val finished: Boolean = false,
    val updateRequired: Boolean = false,
    val cameraError: Boolean = false,
)

@HiltViewModel
class PunchViewModel @Inject constructor(
    private val sessionManager: SessionManager,
    private val photos: PhotoProcessor,
    private val collector: LocationCollector,
) : ViewModel() {
    val state = MutableStateFlow(PunchUiState())
    private val blink = BlinkDetector()
    private var fix: Deferred<Location?>? = null
    private var punchOut = false

    fun start(punchOut: Boolean) {
        if (fix != null || this.punchOut != punchOut && state.value.photo != null) return
        this.punchOut = punchOut
        if (!punchOut) fix = viewModelScope.async { collector.bestFix(50f, 30_000) }
    }

    fun onFaces(count: Int, left: Float?, right: Float?) {
        if (state.value.photo != null) return
        val stage = blink.onFrame(count, left, right)
        if (stage != state.value.stage) state.update { it.copy(stage = stage) }
    }

    fun onCameraError() = state.update { it.copy(cameraError = true) }

    fun newCaptureFile(): File = photos.newCaptureFile()

    fun onCaptured(raw: File) {
        viewModelScope.launch {
            val compressed = runCatching { photos.compress(raw) }.getOrNull()
            if (compressed == null) {
                state.update { it.copy(message = R.string.error_FILE_TOO_LARGE, messageIsError = true) }
                return@launch
            }
            state.update { it.copy(photo = compressed, message = null) }
        }
    }

    fun retake() {
        state.value.photo?.delete()
        blink.reset()
        state.update { it.copy(photo = null, stage = BlinkDetector.Stage.NO_FACE, message = null) }
    }

    fun submit() {
        val photo = state.value.photo ?: return
        if (state.value.working) return
        viewModelScope.launch {
            if (punchOut) {
                state.update { it.copy(working = true, workingText = R.string.punch_out_working) }
                handle(sessionManager.punchOut(photo))
                return@launch
            }
            state.update { it.copy(working = true, workingText = R.string.punch_getting_location) }
            val location = (fix ?: viewModelScope.async { collector.bestFix(50f, 30_000) }).await()
                ?: collector.bestFix(50f, 15_000)
            if (location == null) {
                fix = null
                state.update { it.copy(working = false, message = R.string.punch_location_failed, messageIsError = true) }
                start(false)
                return@launch
            }
            val weak = location.accuracy > 50f
            state.update { it.copy(workingText = R.string.punch_submitting, weakAccuracyM = if (weak) location.accuracy.toInt() else null) }
            handle(sessionManager.punchIn(photo, location, FaceCheck(faces = blink.lastFaceCount.coerceAtLeast(1), blinkPassed = blink.passed)))
        }
    }

    private fun handle(result: PunchResult) {
        when (result) {
            is PunchResult.Done -> state.update {
                it.copy(
                    working = false,
                    finished = true,
                    message = if (result.queued) R.string.punch_queued else if (punchOut) R.string.punch_success_out else R.string.punch_success_in,
                    messageIsError = false,
                )
            }
            is PunchResult.Blocked -> state.update { it.copy(working = false, message = result.message, messageIsError = true) }
            is PunchResult.Failed -> state.update {
                it.copy(
                    working = false,
                    message = ErrorMessages.forError(result.error),
                    messageIsError = true,
                    updateRequired = result.error.code == "APP_VERSION_UNSUPPORTED",
                    photo = null,
                )
            }
        }
    }
}

@Composable
fun PunchScreen(punchOut: Boolean, onFinished: () -> Unit, onBack: () -> Unit, onUpdateRequired: () -> Unit, vm: PunchViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val controller = remember { CameraController() }
    val status = LocalStatusColors.current
    LaunchedEffect(punchOut) { vm.start(punchOut) }
    LaunchedEffect(state.finished) {
        if (state.finished) {
            kotlinx.coroutines.delay(1_500)
            onFinished()
        }
    }
    LaunchedEffect(state.updateRequired) { if (state.updateRequired) onUpdateRequired() }

    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        BackTopBar(stringResource(if (punchOut) R.string.punch_out_title else R.string.punch_in_title), if (state.working) null else onBack)
        Column(Modifier.padding(horizontal = 20.dp).weight(1f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(
                Modifier.fillMaxWidth().aspectRatio(3f / 4f).clip(RoundedCornerShape(20.dp)),
                contentAlignment = Alignment.Center,
            ) {
                val photo = state.photo
                if (photo != null) {
                    val bmp = remember(photo) { android.graphics.BitmapFactory.decodeFile(photo.absolutePath)?.asImageBitmap() }
                    bmp?.let { Image(it, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize()) }
                } else if (!state.cameraError) {
                    CameraPreview(
                        controller = controller,
                        front = true,
                        faceDetection = true,
                        onFaces = vm::onFaces,
                        onError = { vm.onCameraError() },
                        modifier = Modifier.fillMaxSize(),
                    )
                }
            }
            val (hint, ok) = when {
                state.cameraError -> R.string.punch_camera_error to false
                state.photo != null -> null to true
                else -> when (state.stage) {
                    BlinkDetector.Stage.NO_FACE -> R.string.face_no_face to false
                    BlinkDetector.Stage.MULTIPLE_FACES -> R.string.face_multiple to false
                    BlinkDetector.Stage.LOOK_AT_CAMERA -> R.string.face_look to false
                    BlinkDetector.Stage.BLINK_NOW -> R.string.face_blink to false
                    BlinkDetector.Stage.PASSED -> R.string.face_passed to true
                }
            }
            hint?.let { StatusBanner(stringResource(it), if (ok) status.okContainer else MaterialTheme.colorScheme.surfaceVariant, MaterialTheme.colorScheme.onSurface, Icons.Filled.Face) }
            state.weakAccuracyM?.let { StatusBanner(stringResource(R.string.punch_location_weak, it), status.warnContainer, MaterialTheme.colorScheme.onSurface, Icons.Filled.Warning) }
            state.workingText?.takeIf { state.working }?.let { Text(stringResource(it), style = MaterialTheme.typography.bodyLarge) }
            state.message?.let {
                StatusBanner(stringResource(it), if (state.messageIsError) status.badContainer else status.okContainer, MaterialTheme.colorScheme.onSurface, if (state.messageIsError) Icons.Filled.Warning else Icons.Filled.Info)
            }
        }
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (state.photo == null) {
                PrimaryButton(
                    stringResource(R.string.punch_take_photo),
                    onClick = { controller.capture(vm.newCaptureFile(), vm::onCaptured) { vm.onCameraError() } },
                    enabled = state.stage == BlinkDetector.Stage.PASSED && !state.cameraError,
                )
            } else if (!state.finished) {
                PrimaryButton(
                    stringResource(if (punchOut) R.string.punch_out_confirm else R.string.home_punch_in),
                    onClick = vm::submit,
                    loading = state.working,
                )
                SecondaryButton(stringResource(R.string.punch_retake), onClick = vm::retake, enabled = !state.working)
            }
        }
    }
}
