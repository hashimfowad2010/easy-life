package com.easylife.app.core.data.repo

import com.easylife.app.core.limits.SolarSummary
import com.easylife.app.core.limits.SolarScheme
import com.easylife.app.core.limits.SolarCalculator
import com.easylife.app.core.cloud.RemoteConfigRepository
import com.easylife.app.core.data.db.ApplianceDao
import com.easylife.app.core.data.db.ApplianceEntity
import com.easylife.app.core.data.db.CustomLimitDao
import com.easylife.app.core.data.db.CustomLimitEntity
import com.easylife.app.core.data.db.CustomLimitEntryEntity
import com.easylife.app.core.data.db.MeterDao
import com.easylife.app.core.data.db.MeterEntity
import com.easylife.app.core.data.db.MeterReadingEntity
import com.easylife.app.core.data.db.UsageMonthEntity
import com.easylife.app.core.data.prefs.PrefsRepository
import com.easylife.app.core.impact.ImpactEvents
import com.easylife.app.core.impact.ImpactTracker
import com.easylife.app.core.limits.BillingMode
import com.easylife.app.core.limits.ConsumerCategory
import com.easylife.app.core.limits.LimitEngine
import com.easylife.app.core.limits.LimitInput
import com.easylife.app.core.limits.LimitMode
import com.easylife.app.core.limits.LimitStatus
import com.easylife.app.core.limits.MeterDashboard
import com.easylife.app.core.limits.MeterDashboardCalculator
import com.easylife.app.core.limits.MonthUsage
import com.easylife.app.core.limits.Observation
import com.easylife.app.core.limits.RefNo
import com.easylife.app.core.limits.TariffCalculator
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.YearMonth
import java.time.ZoneId
import javax.inject.Inject
import javax.inject.Singleton

data class MeterBundle(
    val meter: MeterEntity,
    val readings: List<MeterReadingEntity>,
    val usage: List<UsageMonthEntity>,
    val dashboard: MeterDashboard,
    /** Null for homes without solar. */
    val solar: SolarSummary? = null,
)

data class CustomLimitBundle(val limit: CustomLimitEntity, val entries: List<CustomLimitEntryEntity>, val status: LimitStatus)

fun Instant.toLocal(): LocalDateTime = LocalDateTime.ofInstant(this, ZoneId.systemDefault())
fun LocalDateTime.toInstantLocal(): Instant = atZone(ZoneId.systemDefault()).toInstant()

@Singleton
class LimitsRepository @Inject constructor(
    private val meterDao: MeterDao,
    private val customDao: CustomLimitDao,
    private val applianceDao: ApplianceDao,
    private val config: RemoteConfigRepository,
    private val prefs: PrefsRepository,
    private val impact: ImpactTracker,
) {
    val meters: Flow<List<MeterEntity>> = meterDao.observeMeters()

    fun tariff(): TariffCalculator = TariffCalculator(config.current.tariffs)

    /** The meter shown on the dashboard: the user's selection, else the first one. */
    @OptIn(ExperimentalCoroutinesApi::class)
    val selectedMeter: Flow<MeterBundle?> = combine(meters, prefs.prefs.map { it.selectedMeterId }) { list, selected ->
        list.firstOrNull { it.id == selected } ?: list.firstOrNull()
    }.flatMapLatest { meter -> if (meter == null) flowOf(null) else observeBundle(meter.id) }

    @OptIn(ExperimentalCoroutinesApi::class)
    fun observeBundle(meterId: Long): Flow<MeterBundle?> =
        combine(meterDao.observeMeter(meterId), meterDao.observeReadings(meterId), meterDao.observeUsage(meterId), config.config) { m, r, u, cfg ->
            m?.let { bundle(it, r, u, TariffCalculator(cfg.tariffs)) }
        }

    private fun bundle(m: MeterEntity, r: List<MeterReadingEntity>, u: List<UsageMonthEntity>, tariff: TariffCalculator): MeterBundle {
        val d = dashboard(m, r, u, tariff)
        val solar = SolarCalculator.compute(
            scheme = SolarScheme.entries.firstOrNull { it.name == m.solarScheme } ?: SolarScheme.NONE,
            importProjected = d.projectedUnits,
            exportStart = m.exportStartReading,
            exports = r.mapNotNull { x -> x.exportReading?.let { x.takenAt.toLocal() to it } },
            cycleStart = d.cycleStart,
            cycleEnd = d.cycleEnd,
            buybackRate = m.buybackRate,
            billFor = { units -> tariff.estimate(units, d.category, BillingMode.entries.firstOrNull { it.name == m.billingModeOverride }, m.calibrationMultiplier).total },
        )
        return MeterBundle(m, r, u, d, solar)
    }

    fun dashboard(meter: MeterEntity, readings: List<MeterReadingEntity>, usage: List<UsageMonthEntity>, tariff: TariffCalculator, now: LocalDateTime = LocalDateTime.now()): MeterDashboard =
        MeterDashboardCalculator.compute(
            MeterDashboardCalculator.Input(
                meterId = meter.id,
                limitUnits = meter.effectiveLimit(tariff.protectedThreshold),
                safetyBuffer = meter.safetyBuffer,
                cycleStartDate = meter.cycleStartDate,
                cycleStartReading = meter.cycleStartReading,
                expectedReadingDate = meter.expectedReadingDate,
                categoryOverride = ConsumerCategory.entries.firstOrNull { it.name == meter.categoryOverride },
                billingModeOverride = BillingMode.entries.firstOrNull { it.name == meter.billingModeOverride },
                calibrationMultiplier = meter.calibrationMultiplier,
                meterDigits = meter.meterDigits,
                readings = readings.map { MeterDashboardCalculator.Reading(it.takenAt.toLocal(), it.reading, it.id) },
                history = usage.map { MonthUsage(YearMonth.parse(it.month), it.units) },
                now = now,
            ),
            tariff,
        )

    suspend fun allBundles(): List<MeterBundle> {
        val tariff = tariff()
        return meterDao.getMeters().map { m ->
            val r = meterDao.getReadings(m.id)
            val u = meterDao.getUsage(m.id)
            bundle(m, r, u, tariff)
        }
    }

    suspend fun meter(id: Long): MeterEntity? = meterDao.getMeter(id)

    suspend fun saveMeter(meter: MeterEntity): Long =
        if (meter.id == 0L) meterDao.insertMeter(meter).also { prefs.setSelectedMeter(it) } else meter.id.also { meterDao.updateMeter(meter) }

    suspend fun deleteMeter(meter: MeterEntity) = meterDao.deleteMeter(meter)

    suspend fun addReading(meterId: Long, value: Double, at: Instant, source: String, confidence: Double?, export: Double? = null): Long =
        meterDao.insertReading(MeterReadingEntity(meterId = meterId, takenAt = at, reading = value, source = source, confidence = confidence, exportReading = export))

    suspend fun deleteReading(id: Long) = meterDao.deleteReading(id)

    suspend fun latestReading(meterId: Long): MeterReadingEntity? = meterDao.latestReading(meterId)

    suspend fun setCalibration(meterId: Long, multiplier: Double?) {
        meterDao.getMeter(meterId)?.let { meterDao.updateMeter(it.copy(calibrationMultiplier = multiplier)) }
    }

    /**
     * An electricity bill starts a new cycle: last official reading + date, expected next reading ~1 month later,
     * and the bill's 12-month history. Creates the meter if this is the first bill.
     */
    suspend fun applyElectricityBill(
        provider: String?,
        referenceNo: String?,
        readingDate: LocalDate?,
        presentReading: Double?,
        billingMonth: YearMonth?,
        unitsConsumed: Int?,
        amount: Double?,
        history: List<Triple<YearMonth, Int, Double?>>,
        source: String,
        isDemo: Boolean = false,
    ): Long {
        // Demo data never touches a real meter, and real bills never attach to a demo meter.
        // A meter shared by family belongs to someone else's bill.
        val sameKind = meterDao.getMeters().filter { it.isDemo == isDemo && !it.sharedByFamily }
        // A different reference number is a second meter: it must not overwrite the first one.
        val existing = RefNo.pick(sameKind, referenceNo) { it.referenceNo }
        val base = existing ?: MeterEntity(name = if (sameKind.isEmpty()) "Home" else "Home ${sameKind.size + 1}", provider = provider ?: "LESCO", referenceNo = referenceNo, isDemo = isDemo)
        val newer = readingDate != null && (base.cycleStartDate == null || !readingDate.isBefore(base.cycleStartDate))
        if (existing != null && newer && !isDemo && unitsConsumed != null) logCycleOutcome(existing, unitsConsumed)
        // Solar: the export reading taken by the reading date starts the new cycle, if there is one.
        val exportStart = if (newer && existing != null && existing.solarScheme != "NONE" && readingDate != base.cycleStartDate) {
            meterDao.getReadings(existing.id).lastOrNull { it.exportReading != null && !it.takenAt.toLocal().toLocalDate().isAfter(readingDate) }?.exportReading
        } else {
            base.exportStartReading
        }
        val updated = base.copy(
            exportStartReading = exportStart,
            provider = provider ?: base.provider,
            referenceNo = referenceNo ?: base.referenceNo,
            cycleStartDate = if (newer) readingDate else base.cycleStartDate,
            cycleStartReading = if (newer) RefNo.cycleStartReading(presentReading, readingDate == base.cycleStartDate, base.cycleStartReading) else base.cycleStartReading,
            expectedReadingDate = if (newer) readingDate?.plusMonths(1) else base.expectedReadingDate,
        )
        val id = saveMeter(updated)
        val months = history.map { (m, units, amt) -> UsageMonthEntity(id, m.toString(), units, amt, source, isDemo) }.toMutableList()
        if (billingMonth != null && unitsConsumed != null) months += UsageMonthEntity(id, billingMonth.toString(), unitsConsumed, amount, source, isDemo)
        if (months.isNotEmpty()) meterDao.upsertUsage(months)
        return id
    }

    /**
     * The bill closes the meter's cycle. If Bijli Guard warned during that cycle (AlertEngine keys
     * "limit:<meter>:<cycleStart>:<risk>") and the cycle still ended under the limit, count it once: the clearest
     * sign the warning helped (spec section 8).
     */
    private suspend fun logCycleOutcome(meter: MeterEntity, units: Int) {
        val prefix = "limit:${meter.id}:${meter.cycleStartDate ?: ""}"
        val warned = prefs.notifiedKeys().any { it.startsWith(prefix) }
        if (warned && units <= meter.effectiveLimit(tariff().protectedThreshold) && prefs.markNotifiedOnce("cycle-under:${meter.id}:${meter.cycleStartDate}")) {
            impact.log(ImpactEvents.CYCLE_UNDER_AFTER_WARNING, "limits", units.toDouble())
        }
    }

    // ---- custom limits

    val customLimits: Flow<List<CustomLimitEntity>> = customDao.observeAll()

    @OptIn(ExperimentalCoroutinesApi::class)
    fun observeCustom(id: Long): Flow<CustomLimitBundle?> = combine(customDao.observe(id), customDao.observeEntries(id)) { l, e ->
        l?.let { CustomLimitBundle(it, e, customStatus(it, e)) }
    }

    fun customStatus(limit: CustomLimitEntity, entries: List<CustomLimitEntryEntity>, now: LocalDateTime = LocalDateTime.now()): LimitStatus {
        // Rolling periods: the current period is the one containing today.
        val days = limit.periodDays.coerceAtLeast(1).toLong()
        var start = limit.periodStart
        while (!start.plusDays(days).isAfter(now.toLocalDate())) start = start.plusDays(days)
        val mode = LimitMode.valueOf(limit.mode)
        return LimitEngine.evaluate(
            LimitInput(
                limit = limit.limitValue,
                buffer = limit.buffer,
                periodStart = start,
                periodEnd = start.plusDays(days - 1),
                mode = mode,
                baseline = if (mode == LimitMode.CUMULATIVE_READING) entries.filter { it.at.toLocal().toLocalDate() < start }.maxByOrNull { it.at }?.value ?: limit.baseline else null,
                observations = entries.map { Observation(it.at.toLocal(), it.value, it.id) },
                now = now,
            ),
        )
    }

    suspend fun allCustomStatuses(): List<CustomLimitBundle> = customDao.getAll().map { l ->
        val e = customDao.getEntries(l.id)
        CustomLimitBundle(l, e, customStatus(l, e))
    }

    suspend fun saveCustom(limit: CustomLimitEntity): Long = if (limit.id == 0L) customDao.insert(limit) else limit.id.also { customDao.update(limit) }

    suspend fun deleteCustom(id: Long) = customDao.delete(id)

    suspend fun addCustomEntry(limitId: Long, value: Double, note: String?) =
        customDao.insertEntry(CustomLimitEntryEntity(limitId = limitId, at = Instant.now(), value = value, note = note))

    suspend fun deleteCustomEntry(id: Long) = customDao.deleteEntry(id)

    // ---- appliances

    val appliances: Flow<List<ApplianceEntity>> = applianceDao.observeAll()

    suspend fun saveAppliance(a: ApplianceEntity) = applianceDao.upsert(a)

    suspend fun deleteAppliance(id: Long) = applianceDao.delete(id)

    suspend fun firstMeterId(): Long? = meters.first().firstOrNull()?.id
}
