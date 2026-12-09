package com.fieldtrack.app.ui

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.fieldtrack.app.core.prefs.ThemeMode
import com.fieldtrack.app.tracking.TrackingNotifications
import com.fieldtrack.app.ui.theme.FieldTrackTheme
import dagger.hilt.android.AndroidEntryPoint

@AndroidEntryPoint
class MainActivity : AppCompatActivity() {

    private val viewModel: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        handleIntent(intent)
        setContent {
            val theme by viewModel.theme.collectAsStateWithLifecycle(ThemeMode.SYSTEM)
            FieldTrackTheme(theme) { AppNavHost(viewModel) }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        viewModel.onAppResumed()
    }

    private fun handleIntent(intent: Intent?) {
        intent?.getStringExtra(TrackingNotifications.EXTRA_DESTINATION)?.let { viewModel.onNotificationDestination(it) }
        intent?.removeExtra(TrackingNotifications.EXTRA_DESTINATION)
    }
}

/** Blocks screenshots and the recents thumbnail while the calling screen is shown. */
@Composable
fun SecureScreen() {
    val activity = LocalContext.current as? Activity ?: return
    DisposableEffect(Unit) {
        activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        onDispose { activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
    }
}
