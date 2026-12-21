package net.ankio.ledger

import android.app.Application
import android.content.Context
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import net.ankio.ledger.capture.ChannelSettings
import net.ankio.ledger.ocr.RecognitionSession
import net.ankio.ledger.ocr.OcrClient
import net.ankio.ledger.capture.ImageImporter
import net.ankio.ledger.data.*

class LedgerApp : Application() {
    override fun onCreate() {
        super.onCreate()
        val previousCrashHandler=Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            runCatching { ErrorLog.record(this,"crash.uncaught",error) }
            previousCrashHandler?.uncaughtException(thread,error) ?: android.os.Process.killProcess(android.os.Process.myPid())
        }
        recognitionSession
        getSystemService(android.app.NotificationManager::class.java).apply {
            // Remove the previous version's runtime/result channels during upgrade.
            listOf("shake_ledger","capture_repair","capture_feedback").forEach(::deleteNotificationChannel)
        }
        scope.launch {
            try {
                // Only the main process runs destructive DB recovery; :capture must not race it.
                // taskRecovery itself must complete in every process because the recognition
                // queue awaits it before processing.
                if (isMainProcess) tasks.recoverInterrupted(preserveCurrentSession=true)
                taskRecovery.complete(Unit)
            } catch (error: Throwable) {
                taskRecovery.completeExceptionally(error)
                throw error
            }
            if (!isMainProcess) return@launch
            store.readableDatabase
            store.purgeExpiredDeletes().forEach(tasks::deleteForRecord)
            store.pendingDeletion()?.let { deletion ->
                scope.launch {
                    delay((deletion.expiresAt-System.currentTimeMillis()).coerceAtLeast(0)+150)
                    store.purgeExpiredDeletes().forEach(tasks::deleteForRecord);changed()
                }
            }
            for(record in store.merchantLabelRepairCandidates()) {
                val image=store.screenshot(record.id)?:continue
                runCatching {
                    val result=net.ankio.ledger.ocr.LocalRecognitionClient(this@LedgerApp).recognizePrepared(image,
                        receivedAt=record.capture.receivedAt,origin=record.capture.origin)
                    result.bill?.let { store.repairMerchantLabel(record.id,it,result.merchantIcon) }
                }
            }
            val generated=RecurringBills(store).generate()
            if(generated>0)changed()
            store.discardRejectedDrafts().forEach { (id,message) -> tasks.skipRefundReceipt(id,message) }
            store.discardStandaloneRefundReceipts().forEach { tasks.skipRefundReceipt(it) }
            store.reconcilePendingRefunds().forEach { (from,to) -> tasks.reassignRecord(from,to) }
            store.reconcilePendingDuplicates().forEach { (from,to) ->
                val cents=store.get(to)?.bill?.amountCents
                tasks.reassignRecord(from,to,if(cents==null)"已记账" else "已记账 ¥${net.ankio.ledger.core.Money.display(cents)}")
            }
            screenshots.cleanup();changed();captureQueue.resume()
        }
        // Bind the AIDL bridge in the main process only. In :capture the bridge is the server.
        if (isMainProcess) {
            captureClient.connect()
            captureClient.registerCallback(object : net.ankio.ledger.capture.ICaptureCallback.Stub() {
                override fun onDataChanged() { changed() }
                override fun onStateChanged(state: Int) = Unit
                override fun onFeedback(message: String?, channelKey: String?) = Unit
            })
        }
    }
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    internal val taskRecovery = CompletableDeferred<Unit>()
    val revision = MutableStateFlow(0L)
    private val bookPrefs by lazy { getSharedPreferences("qizhang.books", MODE_PRIVATE) }
    private val bookStores = java.util.concurrent.ConcurrentHashMap<String, LedgerStore>()
    @Volatile private var activeBookId: String? = null
    val currentBookId: String get() = activeBookId ?: (bookPrefs.getString("current", "default") ?: "default").also { activeBookId = it }
    private fun bookDbName(id: String) = if (id == "default") "ledger.db" else "ledger-$id.db"
    val store: LedgerStore get() {
        val id = currentBookId
        return bookStores[id] ?: synchronized(bookStores) {
            bookStores.getOrPut(id) { LedgerStore(this, bookDbName(id)) }
        }
    }
    @Synchronized fun generateRecurring(): Int {
        val count = RecurringBills(store).generate()
        if (count > 0) changed()
        return count
    }

    private fun storedBooks(): org.json.JSONArray = try {
        org.json.JSONArray(bookPrefs.getString("list", "[]") ?: "[]")
    } catch (_: Exception) { org.json.JSONArray() }
    private fun saveStoredBooks(array: org.json.JSONArray) { bookPrefs.edit().putString("list", array.toString()).apply() }
    @Synchronized fun booksJson(): org.json.JSONObject {
        val array = org.json.JSONArray()
        val defaultName = bookPrefs.getString("defaultName", "首页账本")?.trim().orEmpty().ifEmpty { "首页账本" }
        array.put(org.json.JSONObject().put("id", "default").put("name", defaultName).put("builtin", true))
        val stored = storedBooks()
        for (i in 0 until stored.length()) {
            val item = stored.optJSONObject(i) ?: continue
            val id = item.optString("id"); val name = item.optString("name")
            if (id.isNotBlank() && name.isNotBlank() && id != "default") array.put(org.json.JSONObject().put("id", id).put("name", name))
        }
        return org.json.JSONObject().put("ok", true).put("current", currentBookId).put("books", array)
    }
    @Synchronized fun createBook(name: String): org.json.JSONObject {
        val clean = name.trim()
        require(clean.isNotEmpty() && clean.codePointCount(0, clean.length) <= 20) { "账本名称需为 1 至 20 个字符" }
        val books = booksJson().getJSONArray("books")
        for (i in 0 until books.length()) require(books.getJSONObject(i).getString("name").trim() != clean) { "已存在同名账本" }
        val id = java.util.UUID.randomUUID().toString().replace("-", "").take(12)
        val stored = storedBooks()
        stored.put(org.json.JSONObject().put("id", id).put("name", clean))
        saveStoredBooks(stored)
        selectBook(id)
        return org.json.JSONObject().put("ok", true).put("id", id).put("name", clean)
    }
    @Synchronized fun renameBook(id: String, name: String): org.json.JSONObject {
        val clean = name.trim()
        require(clean.isNotEmpty() && clean.codePointCount(0, clean.length) <= 20) { "账本名称需为 1 至 20 个字符" }
        val books = booksJson().getJSONArray("books")
        var exists = false
        for (i in 0 until books.length()) {
            val item = books.getJSONObject(i)
            if (item.getString("id") == id) { exists = true; continue }
            require(item.getString("name").trim() != clean) { "已存在同名账本" }
        }
        require(exists) { "账本不存在" }
        if (id == "default") {
            bookPrefs.edit().putString("defaultName", clean).apply()
        } else {
            val stored = storedBooks()
            var updated = false
            for (i in 0 until stored.length()) {
                val item = stored.optJSONObject(i) ?: continue
                if (item.optString("id") == id) {
                    stored.put(i, org.json.JSONObject().put("id", id).put("name", clean))
                    updated = true
                    break
                }
            }
            require(updated) { "账本不存在" }
            saveStoredBooks(stored)
        }
        changed()
        return org.json.JSONObject().put("ok", true).put("id", id).put("name", clean)
    }
    @Synchronized fun selectBook(id: String): org.json.JSONObject {
        val books = booksJson().getJSONArray("books")
        var exists = false
        for (i in 0 until books.length()) if (books.getJSONObject(i).getString("id") == id) { exists = true; break }
        require(exists) { "账本不存在" }
        if (id != currentBookId) {
            bookPrefs.edit().putString("current", id).apply()
            activeBookId = id
            changed()
        }
        return org.json.JSONObject().put("ok", true).put("id", id)
    }
    @Synchronized fun deleteBook(id: String): org.json.JSONObject {
        require(id != "default") { "默认账本不能删除" }
        val stored = storedBooks()
        val remaining = org.json.JSONArray()
        var removed = false
        for (i in 0 until stored.length()) {
            val item = stored.optJSONObject(i) ?: continue
            if (item.optString("id") == id) { removed = true; continue }
            remaining.put(item)
        }
        require(removed) { "账本不存在" }
        saveStoredBooks(remaining)
        val wasCurrent = currentBookId == id
        if (wasCurrent) {
            bookPrefs.edit().putString("current", "default").apply()
            activeBookId = "default"
        }
        val dbName = bookDbName(id)
        val storeToClose = bookStores.remove(id)
        if (storeToClose != null) {
            runCatching {
                storeToClose.all().forEach { record ->
                    storeToClose.captureHistory(record.id).forEach { history ->
                        screenshots.release("ledger:$dbName:${record.id}:history:${history.sequence}")
                    }
                    screenshots.release("ledger:$dbName:${record.id}")
                }
            }
            runCatching { storeToClose.close() }
        }
        deleteDatabase(dbName)
        getSharedPreferences("qizhang_change_log", MODE_PRIVATE).edit().remove("log:$dbName").remove("next:$dbName").apply()
        if (wasCurrent) changed()
        return org.json.JSONObject().put("ok", true).put("id", id).put("current", currentBookId)
    }
    val tasks by lazy { RecognitionTasks(this) }
    val screenshots by lazy { ScreenshotStore.get(this) }
    val monthlyBudget by lazy { MonthlyBudget(this) }
    val captureQueue by lazy { net.ankio.ledger.capture.PaymentRecognitionQueue(this) }
    val executionLog by lazy { ExecutionLog(this) }
    val channels by lazy { ChannelSettings(this) }
    val shakeRuntime by lazy { net.ankio.ledger.capture.ShakeRuntime(this) }
    val captureHealth by lazy { net.ankio.ledger.capture.CaptureHealth(this) }
    val recognitionSession by lazy { RecognitionSession(this) }
    val recognizer by lazy { OcrClient(this) }
    val importer by lazy { ImageImporter(this) }
    val coordinator by lazy { CaptureCoordinator(this) }

    /** Main-process facade for commanding the accessibility service through AIDL. */
    val captureClient by lazy { net.ankio.ledger.capture.CaptureClient(this) }

    fun changed() { revision.value = System.nanoTime(); net.ankio.ledger.widget.LedgerWidgets.requestRefresh(this) }
}

/** True only in the main app process (not :capture). Used to gate process-specific init. */
val Context.isMainProcess: Boolean get() {
    val name = android.app.Application.getProcessName()
    return name == packageName
}

val Context.ledger: LedgerApp get() = applicationContext as LedgerApp
