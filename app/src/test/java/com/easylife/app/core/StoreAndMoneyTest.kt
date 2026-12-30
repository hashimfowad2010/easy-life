package com.easylife.app.core

import com.easylife.app.core.budget.MoneyPlan
import com.easylife.app.core.budget.Tx
import com.easylife.app.core.parse.SmsParser
import com.easylife.app.core.shopping.Offer
import com.easylife.app.core.shopping.StoreSearch
import com.easylife.app.core.shopping.Wanted
import java.io.File
import java.time.LocalDateTime
import java.time.YearMonth
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class StoreAndMoneyTest {
    private val search = StoreSearch.parse(File("src/main/assets/config/store_search.json").readText())
    private val fatah = search.stores.first { it.id == "alfatah" }

    private fun reply(vararg p: Triple<String, Double, Double>) = p.joinToString(",", """{"resources":{"results":{"products":[""", "]}}}") { (t, price, was) ->
        """{"title":"$t","price":"$price","compare_at_price_max":"$was","available":true,"url":"/products/x?_pos=1"}"""
    }

    private fun find(key: String, qty: Double, unit: String?, vararg p: Triple<String, Double, Double>) = search.offers(Wanted(key, key, qty, unit), fatah, reply(*p))

    @Test
    fun onlyTheRealItemIsPriced() {
        val o = find("sugar", 2.0, "kg", Triple("LOCAL DESI SUGAR 1 KG", 150.0, 0.0), Triple("BROWN SUGAR 500 GM", 20.0, 0.0), Triple("SUGAR POT ORCHID", 5.0, 0.0), Triple("Sugar", 9.0, 0.0)).single()
        assertEquals(listOf(2.0, 300.0), listOf(o.packs.toDouble(), o.cost))
        assertEquals("https://alfatah.pk/products/x", o.url)
        assertTrue(find("chicken", 1.0, "kg", Triple("Chicken Hearts 1kg", 100.0, 0.0), Triple("Whole Chicken (Meat)", 355.0, 710.0)).isEmpty(), "no size, no price")
        assertTrue(find("tomato", 1.0, "kg", Triple("TOMATO(1 KG TO 250 GM)", 37.0, 0.0)).isEmpty(), "price could be for either size")
    }

    @Test
    fun wholePacksAndDiscounts() {
        assertEquals(1275.0, find("flour", 7.0, "kg", Triple("ATTA POWDER 10 KG", 1275.0, 0.0)).single().cost)
        assertEquals(660.0, find("eggs", 1.5, "dozen", Triple("CLASSIC EGGS 12 PCS", 330.0, 340.0)).single().cost)
        assertEquals(340.0, find("eggs", 1.0, "dozen", Triple("CLASSIC EGGS 12 PCS", 330.0, 340.0)).single().was)
        assertNull(find("eggs", 1.0, "dozen", Triple("CLASSIC EGGS 12 PCS", 330.0, 330.0)).single().was)
        assertEquals(3, find("milk", 3.0, "packet", Triple("OLPERS MILK 1 LTR", 350.0, 0.0)).single().packs)
        assertTrue(search.offers(Wanted("sugar", "Sugar", 1.0, "kg"), fatah, "<html>blocked</html>").isEmpty())
    }

    private fun offer(store: String, cost: Double) = Offer(store, "t", cost, null, 1, cost, "u")

    @Test
    fun suggestsTheCheapestWayToBuyTheWholeList() {
        val list = listOf(Wanted("flour", "Flour", 10.0, "kg"), Wanted("chicken", "Chicken", 1.0, "kg"), Wanted("okra", "Okra", 1.0, "kg"))
        val far = search.plan(list, mapOf("flour" to listOf(offer("alfatah", 1275.0), offer("greenvalley", 1998.0)), "chicken" to listOf(offer("alfatah", 1100.0), offer("greenvalley", 699.0))))
        assertTrue(far.splitIsWorthIt)
        assertEquals(1974.0, far.splitTotal)
        assertEquals(setOf("alfatah", "greenvalley"), far.split.map { it.storeId }.toSet())
        assertEquals("alfatah", far.oneStore!!.storeId)
        assertEquals(listOf(2375.0, 401.0), listOf(far.oneStore!!.total, far.splitSaves))
        assertEquals(listOf("okra"), far.notFound)
        // Rs 21 is not worth a second trip.
        val near = search.plan(list.take(2), mapOf("flour" to listOf(offer("alfatah", 1275.0), offer("esajee", 1280.0)), "chicken" to listOf(offer("alfatah", 720.0), offer("esajee", 699.0))))
        assertFalse(near.splitIsWorthIt)
        assertEquals("esajee", near.oneStore!!.storeId)
        // Three times dearer is another product.
        assertEquals(1, search.plan(list.take(1), mapOf("flour" to listOf(offer("alfatah", 100.0), offer("esajee", 900.0)))).byItem["flour"]!!.size)
    }

    private fun tx(id: Long, day: Int, amount: Double, debit: Boolean) =
        Tx(id, LocalDateTime.of(2026, 12, day, 12, 0).atZone(ZoneId.systemDefault()).toInstant(), amount, debit, null, null, "wallet", 1, "other", false)

    @Test
    fun moneyStanding() {
        val m = YearMonth.of(2026, 12)
        val now = LocalDateTime.of(2026, 12, 10, 18, 0)
        val s = MoneyPlan.standing(100_000.0, 60_000.0, listOf(tx(1, 3, 5_000.0, true), tx(2, 5, 2_000.0, false), tx(3, 9, 10_000.0, true)), m, now)
        assertEquals(listOf(102_000.0, 15_000.0, 87_000.0), listOf(s.income, s.spent, s.balance))
        assertEquals(15_000.0, s.status!!.usedSoFar)
        assertEquals(10, s.days.size)
        assertEquals(10_000.0, s.days[8].moneyOut)
        // The bank reports the salary itself: not counted twice.
        assertEquals(100_000.0, MoneyPlan.standing(100_000.0, null, listOf(tx(1, 1, 100_000.0, false)), m, now).income)
        assertNull(MoneyPlan.standing(null, null, emptyList(), m, now).status)
    }

    @Test
    fun bankAppNotifications() {
        listOf(
            "SadaPay. You sent Rs. 500 to Ali Raza" to "debit", "Money received. You received Rs 2,000 from SARA KHAN" to "credit",
            "Payment successful. You paid PKR 1,250.00 at KFC" to "debit", "Card used. Your card was charged Rs 899 at FOODPANDA" to "debit",
        ).forEach { (text, way) ->
            assertTrue(SmsParser.isFinishedPayment(text), text)
            assertEquals(way, SmsParser.parse("SADAPAY", text).result?.direction, text)
        }
        listOf(
            "Win Rs 50,000 this week!", "Get Rs 200 cashback when you spent Rs 1,000", "Ali requested Rs 500 from you", "Payment of Rs 900 declined",
            "Your card has been used", "Reminder: Rs 1,000 to be paid", "Up to 40% off, paid with card Rs 500",
        ).forEach { assertFalse(SmsParser.isFinishedPayment(it), it) }
    }
}
