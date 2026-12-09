package com.fieldtrack.app.tracking

import com.fieldtrack.app.core.util.Geo

/** Every fix is stored; this only decides whether a fix is usable at all and whether it is flagged low-accuracy. */
object PointFilter {
    enum class Verdict { STORE, STORE_LOW_ACCURACY, DISCARD_INVALID }

    fun classify(lat: Double, lng: Double, accuracyM: Double?, maxAccuracyM: Int): Verdict = when {
        !Geo.isValidCoordinate(lat, lng) -> Verdict.DISCARD_INVALID
        accuracyM == null || accuracyM > maxAccuracyM -> Verdict.STORE_LOW_ACCURACY
        else -> Verdict.STORE
    }
}
