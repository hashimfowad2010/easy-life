package com.easylife.app.feature.settings

import com.easylife.app.navigation.AccountRoute
import com.easylife.app.core.i18n.SAccount
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.Widgets
import androidx.compose.material.icons.rounded.Restore
import com.easylife.app.core.data.RestoreResult
import com.easylife.app.core.i18n.SExtra
import android.app.Activity
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.FlowRowScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Assessment
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Build
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.DeleteForever
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.LocationCity
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Policy
import androidx.compose.material.icons.rounded.RateReview
import androidx.compose.material.icons.rounded.Science
import androidx.compose.material.icons.rounded.Translate
import androidx.compose.material.icons.rounded.UploadFile
import androidx.compose.material.icons.rounded.VolunteerActivism
import androidx.compose.material.icons.rounded.Wallpaper
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.fragment.app.FragmentActivity
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.easylife.app.BuildConfig
import com.easylife.app.core.ai.ModelState
import com.easylife.app.core.designsystem.ColorPalette
import com.easylife.app.core.designsystem.ConfirmField
import com.easylife.app.core.designsystem.LoadingBox
import com.easylife.app.core.designsystem.Module
import com.easylife.app.core.designsystem.ModuleIcon
import com.easylife.app.core.designsystem.SettingsGroup
import com.easylife.app.core.designsystem.SettingsLabel
import com.easylife.app.core.designsystem.SettingsNavRow
import com.easylife.app.core.designsystem.SettingsSwitchRow
import com.easylife.app.core.designsystem.TextSize
import com.easylife.app.core.designsystem.ThemeMode
import com.easylife.app.core.designsystem.TintedIcon
import com.easylife.app.core.designsystem.UrduFont
import com.easylife.app.core.designsystem.paletteSwatch
import com.easylife.app.core.designsystem.supportsWallpaperColors
import com.easylife.app.core.designsystem.title
import com.easylife.app.core.i18n.AppLanguage
import com.easylife.app.core.i18n.SAiConsent
import com.easylife.app.core.i18n.SBudget
import com.easylife.app.core.i18n.SCommon
import com.easylife.app.core.i18n.SSettings
import com.easylife.app.core.i18n.currentLanguage
import com.easylife.app.core.i18n.t
import com.easylife.app.feature.budget.BudgetSession
import com.easylife.app.feature.budget.askBudgetUnlock
import com.easylife.app.feature.onboarding.PakistanCities
import com.easylife.app.navigation.DevToolsRoute
import com.easylife.app.navigation.FeedbackRoute
import com.easylife.app.navigation.ImpactReportRoute
import com.easylife.app.navigation.LocalSnackbar
import com.easylife.app.navigation.NotificationSettingsRoute
import com.easylife.app.navigation.PrivacyRoute
import com.easylife.app.navigation.SmartAiRoute
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(nav: NavHostController, vm: SettingsViewModel = hiltViewModel()) {
    val s by vm.state.collectAsStateWithLifecycle()
    val busy by vm.busy.collectAsStateWithLifecycle()
    val p = s.prefs
    val lang = currentLanguage()
    val context = LocalContext.current
    val snackbar = LocalSnackbar.current
    val scope = rememberCoroutineScope()
    var confirmDelete by remember { mutableStateOf(false) }
    var editCity by remember { mutableStateOf(false) }
    val exportedText = SSettings.exported.t()
    val exportLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) scope.launch {
            val rows = runCatching { vm.export(uri) }.getOrNull()
            snackbar.showSnackbar(if (rows != null) "$exportedText ($rows)" else "—")
        }
    }
    var restoreFile by remember { mutableStateOf<android.net.Uri?>(null) }
    val restoreLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { restoreFile = it }
    val restoreTexts = mapOf(
        "ok" to SExtra.restored.t(), "bad" to SExtra.restoreBad.t(), "web" to SExtra.restoreWebsite.t(), "newer" to SExtra.restoreNewer.t(),
    )
    restoreFile?.let { uri ->
        AlertDialog(
            onDismissRequest = { restoreFile = null },
            title = { Text(SExtra.restoreTitle.t()) },
            text = { Text(SExtra.restoreBody.t()) },
            confirmButton = {
                TextButton(onClick = {
                    restoreFile = null
                    scope.launch {
                        val message = when (vm.restore(uri)) {
                            is RestoreResult.Restored -> "ok"
                            RestoreResult.WebsiteFile -> "web"
                            RestoreResult.NewerVersion -> "newer"
                            RestoreResult.NotABackup -> "bad"
                        }
                        snackbar.showSnackbar(restoreTexts.getValue(message))
                    }
                }) { Text(SExtra.restoreGo.t()) }
            },
            dismissButton = { TextButton(onClick = { restoreFile = null }) { Text(SCommon.cancel.t()) } },
        )
    }
    // Switching the Budget lock off, or exporting everything, needs the same unlock as opening Budget.
    val activity = LocalActivity.current as? FragmentActivity
    val unlockReason = SBudget.unlockReason.t()
    fun ifUnlocked(action: () -> Unit) {
        if (!p.biometricLockBudget || BudgetSession.unlocked || activity == null) action() else askBudgetUnlock(activity, unlockReason, action)
    }
    if (busy) {
        LoadingBox()
        return
    }
    Column(
        Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(SSettings.title.t(), style = MaterialTheme.typography.headlineMedium)

        SettingsGroup(SSettings.theme.t()) {
            SettingsLabel(SSettings.language.t())
            ChoiceRow {
                FilterChip(selected = lang == AppLanguage.UR, onClick = { vm.setLanguage(AppLanguage.UR) }, label = { Text("اردو") })
                FilterChip(selected = lang == AppLanguage.EN, onClick = { vm.setLanguage(AppLanguage.EN) }, label = { Text("English") })
            }
            if (lang == AppLanguage.UR) {
                SettingsLabel(SSettings.fontStyle.t())
                ChoiceRow {
                    FilterChip(p.urduFont == UrduFont.NASTALIQ, { vm.setFont(UrduFont.NASTALIQ) }, { Text(SSettings.nastaliq.t()) })
                    FilterChip(p.urduFont == UrduFont.NASKH, { vm.setFont(UrduFont.NASKH) }, { Text(SSettings.naskh.t()) })
                }
            }
            SettingsLabel(SSettings.themeMode.t())
            ChoiceRow {
                FilterChip(p.themeMode == ThemeMode.SYSTEM, { vm.setTheme(ThemeMode.SYSTEM) }, { Text(SSettings.themeSystem.t()) })
                FilterChip(p.themeMode == ThemeMode.LIGHT, { vm.setTheme(ThemeMode.LIGHT) }, { Text(SSettings.themeLight.t()) })
                FilterChip(p.themeMode == ThemeMode.DARK, { vm.setTheme(ThemeMode.DARK) }, { Text(SSettings.themeDark.t()) })
            }
            SettingsLabel(SSettings.colour.t())
            PaletteChooser(p.palette, onSelect = vm::setPalette)
            SettingsLabel(SSettings.textSize.t())
            ChoiceRow {
                FilterChip(p.textSize == TextSize.NORMAL, { vm.setTextSize(TextSize.NORMAL) }, { Text(SSettings.textNormal.t()) })
                FilterChip(p.textSize == TextSize.LARGE, { vm.setTextSize(TextSize.LARGE) }, { Text(SSettings.textLarge.t()) })
                FilterChip(p.textSize == TextSize.LARGER, { vm.setTextSize(TextSize.LARGER) }, { Text(SSettings.textLarger.t()) })
            }
            Text(
                SSettings.textSizeNote.t(),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 10.dp),
            )
        }

        if (vm.canAddWidget) {
            SettingsGroup(SExtra.widgetGroup.t()) {
                SettingsNavRow(SExtra.addWidget.t(), subtitle = SExtra.addWidgetNote.t(), icon = Icons.Rounded.Widgets, onClick = vm::addWidget)
            }
        }

        SettingsGroup(SSettings.modules.t()) {
            Module.entries.forEach { m ->
                ListItem(
                    headlineContent = { Text(m.title.t()) },
                    leadingContent = { ModuleIcon(m, 38.dp) },
                    trailingContent = { androidx.compose.material3.Switch(checked = m in p.enabledModules, onCheckedChange = { vm.toggleModule(m, it) }) },
                    colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                )
            }
        }

        SettingsGroup(SSettings.aiAndAlerts.t()) {
            SettingsNavRow(
                SSettings.smartAi.t(),
                subtitle = if (p.smartAiEnabled) SAiConsent.statusOn.t() else SAiConsent.statusOff.t(),
                icon = Icons.Rounded.AutoAwesome,
                onClick = { nav.navigate(SmartAiRoute) },
            )
            TranslationModelRow(s.model, onDownload = vm::downloadModel, onDelete = vm::deleteModel)
            SettingsNavRow(SSettings.notifications.t(), icon = Icons.Rounded.Notifications, onClick = { nav.navigate(NotificationSettingsRoute) })
            SettingsSwitchRow(SSettings.budgetLock.t(), checked = p.biometricLockBudget, onCheckedChange = { on -> if (on) vm.setBiometric(true) else ifUnlocked { vm.setBiometric(false) } }, icon = Icons.Rounded.Fingerprint)
            SettingsNavRow(SSettings.city.t(), trailing = p.city + (p.pilotCode?.let { " · $it" } ?: ""), icon = Icons.Rounded.LocationCity, onClick = { editCity = true })
        }

        SettingsGroup(SAccount.title.t()) {
            SettingsNavRow(SAccount.title.t(), subtitle = SAccount.rowOff.t(), icon = Icons.Rounded.AccountCircle, onClick = { ifUnlocked { nav.navigate(AccountRoute) } })
        }

        SettingsGroup(SSettings.dataSection.t()) {
            SettingsNavRow(SSettings.exportData.t(), subtitle = SSettings.exportDataNote.t(), icon = Icons.Rounded.UploadFile, onClick = { ifUnlocked { exportLauncher.launch("easy-life-export.json") } })
            // "*/*": some file apps don't know that a .json file is JSON.
            SettingsNavRow(SExtra.restore.t(), subtitle = SExtra.restoreNote.t(), icon = Icons.Rounded.Restore, onClick = { ifUnlocked { restoreLauncher.launch(arrayOf("*/*")) } })
            SettingsNavRow(SSettings.deleteData.t(), icon = Icons.Rounded.DeleteForever, onClick = { confirmDelete = true })
            SettingsNavRow(SSettings.privacy.t(), icon = Icons.Rounded.Policy, onClick = { nav.navigate(PrivacyRoute) })
        }

        SettingsGroup(SSettings.impactSection.t()) {
            SettingsSwitchRow(SSettings.impactOptIn.t(), checked = p.impactOptIn, onCheckedChange = vm::setImpact, icon = Icons.Rounded.VolunteerActivism)
            SettingsSwitchRow(SSettings.demoMode.t(), subtitle = SSettings.demoModeNote.t(), checked = p.demoMode, onCheckedChange = vm::setDemo, icon = Icons.Rounded.Science)
            SettingsNavRow(SSettings.impactReport.t(), icon = Icons.Rounded.Assessment, onClick = { nav.navigate(ImpactReportRoute) })
            SettingsNavRow(SSettings.feedback.t(), icon = Icons.Rounded.RateReview, onClick = { nav.navigate(FeedbackRoute) })
        }

        SettingsGroup(SSettings.about.t()) {
            val versionText = "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})"
            val tapsText = SSettings.tapsToDev
            val unlocked = SSettings.devToolsUnlocked.t()
            ListItem(
                headlineContent = { Text(SSettings.version.t()) },
                supportingContent = { Text(versionText) },
                leadingContent = { TintedIcon(Icons.Rounded.Info, MaterialTheme.colorScheme.primary, MaterialTheme.colorScheme.primaryContainer, size = 38.dp) },
                modifier = Modifier.clickable {
                    val left = vm.tapVersion()
                    scope.launch {
                        snackbar.currentSnackbarData?.dismiss()
                        snackbar.showSnackbar(if (left == 0) unlocked else if (left <= 3) tapsText.format(lang, left) else return@launch)
                    }
                },
                colors = ListItemDefaults.colors(containerColor = Color.Transparent),
            )
            s.config?.let { c ->
                ListItem(
                    headlineContent = { Text(SSettings.tariffData.t()) },
                    supportingContent = { Text(SSettings.tariffUpdated.t(c.tariffs.updatedOn) + " · " + c.tariffs.version + " · " + c.source) },
                    colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                )
            }
            if (!s.firebase) {
                Text(SSettings.firebaseOff.t(), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp))
            }
            if (p.devToolsUnlocked) SettingsNavRow(SSettings.devTools.t(), icon = Icons.Rounded.Build, onClick = { nav.navigate(DevToolsRoute) })
        }
    }

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text(SSettings.deleteConfirmTitle.t()) },
            text = { Text(SSettings.deleteConfirmBody.t()) },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    vm.deleteEverything { (context as? Activity)?.recreate() }
                }) { Text(SCommon.delete.t(), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text(SCommon.cancel.t()) } },
        )
    }
    if (editCity) {
        var city by remember { mutableStateOf(p.city) }
        var pilot by remember { mutableStateOf(p.pilotCode ?: "") }
        AlertDialog(
            onDismissRequest = { editCity = false },
            title = { Text(SSettings.city.t()) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        PakistanCities.forEach { c -> FilterChip(city == c, { city = c }, { Text(c) }) }
                    }
                    ConfirmField(SSettings.pilot.t(), pilot, { pilot = it.take(20) })
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.setCity(city)
                    vm.setPilot(pilot)
                    editCity = false
                }) { Text(SCommon.save.t()) }
            },
            dismissButton = { TextButton(onClick = { editCity = false }) { Text(SCommon.cancel.t()) } },
        )
    }
}

@Composable
private fun TranslationModelRow(state: ModelState, onDownload: (Boolean) -> Unit, onDelete: () -> Unit) {
    ListItem(
        headlineContent = { Text(SSettings.translationModel.t()) },
        supportingContent = {
            Column {
                Text(
                    when (state) {
                        ModelState.READY -> SSettings.modelReady.t()
                        ModelState.DOWNLOADING -> SSettings.modelDownloading.t()
                        ModelState.FAILED -> SSettings.modelFailed.t()
                        else -> SSettings.modelMissing.t()
                    },
                )
                if (state == ModelState.DOWNLOADING) LinearProgressIndicator(Modifier.padding(top = 6.dp))
                when (state) {
                    ModelState.READY -> TextButton(onClick = onDelete) { Text(SSettings.deleteModel.t()) }
                    ModelState.DOWNLOADING -> Unit
                    else -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { onDownload(true) }) { Text(SSettings.download.t()) }
                        TextButton(onClick = { onDownload(false) }) { Text(SSettings.downloadAnyNetwork.t()) }
                    }
                }
            }
        },
        leadingContent = { androidx.compose.material3.Icon(Icons.Rounded.Translate, null) },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
    )
}

@Composable
private fun ChoiceRow(content: @Composable FlowRowScope.() -> Unit) =
    FlowRow(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), content = content)

private fun paletteLabel(p: ColorPalette) = when (p) {
    ColorPalette.TEAL -> SSettings.paletteTeal
    ColorPalette.BLUE -> SSettings.paletteBlue
    ColorPalette.GREEN -> SSettings.paletteGreen
    ColorPalette.PURPLE -> SSettings.palettePurple
    ColorPalette.ORANGE -> SSettings.paletteOrange
    ColorPalette.ROSE -> SSettings.paletteRose
    ColorPalette.WALLPAPER -> SSettings.paletteWallpaper
}

private val WallpaperSwatch = Brush.sweepGradient(
    listOf(Color(0xFFE57373), Color(0xFFFFD54F), Color(0xFF81C784), Color(0xFF64B5F6), Color(0xFFBA68C8), Color(0xFFE57373)),
)

/** Round colour swatches; the whole app recolours as soon as one is tapped. "Wallpaper" needs Android 12+. */
@Composable
private fun PaletteChooser(selected: ColorPalette, onSelect: (ColorPalette) -> Unit) {
    val options = ColorPalette.entries.filter { it != ColorPalette.WALLPAPER || supportsWallpaperColors() }
    FlowRow(
        Modifier.padding(horizontal = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        options.forEach { palette ->
            val label = paletteLabel(palette).t()
            val description = SSettings.colourOf.t(label)
            val isSelected = palette == selected
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier
                    .width(68.dp)
                    .clip(MaterialTheme.shapes.medium)
                    .selectable(selected = isSelected, role = Role.RadioButton, onClick = { onSelect(palette) })
                    .semantics { contentDescription = description }
                    .padding(vertical = 6.dp),
            ) {
                val fill = if (palette == ColorPalette.WALLPAPER) WallpaperSwatch else SolidColor(paletteSwatch(palette))
                Box(
                    Modifier
                        .size(46.dp)
                        .border(
                            width = if (isSelected) 3.dp else 1.dp,
                            color = if (isSelected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outlineVariant,
                            shape = CircleShape,
                        )
                        .padding(4.dp)
                        .clip(CircleShape)
                        .background(fill),
                    contentAlignment = Alignment.Center,
                ) {
                    when {
                        isSelected -> Icon(Icons.Rounded.Check, contentDescription = null, tint = Color.White)
                        palette == ColorPalette.WALLPAPER -> Icon(Icons.Rounded.Wallpaper, contentDescription = null, tint = Color.White)
                    }
                }
                Text(label, style = MaterialTheme.typography.labelMedium, maxLines = 1, modifier = Modifier.padding(top = 4.dp))
            }
        }
    }
    if (supportsWallpaperColors()) {
        Text(
            SSettings.paletteWallpaperNote.t(),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
        )
    }
}
