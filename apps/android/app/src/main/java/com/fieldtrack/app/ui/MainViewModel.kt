package com.fieldtrack.app.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.fieldtrack.app.BuildConfig
import com.fieldtrack.app.core.device.DeviceStateCollector
import com.fieldtrack.app.core.network.AuthEvents
import com.fieldtrack.app.core.network.AuthSignal
import com.fieldtrack.app.core.permissions.PermissionChecker
import com.fieldtrack.app.core.prefs.AppPrefs
import com.fieldtrack.app.core.security.IntegrityChecker
import com.fieldtrack.app.domain.AuthRepository
import com.fieldtrack.app.domain.ProfileRepository
import com.fieldtrack.app.domain.SessionManager
import com.fieldtrack.app.feature.update.AppUpdater
import com.fieldtrack.app.tracking.TrackingNotifications
import com.fieldtrack.app.tracking.TrackingService
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import javax.inject.Inject

object Routes {
    const val SPLASH = "splash"
    const val LOGIN = "login"
    const val CONSENT = "consent"
    const val WIZARD = "wizard"
    const val CHECKLIST = "checklist"
    const val HOME = "home"
    const val PUNCH_IN = "punch_in"
    const val PUNCH_OUT_SELFIE = "punch_out_selfie"
    const val VISIT_IN = "visit_in"
    const val VISIT_OUT = "visit_out"
    const val TODAY = "today"
    const val SETTINGS = "settings"
    const val DEBUG = "debug"
    const val UPDATE = "update"
    const val TAMPERED = "tampered"
}

sealed interface NavCommand {
    data class ResetTo(val route: String) : NavCommand
    data class Push(val route: String) : NavCommand
}

@HiltViewModel
class MainViewModel @Inject constructor(
    private val prefs: AppPrefs,
    private val auth: AuthRepository,
    private val profile: ProfileRepository,
    private val sessionManager: SessionManager,
    private val updater: AppUpdater,
    private val permissions: PermissionChecker,
    private val integrity: IntegrityChecker,
    private val deviceState: DeviceStateCollector,
    private val notifications: TrackingNotifications,
    authEvents: AuthEvents,
) : ViewModel() {

    val theme = prefs.theme

    private val _commands = Channel<NavCommand>(Channel.BUFFERED)
    val commands = _commands.receiveAsFlow()

    private val _reauth = MutableStateFlow(false)
    val reauth = _reauth.asStateFlow()

    private var routed = false
    private var pendingDestination: String? = null

    init {
        viewModelScope.launch {
            authEvents.signals.collect { signal ->
                when (signal) {
                    AuthSignal.LOGGED_OUT -> _commands.send(NavCommand.ResetTo(Routes.LOGIN))
                    AuthSignal.DEVICE_UNBOUND -> {
                        sessionManager.onServerClosedSession(null, notify = false)
                        auth.forceSignOut()
                        _commands.send(NavCommand.ResetTo(Routes.LOGIN))
                    }
                    AuthSignal.UPDATE_REQUIRED -> _commands.send(NavCommand.ResetTo(Routes.UPDATE))
                    AuthSignal.AUTH_EXPIRED -> notifications.showReauth()
                }
            }
        }
        viewModelScope.launch { route() }
    }

    /** Decides the first screen, then refreshes from the server and re-routes if something changed. */
    private suspend fun route() {
        _commands.send(NavCommand.ResetTo(localDestination()))
        routed = true
        pendingDestination?.let { onNotificationDestination(it) }
        if (!auth.isSignedIn() || !deviceState.isOnline()) return
        withTimeoutOrNull(30_000) {
            profile.refresh()
            updater.check(notify = false)
            sessionManager.reconcile()
        }
        val again = localDestination()
        if (again != Routes.HOME) _commands.send(NavCommand.ResetTo(again))
    }

    suspend fun localDestination(): String {
        if (integrity.signatureMismatch) return Routes.TAMPERED
        val cfg = prefs.currentConfig()
        val update = prefs.availableUpdate.first()
        if (updater.isMandatory(update, cfg.minSupportedVersionCode)) return Routes.UPDATE
        if (!auth.isSignedIn()) return Routes.LOGIN
        if (prefs.currentSession() != null) return Routes.HOME
        if (profile.needsConsent()) return Routes.CONSENT
        if (!permissions.snapshot().allMandatory) {
            return if (prefs.setupDone.first()) Routes.CHECKLIST else Routes.WIZARD
        }
        return Routes.HOME
    }

    fun onAppResumed() {
        viewModelScope.launch {
            if (prefs.currentSession() != null && !TrackingService.isRunning && permissions.snapshot().canTrack) sessionManager.resumeTracking()
            _reauth.value = prefs.authExpired.first()
        }
    }

    fun onNotificationDestination(destination: String) {
        if (!routed) {
            pendingDestination = destination
            return
        }
        pendingDestination = null
        viewModelScope.launch {
            when (destination) {
                TrackingNotifications.DEST_VISIT -> if (prefs.currentSession() != null) _commands.send(NavCommand.Push(Routes.VISIT_IN))
                TrackingNotifications.DEST_RESUME -> sessionManager.resumeTracking()
                TrackingNotifications.DEST_LOGIN -> _commands.send(NavCommand.Push(Routes.LOGIN))
            }
        }
    }

    val isDebugBuild: Boolean get() = BuildConfig.DEBUG
}
