package net.ankio.ledger.data

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** Per-ledger recent bill changes, capped at the newest 30 entries. */
class ChangeLog(context: Context, storeName: String) {
    data class Entry(val id: Long, val at: Long, val kind: String, val summary: String, val undo: JSONObject)

    private val prefs = context.applicationContext.getSharedPreferences("qizhang_change_log", Context.MODE_PRIVATE)
    private val key = "log:$storeName"
    private val nextIdKey = "next:$storeName"

    @Synchronized fun list(): List<Entry> = decode(prefs.getString(key, "[]") ?: "[]")

    @Synchronized fun find(id: Long): Entry? = list().firstOrNull { it.id == id }

    @Synchronized fun add(kind: String, summary: String, undo: JSONObject): Entry {
        val items = list().toMutableList()
        var id = prefs.getLong(nextIdKey, 1L)
        if (id <= 0L) id = 1L
        val entry = Entry(id, System.currentTimeMillis(), kind, summary, undo)
        items.add(entry)
        while (items.size > MAX_ENTRIES) items.removeAt(0)
        prefs.edit().putString(key, encode(items)).putLong(nextIdKey, id + 1).apply()
        return entry
    }

    @Synchronized fun remove(id: Long) {
        val items = list().filterNot { it.id == id }
        prefs.edit().putString(key, encode(items)).apply()
    }

    @Synchronized fun prune(predicate: (Entry) -> Boolean): List<Entry> {
        val all = list()
        val kept = all.filter(predicate)
        if (kept.size != all.size) prefs.edit().putString(key, encode(kept)).apply()
        return kept
    }

    @Synchronized fun clear() {
        prefs.edit().remove(key).apply()
    }

    private fun encode(items: List<Entry>): String {
        val array = JSONArray()
        items.forEach { entry ->
            array.put(JSONObject().apply {
                put("id", entry.id); put("at", entry.at); put("kind", entry.kind); put("summary", entry.summary); put("undo", entry.undo)
            })
        }
        return array.toString()
    }

    private fun decode(raw: String): List<Entry> = try {
        val array = JSONArray(raw)
        buildList {
            for (i in 0 until array.length()) {
                val item = array.optJSONObject(i) ?: continue
                val undo = item.optJSONObject("undo") ?: continue
                add(Entry(item.optLong("id"), item.optLong("at"), item.optString("kind"), item.optString("summary"), undo))
            }
        }
    } catch (_: Exception) { emptyList() }

    private companion object { const val MAX_ENTRIES = 30 }
}
