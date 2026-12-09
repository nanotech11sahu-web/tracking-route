package com.fieldtrack.app.core.logging

import android.content.Context
import android.util.Log
import timber.log.Timber
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

/** Small rotating file log (2 x 512 KB) for support. No location coordinates are written by app code at INFO level. */
class FileLogTree(context: Context) : Timber.Tree() {
    private val dir = File(context.cacheDir, "logs").apply { mkdirs() }
    private val current = File(dir, "fieldtrack.log")
    private val previous = File(dir, "fieldtrack.1.log")
    private val executor = Executors.newSingleThreadExecutor()
    private val format = SimpleDateFormat("MM-dd HH:mm:ss.SSS", Locale.US)

    override fun isLoggable(tag: String?, priority: Int) = priority >= Log.INFO

    override fun log(priority: Int, tag: String?, message: String, t: Throwable?) {
        val line = "${format.format(Date())} ${level(priority)}/${tag ?: "FT"}: $message${t?.let { "\n" + Log.getStackTraceString(it) } ?: ""}\n"
        executor.execute {
            runCatching {
                if (current.length() > MAX_BYTES) {
                    previous.delete()
                    current.renameTo(previous)
                }
                current.appendText(line)
            }
        }
    }

    private fun level(p: Int) = when (p) {
        Log.WARN -> "W"
        Log.ERROR -> "E"
        Log.ASSERT -> "A"
        else -> "I"
    }

    companion object {
        private const val MAX_BYTES = 512 * 1024L

        /** Concatenates both log files into one shareable file. */
        fun export(context: Context): File {
            val dir = File(context.cacheDir, "logs")
            val out = File(dir, "fieldtrack-support.txt")
            out.writeText("")
            listOf(File(dir, "fieldtrack.1.log"), File(dir, "fieldtrack.log")).filter { it.exists() }.forEach { out.appendText(it.readText()) }
            return out
        }
    }
}
