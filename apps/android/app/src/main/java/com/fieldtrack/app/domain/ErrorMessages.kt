package com.fieldtrack.app.domain

import androidx.annotation.StringRes
import com.fieldtrack.app.R
import com.fieldtrack.app.core.network.ApiError

/** Maps server error codes to localised text. Raw server messages are never shown for known codes. */
object ErrorMessages {
    @StringRes
    fun forCode(code: String): Int = when (code) {
        "INVALID_CREDENTIALS" -> R.string.error_INVALID_CREDENTIALS
        "ACCOUNT_LOCKED" -> R.string.error_ACCOUNT_LOCKED
        "ACCOUNT_INACTIVE" -> R.string.error_ACCOUNT_INACTIVE
        "DEVICE_NOT_BOUND" -> R.string.error_DEVICE_NOT_BOUND
        "ALREADY_ON_DUTY" -> R.string.error_ALREADY_ON_DUTY
        "SESSION_NOT_OPEN" -> R.string.error_SESSION_NOT_OPEN
        "MOCK_LOCATION" -> R.string.error_MOCK_LOCATION
        "APP_VERSION_UNSUPPORTED" -> R.string.error_APP_VERSION_UNSUPPORTED
        "STORAGE_UNAVAILABLE" -> R.string.error_STORAGE_UNAVAILABLE
        "RATE_LIMITED" -> R.string.error_RATE_LIMITED
        "VALIDATION_FAILED" -> R.string.error_VALIDATION_FAILED
        "CONSENT_REQUIRED" -> R.string.error_CONSENT_REQUIRED
        "FACE_CHECK_FAILED" -> R.string.error_FACE_CHECK_FAILED
        "RISKY_DEVICE" -> R.string.error_RISKY_DEVICE
        "SIGNATURE_MISMATCH" -> R.string.error_SIGNATURE_MISMATCH
        "INVALID_COORD" -> R.string.error_INVALID_COORD
        "CONFLICT" -> R.string.error_CONFLICT
        "VISIT_OPEN" -> R.string.error_VISIT_OPEN
        "BUSINESS_INACTIVE" -> R.string.error_BUSINESS_INACTIVE
        "DUPLICATE" -> R.string.error_DUPLICATE_MOBILE
        "NOT_FOUND" -> R.string.error_NOT_FOUND
        "FILE_TOO_LARGE" -> R.string.error_FILE_TOO_LARGE
        "UNAUTHENTICATED", "TOKEN_REUSED" -> R.string.error_UNAUTHENTICATED
        ApiError.CODE_NETWORK -> R.string.error_NETWORK
        else -> R.string.error_GENERIC
    }

    @StringRes
    fun forError(error: ApiError): Int = forCode(error.code)
}
