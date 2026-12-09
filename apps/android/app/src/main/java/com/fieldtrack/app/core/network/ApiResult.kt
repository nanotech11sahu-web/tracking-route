package com.fieldtrack.app.core.network

import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import retrofit2.Response
import java.io.IOException

sealed interface ApiResult<out T> {
    data class Success<T>(val data: T) : ApiResult<T>
    data class Failure(val error: ApiError) : ApiResult<Nothing>
}

data class ApiError(
    val code: String,
    val message: String,
    val httpStatus: Int = 0,
    val details: List<FieldErrorDto> = emptyList(),
) {
    val isNetwork: Boolean get() = code == CODE_NETWORK
    val isServerSide: Boolean get() = httpStatus >= 500 || code == "DB_NOT_READY" || code == "INTERNAL"

    /** True when sending the same request later may succeed. */
    val isRetryable: Boolean
        get() = isNetwork || isServerSide || code in RETRYABLE_CODES || httpStatus == 401 || httpStatus == 408

    companion object {
        const val CODE_NETWORK = "NETWORK"
        const val CODE_PARSE = "PARSE"
        val RETRYABLE_CODES = setOf("STORAGE_UNAVAILABLE", "RATE_LIMITED", "IDEMPOTENCY_IN_PROGRESS", "UNAUTHENTICATED")
    }
}

inline fun <T> ApiResult<T>.onSuccess(block: (T) -> Unit): ApiResult<T> {
    if (this is ApiResult.Success) block(data)
    return this
}

fun <T> ApiResult<T>.getOrNull(): T? = (this as? ApiResult.Success)?.data

private val errorJson = Json { ignoreUnknownKeys = true; isLenient = true }

suspend fun <T> safeCall(call: suspend () -> Response<Envelope<T>>): ApiResult<T> {
    return try {
        val response = call()
        val body = response.body()
        if (response.isSuccessful && body != null && body.success) {
            @Suppress("UNCHECKED_CAST")
            ApiResult.Success(body.data as T)
        } else {
            ApiResult.Failure(parseError(response))
        }
    } catch (e: CancellationException) {
        throw e
    } catch (e: IOException) {
        ApiResult.Failure(ApiError(ApiError.CODE_NETWORK, e.message ?: "Network error"))
    } catch (e: Exception) {
        ApiResult.Failure(ApiError(ApiError.CODE_PARSE, e.message ?: "Unexpected response"))
    }
}

private fun parseError(response: Response<*>): ApiError {
    val raw = runCatching { response.errorBody()?.string() }.getOrNull()
    val parsed = raw?.let { runCatching { errorJson.decodeFromString(Envelope.serializer(JsonElement.serializer()), it) }.getOrNull() }
    val err = parsed?.error
    val fallbackCode = when (response.code()) {
        401 -> "UNAUTHENTICATED"
        403 -> "FORBIDDEN"
        404 -> "NOT_FOUND"
        413 -> "FILE_TOO_LARGE"
        429 -> "RATE_LIMITED"
        in 500..599 -> "INTERNAL"
        else -> "VALIDATION_FAILED"
    }
    return ApiError(
        code = err?.code ?: fallbackCode,
        message = err?.message ?: response.message(),
        httpStatus = response.code(),
        details = err?.details.orEmpty(),
    )
}
