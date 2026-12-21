package net.ankio.ledger.capture

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray

/**
 * Cross-process shared key/value store for capture-channel state.
 *
 * SharedPreferences(MODE_PRIVATE) keeps a per-process in-memory cache, so a value written by the
 * UI process is invisible to the :capture process (and vice versa). A SQLite table is a single
 * source of truth for both processes. All accessors are synchronized within a process and SQLite
 * serialises writers across processes; WAL keeps readers non-blocking.
 */
class CaptureStateStore(context: Context) :
    SQLiteOpenHelper(context.applicationContext, "capture_state.db", null, 1) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE capture_state (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    init {
        // WAL is a per-database file setting; enabling here is safe and idempotent.
        runCatching { setWriteAheadLoggingEnabled(true) }
    }

    @Synchronized fun getString(key: String, default: String): String = readableDatabase.use { db ->
        db.rawQuery("SELECT value FROM capture_state WHERE key=?", arrayOf(key)).use { c ->
            if (c.moveToFirst()) c.getString(0) else default
        }
    }

    @Synchronized fun putString(key: String, value: String) {
        writableDatabase.use { db ->
            db.execSQL(
                "INSERT INTO capture_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                arrayOf(key, value)
            )
        }
    }

    @Synchronized fun remove(key: String) {
        writableDatabase.use { db -> db.execSQL("DELETE FROM capture_state WHERE key=?", arrayOf(key)) }
    }

    @Synchronized fun contains(key: String): Boolean = readableDatabase.use { db ->
        db.rawQuery("SELECT 1 FROM capture_state WHERE key=?", arrayOf(key)).use { it.moveToFirst() }
    }

    fun getBoolean(key: String, default: Boolean): Boolean =
        getString(key, if (default) "1" else "0") == "1"

    fun putBoolean(key: String, value: Boolean) = putString(key, if (value) "1" else "0")

    @Synchronized fun getStringSet(key: String): Set<String> = readableDatabase.use { db ->
        val raw = db.rawQuery("SELECT value FROM capture_state WHERE key=?", arrayOf(key)).use { c ->
            if (c.moveToFirst()) c.getString(0) else null
        } ?: return@use emptySet()
        runCatching {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapTo(mutableSetOf()) { arr.getString(it) }
        }.getOrDefault(emptySet())
    }

    @Synchronized fun putStringSet(key: String, values: Set<String>) {
        val arr = JSONArray()
        values.forEach(arr::put)
        putString(key, arr.toString())
    }

    /** Atomic read-modify-write of a monotonic counter, safe across processes. */
    @Synchronized fun incrementAndGet(key: String, seed: Long = 0L): Long {
        val db = writableDatabase
        db.beginTransaction()
        try {
            val current = db.rawQuery("SELECT value FROM capture_state WHERE key=?", arrayOf(key)).use { c ->
                if (c.moveToFirst()) c.getString(0).toLongOrNull() ?: seed else seed
            }
            val next = current + 1
            db.execSQL(
                "INSERT INTO capture_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                arrayOf(key, next.toString())
            )
            db.setTransactionSuccessful()
            return next
        } finally {
            db.endTransaction()
        }
    }
}
