package com.easylife.app.core.shopping

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.math.ceil

@Serializable data class OnlineStore(val id: String, val name: String, val host: String)

/** [q] = what to search for; [must]/[not] = words that decide whether a product really is this item; [pack] = a usual pack. */
@Serializable data class ItemRule(val q: String, val must: String, val not: String = "", val pack: Double? = null)

@Serializable data class StoreSearchConfig(val stores: List<OnlineStore>, val never: String, val items: Map<String, ItemRule>)

/** One thing on the list: [qty] and [unit] as the user wrote them. */
data class Wanted(val key: String, val name: String, val qty: Double, val unit: String?)

/** A product that covers [Wanted]: [packs] of it cost [cost]. [was] = the price before the discount. */
data class Offer(val storeId: String, val title: String, val price: Double, val was: Double?, val packs: Int, val cost: Double, val url: String)

data class StoreTotal(val storeId: String, val total: Double, val offers: Map<String, Offer>)

data class ShoppingPlan(
    /** Every store's best offer per item, cheapest first. */
    val byItem: Map<String, List<Offer>>,
    val notFound: List<String>,
    /** The store that has the most of the list, and is cheapest among those. */
    val oneStore: StoreTotal?,
    /** Each item from wherever it is cheapest, grouped by store. */
    val split: List<StoreTotal>,
    /** False = the few rupees saved are not worth going to more stores. */
    val splitIsWorthIt: Boolean,
) {
    val splitTotal: Double get() = split.sumOf { it.total }
    /** What the split saves on the items the one store also has. */
    val splitSaves: Double get() = oneStore?.offers?.entries?.sumOf { (k, o) -> o.cost - (byItem[k]?.first()?.cost ?: o.cost) } ?: 0.0
}

/** Finds and compares real shelf prices. Pure: [StoreSearchClient] does the downloading. */
class StoreSearch(private val config: StoreSearchConfig) {
    val stores: List<OnlineStore> get() = config.stores

    fun query(w: Wanted): String = config.items[w.key]?.q ?: w.name.substringBefore('(').trim()

    /** Reads a shop's search reply. Anything unexpected is skipped, never guessed. */
    fun offers(w: Wanted, store: OnlineStore, reply: String): List<Offer> {
        val rule = config.items[w.key]
        val must = rule?.let { Regex(it.must, RegexOption.IGNORE_CASE) }
        val not = Regex(listOfNotNull(rule?.not?.ifEmpty { null }, config.never).joinToString("|"), RegexOption.IGNORE_CASE)
        val words = query(w).lowercase().split(' ').filter { it.length > 2 }
        val products = runCatching { json.parseToJsonElement(reply).jsonObject["resources"]!!.jsonObject["results"]!!.jsonObject["products"]!!.jsonArray }.getOrNull() ?: return emptyList()
        return products.mapNotNull { e ->
            val p = e as? JsonObject ?: return@mapNotNull null
            fun text(k: String) = runCatching { p[k]?.jsonPrimitive?.content }.getOrNull()
            val title = text("title")?.trim()?.take(120) ?: return@mapNotNull null
            if (runCatching { p["available"]?.jsonPrimitive?.booleanOrNull }.getOrNull() == false) return@mapNotNull null
            val matches = if (must != null) must.containsMatchIn(title) else words.isNotEmpty() && words.all { it in title.lowercase() }
            if (!matches || not.containsMatchIn(title)) return@mapNotNull null
            val price = text("price")?.toDoubleOrNull()?.takeIf { it > 0 && it < 1_000_000 } ?: return@mapNotNull null
            val was = text("compare_at_price_max")?.toDoubleOrNull()?.takeIf { it > price }
            val packs = packsNeeded(w, title, rule) ?: return@mapNotNull null
            val path = text("url").orEmpty().takeIf { it.startsWith("/") && !it.startsWith("//") }?.substringBefore('?') ?: "/"
            Offer(store.id, title, price, was, packs, packs * price, "https://${store.host}$path")
        }
    }

    fun plan(wanted: List<Wanted>, found: Map<String, List<Offer>>): ShoppingPlan {
        val byItem = wanted.associate { w ->
            val best = found[w.key].orEmpty().groupBy { it.storeId }.mapNotNull { (_, o) -> o.minByOrNull { it.cost } }.sortedBy { it.cost }
            // Three times the cheapest is a different product (a gift tin, a speciality), not a dearer shop.
            w.key to best.filter { it.cost <= best.first().cost * 3 }
        }.filterValues { it.isNotEmpty() }
        val one = config.stores.map { s ->
            val offers = byItem.mapNotNull { (k, o) -> o.firstOrNull { it.storeId == s.id }?.let { k to it } }.toMap()
            StoreTotal(s.id, offers.values.sumOf { it.cost }, offers)
        }.filter { it.offers.isNotEmpty() }.sortedWith(compareByDescending<StoreTotal> { it.offers.size }.thenBy { it.total }).firstOrNull()
        val split = byItem.entries.groupBy { it.value.first().storeId }
            .map { (id, e) -> StoreTotal(id, e.sumOf { it.value.first().cost }, e.associate { it.key to it.value.first() }) }.sortedByDescending { it.total }
        val plan = ShoppingPlan(byItem, wanted.map { it.key }.filter { it !in byItem }, one, split, false)
        // Every extra shop is another trip or delivery fee.
        val worth = one == null || one.offers.size < byItem.size || plan.splitSaves >= EXTRA_STORE_RS * (split.size - 1).coerceAtLeast(1)
        return plan.copy(splitIsWorthIt = split.size > 1 && worth)
    }

    /** Whole packs needed: 1.5 kg from 1 kg packs is two packs. Null when the title gives no comparable size. */
    private fun packsNeeded(w: Wanted, title: String, rule: ItemRule?): Int? {
        val size = sizeIn(title)
        val need = Quantity.of(w.qty, w.unit)
        val sameKind = size != null && need.dimension == size.dimension
        val amount = when {
            sameKind -> need.amount
            // "3 packets of milk", "2 chickens": count usual packs.
            rule?.pack != null && size != null -> w.qty * rule.pack
            rule == null || need.dimension == Dimension.PACK -> return ceil(w.qty).toInt().coerceIn(1, 100)
            else -> return null
        }
        return ceil(amount / size!!.amount - 1e-9).toInt().coerceIn(1, 100)
    }

    companion object {
        const val EXTRA_STORE_RS = 150.0
        private val json = Json { ignoreUnknownKeys = true }
        fun parse(text: String) = StoreSearch(json.decodeFromString(StoreSearchConfig.serializer(), text))

        private val sizes = Regex("""(\d+(?:\.\d+)?)\s*(kgs?|kilo|gms?|grams?|g|ltrs?|litres?|liters?|l|ml|dozen|pcs|psc|pieces?|eggs?)\b""", RegexOption.IGNORE_CASE)
        private val range = Regex("""\bto\b.*\b(?:gm|kg|g)\b""", RegexOption.IGNORE_CASE)

        fun sizeIn(title: String): Quantity? {
            val all = sizes.findAll(title).filter { it.groupValues[1].toDouble() > 0 }.toList()
            // "1 KG TO 250 GM": the shown price could be for either.
            if (all.size > 1 && range.containsMatchIn(title)) return null
            val m = all.lastOrNull() ?: return if (Regex("""\bdozen\b""", RegexOption.IGNORE_CASE).containsMatchIn(title)) Quantity(12.0, Dimension.COUNT) else null
            val n = m.groupValues[1].toDouble()
            val u = m.groupValues[2].lowercase()
            return when {
                u.startsWith("k") -> Quantity(n, Dimension.MASS)
                u.startsWith("g") -> Quantity(n / 1000, Dimension.MASS)
                u == "ml" -> Quantity(n / 1000, Dimension.VOLUME)
                u.startsWith("l") -> Quantity(n, Dimension.VOLUME)
                u == "dozen" -> Quantity(n * 12, Dimension.COUNT)
                else -> Quantity(n, Dimension.COUNT)
            }
        }
    }
}
