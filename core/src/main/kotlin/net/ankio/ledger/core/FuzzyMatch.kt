package net.ankio.ledger.core

import java.text.Normalizer

/**
 * Fuzzy text matching shared by ledger search (native + web mirror).
 * Normalization: NFKC (full-width -> half-width), lower-case, ignore whitespace and common punctuation.
 * A token matches a field when it is an exact/substring hit, an ordered character subsequence,
 * or within a small edit distance (1 for 3-5 characters, 2 for 6+; 2-character queries stay exact to avoid noise).
 */
object FuzzyMatch {
    private val STRIP = Regex("[\\s\\-_·・.,，。、/\\\\|'\"“”‘’()（）\\[\\]【】<>《》+:：;；!?！？]+")
    private val SPACES = Regex("\\s+")

    fun normalize(value: String?): String =
        Normalizer.normalize(value ?: "", Normalizer.Form.NFKC).lowercase().replace(STRIP, "")

    fun tokens(query: String?): List<String> =
        Normalizer.normalize(query ?: "", Normalizer.Form.NFKC).lowercase().trim()
            .split(SPACES).map { it.replace(STRIP, "") }.filter { it.isNotEmpty() }

    private fun codePoints(value: String): IntArray {
        val out = IntArray(value.codePointCount(0, value.length))
        var index = 0
        var cursor = 0
        while (cursor < value.length) {
            val cp = value.codePointAt(cursor)
            out[index++] = cp
            cursor += Character.charCount(cp)
        }
        return out
    }

    /** Bounded Levenshtein distance over code points; returns max + 1 when the limit is exceeded. */
    fun distance(a: String, b: String, max: Int): Int {
        val s = codePoints(a)
        val t = codePoints(b)
        if (kotlin.math.abs(s.size - t.size) > max) return max + 1
        var prev = IntArray(t.size + 1) { it }
        for (i in 1..s.size) {
            val cur = IntArray(t.size + 1)
            cur[0] = i
            var best = i
            for (j in 1..t.size) {
                val cost = if (s[i - 1] == t[j - 1]) 0 else 1
                val v = minOf(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
                cur[j] = v
                if (v < best) best = v
            }
            if (best > max) return max + 1
            prev = cur
        }
        return prev[t.size]
    }

    private fun subsequenceScore(token: String, text: String): Int {
        val q = codePoints(token)
        var cursor = 0
        var first = -1
        var last = -1
        for (cp in q) {
            var found = -1
            var index = cursor
            while (index < text.length) {
                val value = text.codePointAt(index)
                if (value == cp) { found = index; break }
                index += Character.charCount(value)
            }
            if (found < 0) return 0
            if (first < 0) first = found
            last = found
            cursor = found + Character.charCount(cp)
        }
        val span = last - first + 1
        return 58 + Math.round(12.0 * q.size / span).toInt()
    }

    fun scoreToken(token: String, rawField: String?): Int {
        val text = normalize(rawField)
        if (token.isEmpty() || text.isEmpty()) return 0
        if (text == token) return 100
        val at = text.indexOf(token)
        if (at == 0) return 92
        if (at > 0) return maxOf(70, 86 - minOf(at, 24))
        val qLen = token.codePointCount(0, token.length)
        if (qLen >= 2 && qLen < text.length) {
            val sub = subsequenceScore(token, text)
            if (sub > 0) return sub
        }
        if (qLen >= 3) {
            val max = if (qLen >= 6) 2 else 1
            val chars = codePoints(text)
            for (len in maxOf(1, qLen - max)..(qLen + max)) {
                var start = 0
                while (start + len <= chars.size) {
                    val window = String(chars, start, len)
                    val d = distance(token, window, max)
                    if (d <= max) return 46 - d * 9
                    start++
                }
            }
        }
        return 0
    }

    /** Every whitespace-separated token must hit at least one field; returns the summed score or 0. */
    fun score(query: String?, fields: List<String?>): Int {
        val list = tokens(query)
        if (list.isEmpty()) return 1
        var total = 0
        for (token in list) {
            var best = 0
            for (field in fields) {
                val value = scoreToken(token, field)
                if (value > best) best = value
            }
            if (best == 0) return 0
            total += best
        }
        return total
    }

    fun matches(query: String?, fields: List<String?>): Boolean = score(query, fields) > 0
}
