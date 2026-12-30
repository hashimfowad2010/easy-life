package com.easylife.app.core.budget

import com.easylife.app.core.limits.LimitEngine
import com.easylife.app.core.limits.LimitInput
import com.easylife.app.core.limits.LimitMode
import com.easylife.app.core.limits.LimitStatus
import com.easylife.app.core.limits.Observation
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.YearMonth
import java.time.ZoneId

data class MoneyDay(val date: LocalDate, val moneyIn: Double, val moneyOut: Double)

/** "Where do I stand": this month's salary and budget against everything that came in and went out. */
data class MoneyStanding(
    val income: Double,
    val spent: Double,
    /** Income minus spending. */
    val balance: Double,
    /** Null until the user sets a budget. */
    val status: LimitStatus?,
    val days: List<MoneyDay>,
)

object MoneyPlan {
    fun standing(salary: Double?, budget: Double?, txs: List<Tx>, month: YearMonth, now: LocalDateTime): MoneyStanding {
        val zone = ZoneId.systemDefault()
        val counted = txs.filter { !it.excluded }
        // Once the bank reports the salary itself, the typed one must not be counted a second time.
        val salarySeen = salary != null && counted.any { !it.debit && it.amount in salary * 0.8..salary * 1.2 }
        val received = Exclusions.received(txs)
        val income = received + if (salary != null && !salarySeen) salary else 0.0
        val spent = Exclusions.spent(txs)
        val perDay = counted.groupBy { it.at.atZone(zone).toLocalDate() }
        val last = minOf(now.toLocalDate(), month.atEndOfMonth())
        val days = generateSequence(month.atDay(1)) { it.plusDays(1) }.takeWhile { !it.isAfter(last) }.map { d ->
            val t = perDay[d].orEmpty()
            MoneyDay(d, t.filter { !it.debit }.sumOf { it.amount }, t.filter { it.debit }.sumOf { it.amount })
        }.toList()
        val status = budget?.takeIf { it > 0 }?.let { b ->
            LimitEngine.evaluate(
                LimitInput(
                    limit = b, periodStart = month.atDay(1), periodEnd = month.atEndOfMonth(), mode = LimitMode.ADDITIVE_AMOUNT,
                    observations = counted.filter { it.debit }.map { Observation(LocalDateTime.ofInstant(it.at, zone), it.amount, it.id) },
                    now = now, halfLifeDays = 10.0, watchRatio = 0.8,
                ),
            )
        }
        return MoneyStanding(income, spent, income - spent, status, days)
    }
}
