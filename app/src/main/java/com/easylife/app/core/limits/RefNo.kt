package com.easylife.app.core.limits

/** Reference / consumer numbers compared as digits only: "11 11234 0001234 U" and "11112340001234" are the same meter. */
object RefNo {
    fun key(ref: String?): String? {
        val s = ref.orEmpty().uppercase()
        return s.filter { it in '0'..'9' }.ifEmpty { s.filterNot(Char::isWhitespace) }.ifEmpty { null }
    }

    /** Both are known and they differ: another meter, or another child's fee voucher. */
    fun differs(a: String?, b: String?): Boolean {
        val x = key(a) ?: return false
        val y = key(b) ?: return false
        return x != y
    }

    /** The one [reference] belongs to: the same number, else one whose number is not known yet. Null = a new one. */
    fun <T> pick(items: List<T>, reference: String?, refOf: (T) -> String?): T? {
        val wanted = key(reference)
        return items.firstOrNull { wanted != null && key(refOf(it)) == wanted } ?: items.firstOrNull { !differs(refOf(it), reference) }
    }

    /** A new cycle without a reading waits for one; last month's reading would count two months as one. */
    fun cycleStartReading(read: Double?, sameCycle: Boolean, previous: Double?): Double? = read ?: previous.takeIf { sameCycle }
}
