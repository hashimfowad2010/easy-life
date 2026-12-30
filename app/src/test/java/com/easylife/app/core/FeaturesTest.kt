package com.easylife.app.core

import com.easylife.app.core.ai.schema.BillExtractResult
import com.easylife.app.core.data.db.MeterEntity
import com.easylife.app.core.data.repo.MeterBundle
import com.easylife.app.core.i18n.AppLanguage
import com.easylife.app.core.limits.FamilyCode
import com.easylife.app.core.limits.FamilyDecode
import com.easylife.app.core.limits.FamilyMonth
import com.easylife.app.core.limits.FamilyReading
import com.easylife.app.core.limits.FamilyUpdate
import com.easylife.app.core.limits.MeterDashboard
import com.easylife.app.core.limits.MeterDashboardCalculator
import com.easylife.app.core.limits.Risk
import com.easylife.app.core.limits.SolarCalculator
import com.easylife.app.core.limits.SolarScheme
import com.easylife.app.core.limits.TariffCalculator
import com.easylife.app.core.limits.TariffConfig
import com.easylife.app.core.parse.BillReport
import com.easylife.app.feature.limits.spokenWarning
import com.easylife.app.widget.widgetContent
import kotlinx.serialization.json.Json
import java.io.File
import java.time.LocalDate
import java.time.LocalDateTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** New in v0.11.0: family updates, solar homes, a changing official limit, spoken warnings, the widget, bill reports. */
class FeaturesTest {
    private val config = Json { ignoreUnknownKeys = true }.decodeFromString(TariffConfig.serializer(), File("src/main/assets/config/tariffs.json").readText())
    private val calc = TariffCalculator(config)
    private val now = 1_798_600_000_000L
    private val nowMinutes = now / 60_000

    private val update = FamilyUpdate(
        id = "0c8f2a4e-1111-4222-8333-444455556666", name = "Home", start = "2026-12-17", startReading = 10_611.0, expected = "2027-01-17",
        readings = (1..12).map { FamilyReading(nowMinutes - it * 1440L, 10_700.0 - it * 7) }, months = (1..12).map { FamilyMonth("2026-%02d".format(it), 100 + it) },
    )

    // ---- family

    @Test
    fun familyCodeSurvivesAWhatsAppMessage() {
        val code = FamilyCode.encode(update)
        assertEquals(FamilyDecode.Ok(update), FamilyCode.decode("⚡ Home: 93 of 200 units\n\nShare this:\n$code\nSent from my phone", now))
        assertFalse(code.any { it in "_*~+/ " }, "characters WhatsApp would change")
        assertTrue(code.length < 1_500, "fits in a message: ${code.length}")
    }

    @Test
    fun damagedOrHostileFamilyCodesAreRefused() {
        val code = FamilyCode.encode(update)
        assertEquals(FamilyDecode.None, FamilyCode.decode("Kal milte hain", now))
        assertEquals(FamilyDecode.Damaged, FamilyCode.decode(code.dropLast(3), now))
        assertEquals(FamilyDecode.Damaged, FamilyCode.decode(code.replaceRange(30, 31, if (code[30] == 'A') "B" else "A"), now))
        assertEquals(FamilyDecode.Damaged, FamilyCode.decode("EL1:oops", now))
        fun refused(u: FamilyUpdate) = assertEquals(FamilyDecode.Damaged, FamilyCode.decode(FamilyCode.encode(u), now), u.toString().take(80))
        refused(update.copy(id = "x"))
        refused(update.copy(start = "yesterday"))
        refused(update.copy(limit = -5))
        refused(update.copy(digits = 99))
        refused(update.copy(solar = "FREE"))
        refused(update.copy(category = "KING"))
        refused(update.copy(readings = listOf(FamilyReading(nowMinutes, -1.0))))
        refused(update.copy(readings = listOf(FamilyReading(nowMinutes + 10_000, 5.0))))
        refused(update.copy(months = listOf(FamilyMonth("2026-13", 5))))
        // A small message that unpacks into something huge.
        refused(update.copy(name = "A".repeat(400_000)))
        val odd = assertIs<FamilyDecode.Ok>(FamilyCode.decode(FamilyCode.encode(update.copy(name = "  Na\nni ".padEnd(60, 'x'), provider = "<b>K-Electric")), now))
        assertEquals(30, odd.update.name.length)
        assertFalse('\n' in odd.update.name)
        assertEquals("bK-Electric", odd.update.provider)
    }

    @Test
    fun onlyNewReadingsAreAdded() {
        val have = listOf(FamilyReading(1, 10.0), FamilyReading(2, 20.0))
        assertEquals(listOf(FamilyReading(3, 30.0)), FamilyCode.newReadings(have, have + FamilyReading(3, 30.0) + FamilyReading(3, 30.0)))
    }

    // ---- solar

    private val start = LocalDate.of(2026, 12, 1)
    private fun solar(scheme: SolarScheme, exports: List<Pair<Int, Double>>, rate: Double? = null, import: Int? = 300, exportStart: Double? = 1000.0) = SolarCalculator.compute(
        scheme, import, exportStart, exports.map { (day, v) -> LocalDateTime.of(2026, 12, day, 12, 0) to v }, start, start.plusDays(30), rate,
    ) { units -> units * 10.0 }

    @Test
    fun netMeteringCancelsUnitsOneForOne() {
        // 100 units given in 15 days -> 200 by the end of the 30-day cycle; 300 taken -> 100 to pay for.
        val s = solar(SolarScheme.NET_METERING, listOf(8 to 1040.0, 16 to 1100.0))!!
        assertEquals(100.0, s.exportedSoFar)
        assertEquals(200.0, s.exportedProjected!!, 1e-6)
        assertEquals(listOf<Int?>(100, 0), listOf(s.netUnits, s.creditUnits))
        assertEquals(1000.0, s.estimate)
        val sunny = solar(SolarScheme.NET_METERING, listOf(16 to 1200.0))!!
        assertEquals(listOf<Int?>(0, 100), listOf(sunny.netUnits, sunny.creditUnits))
    }

    @Test
    fun netBillingBuysExportsInRupeesAtTheUsersRate() {
        val s = solar(SolarScheme.NET_BILLING, listOf(16 to 1100.0), rate = 8.0)!!
        assertEquals(300 * 10.0 - 200 * 8.0, s.estimate!!, 1e-6)
        assertNull(s.netUnits)
        assertTrue(solar(SolarScheme.NET_BILLING, listOf(16 to 1100.0), rate = 8.0, import = 50)!!.estimate!! < 0)
    }

    @Test
    fun solarNeverGuesses() {
        assertNull(solar(SolarScheme.NONE, emptyList()))
        val noRate = solar(SolarScheme.NET_BILLING, listOf(16 to 1100.0))!!
        assertTrue(noRate.needsRate)
        assertNull(noRate.estimate)
        assertTrue(solar(SolarScheme.NET_METERING, emptyList())!!.needsExportReading)
        assertTrue(solar(SolarScheme.NET_METERING, listOf(16 to 1100.0), exportStart = null)!!.needsExportReading)
        // Meter swapped: lower than the start.
        assertNull(solar(SolarScheme.NET_METERING, listOf(16 to 5.0))!!.estimate)
    }

    // ---- official limit

    @Test
    fun metersFollowTheOfficialLimitUnlessTheUserChoseOne() {
        val auto = MeterEntity(name = "Home")
        val own = MeterEntity(name = "Shop", limitUnits = 300, limitCustom = true)
        assertEquals(listOf(200, 300), listOf(auto, own).map { it.effectiveLimit(200) })
        assertEquals(listOf(250, 300), listOf(auto, own).map { it.effectiveLimit(250) })
        assertEquals(250, TariffCalculator(config.copy(protectedThreshold = 250)).protectedThreshold)
    }

    // ---- spoken warning, widget

    private fun dashboard(used: Double, limit: Int = 200): MeterDashboard = MeterDashboardCalculator.compute(
        MeterDashboardCalculator.Input(
            meterId = 1, limitUnits = limit, safetyBuffer = 5, cycleStartDate = start, cycleStartReading = 1000.0, expectedReadingDate = start.plusDays(30),
            categoryOverride = null, billingModeOverride = null, calibrationMultiplier = null, meterDigits = 5,
            readings = listOf(MeterDashboardCalculator.Reading(LocalDateTime.of(2026, 12, 13, 12, 0), 1000 + used, 1)), history = emptyList(),
            now = LocalDateTime.of(2026, 12, 13, 13, 0),
        ),
        calc,
    )

    @Test
    fun spokenWarningHasNoInvisibleMarks() {
        for (lang in AppLanguage.entries) {
            val text = spokenWarning(dashboard(96.0), lang)
            assertTrue(text.isNotBlank())
            assertTrue(text.none { it.code in 0x2066..0x2069 }, text)
            assertTrue("200" in text, text)
        }
        assertTrue("یونٹ" in spokenWarning(dashboard(96.0), AppLanguage.UR))
    }

    @Test
    fun widgetShowsUnitsAndNeverPersonalDetails() {
        val meter = MeterEntity(name = "Home", referenceNo = "11 11234 0001234 U")
        val c = widgetContent(MeterBundle(meter, emptyList(), emptyList(), dashboard(96.0)), AppLanguage.EN)
        assertEquals("96 / 200", c.units)
        assertEquals(48, c.percent)
        assertEquals(Risk.DANGER, c.risk)
        assertTrue("day" in c.perDay)
        assertFalse("0001234" in c.toString())
        val over = widgetContent(MeterBundle(meter, emptyList(), emptyList(), dashboard(260.0)), AppLanguage.EN)
        assertEquals(listOf("", "100"), listOf(over.perDay, over.percent.toString()))
        assertEquals("—", widgetContent(null, AppLanguage.EN).units)
    }

    // ---- private bill report

    @Test
    fun billReportHidesWhoTheBillBelongsTo() {
        val ocr = "LESCO\nREFERENCE NO   NAME AND ADDRESS\n99 11234 0001234 U   AHMED KHAN\nHOUSE 12 STREET 4\nJOHAR TOWN\nUNITS CONSUMED 112\nCALL 0300 123 4567"
        val r = BillReport.build(ocr, BillExtractResult(billType = "electricity", provider = "LESCO", referenceNo = "99 11234 0001234 U", unitsConsumed = 112), "0.11.0")
        listOf("AHMED", "HOUSE", "JOHAR", "0001234", "4567").forEach { assertFalse(it in r, "$it in $r") }
        assertTrue("UNITS CONSUMED 112" in r)
        assertTrue("units=112" in r)
    }
}
