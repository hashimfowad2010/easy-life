package com.easylife.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.os.Build
import android.view.View
import android.widget.RemoteViews
import com.easylife.app.MainActivity
import com.easylife.app.R
import com.easylife.app.core.data.prefs.PrefsRepository
import com.easylife.app.core.data.repo.LimitsRepository
import com.easylife.app.core.data.repo.MeterBundle
import com.easylife.app.core.devtools.ErrorLog
import com.easylife.app.core.di.ApplicationScope
import com.easylife.app.core.i18n.AppLanguage
import com.easylife.app.core.i18n.Fmt
import com.easylife.app.core.i18n.SExtra
import com.easylife.app.core.i18n.SLimits
import com.easylife.app.core.limits.Risk
import com.easylife.app.feature.limits.label
import dagger.hilt.android.AndroidEntryPoint
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import javax.inject.Inject
import javax.inject.Singleton

/** What the home screen widget says; separate from Android so it can be tested. */
data class WidgetContent(val title: String, val units: String, val perDay: String, val status: String, val percent: Int, val risk: Risk?)

fun widgetContent(b: MeterBundle?, lang: AppLanguage): WidgetContent {
    val title = b?.meter?.name?.let { "⚡ $it" } ?: "⚡ ${SLimits.title.get(lang)}"
    val s = b?.dashboard?.status ?: return WidgetContent(title, "—", SExtra.widgetEmpty.get(lang), "", 0, null)
    val limit = b.dashboard.limit
    return WidgetContent(
        title = title,
        units = Fmt.fraction(s.usedSoFar, limit.toDouble(), lang),
        perDay = s.dailyAllowance?.takeIf { s.risk != Risk.CROSSED }?.let { SLimits.allowanceValue.format(lang, Fmt.ltr(Fmt.smart(it), lang)) }.orEmpty(),
        status = s.risk.label().get(lang),
        percent = if (limit <= 0) 0 else (s.usedSoFar / limit * 100).toInt().coerceIn(0, 100),
        risk = s.risk,
    )
}

/** Shows electricity units only: never money, bank data or the reference number, since anyone can see a home screen. */
@Singleton
class WidgetUpdater @Inject constructor(
    @ApplicationContext private val context: Context,
    private val limits: LimitsRepository,
    private val prefs: PrefsRepository,
    private val errorLog: ErrorLog,
    @ApplicationScope private val scope: CoroutineScope,
) {
    private val component get() = ComponentName(context, MeterWidget::class.java)

    /** Keeps the widget right while the app is running; the daily check and Android's own timer do the rest. */
    fun start() {
        scope.launch {
            runCatching {
                combine(limits.selectedMeter, prefs.prefs) { b, p -> b to (p.language ?: AppLanguage.EN) }.collect { (b, lang) -> show(b, lang) }
            }.onFailure { errorLog.record("widget", it) }
        }
    }

    suspend fun update() = show(limits.selectedMeter.first(), prefs.current().language ?: AppLanguage.EN)

    fun canPin(): Boolean = AppWidgetManager.getInstance(context)?.isRequestPinAppWidgetSupported == true

    fun pin() {
        AppWidgetManager.getInstance(context)?.requestPinAppWidget(component, null, null)
    }

    private fun show(b: MeterBundle?, lang: AppLanguage) {
        val manager = AppWidgetManager.getInstance(context) ?: return
        if (manager.getAppWidgetIds(component).isEmpty()) return
        manager.updateAppWidget(component, widgetViews(context, widgetContent(b, lang), lang))
    }
}

internal fun widgetViews(context: Context, c: WidgetContent, lang: AppLanguage): RemoteViews = RemoteViews(context.packageName, R.layout.widget_meter).apply {
    setInt(R.id.widget_root, "setLayoutDirection", if (lang.isRtl) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR)
    setTextViewText(R.id.widget_title, c.title)
    setTextViewText(R.id.widget_units, c.units)
    setTextViewText(R.id.widget_per_day, c.perDay)
    setTextViewText(R.id.widget_status, c.status)
    setViewVisibility(R.id.widget_status, if (c.status.isEmpty()) View.GONE else View.VISIBLE)
    setProgressBar(R.id.widget_bar, 100, c.percent, false)
    val color = when (c.risk) {
        Risk.DANGER, Risk.CROSSED -> R.color.widget_danger
        Risk.WATCH -> R.color.widget_watch
        else -> R.color.widget_safe
    }
    setTextColor(R.id.widget_units, context.getColor(color))
    setTextColor(R.id.widget_status, context.getColor(color))
    // Older Android can't recolour a widget's bar; the number and the words already carry the warning there.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        setColorStateList(R.id.widget_bar, "setProgressTintList", ColorStateList.valueOf(context.getColor(color)))
    }
    val open = Intent(context, MainActivity::class.java)
        .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        .putExtra(MainActivity.EXTRA_ROUTE, "limits")
    setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(context, 7001, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
}

@AndroidEntryPoint
class MeterWidget : AppWidgetProvider() {
    @Inject lateinit var updater: WidgetUpdater

    @Inject lateinit var errorLog: ErrorLog

    @Inject
    @ApplicationScope
    lateinit var scope: CoroutineScope

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val pending = goAsync()
        scope.launch {
            try {
                updater.update()
            } catch (e: Exception) {
                errorLog.record("widget", e)
            } finally {
                pending.finish()
            }
        }
    }
}
