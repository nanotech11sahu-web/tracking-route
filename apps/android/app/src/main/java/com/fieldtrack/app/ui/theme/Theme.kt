package com.fieldtrack.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fieldtrack.app.core.prefs.ThemeMode

@Immutable
data class StatusColors(val ok: Color, val onOk: Color, val warn: Color, val onWarn: Color, val bad: Color, val onBad: Color, val okContainer: Color, val warnContainer: Color, val badContainer: Color)

val LocalStatusColors = staticCompositionLocalOf {
    StatusColors(Color(0xFF15803D), Color.White, Color(0xFFB7791F), Color.White, Color(0xFFC93334), Color.White, Color(0xFFE3F4E8), Color(0xFFFEF3D7), Color(0xFFFBE4E4))
}

/** Extra surfaces the dashboard uses: page canvas, raised cards and hairline borders. */
@Immutable
data class AppSurfaces(val canvas: Color, val surface: Color, val raised: Color, val line: Color, val lineStrong: Color, val accentSoft: Color, val ink3: Color)

val LocalSurfaces = staticCompositionLocalOf {
    AppSurfaces(Color(0xFFEDF0F2), Color(0xFFF8FAFB), Color.White, Color(0xFFDFE3E6), Color(0xFFCDD2D6), Color(0xFFE4EFF0), Color(0xFF75818C))
}

// Same palette as the admin dashboard (apps/dashboard/src/index.css).
private val LightColors = lightColorScheme(
    primary = Color(0xFF0B6E75),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE4EFF0),
    onPrimaryContainer = Color(0xFF0B4F54),
    secondary = Color(0xFF4A5763),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFE6EAED),
    onSecondaryContainer = Color(0xFF15212B),
    background = Color(0xFFEDF0F2),
    onBackground = Color(0xFF15212B),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF15212B),
    surfaceVariant = Color(0xFFF8FAFB),
    onSurfaceVariant = Color(0xFF4A5763),
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color(0xFFF8FAFB),
    surfaceContainer = Color(0xFFF8FAFB),
    surfaceContainerHigh = Color.White,
    surfaceContainerHighest = Color(0xFFEEF1F3),
    outline = Color(0xFFCDD2D6),
    outlineVariant = Color(0xFFDFE3E6),
    error = Color(0xFFC93334),
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF3FB3B8),
    onPrimary = Color(0xFF0B1A1D),
    primaryContainer = Color(0xFF173A3E),
    onPrimaryContainer = Color(0xFFBFE6E8),
    secondary = Color(0xFFA9B6C0),
    onSecondary = Color(0xFF15212B),
    secondaryContainer = Color(0xFF24323B),
    onSecondaryContainer = Color(0xFFE6EDF1),
    background = Color(0xFF0F171D),
    onBackground = Color(0xFFE6EDF1),
    surface = Color(0xFF1B272F),
    onSurface = Color(0xFFE6EDF1),
    surfaceVariant = Color(0xFF151F26),
    onSurfaceVariant = Color(0xFFA9B6C0),
    surfaceContainerLowest = Color(0xFF151F26),
    surfaceContainerLow = Color(0xFF151F26),
    surfaceContainer = Color(0xFF1B272F),
    surfaceContainerHigh = Color(0xFF1B272F),
    surfaceContainerHighest = Color(0xFF24323B),
    outline = Color(0xFF34424C),
    outlineVariant = Color(0xFF26333C),
    error = Color(0xFFF08A8B),
)

private val LightStatus = StatusColors(
    ok = Color(0xFF15803D), onOk = Color.White, warn = Color(0xFFB7791F), onWarn = Color.White, bad = Color(0xFFC93334), onBad = Color.White,
    okContainer = Color(0xFFE3F4E8), warnContainer = Color(0xFFFEF3D7), badContainer = Color(0xFFFBE4E4),
)
private val DarkStatus = StatusColors(
    ok = Color(0xFF3CCB5A), onOk = Color(0xFF052E12), warn = Color(0xFFFBB315), onWarn = Color(0xFF3A2800), bad = Color(0xFFF08A8B), onBad = Color(0xFF4A0E0F),
    okContainer = Color(0xFF12301C), warnContainer = Color(0xFF3A2C0B), badContainer = Color(0xFF3D1A1B),
)

private val LightSurfaces = AppSurfaces(Color(0xFFEDF0F2), Color(0xFFF8FAFB), Color.White, Color(0xFFDFE3E6), Color(0xFFCDD2D6), Color(0xFFE4EFF0), Color(0xFF75818C))
private val DarkSurfaces = AppSurfaces(Color(0xFF0F171D), Color(0xFF151F26), Color(0xFF1B272F), Color(0xFF26333C), Color(0xFF34424C), Color(0xFF173A3E), Color(0xFF7C8A95))

// Type scale follows the dashboard (base 15, small 13, titles 18/22/28).
private val AppTypography = Typography().let { t ->
    t.copy(
        headlineLarge = t.headlineLarge.copy(fontSize = 28.sp, lineHeight = 34.sp, fontWeight = FontWeight.SemiBold),
        headlineMedium = t.headlineMedium.copy(fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.SemiBold),
        headlineSmall = t.headlineSmall.copy(fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold),
        titleLarge = t.titleLarge.copy(fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold),
        titleMedium = t.titleMedium.copy(fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold),
        titleSmall = t.titleSmall.copy(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold),
        bodyLarge = TextStyle(fontSize = 16.sp, lineHeight = 23.sp),
        bodyMedium = TextStyle(fontSize = 15.sp, lineHeight = 21.sp),
        bodySmall = TextStyle(fontSize = 13.sp, lineHeight = 18.sp),
        labelLarge = t.labelLarge.copy(fontSize = 15.sp, fontWeight = FontWeight.SemiBold),
        labelMedium = t.labelMedium.copy(fontSize = 13.sp, fontWeight = FontWeight.Medium),
        labelSmall = t.labelSmall.copy(fontSize = 12.sp, fontWeight = FontWeight.Medium),
    )
}

private val AppShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),
    small = RoundedCornerShape(8.dp),
    medium = RoundedCornerShape(10.dp),
    large = RoundedCornerShape(14.dp),
    extraLarge = RoundedCornerShape(18.dp),
)

@Composable
fun FieldTrackTheme(mode: ThemeMode = ThemeMode.SYSTEM, content: @Composable () -> Unit) {
    val dark = when (mode) {
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
        ThemeMode.LIGHT -> false
        ThemeMode.DARK -> true
    }
    androidx.compose.runtime.CompositionLocalProvider(LocalStatusColors provides if (dark) DarkStatus else LightStatus, LocalSurfaces provides if (dark) DarkSurfaces else LightSurfaces) {
        MaterialTheme(colorScheme = if (dark) DarkColors else LightColors, typography = AppTypography, shapes = AppShapes, content = content)
    }
}
