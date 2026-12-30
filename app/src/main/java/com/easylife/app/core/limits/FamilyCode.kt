package com.easylife.app.core.limits

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.ByteArrayOutputStream
import java.time.LocalDate
import java.time.YearMonth
import java.util.Base64
import java.util.zip.CRC32
import java.util.zip.Deflater
import java.util.zip.Inflater

/** A meter as one family member sends it to another. No reference number, address, bill amounts or account details. */
@Serializable
data class FamilyUpdate(
    val id: String,
    val name: String,
    val provider: String = "LESCO",
    val start: String? = null,
    val startReading: Double? = null,
    val expected: String? = null,
    val digits: Int = 5,
    /** Only when the sender chose their own limit; otherwise it follows the official one. */
    val limit: Int? = null,
    val category: String = "AUTO",
    val solar: String = "NONE",
    val exportStart: Double? = null,
    val rate: Double? = null,
    val readings: List<FamilyReading> = emptyList(),
    val months: List<FamilyMonth> = emptyList(),
    val demo: Boolean = false,
)

/** [t] = minutes since 1970, [v] = reading, [x] = export reading (solar). */
@Serializable data class FamilyReading(val t: Long, val v: Double, val x: Double? = null)

@Serializable data class FamilyMonth(val m: String, val u: Int)

sealed interface FamilyDecode {
    data class Ok(val update: FamilyUpdate) : FamilyDecode
    /** There is a code but it was cut off or changed. */
    data object Damaged : FamilyDecode
    data object None : FamilyDecode
}

/**
 * Family updates travel as a line of text inside an ordinary WhatsApp or SMS message, so nothing is uploaded and no
 * account is needed: EL1:<checksum>:<compressed data>. Everything in it is checked before use, since anyone can write one.
 */
object FamilyCode {
    private const val MAX_JSON = 100_000
    private val pattern = Regex("""EL1:([0-9a-f]{8}):([A-Za-z0-9.\-]{10,20000})""")
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = false }

    fun hasCode(text: String): Boolean = "EL1:" in text

    fun encode(u: FamilyUpdate): String {
        val raw = json.encodeToString(FamilyUpdate.serializer(), u).toByteArray()
        val deflater = Deflater(Deflater.BEST_COMPRESSION, true).apply { setInput(raw); finish() }
        val out = ByteArrayOutputStream()
        val buf = ByteArray(1024)
        while (!deflater.finished()) out.write(buf, 0, deflater.deflate(buf))
        deflater.end()
        // WhatsApp turns _ and * into formatting, so the two extra base64 characters are "." and "-".
        val data = Base64.getEncoder().withoutPadding().encodeToString(out.toByteArray()).replace('+', '.').replace('/', '-')
        return "EL1:${crc(data)}:$data"
    }

    fun decode(text: String, now: Long = System.currentTimeMillis()): FamilyDecode {
        if (!hasCode(text)) return FamilyDecode.None
        val m = pattern.find(text) ?: return FamilyDecode.Damaged
        val (sum, data) = m.destructured
        if (crc(data) != sum) return FamilyDecode.Damaged
        val update = runCatching {
            val bytes = Base64.getDecoder().decode(data.replace('.', '+').replace('-', '/'))
            json.decodeFromString(FamilyUpdate.serializer(), inflate(bytes))
        }.getOrNull() ?: return FamilyDecode.Damaged
        return clean(update, now)?.let { FamilyDecode.Ok(it) } ?: FamilyDecode.Damaged
    }

    /** Readings in [incoming] that are not in [existing] yet (same minute and value = the same reading). */
    fun newReadings(existing: List<FamilyReading>, incoming: List<FamilyReading>): List<FamilyReading> {
        val have = existing.map { it.t to it.v }.toSet()
        return incoming.filter { (it.t to it.v) !in have }.distinctBy { it.t to it.v }
    }

    private fun clean(u: FamilyUpdate, now: Long): FamilyUpdate? {
        fun reading(v: Double?) = v == null || (v.isFinite() && v in 0.0..99_999_999.0)
        fun date(s: String?) = s == null || runCatching { LocalDate.parse(s) }.isSuccess
        val latest = now / 60_000 + 24 * 60
        val ok = u.id.matches(Regex("[A-Za-z0-9-]{8,64}")) &&
            date(u.start) && date(u.expected) && reading(u.startReading) && reading(u.exportStart) &&
            u.digits in 4..8 && (u.limit == null || u.limit in 1..100_000) &&
            (u.rate == null || (u.rate.isFinite() && u.rate in 0.0..500.0)) &&
            u.category in setOf("AUTO", "LIFELINE", "PROTECTED", "NON_PROTECTED") &&
            SolarScheme.entries.any { it.name == u.solar } &&
            u.readings.size <= 60 && u.readings.all { it.t in 26_000_000..latest && reading(it.v) && reading(it.x) } &&
            u.months.size <= 24 && u.months.all { it.u in 0..100_000 && runCatching { YearMonth.parse(it.m) }.isSuccess }
        if (!ok) return null
        return u.copy(
            name = u.name.filterNot { it.isISOControl() }.trim().take(30).ifEmpty { "Home" },
            provider = u.provider.filter { it.isLetterOrDigit() || it == '-' }.take(20).ifEmpty { "LESCO" },
        )
    }

    private fun inflate(bytes: ByteArray): String {
        val inflater = Inflater(true).apply { setInput(bytes) }
        val out = ByteArrayOutputStream()
        val buf = ByteArray(4096)
        try {
            while (!inflater.finished()) {
                val n = inflater.inflate(buf)
                if (n == 0 && (inflater.needsInput() || inflater.needsDictionary())) error("cut off")
                out.write(buf, 0, n)
                // A tiny message must not unpack into something huge.
                if (out.size() > MAX_JSON) error("too large")
            }
        } finally {
            inflater.end()
        }
        return out.toString("UTF-8")
    }

    private fun crc(s: String): String = CRC32().apply { update(s.toByteArray()) }.value.toString(16).padStart(8, '0')
}
