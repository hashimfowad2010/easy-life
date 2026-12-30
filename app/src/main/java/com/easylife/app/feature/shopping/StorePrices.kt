package com.easylife.app.feature.shopping

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.easylife.app.core.designsystem.BannerKind
import com.easylife.app.core.designsystem.EasyCard
import com.easylife.app.core.designsystem.EasyTheme
import com.easylife.app.core.designsystem.InfoBanner
import com.easylife.app.core.designsystem.LabeledValue
import com.easylife.app.core.designsystem.Pill
import com.easylife.app.core.i18n.Fmt
import com.easylife.app.core.i18n.SStore
import com.easylife.app.core.i18n.currentLanguage
import com.easylife.app.core.i18n.t
import com.easylife.app.core.shopping.Offer
import com.easylife.app.core.shopping.OnlineStore
import com.easylife.app.core.shopping.ShoppingPlan

sealed interface StorePriceState {
    data object Idle : StorePriceState
    data object Searching : StorePriceState
    data object Offline : StorePriceState
    data class Done(val plan: ShoppingPlan) : StorePriceState
}

/** The answer first (where to buy the whole list), then each item with its price, discount and shop. */
@Composable
fun StorePrices(state: StorePriceState, stores: List<OnlineStore>, nameOf: (String) -> String, onAgain: () -> Unit) {
    val lang = currentLanguage()
    val context = LocalContext.current
    fun store(id: String) = stores.firstOrNull { it.id == id }?.name ?: id
    fun rs(v: Double) = Fmt.rupees(v, lang)
    fun open(o: Offer) = runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(o.url))) }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        when (state) {
            StorePriceState.Idle -> Unit
            StorePriceState.Searching -> {
                Text(SStore.searching.t(stores.joinToString(", ") { it.name }), style = MaterialTheme.typography.bodyMedium)
                LinearProgressIndicator(Modifier.fillMaxWidth())
            }
            StorePriceState.Offline -> InfoBanner(SStore.offline.t(), BannerKind.WARNING)
            is StorePriceState.Done -> {
                val p = state.plan
                val one = p.oneStore
                if (one != null) {
                    val best = if (p.splitIsWorthIt) p.split else listOf(one)
                    EasyCard(containerColor = EasyTheme.colors.safe.copy(alpha = 0.12f)) {
                        Text((if (p.splitIsWorthIt) SStore.bestSplit else SStore.bestOne).t(best.joinToString(" + ") { store(it.storeId) }), style = MaterialTheme.typography.titleMedium)
                        Text(rs(best.sumOf { it.total }), style = MaterialTheme.typography.headlineMedium)
                        if (p.splitIsWorthIt) {
                            best.forEach { t -> LabeledValue(store(t.storeId) + ": " + t.offers.keys.joinToString(", ") { nameOf(it) }, rs(t.total)) }
                            Spacer(Modifier.height(6.dp))
                            Text(SStore.oneCovers.t(store(one.storeId), one.offers.size, p.byItem.size + p.notFound.size, rs(one.total)), style = MaterialTheme.typography.bodyMedium)
                            if (p.splitSaves > 0) Text(SStore.splitSaves.t(rs(p.splitSaves)), style = MaterialTheme.typography.bodyMedium)
                        } else if (p.splitSaves >= 1) {
                            Text(SStore.notWorth.t(rs(p.splitSaves)), style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                    Text(SStore.each.t(), style = MaterialTheme.typography.titleMedium)
                }
                p.byItem.forEach { (key, offers) ->
                    val o = offers.first()
                    EasyCard(onClick = { open(o) }) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(nameOf(key), style = MaterialTheme.typography.titleSmall)
                                Text(store(o.storeId), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary)
                                Text(o.title + if (o.packs > 1) " × " + SStore.packs.t(o.packs) else "", style = MaterialTheme.typography.bodySmall)
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text(rs(o.cost), style = MaterialTheme.typography.titleMedium)
                                o.was?.let { Pill(SStore.was.t(rs((it - o.price) * o.packs)), EasyTheme.colors.safe.copy(alpha = 0.18f), MaterialTheme.colorScheme.onSurface) }
                            }
                        }
                        if (offers.size > 1) Text(SStore.also.t(offers.drop(1).joinToString(" · ") { store(it.storeId) + " " + rs(it.cost) }), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                if (p.notFound.isNotEmpty()) Text(SStore.notFound.t(p.notFound.joinToString(", ") { nameOf(it) }), style = MaterialTheme.typography.bodyMedium)
                Text(SStore.note.t(), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        if (state is StorePriceState.Offline || state is StorePriceState.Done) TextButton(onClick = onAgain) { Text(SStore.again.t()) }
    }
}
