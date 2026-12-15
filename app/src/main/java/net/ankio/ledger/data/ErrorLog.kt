package net.ankio.ledger.data

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/**
 * Bounded, on-device error journal. Only written to when something actually fails;
 * it is never uploaded and only leaves the device inside a user-exported diagnostics ZIP.
 */
object ErrorLog {
    private const val PREFS = "qizhang_error_log"
    private const val KEY = "entries"
    private const val LIMIT = 80
    private const val KEEP_MS = 14L * 24 * 60 * 60 * 1000

    @Synchronized
    fun record(
        context: Context,
        category: String,
        message: String,
        detail: String? = null,
        stack: String? = null,
        now: Long = System.currentTimeMillis()
    ) {
        runCatching {
            val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val list = read(prefs, now)
            val entry = JSONObject()
                .put("at", now)
                .put("category", category.take(80))
                .put("message", message.take(400))
            if (!detail.isNullOrBlank()) entry.put("detail", detail.take(600))
            if (!stack.isNullOrBlank()) entry.put("stack", stack.take(6000))
            list.put(entry)
            val trimmed = JSONArray()
            for (index in maxOf(0, list.length() - LIMIT) until list.length()) trimmed.put(list.get(index))
            prefs.edit().putString(KEY, trimmed.toString()).commit()
        }
    }

    @Synchronized
    fun record(context: Context, category: String, error: Throwable, now: Long = System.currentTimeMillis()) {
        val writer = java.io.StringWriter()
        error.printStackTrace(java.io.PrintWriter(writer))
        record(context, category, "${error.javaClass.name}: ${error.message.orEmpty()}".take(400), stack = writer.toString(), now = now)
    }

    fun snapshot(context: Context, now: Long = System.currentTimeMillis()): JSONArray = runCatching {
        read(context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE), now)
    }.getOrElse { JSONArray() }

    @Synchronized
    fun clear(context: Context) {
        runCatching { context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY).apply() }
    }

    private fun read(prefs: SharedPreferences, now: Long): JSONArray {
        val parsed = runCatching { JSONArray(prefs.getString(KEY, "[]") ?: "[]") }.getOrElse { JSONArray() }
        val out = JSONArray()
        val cutoff = now - KEEP_MS
        for (index in 0 until parsed.length()) {
            val item = parsed.optJSONObject(index) ?: continue
            if (item.optLong("at", 0) >= cutoff) out.put(item)
        }
        return out
    }
}
