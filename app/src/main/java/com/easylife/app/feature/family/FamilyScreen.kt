package com.easylife.app.feature.family

import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import com.easylife.app.core.data.repo.FamilyRepository
import com.easylife.app.core.data.repo.LimitsRepository
import com.easylife.app.core.data.repo.MeterBundle
import com.easylife.app.core.data.repo.toLocal
import com.easylife.app.core.designsystem.BannerKind
import com.easylife.app.core.designsystem.BigButton
import com.easylife.app.core.designsystem.BigOutlinedButton
import com.easylife.app.core.designsystem.ConfirmField
import com.easylife.app.core.designsystem.DemoChip
import com.easylife.app.core.designsystem.EasyCard
import com.easylife.app.core.designsystem.EasyTopBar
import com.easylife.app.core.designsystem.InfoBanner
import com.easylife.app.core.i18n.AppLanguage
import com.easylife.app.core.i18n.Fmt
import com.easylife.app.core.i18n.SCommon
import com.easylife.app.core.i18n.SFamily
import com.easylife.app.core.i18n.currentLanguage
import com.easylife.app.core.i18n.t
import com.easylife.app.core.limits.FamilyDecode
import com.easylife.app.core.notify.WorkScheduler
import com.easylife.app.feature.limits.meterHeadline
import com.easylife.app.navigation.LimitsRoute
import com.easylife.app.navigation.LocalSnackbar
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import javax.inject.Inject

data class FamilyState(val incoming: FamilyDecode = FamilyDecode.None, val known: Boolean = false)

@HiltViewModel
class FamilyViewModel @Inject constructor(
    private val family: FamilyRepository,
    private val scheduler: WorkScheduler,
    limits: LimitsRepository,
) : ViewModel() {
    val meter: StateFlow<MeterBundle?> = limits.selectedMeter.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)
    val state: StateFlow<FamilyState> = family.incoming
        .map { FamilyState(it, it is FamilyDecode.Ok && family.known(it.update) != null) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), FamilyState())

    fun read(text: String): FamilyDecode = family.offer(text)

    fun dismiss() = family.clear()

    /** The whole WhatsApp message: the warning in words, how to use it, and the code on its own last line. */
    fun message(bundle: MeterBundle, lang: AppLanguage, onReady: (String) -> Unit) = viewModelScope.launch {
        val code = family.codeFor(bundle.meter.id) ?: return@launch
        onReady("⚡ ${bundle.meter.name}: ${meterHeadline(bundle.dashboard, lang)}\n\n${SFamily.messageHow.get(lang)}\n$code")
    }

    fun add(onDone: () -> Unit) = viewModelScope.launch {
        val ok = family.incoming.value as? FamilyDecode.Ok ?: return@launch
        family.apply(ok.update)
        scheduler.checkSoon()
        onDone()
    }
}

@Composable
fun FamilyScreen(nav: NavHostController, vm: FamilyViewModel = hiltViewModel()) {
    val bundle by vm.meter.collectAsStateWithLifecycle()
    val state by vm.state.collectAsStateWithLifecycle()
    val lang = currentLanguage()
    val context = LocalContext.current
    val snackbar = LocalSnackbar.current
    val scope = rememberCoroutineScope()
    val added = SFamily.added.t()
    var pasted by remember { mutableStateOf("") }
    var nothing by remember { mutableStateOf(false) }

    Scaffold(topBar = { EasyTopBar(SFamily.title.t(), onBack = { vm.dismiss(); nav.popBackStack() }) }) { padding ->
        Column(
            Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            when (val incoming = state.incoming) {
                is FamilyDecode.Ok -> EasyCard {
                    val u = incoming.update
                    Text(SFamily.previewTitle.t(u.name), style = MaterialTheme.typography.titleMedium)
                    if (u.demo) DemoChip()
                    Spacer(Modifier.height(6.dp))
                    u.readings.maxByOrNull { it.t }?.let { last ->
                        val on = Fmt.dateTime(Instant.ofEpochSecond(last.t * 60).toLocal(), lang)
                        Text(SFamily.previewReadings.t(Fmt.ltr(u.readings.size.toString(), lang), "${Fmt.ltr(Fmt.number(last.v), lang)} · $on"))
                    }
                    Text((if (state.known) SFamily.previewKnown else SFamily.previewNew).t(), style = MaterialTheme.typography.bodyMedium)
                    Spacer(Modifier.height(10.dp))
                    BigButton(SFamily.add.t(), onClick = {
                        vm.add {
                            scope.launch { snackbar.showSnackbar(added) }
                            nav.navigate(LimitsRoute) { popUpTo(nav.graph.findStartDestination().id) }
                        }
                    })
                    TextButton(onClick = vm::dismiss) { Text(SCommon.cancel.t()) }
                }
                FamilyDecode.Damaged -> InfoBanner(SFamily.damaged.t(), BannerKind.WARNING)
                FamilyDecode.None -> if (nothing) InfoBanner(SFamily.notFound.t(), BannerKind.WARNING)
            }

            Text(SFamily.intro.t(), style = MaterialTheme.typography.bodyMedium)
            EasyCard {
                Text(SFamily.sendTitle.t(), style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(4.dp))
                val b = bundle
                if (b == null) {
                    Text(SFamily.noMeter.t(), style = MaterialTheme.typography.bodyMedium)
                } else {
                    Text(SFamily.sendBody.t(b.meter.name), style = MaterialTheme.typography.bodyMedium)
                    Spacer(Modifier.height(10.dp))
                    BigButton(SFamily.send.t(), icon = Icons.Rounded.Share, onClick = {
                        vm.message(b, lang) { text ->
                            val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
                            context.startActivity(Intent.createChooser(send, null))
                        }
                    })
                }
            }
            EasyCard {
                Text(SFamily.addTitle.t(), style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(4.dp))
                Text(SFamily.addBody.t(), style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.height(10.dp))
                ConfirmField(SFamily.pasteLabel.t(), pasted, { pasted = it.take(25_000) }, singleLine = false)
                Spacer(Modifier.height(8.dp))
                BigOutlinedButton(SFamily.read.t(), enabled = pasted.isNotBlank(), onClick = {
                    val r = vm.read(pasted)
                    nothing = r == FamilyDecode.None
                    if (r is FamilyDecode.Ok) pasted = ""
                })
            }
        }
    }
}
