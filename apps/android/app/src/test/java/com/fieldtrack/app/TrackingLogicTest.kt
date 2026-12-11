package com.fieldtrack.app

import com.fieldtrack.app.core.database.KmPoint
import com.fieldtrack.app.core.network.AppJson
import com.fieldtrack.app.core.network.BatchResult
import com.fieldtrack.app.core.network.Envelope
import com.fieldtrack.app.core.network.MobileConfig
import com.fieldtrack.app.domain.ErrorMessages
import com.fieldtrack.app.domain.Validators
import com.fieldtrack.app.feature.attendance.BlinkDetector
import com.fieldtrack.app.tracking.AdaptiveRateController
import com.fieldtrack.app.tracking.KmEstimator
import com.fieldtrack.app.tracking.PointFilter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PointFilterTest {
    @Test fun rejectsNullIsland() = assertEquals(PointFilter.Verdict.DISCARD_INVALID, PointFilter.classify(0.0, 0.0, 5.0, 50))
    @Test fun rejectsOutOfRange() = assertEquals(PointFilter.Verdict.DISCARD_INVALID, PointFilter.classify(91.0, 10.0, 5.0, 50))
    @Test fun flagsLowAccuracy() = assertEquals(PointFilter.Verdict.STORE_LOW_ACCURACY, PointFilter.classify(28.6, 77.2, 80.0, 50))
    @Test fun flagsMissingAccuracy() = assertEquals(PointFilter.Verdict.STORE_LOW_ACCURACY, PointFilter.classify(28.6, 77.2, null, 50))
    @Test fun keepsGoodFix() = assertEquals(PointFilter.Verdict.STORE, PointFilter.classify(28.6, 77.2, 12.0, 50))
}

class KmEstimatorTest {
    private fun p(lat: Double, lng: Double, t: Long, acc: Double = 10.0, mock: Boolean = false) = KmPoint(lat, lng, acc, t, mock)

    @Test fun sumsStraightLine() {
        // ~111 m per 0.001 deg latitude; 10 steps of 60 s
        val pts = (0..10).map { p(28.600 + it * 0.001, 77.2, it * 60_000L) }
        val m = KmEstimator.totalMetres(pts)
        assertTrue("was $m", m in 1_100.0..1_125.0)
    }

    @Test fun ignoresJitterBelow15m() {
        val pts = (0..20).map { p(28.6 + (it % 2) * 0.00005, 77.2, it * 60_000L) }
        assertEquals(0.0, KmEstimator.totalMetres(pts), 0.001)
    }

    @Test fun ignoresInaccurateAndMockAndJumps() {
        val pts = listOf(
            p(28.600, 77.2, 0),
            p(28.700, 77.2, 60_000, acc = 80.0),
            p(28.700, 77.2, 61_000, mock = true),
            p(29.600, 77.2, 120_000),
            p(28.601, 77.2, 180_000),
        )
        val m = KmEstimator.totalMetres(pts)
        assertTrue("was $m", m in 100.0..120.0)
    }
}

class AdaptiveRateTest {
    @Test fun goesStationaryAfterFiveSlowFixes() {
        val c = AdaptiveRateController()
        repeat(4) { assertFalse(c.onFix(28.6, 77.2, 0.2)) }
        assertTrue(c.onFix(28.6, 77.2, 0.2))
        assertEquals(AdaptiveRateController.Mode.STATIONARY, c.mode)
    }

    @Test fun wakesOnDistanceOrSpeed() {
        val c = AdaptiveRateController()
        repeat(5) { c.onFix(28.6, 77.2, 0.0) }
        assertFalse(c.onFix(28.6002, 77.2, 0.5))
        assertTrue(c.onFix(28.601, 77.2, 0.5))
        assertEquals(AdaptiveRateController.Mode.MOVING, c.mode)
        repeat(5) { c.onFix(28.601, 77.2, 0.0) }
        assertTrue(c.onFix(28.601, 77.2, 3.0))
    }

    @Test fun neverBelow30Seconds() {
        assertEquals(30, AdaptiveRateController.intervalSec(AdaptiveRateController.Mode.MOVING, 10, 180))
        assertEquals(180, AdaptiveRateController.intervalSec(AdaptiveRateController.Mode.STATIONARY, 60, 180))
    }
}

class BlinkDetectorTest {
    @Test fun requiresOpenClosedOpen() {
        val b = BlinkDetector()
        assertEquals(BlinkDetector.Stage.NO_FACE, b.onFrame(0, null, null))
        assertEquals(BlinkDetector.Stage.BLINK_NOW, b.onFrame(1, 0.9f, 0.9f))
        assertEquals(BlinkDetector.Stage.BLINK_NOW, b.onFrame(1, 0.1f, 0.1f))
        assertEquals(BlinkDetector.Stage.PASSED, b.onFrame(1, 0.95f, 0.9f))
        assertTrue(b.passed)
    }

    @Test fun staticPhotoNeverPasses() {
        val b = BlinkDetector()
        repeat(50) { b.onFrame(1, 0.9f, 0.9f) }
        assertFalse(b.passed)
    }

    @Test fun multipleFacesBlocked() {
        val b = BlinkDetector()
        assertEquals(BlinkDetector.Stage.MULTIPLE_FACES, b.onFrame(2, 0.9f, 0.9f))
    }
}

class ValidatorsTest {
    @Test fun employeeCode() {
        assertTrue(Validators.isValidEmployeeCode(Validators.normaliseEmployeeCode("  emp-001 ")))
        assertFalse(Validators.isValidEmployeeCode("AB"))
        assertFalse(Validators.isValidEmployeeCode("EMP 001"))
    }

    @Test fun phoneAndPassword() {
        assertTrue(Validators.isValidPhone("9876543210"))
        assertFalse(Validators.isValidPhone("5876543210"))
        assertFalse(Validators.isValidPhone("98765"))
        assertTrue(Validators.isValidPassword("abcd1234"))
        assertFalse(Validators.isValidPassword("short"))
    }
}

class ContractParsingTest {
    @Test fun parsesConfigWithUnknownKeys() {
        val raw = """{"success":true,"data":{"trackingIntervalSec":90,"stationaryIntervalSec":240,"minDisplacementM":20,"uploadIntervalSec":120,"maxBatchSize":200,"maxAccuracyM":50,"shiftStart":"09:30","shiftEnd":"18:30","autoPunchOutAt":"21:00","selfieRequiredOnPunchOut":true,"visitRadiusM":100,"minSupportedVersionCode":3,"mockPackageList":["com.x.fake"],"consentVersion":"2","futureKey":1}}"""
        val env = AppJson.decodeFromString(Envelope.serializer(MobileConfig.serializer()), raw)
        val cfg = env.data!!
        assertEquals(90, cfg.trackingIntervalSec)
        assertEquals("2", cfg.consentVersion)
        assertEquals(listOf("com.x.fake"), cfg.mockPackageList)
        assertTrue(cfg.selfieRequiredOnPunchOut)
    }

    @Test fun parsesErrorEnvelope() {
        val raw = """{"success":false,"error":{"code":"DEVICE_NOT_BOUND","message":"x"}}"""
        val env = AppJson.decodeFromString(Envelope.serializer(BatchResult.serializer()), raw)
        assertEquals("DEVICE_NOT_BOUND", env.error?.code)
    }

    @Test fun parsesBatchResult() {
        val raw = """{"success":true,"data":{"accepted":["a"],"duplicates":["b"],"rejected":[{"id":"c","code":"TOO_OLD"}]}}"""
        val r = AppJson.decodeFromString(Envelope.serializer(BatchResult.serializer()), raw).data!!
        assertEquals(listOf("a"), r.accepted)
        assertEquals("TOO_OLD", r.rejected.single().code)
    }
}

class ErrorMessagesTest {
    @Test fun knownCodesHaveDedicatedText() {
        val generic = ErrorMessages.forCode("SOMETHING_NEW")
        listOf("INVALID_CREDENTIALS", "ACCOUNT_LOCKED", "DEVICE_NOT_BOUND", "ALREADY_ON_DUTY", "SESSION_NOT_OPEN", "MOCK_LOCATION",
            "APP_VERSION_UNSUPPORTED", "STORAGE_UNAVAILABLE", "RATE_LIMITED", "VALIDATION_FAILED").forEach {
            assertNotEquals(it, generic, ErrorMessages.forCode(it))
        }
    }
}
