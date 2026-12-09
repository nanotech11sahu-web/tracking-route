package com.fieldtrack.app.tracking

import com.fieldtrack.app.core.util.Geo

/**
 * Moving: config.trackingIntervalSec, high accuracy.
 * Stationary (speed < 1 m/s for 5 consecutive fixes): config.stationaryIntervalSec, balanced power.
 * Back to moving on the first fix > 50 m from the stationary anchor or speed > 2 m/s.
 */
class AdaptiveRateController(
    private val stationaryAfterFixes: Int = 5,
    private val stationarySpeedMps: Double = 1.0,
    private val wakeSpeedMps: Double = 2.0,
    private val wakeDistanceM: Double = 50.0,
) {
    enum class Mode { MOVING, STATIONARY }

    var mode: Mode = Mode.MOVING
        private set
    private var slowCount = 0
    private var anchorLat = 0.0
    private var anchorLng = 0.0

    /** Feed each accepted fix; returns true when the mode changed (the caller must re-request updates). */
    fun onFix(lat: Double, lng: Double, speedMps: Double?): Boolean {
        val speed = speedMps ?: 0.0
        return when (mode) {
            Mode.MOVING -> {
                if (speed < stationarySpeedMps) slowCount++ else slowCount = 0
                if (slowCount >= stationaryAfterFixes) {
                    mode = Mode.STATIONARY
                    anchorLat = lat
                    anchorLng = lng
                    slowCount = 0
                    true
                } else false
            }
            Mode.STATIONARY -> {
                val moved = Geo.haversine(anchorLat, anchorLng, lat, lng)
                if (speed > wakeSpeedMps || moved > wakeDistanceM) {
                    mode = Mode.MOVING
                    slowCount = 0
                    true
                } else false
            }
        }
    }

    fun reset() {
        mode = Mode.MOVING
        slowCount = 0
    }

    companion object {
        const val MIN_INTERVAL_SEC = 30

        fun intervalSec(mode: Mode, trackingIntervalSec: Int, stationaryIntervalSec: Int): Int =
            (if (mode == Mode.MOVING) trackingIntervalSec else stationaryIntervalSec).coerceAtLeast(MIN_INTERVAL_SEC)
    }
}
