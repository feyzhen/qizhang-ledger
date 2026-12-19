package net.ankio.ledger.data

import android.content.ContentValues
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import net.ankio.ledger.core.*
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.UUID

/** A scheduled bill or account transfer. Dates are stored as local-time epoch milliseconds. */
data class RecurringRule(
    val uid: String = UUID.randomUUID().toString(),
    val direction: String,
    val amountCents: Long,
    val merchant: String,
    val category: String,
    val note: String,
    val accountUid: String?,
    val toAccountUid: String?,
    val cycle: String,
    val startAt: Long,
    val nextAt: Long,
    val active: Boolean,
    val createdAt: Long,
) {
    fun validate() {
        require(uid.length == 36 && UUID.fromString(uid).toString() == uid) { "周期账单标识无效" }
        require(direction in setOf("EXPENSE", "INCOME", "TRANSFER")) { "周期类型无效" }
        require(cycle in setOf("DAILY", "WEEKLY", "MONTHLY", "YEARLY")) { "重复周期无效" }
        require(amountCents in 1..Money.MAX_CENTS) { "请输入有效金额" }
        require(merchant.length in 1..120 && category.length in 1..64 && note.length <= 500) { "周期账单内容过长" }
        require(startAt > 0 && nextAt > 0) { "周期起始时间无效" }
        if (direction == "TRANSFER") {
            require(!accountUid.isNullOrBlank() && !toAccountUid.isNullOrBlank() && accountUid != toAccountUid) { "请选择两个不同的转账账户" }
        } else {
            require(!accountUid.isNullOrBlank()) { "请选择账户" }
        }
    }
}

/** Owns the recurring rules and the idempotency ledger for generated bills/transfers. */
class RecurringBills(private val store: LedgerStore) {
    companion object {
        internal fun createSchema(db: SQLiteDatabase) {
            db.execSQL("""CREATE TABLE IF NOT EXISTS recurring_rules(
                uid TEXT PRIMARY KEY NOT NULL,direction TEXT NOT NULL,amount INTEGER NOT NULL,
                merchant TEXT NOT NULL,category TEXT NOT NULL,note TEXT NOT NULL,account_uid TEXT NOT NULL,
                to_account_uid TEXT NOT NULL DEFAULT '',cycle TEXT NOT NULL,start_at INTEGER NOT NULL,
                next_at INTEGER NOT NULL,active INTEGER NOT NULL CHECK(active IN (0,1)),created_at INTEGER NOT NULL)""")
            db.execSQL("CREATE INDEX IF NOT EXISTS recurring_next ON recurring_rules(active,next_at)")
            db.execSQL("""CREATE TABLE IF NOT EXISTS recurring_generated(
                rule_uid TEXT NOT NULL,occurrence_key TEXT NOT NULL,kind TEXT NOT NULL,target_uid TEXT NOT NULL,
                at INTEGER NOT NULL,PRIMARY KEY(rule_uid,occurrence_key))""")
        }

        private fun localKey(at: Long): String {
            val c = Calendar.getInstance().apply { timeInMillis = at }
            return "%04d-%02d-%02d".format(c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))
        }

        /** Clamps month-end and leap-day occurrences to the last valid day of the target period. */
        private fun nextAfter(current: Long, cycle: String, anchor: Long): Long {
            val c = Calendar.getInstance().apply { timeInMillis = current }
            val a = Calendar.getInstance().apply { timeInMillis = anchor }
            when (cycle) {
                "DAILY" -> c.add(Calendar.DAY_OF_MONTH, 1)
                "WEEKLY" -> c.add(Calendar.DAY_OF_MONTH, 7)
                "MONTHLY" -> {
                    val year = c.get(Calendar.YEAR); val month = c.get(Calendar.MONTH) + 1
                    val target = Calendar.getInstance().apply { clear(); set(year, month, 1) }
                    val last = target.getActualMaximum(Calendar.DAY_OF_MONTH)
                    target.set(Calendar.DAY_OF_MONTH, minOf(a.get(Calendar.DAY_OF_MONTH), last))
                    c.timeInMillis = target.timeInMillis
                }
                "YEARLY" -> {
                    val year = c.get(Calendar.YEAR) + 1
                    val target = Calendar.getInstance().apply { clear(); set(year, a.get(Calendar.MONTH), 1) }
                    val last = target.getActualMaximum(Calendar.DAY_OF_MONTH)
                    target.set(Calendar.DAY_OF_MONTH, minOf(a.get(Calendar.DAY_OF_MONTH), last))
                    c.timeInMillis = target.timeInMillis
                }
            }
            return c.timeInMillis
        }
    }

    @Synchronized fun list(): List<RecurringRule> = store.readableDatabase.query(
        "recurring_rules", null, null, null, null, null, "active DESC,next_at ASC,created_at DESC"
    ).use { c -> buildList { while (c.moveToNext()) add(read(c)) } }

    @Synchronized fun get(uid: String): RecurringRule? = store.readableDatabase.query(
        "recurring_rules", null, "uid=?", arrayOf(uid), null, null, null
    ).use { if (it.moveToFirst()) read(it) else null }

    @Synchronized fun save(rule: RecurringRule): RecurringRule = synchronized(store) {
        rule.validate()
        val db = store.writableDatabase
        val values = values(rule)
        val existing = get(rule.uid)
        db.beginTransaction()
        try {
            if (existing == null) db.insertOrThrow("recurring_rules", null, values)
            else check(db.update("recurring_rules", values, "uid=?", arrayOf(rule.uid)) == 1) { "周期账单已不存在" }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
        rule
    }

    @Synchronized fun setActive(uid: String, active: Boolean): RecurringRule = synchronized(store) {
        val rule = get(uid) ?: throw IllegalArgumentException("周期账单不存在")
        val db = store.writableDatabase
        check(db.update("recurring_rules", ContentValues().apply { put("active", if (active) 1 else 0) }, "uid=?", arrayOf(uid)) == 1) { "周期账单已不存在" }
        rule.copy(active = active)
    }

    @Synchronized fun delete(uid: String): Unit = synchronized(store) {
        val db = store.writableDatabase
        db.beginTransaction()
        try {
            db.delete("recurring_generated", "rule_uid=?", arrayOf(uid))
            db.delete("recurring_rules", "uid=?", arrayOf(uid))
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }

    /** Generates due occurrences. Returns the number of newly created bills/transfers. */
    @Synchronized fun generate(now: Long = System.currentTimeMillis()): Int = synchronized(store) {
        var created = 0
        for (rule in list()) {
            if (!rule.active) continue
            var cursorAt = rule.nextAt
            var guard = 0
            while (cursorAt <= now && guard++ < 240) {
                val key = localKey(cursorAt)
                if (!generated(rule.uid, key)) {
                    val target = when (rule.direction) {
                        "TRANSFER" -> generateTransfer(rule, cursorAt, key)
                        else -> generateBill(rule, cursorAt, key)
                    }
                    if (target != null) {
                        markGenerated(rule.uid, key, rule.direction, target, cursorAt)
                        created++
                    }
                }
                cursorAt = nextAfter(cursorAt, rule.cycle, rule.startAt)
            }
            if (cursorAt != rule.nextAt) {
                store.writableDatabase.update("recurring_rules", ContentValues().apply { put("next_at", cursorAt) }, "uid=?", arrayOf(rule.uid))
            }
        }
        created
    }

    private fun generated(ruleUid: String, key: String): Boolean = store.readableDatabase.rawQuery(
        "SELECT 1 FROM recurring_generated WHERE rule_uid=? AND occurrence_key=?", arrayOf(ruleUid, key)
    ).use { it.moveToFirst() }

    private fun markGenerated(ruleUid: String, key: String, kind: String, targetUid: String, at: Long) {
        store.writableDatabase.insertWithOnConflict("recurring_generated", null, ContentValues().apply {
            put("rule_uid", ruleUid); put("occurrence_key", key); put("kind", kind); put("target_uid", targetUid); put("at", at)
        }, SQLiteDatabase.CONFLICT_REPLACE)
    }

    private fun generateBill(rule: RecurringRule, at: Long, key: String): String? {
        val direction = Direction.valueOf(rule.direction)
        val bill = ParsedBill(
            amountCents = rule.amountCents, direction = direction, merchant = rule.merchant,
            category = rule.category, occurredAt = at, transactionId = "recurring:${rule.uid}:$key",
            reliable = true, reason = "", timeExplicit = true,
        )
        val record = LedgerRecord(
            uid = UUID.nameUUIDFromBytes("recurring-bill:${rule.uid}:$key".toByteArray()).toString(),
            capture = Capture(Source.MANUAL, "recurring:${rule.uid}", "周期账单自动生成", at),
            bill = bill, state = RecordState.POSTED, note = rule.note,
            accountUid = null,
        )
        return runCatching { store.saveEdited(record, selectedAccountUid = rule.accountUid, accountSelectionSpecified = true, log = false).uid.toString() }.getOrNull()
    }

    private fun generateTransfer(rule: RecurringRule, at: Long, key: String): String? {
        val from = rule.accountUid ?: return null
        val to = rule.toAccountUid ?: return null
        val uid = UUID.nameUUIDFromBytes("recurring-transfer:${rule.uid}:$key".toByteArray()).toString()
        if (AccountTransfers(store).get(uid) != null) return uid
        val value = AccountTransfer(uid, from, to, rule.amountCents, at, "周期转账" + if (rule.note.isBlank()) "" else " · ${rule.note}")
        return runCatching { AccountTransfers(store).save(value).uid }.getOrNull()
    }

    fun json(): JSONObject = JSONObject().put("ok", true).put("items", JSONArray().apply {
        list().forEach { rule ->
            put(JSONObject().put("uid", rule.uid).put("direction", rule.direction).put("amount", rule.amountCents)
                .put("merchant", rule.merchant).put("category", rule.category).put("note", rule.note)
                .put("accountUid", rule.accountUid ?: JSONObject.NULL).put("toAccountUid", rule.toAccountUid ?: JSONObject.NULL)
                .put("cycle", rule.cycle).put("startAt", rule.startAt).put("nextAt", rule.nextAt)
                .put("active", rule.active).put("createdAt", rule.createdAt))
        }
    })

    private fun values(rule: RecurringRule) = ContentValues().apply {
        put("uid", rule.uid); put("direction", rule.direction); put("amount", rule.amountCents)
        put("merchant", rule.merchant); put("category", rule.category); put("note", rule.note)
        put("account_uid", rule.accountUid.orEmpty()); put("to_account_uid", rule.toAccountUid.orEmpty())
        put("cycle", rule.cycle); put("start_at", rule.startAt); put("next_at", rule.nextAt)
        put("active", if (rule.active) 1 else 0); put("created_at", rule.createdAt)
    }

    private fun read(c: Cursor) = RecurringRule(
        uid = c.getString(c.getColumnIndexOrThrow("uid")),
        direction = c.getString(c.getColumnIndexOrThrow("direction")),
        amountCents = c.getLong(c.getColumnIndexOrThrow("amount")),
        merchant = c.getString(c.getColumnIndexOrThrow("merchant")),
        category = c.getString(c.getColumnIndexOrThrow("category")),
        note = c.getString(c.getColumnIndexOrThrow("note")),
        accountUid = c.getString(c.getColumnIndexOrThrow("account_uid")).takeIf { it.isNotBlank() },
        toAccountUid = c.getString(c.getColumnIndexOrThrow("to_account_uid")).takeIf { it.isNotBlank() },
        cycle = c.getString(c.getColumnIndexOrThrow("cycle")),
        startAt = c.getLong(c.getColumnIndexOrThrow("start_at")),
        nextAt = c.getLong(c.getColumnIndexOrThrow("next_at")),
        active = c.getInt(c.getColumnIndexOrThrow("active")) == 1,
        createdAt = c.getLong(c.getColumnIndexOrThrow("created_at")),
    )

        private fun localKey(at: Long): String {
            val c = Calendar.getInstance().apply { timeInMillis = at }
            return "%04d-%02d-%02d".format(c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))
        }

        /** Clamps month-end and leap-day occurrences to the last valid day of the target period. */
        private fun nextAfter(current: Long, cycle: String, anchor: Long): Long {
            val c = Calendar.getInstance().apply { timeInMillis = current }
            val a = Calendar.getInstance().apply { timeInMillis = anchor }
            when (cycle) {
                "DAILY" -> c.add(Calendar.DAY_OF_MONTH, 1)
                "WEEKLY" -> c.add(Calendar.DAY_OF_MONTH, 7)
                "MONTHLY" -> {
                    val year = c.get(Calendar.YEAR); val month = c.get(Calendar.MONTH) + 1
                    val target = Calendar.getInstance().apply { clear(); set(year, month, 1) }
                    val last = target.getActualMaximum(Calendar.DAY_OF_MONTH)
                    target.set(Calendar.DAY_OF_MONTH, minOf(a.get(Calendar.DAY_OF_MONTH), last))
                    c.timeInMillis = target.timeInMillis
                }
                "YEARLY" -> {
                    val year = c.get(Calendar.YEAR) + 1
                    val target = Calendar.getInstance().apply { clear(); set(year, a.get(Calendar.MONTH), 1) }
                    val last = target.getActualMaximum(Calendar.DAY_OF_MONTH)
                    target.set(Calendar.DAY_OF_MONTH, minOf(a.get(Calendar.DAY_OF_MONTH), last))
                    c.timeInMillis = target.timeInMillis
                }
            }
            return c.timeInMillis
        }
}
