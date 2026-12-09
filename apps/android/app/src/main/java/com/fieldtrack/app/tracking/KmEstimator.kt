package com.fieldtrack.app.tracking

import com.fieldtrack.app.core.database.KmPoint
import com.fieldtrack.app.core.util.Geo

/**
 * Display-only distance. Uses fixes with accuracy <= 30 m, ignores moves under 15 m (jitter)
 * and moves implying more than 150 km/h (jumps). The server figure is the official one.
 */
object KmEstimator {
    const val MAX_ACCURACY_M = 30.0
    const val MIN_MOVE_M = 15.0
    const val MAX_SPEED_MPS = 150.0 / 3.6

    fun totalMetres(points: List<KmPoint>): Double {
        var total = 0.0
        var anchor: KmPoint? = null
        for (p in points) {
            if (p.isMock) continue
            val acc = p.accuracyM ?: continue
            if (acc > MAX_ACCURACY_M || !Geo.isValidCoordinate(p.lat, p.lng)) continue
            val a = anchor
            if (a == null) {
                anchor = p
                continue
            }
            val d = Geo.haversine(a.lat, a.lng, p.lat, p.lng)
            if (d < MIN_MOVE_M) continue
            val dt = (p.recordedAt - a.recordedAt) / 1000.0
            if (dt <= 0 || d / dt > MAX_SPEED_MPS) continue
            total += d
            anchor = p
        }
        return total
    }
}
