package com.easylife.app.feature.budget

import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.easylife.app.BuildConfig
import com.easylife.app.core.budget.MoneyDay
import com.easylife.app.core.budget.MoneyStanding
import com.easylife.app.core.designsystem.BannerKind
import com.easylife.app.core.designsystem.BigButton
import com.easylife.app.core.designsystem.ConfirmField
import com.easylife.app.core.designsystem.EasyCard
import com.easylife.app.core.designsystem.EasyTheme
import com.easylife.app.core.designsystem.InfoBanner
import com.easylife.app.core.designsystem.LimitBar
import com.easylife.app.core.designsystem.StatTile
import com.easylife.app.core.i18n.Fmt
import com.easylife.app.core.i18n.SCommon
import com.easylife.app.core.i18n.SMoney
import com.easylife.app.core.i18n.currentLanguage
import com.easylife.app.core.i18n.t
import kotlin.math.ceil
import kotlin.math.max

/** Salary and budget typed once, then "where I stand" and a day-by-day graph of money in and out. */
@Composable
fun MoneyCard(salary: Double?, budget: Double?, m: MoneyStanding, onSave: (Double?, Double?) -> Unit) {
    val lang = currentLanguage()
    var editing by remember { mutableStateOf(false) }
    EasyCard {
        Row {
            Text(SMoney.title.t(), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            if (budget != null && !editing) TextButton(onClick = { editing = true }) { Text(SMoney.edit.t()) }
        }
        if (budget == null || editing) {
            var s by remember { mutableStateOf(salary?.toLong()?.toString() ?: "") }
            var b by remember { mutableStateOf(budget?.toLong()?.toString() ?: "") }
            Text(SMoney.intro.t(), style = MaterialTheme.typography.bodyMedium)
            ConfirmField(SMoney.salary.t(), s, { s = it.filter(Char::isDigit).take(9) }, numeric = true)
            ConfirmField(SMoney.budget.t(), b, { b = it.filter(Char::isDigit).take(9) }, numeric = true)
            Spacer(Modifier.height(8.dp))
            BigButton(SCommon.save.t(), enabled = (b.toDoubleOrNull() ?: 0.0) > 0, onClick = { onSave(s.toDoubleOrNull()?.takeIf { it > 0 }, b.toDoubleOrNull()); editing = false })
            return@EasyCard
        }
        val st = m.status
        if (st != null) {
            val left = st.limit - st.usedSoFar
            Text(
                (if (left >= 0) SMoney.left else SMoney.over).t(Fmt.rupees(kotlin.math.abs(left), lang), Fmt.rupees(st.limit, lang)),
                style = MaterialTheme.typography.titleLarge, color = EasyTheme.colors.risk(st.risk),
            )
            Spacer(Modifier.height(8.dp))
            LimitBar(fraction = st.fractionUsed.toFloat(), color = EasyTheme.colors.risk(st.risk), projected = st.projectedAtPeriodEnd?.let { (it / st.limit).toFloat() })
            Spacer(Modifier.height(8.dp))
            val days = ceil(st.daysRemaining).toInt()
            if (left > 0 && days > 0) Text(SMoney.perDay.t(Fmt.rupees(left / days, lang), Fmt.ltr(days.toString(), lang)), style = MaterialTheme.typography.bodyMedium)
            if (m.spent > 0) st.projectedAtPeriodEnd?.let { Text(SMoney.pace.t(Fmt.rupees(it, lang)), style = MaterialTheme.typography.bodyMedium) }
        }
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            StatTile(SMoney.moneyIn.t(), Fmt.rupees(m.income, lang), Modifier.weight(1f), accent = EasyTheme.colors.safe)
            StatTile(SMoney.moneyOut.t(), Fmt.rupees(m.spent, lang), Modifier.weight(1f), accent = EasyTheme.colors.danger)
        }
        Text(SMoney.after.t(Fmt.rupees(m.balance, lang)), style = MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.height(10.dp))
        Text(SMoney.history.t(), style = MaterialTheme.typography.titleSmall)
        InOutChart(m.days, SMoney.history.t())
    }
}

/** Money in above the line, money out below it, one pair of bars per day. */
@Composable
private fun InOutChart(days: List<MoneyDay>, description: String) {
    val inColor = EasyTheme.colors.safe
    val outColor = EasyTheme.colors.danger
    val line = MaterialTheme.colorScheme.outlineVariant
    val top = max(1.0, days.maxOfOrNull { it.moneyIn } ?: 0.0)
    val bottom = max(1.0, days.maxOfOrNull { it.moneyOut } ?: 0.0)
    Canvas(Modifier.fillMaxWidth().height(140.dp).semantics { contentDescription = description }) {
        val mid = size.height / 2
        val slot = size.width / max(days.size, 7)
        val w = slot * 0.6f
        val r = CornerRadius(w / 4)
        days.forEachIndexed { i, d ->
            // Each half has its own scale, or one salary would flatten every day's spending.
            val x = if (layoutDirection == androidx.compose.ui.unit.LayoutDirection.Rtl) size.width - slot * (i + 1) + slot * 0.2f else slot * i + slot * 0.2f
            val up = (d.moneyIn / top * (mid - 4)).toFloat()
            val down = (d.moneyOut / bottom * (mid - 4)).toFloat()
            if (up > 0) drawRoundRect(inColor, Offset(x, mid - up), Size(w, up), r)
            if (down > 0) drawRoundRect(outColor, Offset(x, mid), Size(w, down), r)
        }
        drawLine(line, Offset(0f, mid), Offset(size.width, mid), 2f)
    }
    Row {
        Text(Fmt.shortDate(days.first().date, currentLanguage()), style = MaterialTheme.typography.labelSmall, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(8.dp))
        Text(Fmt.shortDate(days.last().date, currentLanguage()), style = MaterialTheme.typography.labelSmall)
    }
}

/** Bank apps' notifications become transactions by themselves. */
@Composable
fun AutoTrackCard(enabled: Boolean, onEnable: (Boolean) -> Unit) {
    val context = LocalContext.current
    var allowed by remember { mutableStateOf(false) }
    // Back from Android's settings: see whether access was given.
    LifecycleResumeEffect(Unit) {
        allowed = BuildConfig.SMS_AUTO_READ && context.packageName in NotificationManagerCompat.getEnabledListenerPackages(context)
        onPauseOrDispose { }
    }
    if (!BuildConfig.SMS_AUTO_READ) {
        InfoBanner(SMoney.autoNeedsApk.t())
        return
    }
    if (allowed && enabled) {
        InfoBanner(SMoney.autoOn.t(), BannerKind.SUCCESS)
        return
    }
    EasyCard {
        Text(SMoney.autoTitle.t(), style = MaterialTheme.typography.titleMedium)
        Text(SMoney.autoBody.t(), style = MaterialTheme.typography.bodyMedium)
        if (!allowed) Text(SMoney.autoHow.t(), style = MaterialTheme.typography.bodySmall)
        Spacer(Modifier.height(8.dp))
        BigButton(SMoney.autoTurnOn.t(), onClick = {
            onEnable(true)
            if (!allowed) runCatching { context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        })
    }
}
