package com.easylife.app.core.limits

import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import kotlin.math.max
import kotlin.math.roundToInt

/** How the electricity company settles the units a solar home gives to the grid. */
enum class SolarScheme {
    NONE,

    /** Older agreements: exported units cancel imported units one for one. */
    NET_METERING,

    /** Agreements under the 2026 rules: imports at the normal tariff, exports bought at a (lower) rate in rupees. */
    NET_BILLING,
}

data class SolarSummary(
    val scheme: SolarScheme,
    /** Units given to the grid so far this cycle; null until there is an export reading. */
    val exportedSoFar: Double?,
    val exportedProjected: Double?,
    /** Net metering: units left to pay for, and units carried forward. */
    val netUnits: Int?,
    val creditUnits: Int?,
    /** Estimated bill in rupees. Negative = credit. Null when something is missing. */
    val estimate: Double?,
    val needsExportReading: Boolean,
    val needsRate: Boolean,
)

/**
 * This month for a home with solar panels. The buyback rate is the one the user types from their own bill or
 * agreement: it differs between agreements and has been under review, so the app never assumes one.
 */
object SolarCalculator {
    fun compute(
        scheme: SolarScheme,
        importProjected: Int?,
        exportStart: Double?,
        exports: List<Pair<LocalDateTime, Double>>,
        cycleStart: LocalDate?,
        cycleEnd: LocalDate?,
        buybackRate: Double?,
        billFor: (Int) -> Double,
    ): SolarSummary? {
        if (scheme == SolarScheme.NONE) return null
        val last = exports.filter { cycleStart == null || !it.first.toLocalDate().isBefore(cycleStart) }.maxByOrNull { it.first }
        val soFar = if (last != null && exportStart != null && last.second >= exportStart) last.second - exportStart else null
        val projected = if (soFar != null && last != null && cycleStart != null && cycleEnd != null) {
            val days = Duration.between(cycleStart.atTime(12, 0), last.first).toHours() / 24.0
            val total = Duration.between(cycleStart.atTime(12, 0), cycleEnd.atTime(12, 0)).toHours() / 24.0
            if (days >= 0.5) max(soFar, soFar / days * total) else soFar
        } else {
            soFar
        }
        val needsRate = scheme == SolarScheme.NET_BILLING && (buybackRate == null || buybackRate <= 0)
        val base = SolarSummary(scheme, soFar, projected, null, null, null, needsExportReading = soFar == null, needsRate = needsRate)
        if (importProjected == null || projected == null) return base
        return when (scheme) {
            SolarScheme.NET_METERING -> {
                val net = importProjected - projected.roundToInt()
                base.copy(netUnits = max(0, net), creditUnits = max(0, -net), estimate = billFor(max(0, net)))
            }
            else -> if (needsRate) base else base.copy(estimate = billFor(importProjected) - projected * buybackRate!!)
        }
    }
}
