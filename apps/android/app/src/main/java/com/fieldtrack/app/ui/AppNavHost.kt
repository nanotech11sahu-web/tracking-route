package com.fieldtrack.app.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.fieldtrack.app.feature.attendance.HomeScreen
import com.fieldtrack.app.feature.attendance.PunchScreen
import com.fieldtrack.app.feature.auth.LoginScreen
import com.fieldtrack.app.feature.onboarding.ChecklistScreen
import com.fieldtrack.app.feature.onboarding.ConsentScreen
import com.fieldtrack.app.feature.onboarding.PermissionWizardScreen
import com.fieldtrack.app.feature.settings.DebugScreen
import com.fieldtrack.app.feature.settings.SettingsScreen
import com.fieldtrack.app.feature.summary.TodayScreen
import com.fieldtrack.app.feature.update.TamperedScreen
import com.fieldtrack.app.feature.update.UpdateScreen
import com.fieldtrack.app.feature.visits.VisitCheckInScreen
import com.fieldtrack.app.feature.visits.VisitCheckOutScreen
import com.fieldtrack.app.ui.components.CenteredLoading
import kotlinx.coroutines.launch

@Composable
fun AppNavHost(main: MainViewModel) {
    val nav = rememberNavController()
    val scope = rememberCoroutineScope()
    val reauth by main.reauth.collectAsStateWithLifecycle()

    LaunchedEffect(Unit) {
        main.commands.collect { cmd ->
            when (cmd) {
                is NavCommand.ResetTo -> nav.resetTo(cmd.route)
                is NavCommand.Push -> nav.navigate(cmd.route) { launchSingleTop = true }
            }
        }
    }

    fun next() {
        scope.launch { nav.resetTo(main.localDestination()) }
    }

    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        NavHost(navController = nav, startDestination = Routes.SPLASH) {
            composable(Routes.SPLASH) { Box(Modifier.fillMaxSize()) { CenteredLoading(Modifier.fillMaxSize()) } }
            composable(Routes.LOGIN) { LoginScreen(reauth = reauth, onLoggedIn = ::next) }
            composable(Routes.CONSENT) { ConsentScreen(onAccepted = ::next) }
            composable(Routes.WIZARD) { PermissionWizardScreen(onDone = ::next) }
            composable(Routes.CHECKLIST) {
                ChecklistScreen(
                    onContinue = { if (nav.previousBackStackEntry != null) nav.popBackStack() else next() },
                    onBack = if (nav.previousBackStackEntry != null) ({ nav.popBackStack() }) else null,
                )
            }
            composable(Routes.HOME) {
                HomeScreen(
                    reauth = reauth,
                    onPunchIn = { nav.navigate(Routes.PUNCH_IN) },
                    onPunchOutSelfie = { nav.navigate(Routes.PUNCH_OUT_SELFIE) },
                    onVisitIn = { nav.navigate(Routes.VISIT_IN) },
                    onVisitOut = { nav.navigate(Routes.VISIT_OUT) },
                    onToday = { nav.navigate(Routes.TODAY) },
                    onSettings = { nav.navigate(Routes.SETTINGS) },
                    onChecklist = { nav.navigate(Routes.CHECKLIST) },
                    onReauth = { nav.navigate(Routes.LOGIN) },
                    onUpdate = { nav.navigate(Routes.UPDATE) },
                )
            }
            composable(Routes.PUNCH_IN) { PunchScreen(punchOut = false, onFinished = { nav.popBackStack() }, onBack = { nav.popBackStack() }, onUpdateRequired = { nav.resetTo(Routes.UPDATE) }) }
            composable(Routes.PUNCH_OUT_SELFIE) { PunchScreen(punchOut = true, onFinished = { nav.popBackStack() }, onBack = { nav.popBackStack() }, onUpdateRequired = { nav.resetTo(Routes.UPDATE) }) }
            composable(Routes.VISIT_IN) { VisitCheckInScreen(onDone = { nav.popBackStack() }) }
            composable(Routes.VISIT_OUT) { VisitCheckOutScreen(onDone = { nav.popBackStack() }) }
            composable(Routes.TODAY) { TodayScreen(onBack = { nav.popBackStack() }) }
            composable(Routes.SETTINGS) {
                SettingsScreen(
                    onBack = { nav.popBackStack() },
                    onChecklist = { nav.navigate(Routes.CHECKLIST) },
                    onDebug = { nav.navigate(Routes.DEBUG) },
                    onUpdate = { nav.navigate(Routes.UPDATE) },
                    onLoggedOut = { nav.resetTo(Routes.LOGIN) },
                )
            }
            composable(Routes.DEBUG) { DebugScreen(onBack = { nav.popBackStack() }) }
            composable(Routes.UPDATE) { UpdateScreen(onLater = { if (nav.previousBackStackEntry != null) nav.popBackStack() else next() }) }
            composable(Routes.TAMPERED) { TamperedScreen() }
        }
    }
}

private fun NavHostController.resetTo(route: String) {
    navigate(route) {
        popUpTo(graph.id) { inclusive = true }
        launchSingleTop = true
    }
}
