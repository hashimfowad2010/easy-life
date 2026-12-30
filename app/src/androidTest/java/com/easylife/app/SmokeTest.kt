package com.easylife.app

import android.app.Activity
import android.app.Instrumentation
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.graphics.Bitmap
import android.os.Looper
import androidx.appcompat.app.AppCompatDelegate
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.hasTextExactly
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.printToString
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.core.os.LocaleListCompat
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.easylife.app.core.limits.FamilyCode
import com.easylife.app.core.limits.FamilyReading
import com.easylife.app.core.limits.FamilyUpdate
import org.junit.Rule
import org.junit.rules.Timeout
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.time.LocalDate
import java.util.concurrent.TimeUnit

/**
 * End-to-end smoke test on an emulator (CI): onboarding, demo data, every main screen in English and Urdu,
 * and a sample bill scan. Fails on any crash. Saves screenshots for the README.
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
class SmokeTest {

    /** A hang fails the test (with evidence) instead of running until the CI job is killed. */
    @get:Rule
    val timeout: Timeout = Timeout.builder().withTimeout(15, TimeUnit.MINUTES).withLookingForStuckThread(true).build()

    @get:Rule
    val compose = createEmptyComposeRule()

    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val shotsDir: File by lazy {
        // AGP pulls this folder to build/outputs/connected_android_test_additional_output after the run.
        (InstrumentationRegistry.getArguments().getString("additionalTestOutputDir")?.let(::File)
            ?: File(instrumentation.targetContext.getExternalFilesDir(null), "screenshots")).apply { mkdirs() }
    }

    /**
     * On Android 13+ AppCompat reaches the system LocaleManager through a live activity, so with no activity open
     * the call silently does nothing. Always switch while the app is on screen (as a user does in Settings).
     */
    private fun setLocale(tag: String) {
        scenario!!.onActivity { AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags(tag)) }
        compose.waitForIdle()
    }

    private fun waitText(text: String, timeout: Long = 20_000) =
        compose.waitUntil(timeout) { compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }

    private fun click(text: String) {
        waitText(text)
        val node = compose.onAllNodesWithText(text, substring = true).onFirst()
        // Taller Urdu text pushes some buttons below the screen: scroll them into view like a user would.
        runCatching { node.performScrollTo() }
        node.performClick()
        compose.waitForIdle()
    }

    private fun clickDescription(description: String) {
        compose.waitUntil(10_000) { compose.onAllNodesWithContentDescription(description).fetchSemanticsNodes().isNotEmpty() }
        val node = compose.onAllNodesWithContentDescription(description).onFirst()
        runCatching { node.performScrollTo() }
        node.performClick()
        compose.waitForIdle()
    }

    private var scenario: ActivityScenario<MainActivity>? = null

    private fun back() {
        scenario?.onActivity { it.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
    }

    private fun shot(name: String) {
        compose.waitForIdle()
        Thread.sleep(400)
        runCatching {
            val bmp = compose.onAllNodes(isRoot()).onFirst().captureToImage().asAndroidBitmap()
            File(shotsDir, "$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
    }

    @Test
    fun firstRunDemoAndMainScreensInBothLanguages() {
        try {
            runFlow()
        } catch (e: Throwable) {
            // Evidence for CI that works even if the app never goes idle (a hang): a plain screenshot, the main
            // thread's stack, and the UI tree if it can be read within 15 s.
            runCatching {
                instrumentation.uiAutomation.takeScreenshot()?.let { bmp ->
                    File(shotsDir, "zz-failure.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
                }
            }
            runCatching { File(shotsDir, "zz-main-thread.txt").writeText(Looper.getMainLooper().thread.stackTrace.joinToString("\n")) }
            val tree = Thread {
                runCatching {
                    File(shotsDir, "zz-failure-tree.txt").writeText(compose.onAllNodes(isRoot()).onFirst().printToString(maxDepth = 40))
                }
            }
            tree.start()
            tree.join(15_000)
            throw e
        }
    }

    private fun runFlow() {
        scenario = ActivityScenario.launch(MainActivity::class.java)
        setLocale("en")

        // Onboarding (English is already the app language, so choosing it does not restart the screen).
        waitText("Welcome to Easy Life")
        shot("en-00-onboarding")
        click("English")
        waitText("What would you like to use?")
        click("Next")
        waitText("Your city")
        click("Next")
        waitText("Help show that Easy Life works")
        click("No thanks")

        // Today -> demo data.
        waitText("Try with demo data")
        shot("en-01-today-empty")
        click("Try with demo data")
        waitText("Bijli Guard", 40_000)
        shot("en-02-today-demo")

        // Bijli Guard dashboard.
        click("Bijli Guard")
        waitText("Daily allowance")
        shot("en-03-bijli-guard")
        waitText("Listen")
        clickDescription("Family")
        waitText("Send my meter to family")
        waitText("Add an update from family")
        shot("en-17-family")
        back()
        waitText("Daily allowance")
        compose.onAllNodes(hasScrollAction()).onFirst().performScrollToNode(hasText("See saving tips"))
        click("See saving tips")
        waitText("Appliance advisor")
        shot("en-04-appliances")
        back()
        back()

        // Modules grid -> Bills, Urdu Helper.
        click("Modules")
        waitText("Smart Shopping")
        shot("en-05-modules")
        click("Bills")
        waitText("Upcoming")
        shot("en-06-bills")
        back()
        // Smart Shopping: the demo list and its price comparison. (Budget screens block screenshots on purpose.)
        click("Smart Shopping")
        waitText("Weekly groceries")
        click("Weekly groceries")
        waitText("Compare prices")
        shot("en-14-shopping-list")
        click("Compare prices")
        waitText("Prices in stores now")
        // Live shops: a price, or an honest "couldn't reach" if the test machine is blocked.
        compose.waitUntil(45_000) {
            listOf("Cheapest for each item", "Couldn't reach the stores", "Not found in these stores").any { compose.onAllNodesWithText(it, substring = true).fetchSemanticsNodes().isNotEmpty() }
        }
        shot("en-15-shopping-compare")
        scrollTo("Best single shop")
        back()
        back()
        back()
        click("Urdu Helper")
        waitText("Scan & Read")
        shot("en-07-urdu-text")
        click("Scan & Read")
        waitText("Saved papers")
        click("More")
        waitText("Things to do")
        shot("en-08-urdu-document")
        back()
        back()

        // Universal Scan with the fictional sample bill (parsed on the device).
        clickDescription("Scan")
        click("Sample LESCO bill")
        waitText("This looks like")
        shot("en-09-scan-confirm")
        click("Continue")
        waitText("Check the bill")
        shot("en-10-bill-confirm")
        back()
        back()

        // Settings and the developer tools unlock.
        click("Settings")
        waitText("Language")
        shot("en-11-settings")
        // Appearance: another colour scheme recolours the whole app at once; then back to the default.
        clickDescription("Colour: Purple")
        shot("en-12-settings-purple")
        click("Today")
        waitText("Bijli Guard")
        shot("en-13-today-purple")
        click("Settings")
        clickDescription("Colour: Teal")
        click("Impact report")
        waitText("Highlights")
        shot("en-16-impact-report")
        back()
        waitText("Language")
        click("Log in to see your data")
        waitText("Create account")
        shot("en-24-account")
        back()
        solarHome()
        familyMessage()
        // Urdu: the whole UI right-to-left. Switch while the app is open, then start fresh on Today.
        setLocale("ur")
        scenario?.close()
        scenario = ActivityScenario.launch(MainActivity::class.java)
        waitText("بجلی گارڈ", 30_000)
        shot("ur-01-today")
        click("بجلی گارڈ")
        waitText("روزانہ کی حد")
        shot("ur-02-bijli-guard")
        back()
        click("حصے")
        // Urdu tiles are taller (Nastaliq), so Smart Shopping is below the fold: wait for a visible tile.
        waitText("اردو مددگار")
        shot("ur-03-modules")
        click("اردو مددگار")
        waitText("اسکین اور پڑھیں")
        click("اسکین اور پڑھیں")
        waitText("محفوظ کاغذات")
        click("مزید")
        waitText("کرنے کے کام")
        shot("ur-04-urdu-document")
        scenario?.close()

        // 200 % font size (Android Settings → Display → Font size) in Urdu, the tallest script: still usable.
        setFontScale(2.0f)
        try {
            scenario = ActivityScenario.launch(MainActivity::class.java)
            waitText("بجلی گارڈ", 30_000)
            shot("ur-large-01-today")
            click("بجلی گارڈ")
            // At 2x font the stat tiles are below the fold (not composed yet): wait for the top bar's back button.
            compose.waitUntil(20_000) { compose.onAllNodesWithContentDescription("واپس").fetchSemanticsNodes().isNotEmpty() }
            shot("ur-large-02-bijli-guard")
            back()
            click("سیٹنگز")
            waitText("زبان")
            shot("ur-large-03-settings")
            scenario?.close()
        } catch (e: Throwable) {
            // Evidence at the large font, before it is reset below.
            shot("zz-failure-large-font")
            throw e
        } finally {
            setFontScale(1.0f)
        }
        exportAndRestore()
    }

    /**
     * Settings → Export, then Restore with that file. Android's file picker is answered by the test, everything else
     * is real. Demo rows are left out of a restore: only the meter that came from family is still there.
     */
    private fun exportAndRestore() {
        val file = File(instrumentation.targetContext.cacheDir, "smoke-backup.json").apply { writeText("") }
        val picked = Instrumentation.ActivityResult(Activity.RESULT_OK, Intent().setData(Uri.fromFile(file)))
        val monitors = listOf(Intent.ACTION_CREATE_DOCUMENT, Intent.ACTION_OPEN_DOCUMENT).map { action ->
            instrumentation.addMonitor(IntentFilter(action).apply { addDataType("*/*") }, picked, true)
        }
        try {
            scenario = ActivityScenario.launch(MainActivity::class.java)
            setLocale("en")
            scenario?.close()
            scenario = ActivityScenario.launch(MainActivity::class.java)
            click("Settings")
            click("Export all my data")
            waitText("Exported")
            check(file.readText().contains("\"schema\": 2")) { "backup not written" }
            // The "Exported" message covers the row below it until it goes away.
            compose.waitUntil(15_000) { compose.onAllNodesWithText("Exported (", substring = true).fetchSemanticsNodes().isEmpty() }
            click("Restore from a backup")
            waitText("Replace everything on this phone?")
            shot("en-22-restore-question")
            compose.onNode(hasTextExactly("Replace")).performClick()
            waitText("Backup restored", 30_000)
            click("Today")
            waitText("85", 30_000)
            // The weekly summary follows too: nothing about the demo family's bill is left.
            compose.waitUntil(20_000) { compose.onAllNodesWithText("LESCO bill", substring = true).fetchSemanticsNodes().isEmpty() }
            waitText("85 of 200")
            shot("en-25-after-restore")
            scenario?.close()
        } finally {
            monitors.forEach(instrumentation::removeMonitor)
        }
    }

    private fun scrollTo(text: String) {
        compose.waitForIdle()
        compose.waitUntil(20_000) { compose.onAllNodes(hasScrollAction()).fetchSemanticsNodes().isNotEmpty() }
        compose.onAllNodes(hasScrollToIndexAction()).onFirst().performScrollToNode(hasText(text, substring = true))
        compose.waitForIdle()
    }

    private fun type(label: String, value: String) {
        val field = compose.onAllNodes(hasText(label, substring = true) and hasSetTextAction()).onFirst()
        runCatching { field.performScrollTo() }
        field.performTextReplacement(value)
        compose.waitForIdle()
    }

    /** Switch the demo meter to net billing and see the solar card replace the ordinary bill estimate. */
    private fun solarHome() {
        click("Today")
        click("Bijli Guard")
        waitText("Daily allowance")
        clickDescription("Meter settings")
        click("Net billing")
        waitText("Buyback rate")
        shot("en-18-meter-solar")
        type("Export reading on the last bill", "500")
        click("Save")
        waitText("Daily allowance")
        scrollTo("Solar this month")
        // Without a rate the app asks instead of guessing.
        waitText("Add your buyback rate")
        clickDescription("Meter settings")
        waitText("Solar panels")
        type("Buyback rate", "10")
        click("Save")
        waitText("Solar this month")
        scrollTo("Add reading")
        click("Add reading")
        waitText("Reading (kWh units on the meter)")
        type("Reading (kWh units on the meter)", "10720")
        type("Export reading", "560")
        shot("en-23-solar-reading")
        click("Save")
        scrollTo("Solar this month")
        waitText("Given to the grid so far")
        waitText("60 units")
        waitText("Estimated")
        shot("en-19-solar-card")
        clickDescription("Meter settings")
        click("No solar")
        click("Save")
        waitText("Estimated bill this cycle")
        back()
    }

    /** A family message shared from WhatsApp: preview, accept, and the meter appears in Bijli Guard. */
    private fun familyMessage() {
        val now = System.currentTimeMillis() / 60_000
        val today = LocalDate.now()
        val code = FamilyCode.encode(
            FamilyUpdate(
                id = "smoke-test-meter", name = "Nani", start = today.minusDays(10).toString(), startReading = 5_000.0,
                expected = today.plusDays(20).toString(),
                readings = listOf(FamilyReading(now - 5 * 1440, 5_040.0), FamilyReading(now - 60, 5_085.0)),
            ),
        )
        scenario?.close()
        scenario = ActivityScenario.launch(
            Intent(instrumentation.targetContext, MainActivity::class.java).setAction(Intent.ACTION_SEND).setType("text/plain")
                .putExtra(Intent.EXTRA_TEXT, "Hello\n$code"),
        )
        waitText("Update for \"Nani\"", 30_000)
        scenario?.close()
        scenario = ActivityScenario.launch(Intent(instrumentation.targetContext, MainActivity::class.java).putExtra(MainActivity.EXTRA_ROUTE, "limits/listen"))
        waitText("Daily allowance", 30_000)
        clickDescription("Family")
        waitText("Update for \"Nani\"", 30_000)
        shot("en-20-family-preview")
        click("Add to my phone")
        waitText("Shared by family", 30_000)
        waitText("85")
        shot("en-21-family-meter")
        // Back to the demo family's meter for the Urdu screens.
        click("Home")
        waitText("Daily allowance")
        back()
    }

    private fun setFontScale(scale: Float) {
        instrumentation.uiAutomation.executeShellCommand("settings put system font_scale $scale").close()
        Thread.sleep(1_000)
    }
}
