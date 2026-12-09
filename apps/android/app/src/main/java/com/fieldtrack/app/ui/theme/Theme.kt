package com.fieldtrack.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.fieldtrack.app.core.prefs.ThemeMode

@Immutable
data class StatusColors(val ok: Color, val onOk: Color, val warn: Color, val onWarn: Color, val bad: Color, val onBad: Color, val okContainer: Color, val warnContainer: Color, val badContainer: Color)

val LocalStatusColors = staticCompositionLocalOf {
    StatusColors(Color(0xFF0B6E4F), Color.White, Color(0xFFB26A00), Color.White, Color(0xFFB3261E), Color.White, Color(0xFFD7F2E6), Color(0xFFFFE8C2), Color(0xFFFADBD8))
}

private val LightColors = lightColorScheme(
    primary = Color(0xFF0B6E4F),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFBDEBD6),
    onPrimaryContainer = Color(0xFF002116),
    secondary = Color(0xFF3F5F55),
    background = Color(0xFFF7F8F6),
    surface = Color(0xFFFFFFFF),
    surfaceVariant = Color(0xFFE6ECE8),
    onSurfaceVariant = Color(0xFF414944),
    outline = Color(0xFFC3CBC6),
    error = Color(0xFFB3261E),
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF5FD3A6),
    onPrimary = Color(0xFF003827),
    primaryContainer = Color(0xFF00513A),
    onPrimaryContainer = Color(0xFFBDEBD6),
    secondary = Color(0xFFA6CCBF),
    background = Color(0xFF101412),
    surface = Color(0xFF171C19),
    surfaceVariant = Color(0xFF29302C),
    onSurfaceVariant = Color(0xFFC0C9C3),
    outline = Color(0xFF3E4742),
    error = Color(0xFFF2B8B5),
)

private val LightStatus = StatusColors(
    ok = Color(0xFF0B6E4F), onOk = Color.White, warn = Color(0xFF9A5B00), onWarn = Color.White, bad = Color(0xFFB3261E), onBad = Color.White,
    okContainer = Color(0xFFD7F2E6), warnContainer = Color(0xFFFFE8C2), badContainer = Color(0xFFFADBD8),
)
private val DarkStatus = StatusColors(
    ok = Color(0xFF5FD3A6), onOk = Color(0xFF003827), warn = Color(0xFFFFB95C), onWarn = Color(0xFF452B00), bad = Color(0xFFF2B8B5), onBad = Color(0xFF601410),
    okContainer = Color(0xFF0F3B2C), warnContainer = Color(0xFF4A3200), badContainer = Color(0xFF5C1D19),
)

private val AppTypography = Typography().let { t ->
    t.copy(
        headlineMedium = t.headlineMedium.copy(fontWeight = FontWeight.SemiBold),
        titleLarge = t.titleLarge.copy(fontWeight = FontWeight.SemiBold),
        titleMedium = t.titleMedium.copy(fontWeight = FontWeight.SemiBold),
        bodyLarge = TextStyle(fontSize = 17.sp, lineHeight = 24.sp),
        bodyMedium = TextStyle(fontSize = 15.sp, lineHeight = 21.sp),
        labelLarge = t.labelLarge.copy(fontSize = 16.sp, fontWeight = FontWeight.SemiBold),
    )
}

@Composable
fun FieldTrackTheme(mode: ThemeMode = ThemeMode.SYSTEM, content: @Composable () -> Unit) {
    val dark = when (mode) {
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
        ThemeMode.LIGHT -> false
        ThemeMode.DARK -> true
    }
    androidx.compose.runtime.CompositionLocalProvider(LocalStatusColors provides if (dark) DarkStatus else LightStatus) {
        MaterialTheme(colorScheme = if (dark) DarkColors else LightColors, typography = AppTypography, content = content)
    }
}
