package com.fieldtrack.app.tracking

import android.annotation.SuppressLint
import android.content.Context
import android.location.Location
import android.os.Build
import android.os.Looper
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.delay
import javax.inject.Inject
import javax.inject.Singleton

val Location.mock: Boolean
    get() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) isMock else @Suppress("DEPRECATION") isFromMockProvider

@Singleton
class LocationCollector @Inject constructor(@ApplicationContext context: Context) {

    private val client: FusedLocationProviderClient = LocationServices.getFusedLocationProviderClient(context)

    /** Continuous updates. Interval never below 30 s; the OS may batch deliveries up to one interval. */
    @SuppressLint("MissingPermission")
    fun updates(intervalSec: Int, highAccuracy: Boolean, minDisplacementM: Float): Flow<Location> = callbackFlow {
        val intervalMs = intervalSec.coerceAtLeast(AdaptiveRateController.MIN_INTERVAL_SEC) * 1000L
        val request = LocationRequest.Builder(if (highAccuracy) Priority.PRIORITY_HIGH_ACCURACY else Priority.PRIORITY_BALANCED_POWER_ACCURACY, intervalMs)
            .setMinUpdateIntervalMillis(intervalMs / 2)
            .setMaxUpdateDelayMillis(intervalMs)
            .setMinUpdateDistanceMeters(if (highAccuracy) 0f else minDisplacementM)
            .setWaitForAccurateLocation(true)
            .build()
        val callback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                result.locations.forEach { trySend(it) }
            }
        }
        client.requestLocationUpdates(request, callback, Looper.getMainLooper()).await()
        awaitClose { client.removeLocationUpdates(callback) }
    }

    /**
     * Best fix within [timeoutMs]: stops early once accuracy <= [targetAccuracyM].
     * Returns the most accurate fix seen, or null if none arrived.
     */
    @SuppressLint("MissingPermission")
    suspend fun bestFix(targetAccuracyM: Float = 50f, timeoutMs: Long = 30_000): Location? {
        var best: Location? = null
        withTimeoutOrNull(timeoutMs) {
            while (true) {
                val cts = CancellationTokenSource()
                val fix = runCatching {
                    client.getCurrentLocation(
                        CurrentLocationRequest.Builder()
                            .setPriority(Priority.PRIORITY_HIGH_ACCURACY)
                            .setMaxUpdateAgeMillis(0)
                            .setDurationMillis(timeoutMs)
                            .build(),
                        cts.token,
                    ).await()
                }.getOrNull()
                if (fix != null && (best == null || fix.accuracy < best!!.accuracy)) best = fix
                if (best != null && best!!.accuracy <= targetAccuracyM) break
                delay(2_000)
            }
        }
        return best
    }
}
