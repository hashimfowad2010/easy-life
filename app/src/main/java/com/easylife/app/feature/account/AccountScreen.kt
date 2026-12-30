package com.easylife.app.feature.account

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.easylife.app.core.account.AccountError
import com.easylife.app.core.account.AccountRepository
import com.easylife.app.core.designsystem.BannerKind
import com.easylife.app.core.designsystem.BigButton
import com.easylife.app.core.designsystem.BigOutlinedButton
import com.easylife.app.core.designsystem.EasyCard
import com.easylife.app.core.designsystem.EasyTopBar
import com.easylife.app.core.designsystem.InfoBanner
import com.easylife.app.core.i18n.SAccount
import com.easylife.app.core.i18n.SCommon
import com.easylife.app.core.i18n.t
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class AccountViewModel @Inject constructor(private val account: AccountRepository) : ViewModel() {
    val state = account.state
    fun refresh() = account.refresh()
    fun logIn(email: String, password: String, create: Boolean) = viewModelScope.launch { account.logIn(email, password, create) }
    fun sync(keepDevice: Boolean? = null) = viewModelScope.launch { account.sync(keepDevice) }
    fun logOut() = viewModelScope.launch { account.logOut() }
    fun delete() = viewModelScope.launch { account.deleteAccount() }
}

@Composable
fun AccountScreen(onBack: () -> Unit, vm: AccountViewModel = hiltViewModel()) {
    LaunchedEffect(Unit) { vm.refresh() }
    val s by vm.state.collectAsStateWithLifecycle()
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirmDelete by remember { mutableStateOf(false) }
    Scaffold(topBar = { EasyTopBar(SAccount.title.t(), onBack = onBack) }) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (s.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            s.error?.let {
                InfoBanner(
                    when (it) {
                        AccountError.LOGIN -> SAccount.errLogin
                        AccountError.EXISTS -> SAccount.errExists
                        AccountError.INPUT -> SAccount.errInput
                        AccountError.OFFLINE -> SAccount.errOffline
                        AccountError.OFF -> SAccount.errOff
                        AccountError.OTHER -> SAccount.errOther
                    }.t(),
                    BannerKind.WARNING,
                )
            }
            val signedIn = s.email
            if (signedIn == null) {
                Text(SAccount.intro.t(), style = MaterialTheme.typography.bodyMedium)
                OutlinedTextField(email, { email = it.take(100) }, Modifier.fillMaxWidth(), label = { Text(SAccount.email.t()) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
                OutlinedTextField(
                    password, { password = it.take(100) }, Modifier.fillMaxWidth(), label = { Text(SAccount.password.t()) }, singleLine = true,
                    visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                )
                InfoBanner(SAccount.noReset.t(), BannerKind.WARNING)
                BigButton(SAccount.logIn.t(), enabled = !s.busy, onClick = { vm.logIn(email, password, false) })
                BigOutlinedButton(SAccount.signUp.t(), enabled = !s.busy, onClick = { vm.logIn(email, password, true) })
                Text(SAccount.sent.t(), style = MaterialTheme.typography.bodySmall)
            } else {
                Text(signedIn, style = MaterialTheme.typography.titleMedium)
                if (s.synced) InfoBanner(SAccount.synced.t(), BannerKind.SUCCESS)
                if (s.conflict) {
                    EasyCard {
                        Text(SAccount.conflictTitle.t(), style = MaterialTheme.typography.titleMedium)
                        Text(SAccount.conflictBody.t(), style = MaterialTheme.typography.bodyMedium)
                        TextButton(enabled = !s.busy, onClick = { vm.sync(false) }) { Text(SAccount.keepAccount.t()) }
                        TextButton(enabled = !s.busy, onClick = { vm.sync(true) }) { Text(SAccount.keepDevice.t()) }
                    }
                }
                BigButton((if (s.busy) SAccount.working else SAccount.syncNow).t(), enabled = !s.busy, onClick = { vm.sync() })
                BigOutlinedButton(SAccount.logOut.t(), enabled = !s.busy, onClick = { password = ""; vm.logOut() })
                Text(SAccount.logOutNote.t(), style = MaterialTheme.typography.bodySmall)
                Text(SAccount.sent.t(), style = MaterialTheme.typography.bodySmall)
                TextButton(onClick = { confirmDelete = true }) { Text(SAccount.delete.t(), color = MaterialTheme.colorScheme.error) }
            }
        }
    }
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text(SAccount.delete.t()) },
            text = { Text(SAccount.deleteBody.t()) },
            confirmButton = { TextButton(onClick = { confirmDelete = false; vm.delete() }) { Text(SAccount.delete.t()) } },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text(SCommon.cancel.t()) } },
        )
    }
}
