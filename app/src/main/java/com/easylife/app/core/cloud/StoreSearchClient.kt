package com.easylife.app.core.cloud

import android.content.Context
import com.easylife.app.BuildConfig
import com.easylife.app.core.shopping.Offer
import com.easylife.app.core.shopping.ShoppingPlan
import com.easylife.app.core.shopping.StoreSearch
import com.easylife.app.core.shopping.Wanted
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Asks shops' own public product search from this phone. Only item names are sent ("sugar"), never who is asking.
 * Shops that forbid automated searches are not in the list (config/store_search.json).
 */
@Singleton
class StoreSearchClient @Inject constructor(@ApplicationContext private val context: Context) {
    val search: StoreSearch by lazy { StoreSearch.parse(context.assets.open("config/store_search.json").reader().use { it.readText() }) }
    private val cache = HashMap<String, Pair<Long, String>>()

    /** Null if no shop could be reached at all. */
    suspend fun find(wanted: List<Wanted>): ShoppingPlan? = coroutineScope {
        val limit = Semaphore(6)
        val replies = wanted.take(40).flatMap { w ->
            search.stores.map { s ->
                async(Dispatchers.IO) { limit.withPermit { w to runCatching { search.offers(w, s, fetch(s.host, search.query(w))) }.getOrNull() } }
            }
        }.awaitAll()
        if (replies.isNotEmpty() && replies.all { it.second == null }) return@coroutineScope null
        val found: Map<String, List<Offer>> = replies.groupBy({ it.first.key }, { it.second.orEmpty() }).mapValues { it.value.flatten() }
        search.plan(wanted.take(40), found)
    }

    private suspend fun fetch(host: String, query: String): String = withContext(Dispatchers.IO) {
        val url = "https://$host/search/suggest.json?q=${URLEncoder.encode(query, "UTF-8")}&resources%5Btype%5D=product&resources%5Blimit%5D=10"
        synchronized(cache) { cache[url] }?.takeIf { System.currentTimeMillis() - it.first < CACHE_MS }?.let { return@withContext it.second }
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 10_000
            c.readTimeout = 12_000
            c.setRequestProperty("User-Agent", "EasyLife-Android/${BuildConfig.VERSION_NAME}")
            c.setRequestProperty("Accept", "application/json")
            check(c.responseCode == 200) { "HTTP ${c.responseCode}" }
            val text = c.inputStream.reader().use { r ->
                val buf = CharArray(8192)
                buildString { while (true) { val n = r.read(buf); if (n < 0) break; append(buf, 0, n); check(length < 2_000_000) { "too large" } } }
            }
            synchronized(cache) { cache[url] = System.currentTimeMillis() to text }
            text
        } finally {
            c.disconnect()
        }
    }

    private companion object {
        const val CACHE_MS = 30 * 60_000L
    }
}
