package com.fieldtrack.app.tracking

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import javax.inject.Inject
import javax.inject.Singleton

data class TrackingState(
    val running: Boolean = false,
    val gpsEnabled: Boolean = true,
    val online: Boolean = true,
    val lastAccuracyM: Double? = null,
    val lastFixAt: Long? = null,
    val pendingPoints: Int = 0,
)

/** Live, in-process view of the tracking service for the UI. */
@Singleton
class TrackingStatus @Inject constructor() {
    private val _state = MutableStateFlow(TrackingState(running = TrackingService.isRunning))
    val state: StateFlow<TrackingState> = _state.asStateFlow()

    fun setRunning(value: Boolean) = _state.update { it.copy(running = value) }
    fun setGpsEnabled(value: Boolean) = _state.update { it.copy(gpsEnabled = value) }
    fun setOnline(value: Boolean) = _state.update { it.copy(online = value) }
    fun setPending(value: Int) = _state.update { it.copy(pendingPoints = value) }
    fun onFix(accuracyM: Double, at: Long) = _state.update { it.copy(lastAccuracyM = accuracyM, lastFixAt = at) }
}
