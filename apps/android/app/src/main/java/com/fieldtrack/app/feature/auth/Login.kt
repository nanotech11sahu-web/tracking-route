package com.fieldtrack.app.feature.auth

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.fieldtrack.app.R
import com.fieldtrack.app.core.network.ApiResult
import com.fieldtrack.app.domain.AuthRepository
import com.fieldtrack.app.domain.ErrorMessages
import com.fieldtrack.app.domain.Validators
import com.fieldtrack.app.tracking.TrackingNotifications
import com.fieldtrack.app.ui.SecureScreen
import com.fieldtrack.app.ui.components.PrimaryButton
import com.fieldtrack.app.ui.components.StatusBanner
import com.fieldtrack.app.ui.theme.LocalStatusColors
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class LoginState(val loading: Boolean = false, val error: Int? = null, val done: Boolean = false)

@HiltViewModel
class LoginViewModel @Inject constructor(
    private val auth: AuthRepository,
    private val notifications: TrackingNotifications,
) : ViewModel() {
    private val _state = MutableStateFlow(LoginState())
    val state = _state.asStateFlow()

    fun login(code: String, password: String) {
        if (_state.value.loading) return
        _state.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            when (val r = auth.login(Validators.normaliseEmployeeCode(code), password)) {
                is ApiResult.Success -> {
                    notifications.cancelReauth()
                    auth.syncFcmToken()
                    _state.update { it.copy(loading = false, done = true) }
                }
                is ApiResult.Failure -> _state.update { it.copy(loading = false, error = ErrorMessages.forError(r.error)) }
            }
        }
    }
}

@Composable
fun LoginScreen(reauth: Boolean, onLoggedIn: () -> Unit, vm: LoginViewModel = hiltViewModel()) {
    SecureScreen()
    val state by vm.state.collectAsStateWithLifecycle()
    if (state.done) {
        androidx.compose.runtime.LaunchedEffect(Unit) { onLoggedIn() }
    }
    var code by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var codeTouched by remember { mutableStateOf(false) }
    var passTouched by remember { mutableStateOf(false) }
    val normalised = Validators.normaliseEmployeeCode(code)
    val codeValid = Validators.isValidEmployeeCode(normalised)
    val passValid = Validators.isValidPassword(password)
    val status = LocalStatusColors.current

    Column(
        Modifier.fillMaxSize().safeDrawingPadding().imePadding().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Spacer(Modifier.height(16.dp))
        Image(painterResource(R.drawable.logo), contentDescription = null, modifier = Modifier.size(112.dp))
        Text(stringResource(R.string.app_name), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
        Text(stringResource(R.string.login_title), style = MaterialTheme.typography.headlineMedium)
        Text(stringResource(R.string.login_subtitle), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (reauth) StatusBanner(stringResource(R.string.login_reauth_banner), status.warnContainer, MaterialTheme.colorScheme.onSurface, Icons.Filled.Warning)
        OutlinedTextField(
            value = code,
            onValueChange = { code = it.take(20) },
            label = { Text(stringResource(R.string.login_employee_code)) },
            singleLine = true,
            isError = codeTouched && !codeValid,
            supportingText = { if (codeTouched && !codeValid) Text(stringResource(R.string.login_code_invalid)) },
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next, autoCorrectEnabled = false),
            modifier = Modifier.fillMaxWidth().onBlur { codeTouched = code.isNotEmpty() },
        )
        OutlinedTextField(
            value = password,
            onValueChange = { password = it.take(64) },
            label = { Text(stringResource(R.string.login_password)) },
            singleLine = true,
            isError = passTouched && !passValid,
            supportingText = { if (passTouched && !passValid) Text(stringResource(R.string.login_password_invalid)) },
            visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
            leadingIcon = { androidx.compose.material3.Icon(Icons.Filled.Lock, contentDescription = null) },
            trailingIcon = {
                TextButton(onClick = { showPassword = !showPassword }) {
                    Text(stringResource(if (showPassword) R.string.login_hide_password else R.string.login_show_password))
                }
            },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { if (codeValid && passValid) vm.login(normalised, password) }),
            modifier = Modifier.fillMaxWidth().onBlur { passTouched = password.isNotEmpty() },
        )
        state.error?.let { StatusBanner(stringResource(it), status.badContainer, MaterialTheme.colorScheme.onSurface, Icons.Filled.Warning) }
        PrimaryButton(
            text = stringResource(R.string.login_button),
            onClick = {
                codeTouched = true
                passTouched = true
                if (codeValid && passValid) vm.login(normalised, password)
            },
            loading = state.loading,
        )
    }
}

/** Runs [action] when the field loses focus after having had it. */
fun Modifier.onBlur(action: () -> Unit): Modifier = composed {
    var hadFocus by remember { mutableStateOf(false) }
    onFocusChanged { f ->
        if (f.isFocused) hadFocus = true else if (hadFocus) action()
    }
}

