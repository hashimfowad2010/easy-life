package com.easylife.app.core

import com.easylife.app.core.ai.Masker
import com.easylife.app.core.budget.Categorizer
import com.easylife.app.core.budget.CsvStatement
import com.easylife.app.core.budget.Dedupe
import com.easylife.app.core.budget.Pairing
import com.easylife.app.core.budget.Tx
import com.easylife.app.core.limits.ConsumerCategory
import com.easylife.app.core.limits.MeterDashboardCalculator
import com.easylife.app.core.limits.MonthUsage
import com.easylife.app.core.limits.ProtectedStatusEvaluator
import com.easylife.app.core.limits.RefNo
import com.easylife.app.core.limits.TariffCalculator
import com.easylife.app.core.limits.TariffConfig
import com.easylife.app.core.ocr.OcrDocument
import com.easylife.app.core.parse.BillParser
import com.easylife.app.core.parse.SmsParser
import com.easylife.app.core.shopping.CommunityPrices
import kotlinx.serialization.json.Json
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.YearMonth
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Regression tests for the December 2026 audit (v0.11.0). Mirrors web/src/core/audit.test.ts. */
class AuditTest {
    private val calc = TariffCalculator(
        Json { ignoreUnknownKeys = true }.decodeFromString(TariffConfig.serializer(), File("src/main/assets/config/tariffs.json").readText()),
    )

    private fun dashboard(july: Int) = MeterDashboardCalculator.compute(
        MeterDashboardCalculator.Input(
            meterId = 1, limitUnits = 200, safetyBuffer = 5, cycleStartDate = LocalDate.of(2026, 12, 1), cycleStartReading = 1000.0,
            expectedReadingDate = LocalDate.of(2026, 12, 31), categoryOverride = null, billingModeOverride = null, calibrationMultiplier = null,
            meterDigits = 5, readings = listOf(MeterDashboardCalculator.Reading(LocalDateTime.of(2026, 12, 13, 12, 0), 1096.0, 1)),
            history = (6..11).map { MonthUsage(YearMonth.of(2026, it), if (it == 7) july else 150) }, now = LocalDateTime.of(2026, 12, 13, 13, 0),
        ),
        calc,
    )

    @Test
    fun estimateNeverPromisesProtectedRatesToAHouseholdThatLostThem() {
        val lost = dashboard(july = 201)
        assertEquals(ConsumerCategory.NON_PROTECTED, lost.category)
        assertEquals(calc.estimate(200, ConsumerCategory.NON_PROTECTED).total, lost.estimateUnder!!.total)
        assertEquals(ConsumerCategory.PROTECTED, dashboard(july = 150).estimateUnder!!.category)
    }

    @Test
    fun protectedLooksBackSixCalendarMonthsNotSixRows() {
        val h = listOf(MonthUsage(YearMonth.of(2026, 1), 260)) + (7..10).map { MonthUsage(YearMonth.of(2026, it), 150) }
        val s = ProtectedStatusEvaluator.evaluate(h)
        assertTrue(s.crossedMonths.isEmpty())
        assertNull(s.isProtected)
        assertNull(ProtectedStatusEvaluator.evaluate(emptyList()).isProtected)
    }

    @Test
    fun aDifferentReferenceIsAnotherMeterOrVoucher() {
        val known = listOf("11 11234 0001234 U")
        assertEquals(known[0], RefNo.pick(known, "11112340001234") { it })
        assertNull(RefNo.pick(known, "11 11234 0009999 U") { it })
        assertEquals(known[0], RefNo.pick(known, null) { it })
        // A meter typed in by hand has no reference yet: the first bill adopts it.
        assertEquals("" to 2, RefNo.pick(listOf("11 11234 0001234 U" to 1, "" to 2), "11 11234 0009999 U") { it.first })
        assertNull(RefNo.cycleStartReading(null, sameCycle = false, previous = 1000.0))
        assertEquals(1000.0, RefNo.cycleStartReading(null, sameCycle = true, previous = 1000.0))
    }

    @Test
    fun oneTimeCodesWithoutTheWordOtpAreDropped() {
        listOf(
            "Your JazzCash code: 482913",
            "Use 493021 to complete your payment of Rs 5,000 at DARAZ",
            "Enter 4821 to authorise purchase of PKR 1,200",
            "PKR 9,000 purchase at KFC. 118204 to confirm.",
            "آپ کا کوڈ ۴۸۲۹۱۳ ہے",
            "Rs 5000 will be debited. Code 123456. Never share your PIN.",
            "Use 123456 to pay Rs 500 debited from your account. Do not share this code.",
        ).forEach { assertTrue(SmsParser.isSecurityMessage(it), it) }
        assertFalse(SmsParser.isSecurityMessage("Rs 500 debited at branch code: 0123"))
    }

    @Test
    fun aRealAlertThatEndsWithSafetyAdviceIsKept() {
        listOf(
            "PKR 5,000.00 was debited from your A/C ***1234 at DARAZ on 12-Dec-26. Never share your OTP, PIN or password with anyone.",
            "Rs 2,000 received from ALI in your account. Do not share your PIN.",
        ).forEach {
            assertFalse(SmsParser.isSecurityMessage(it), it)
            assertEquals(SmsParser.Kind.TRANSACTION, SmsParser.parse("HBL", it).kind)
        }
    }

    @Test
    fun maskingHidesSpacedAndUrduNumbersAndNamesInTableHeaders() {
        listOf("0300 123 4567", "+92 300 123 4567", "0300-123-4567", "۰۳۰۰۱۲۳۴۵۶۷", "35202 1234567 1", "042 35761234", "1234567890")
            .forEach { assertEquals("Call [MASKED] now", Masker.forCloud("Call $it now").text) }
        val keep = "Rs 1,250.00 due 22-10-2026, 201 units, 10611 kWh"
        assertEquals(keep, Masker.forCloud(keep).text)
        val r = Masker.forFreeTier(
            "REFERENCE NO   NAME AND ADDRESS\n99 11234 0001234 U   AHMED KHAN\nHOUSE 12 STREET 4\nBLOCK C JOHAR TOWN\nUNITS CONSUMED 112",
        ).text
        listOf("AHMED", "HOUSE", "JOHAR").forEach { assertFalse(it in r, r) }
        assertTrue("UNITS CONSUMED 112" in r)
    }

    private fun tx(id: Long = 1, merchant: String? = null, debit: Boolean = true, refund: Boolean = false, at: Long = 0) =
        Tx(id, Instant.ofEpochSecond(at), 500.0, debit, null, merchant, "card", 1, "other", false, refund, null)

    @Test
    fun sameAmountAtDifferentShopsIsTwoPayments() {
        assertFalse(Dedupe.isDuplicate(tx(merchant = "KFC"), tx(merchant = "AL-FATAH")))
        assertTrue(Dedupe.isDuplicate(tx(merchant = "DARAZ PK"), tx(merchant = "Daraz.pk")))
        assertTrue(Dedupe.isDuplicate(tx(merchant = "KFC"), tx()))
    }

    @Test
    fun aRefundIsNotMatchedToADifferentShop() {
        val shop = tx(1, "AL-FATAH")
        assertTrue(Pairing.refunds(listOf(shop, tx(2, "DARAZ", debit = false, refund = true, at = 100))).isEmpty())
        assertEquals(1, Pairing.refunds(listOf(shop, tx(2, "AL-FATAH", debit = false, refund = true, at = 100))).size)
    }

    @Test
    fun categoryWordsMatchWholeWords() {
        mapOf(
            "SMARTPHONE HUB" to "other", "FACEBOOK ADS" to "other", "CURRENT CAFETERIA" to "food", "GREENMART" to "groceries",
            "SHAUKAT KHANUM TRUST" to "charity", "LIBERTY BOOKS" to "education",
        ).forEach { (merchant, category) -> assertEquals(category, Categorizer.categorize(tx(merchant = merchant), emptyList()), merchant) }
    }

    @Test
    fun statementWithOneAmountColumnAndDrCr() {
        val rows = CsvStatement.parse("Date,Description,Amount,DR/CR\n12-12-2026,KFC,500,DR\n13-12-2026,SALARY,9000,CR")
        assertEquals(listOf(true, false), rows.map { it.debit })
    }

    @Test
    fun billReaderAsksAboutEssentialsItCouldNotRead() {
        val r = BillParser.parse(
            OcrDocument.fromPlainText("LESCO ELECTRICITY BILL\nBILL MONTH JAN 27\nISSUE DATE 11-JAN-27\nDUE DATE 25-JAN-27\nPAYABLE WITHIN DUE DATE 3,872"),
        )
        assertNull(r.unitsConsumed)
        assertTrue(r.uncertainFields.containsAll(listOf("unitsConsumed", "presentReading")))
        assertFalse("amountWithinDue" in r.uncertainFields)
        val late = BillParser.parse(
            OcrDocument.fromPlainText("LESCO ELECTRICITY BILL\nPAYABLE WITHIN DUE DATE 3,872\nL.P.SURCHARGE 324\nPAYABLE AFTER DUE DATE 41"),
        )
        assertEquals(4196.0, late.amountAfterDue)
        assertTrue("amountAfterDue" in late.uncertainFields)
    }

    @Test
    fun sharedPricesOneShopOneVoteNothingStale() {
        assertEquals(CommunityPrices.storeId(" Al-Fatah ", "Johar Town"), CommunityPrices.storeId("al-fatah", "johar town"))
        assertNotEquals(CommunityPrices.reportId("u1", "s", "sugar"), CommunityPrices.reportId("u2", "s", "sugar"))
        val now = Instant.parse("2026-12-30T00:00:00Z")
        assertTrue(CommunityPrices.isFresh(now.minusSeconds(89 * 86_400L), now))
        assertFalse(CommunityPrices.isFresh(now.minusSeconds(91 * 86_400L), now))
    }
}
