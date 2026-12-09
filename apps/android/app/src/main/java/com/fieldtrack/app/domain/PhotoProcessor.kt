package com.fieldtrack.app.domain

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import androidx.exifinterface.media.ExifInterface
import com.fieldtrack.app.core.util.Ids
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import javax.inject.Inject
import javax.inject.Singleton

/** Re-encodes a camera capture as a JPEG of at most 500 KB. Re-encoding drops all EXIF; only the timestamp is written back. */
@Singleton
class PhotoProcessor @Inject constructor(@ApplicationContext private val context: Context) {

    private val dir: File get() = File(context.filesDir, "photos").apply { mkdirs() }

    fun newCaptureFile(): File = File(context.cacheDir, "capture-${Ids.uuid()}.jpg")

    suspend fun compress(source: File, maxBytes: Int = MAX_BYTES, maxSide: Int = 1280): File = withContext(Dispatchers.IO) {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(source.absolutePath, bounds)
        var sample = 1
        while (bounds.outWidth / sample > maxSide * 2 || bounds.outHeight / sample > maxSide * 2) sample *= 2
        val decoded = BitmapFactory.decodeFile(source.absolutePath, BitmapFactory.Options().apply { inSampleSize = sample })
            ?: error("Photo could not be decoded")
        val rotated = rotate(decoded, ExifInterface(source.absolutePath).rotationDegrees)
        val scaled = scale(rotated, maxSide)
        var quality = 85
        var bytes: ByteArray
        var current = scaled
        while (true) {
            bytes = ByteArrayOutputStream().use { out ->
                current.compress(Bitmap.CompressFormat.JPEG, quality, out)
                out.toByteArray()
            }
            if (bytes.size <= maxBytes) break
            if (quality > 45) quality -= 10 else current = scale(current, (maxOf(current.width, current.height) * 0.8).toInt())
        }
        val out = File(dir, "${Ids.uuid()}.jpg")
        out.writeBytes(bytes)
        runCatching {
            ExifInterface(out.absolutePath).apply {
                setAttribute(ExifInterface.TAG_DATETIME, SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.US).format(Date()))
                saveAttributes()
            }
        }
        source.delete()
        out
    }

    private fun rotate(bitmap: Bitmap, degrees: Int): Bitmap {
        if (degrees == 0) return bitmap
        val m = Matrix().apply { postRotate(degrees.toFloat()) }
        return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, m, true)
    }

    private fun scale(bitmap: Bitmap, maxSide: Int): Bitmap {
        val longest = maxOf(bitmap.width, bitmap.height)
        if (longest <= maxSide) return bitmap
        val f = maxSide.toFloat() / longest
        return Bitmap.createScaledBitmap(bitmap, (bitmap.width * f).toInt(), (bitmap.height * f).toInt(), true)
    }

    companion object {
        const val MAX_BYTES = 500 * 1024
    }
}
