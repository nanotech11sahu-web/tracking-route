package com.fieldtrack.app.core.util

import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

object TimeUtil {
    private val hhmm = DateTimeFormatter.ofPattern("HH:mm")

    fun parseHhMm(value: String?): LocalTime? = value?.let { runCatching { LocalTime.parse(it, hhmm) }.getOrNull() }

    /** Next occurrence of [time] today (or null if it already passed today). */
    fun todayAt(time: LocalTime, zone: ZoneId = ZoneId.systemDefault(), now: Long = System.currentTimeMillis()): Long? {
        val at = LocalDateTime.of(LocalDate.now(zone), time).atZone(zone).toInstant().toEpochMilli()
        return if (at > now) at else null
    }

    fun startOfToday(zone: ZoneId = ZoneId.systemDefault()): Long = LocalDate.now(zone).atStartOfDay(zone).toInstant().toEpochMilli()

    fun isoToMillis(iso: String?): Long? = iso?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() }

    fun formatDuration(ms: Long): String {
        val totalMin = (ms / 60_000).coerceAtLeast(0)
        return String.format(Locale.ROOT, "%d:%02d", totalMin / 60, totalMin % 60)
    }

    fun formatClock(millis: Long, zone: ZoneId = ZoneId.systemDefault()): String =
        Instant.ofEpochMilli(millis).atZone(zone).toLocalTime().format(DateTimeFormatter.ofPattern("hh:mm a", Locale.getDefault()))

    fun formatDay(millis: Long, zone: ZoneId = ZoneId.systemDefault()): String =
        Instant.ofEpochMilli(millis).atZone(zone).toLocalDate().format(DateTimeFormatter.ofPattern("EEE, d MMM", Locale.getDefault()))

    fun isoDate(date: LocalDate): String = date.format(DateTimeFormatter.ISO_LOCAL_DATE)
}
