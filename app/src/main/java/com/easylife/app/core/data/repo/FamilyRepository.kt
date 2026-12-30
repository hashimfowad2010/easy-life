package com.easylife.app.core.data.repo

import com.easylife.app.core.data.db.MeterDao
import com.easylife.app.core.data.db.MeterEntity
import com.easylife.app.core.data.db.MeterReadingEntity
import com.easylife.app.core.data.db.UsageMonthEntity
import com.easylife.app.core.data.prefs.PrefsRepository
import com.easylife.app.core.limits.FamilyCode
import com.easylife.app.core.limits.FamilyDecode
import com.easylife.app.core.limits.FamilyMonth
import com.easylife.app.core.limits.FamilyReading
import com.easylife.app.core.limits.FamilyUpdate
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.time.Instant
import java.time.LocalDate
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

/** Meters sent between family members as ordinary messages (see [FamilyCode]). Nothing is uploaded. */
@Singleton
class FamilyRepository @Inject constructor(private val dao: MeterDao, private val prefs: PrefsRepository) {

    private val _incoming = MutableStateFlow<FamilyDecode>(FamilyDecode.None)

    /** The update waiting for the user to accept it. */
    val incoming: StateFlow<FamilyDecode> = _incoming.asStateFlow()

    fun offer(text: String): FamilyDecode = FamilyCode.decode(text).also { _incoming.value = it }

    fun clear() {
        _incoming.value = FamilyDecode.None
    }

    suspend fun known(update: FamilyUpdate): MeterEntity? = dao.getMeters().firstOrNull { it.shareId == update.id }

    /** The code for one meter: its last 12 readings and 12 months. Gives the meter a random share id the first time. */
    suspend fun codeFor(meterId: Long): String? {
        val m = dao.getMeter(meterId) ?: return null
        val shareId = m.shareId ?: UUID.randomUUID().toString().also { dao.updateMeter(m.copy(shareId = it)) }
        return FamilyCode.encode(
            FamilyUpdate(
                id = shareId,
                name = m.name,
                provider = m.provider,
                start = m.cycleStartDate?.toString(),
                startReading = m.cycleStartReading,
                expected = m.expectedReadingDate?.toString(),
                digits = m.meterDigits,
                limit = m.limitUnits.takeIf { m.limitCustom },
                category = m.categoryOverride,
                solar = m.solarScheme,
                exportStart = m.exportStartReading,
                rate = m.buybackRate,
                readings = dao.getReadings(meterId).takeLast(12).map { it.toFamily() },
                months = dao.getUsage(meterId).takeLast(12).map { FamilyMonth(it.month, it.units) },
                demo = m.isDemo,
            ),
        )
    }

    /** Adds the meter, or brings a known one up to date. A meter of the user's own only gains readings, never settings. */
    suspend fun apply(u: FamilyUpdate): Long {
        val known = known(u)
        val start = u.start?.let(LocalDate::parse)
        val newerCycle = start != null && (known?.cycleStartDate == null || start.isAfter(known.cycleStartDate))
        val id = if (known == null) {
            val taken = dao.getMeters().map { it.name }.toSet()
            val name = if (u.name !in taken) u.name else generateSequence(2) { it + 1 }.map { "${u.name} $it" }.first { it !in taken }
            dao.insertMeter(settings(MeterEntity(name = name, shareId = u.id, sharedByFamily = true, isDemo = u.demo), u, true))
        } else {
            val merged = if (known.sharedByFamily) settings(known, u, newerCycle) else cycle(known, u, newerCycle)
            dao.updateMeter(merged)
            known.id
        }
        FamilyCode.newReadings(dao.getReadings(id).map { it.toFamily() }, u.readings).forEach { r ->
            dao.insertReading(
                MeterReadingEntity(meterId = id, takenAt = Instant.ofEpochSecond(r.t * 60), reading = r.v, source = "IMPORTED", isDemo = u.demo, exportReading = r.x),
            )
        }
        val haveMonths = dao.getUsage(id).map { it.month }.toSet()
        dao.upsertUsage(u.months.filter { it.m !in haveMonths }.map { UsageMonthEntity(id, it.m, it.u, null, "IMPORTED", u.demo) })
        prefs.setSelectedMeter(id)
        clear()
        return id
    }

    private fun settings(m: MeterEntity, u: FamilyUpdate, newerCycle: Boolean) = cycle(m, u, newerCycle).copy(
        provider = u.provider,
        meterDigits = u.digits,
        limitUnits = u.limit ?: 200,
        limitCustom = u.limit != null,
        categoryOverride = u.category,
        solarScheme = u.solar,
        buybackRate = u.rate,
    )

    private fun cycle(m: MeterEntity, u: FamilyUpdate, newer: Boolean) = if (!newer) m else m.copy(
        cycleStartDate = u.start?.let(LocalDate::parse),
        cycleStartReading = u.startReading,
        expectedReadingDate = u.expected?.let(LocalDate::parse),
        exportStartReading = u.exportStart,
    )

    private fun MeterReadingEntity.toFamily() = FamilyReading(takenAt.epochSecond / 60, reading, exportReading)
}
