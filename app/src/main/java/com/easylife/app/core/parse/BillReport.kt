package com.easylife.app.core.parse

import com.easylife.app.core.ai.Masker
import com.easylife.app.core.ai.schema.BillExtractResult

/**
 * "This bill was read wrongly": what the app saw and what it understood, with names, addresses and numbers hidden,
 * so the bill reader can be improved from real layouts without anyone sending a photo of their bill.
 */
object BillReport {
    fun build(ocrText: String, r: BillExtractResult, appVersion: String): String = buildString {
        appendLine("Easy Life bill report ($appVersion)")
        appendLine("company=${r.provider ?: "-"} type=${r.billType} month=${r.billingMonth ?: "-"}")
        appendLine("issue=${r.issueDate ?: "-"} due=${r.dueDate ?: "-"} reading=${r.readingDate ?: "-"}")
        appendLine("within=${r.amountWithinDue ?: "-"} after=${r.amountAfterDue ?: "-"} units=${r.unitsConsumed ?: "-"}")
        appendLine("previous=${r.previousReading ?: "-"} present=${r.presentReading ?: "-"} history=${r.history.size}")
        appendLine("unsure=${r.uncertainFields.joinToString(",").ifEmpty { "-" }}")
        appendLine("--- text on the bill, private parts hidden ---")
        append(Masker.forSharing(ocrText).text.take(6_000))
    }
}
