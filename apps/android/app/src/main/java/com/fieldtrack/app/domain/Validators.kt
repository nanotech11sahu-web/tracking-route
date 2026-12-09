package com.fieldtrack.app.domain

object Validators {
    private val employeeCode = Regex("^[A-Z0-9-]{3,20}$")
    private val phone = Regex("^[6-9]\\d{9}$")

    fun normaliseEmployeeCode(raw: String): String = raw.trim().uppercase()
    fun isValidEmployeeCode(code: String): Boolean = employeeCode.matches(code)
    fun isValidPassword(password: String): Boolean = password.length in 8..64
    fun isValidPhone(value: String): Boolean = phone.matches(value.trim())
    fun isValidClientName(value: String): Boolean = value.trim().length in 2..100
    fun isValidNote(value: String): Boolean = value.length <= 500
}
