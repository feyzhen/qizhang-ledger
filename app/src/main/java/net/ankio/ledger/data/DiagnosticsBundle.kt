package net.ankio.ledger.data

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.os.PowerManager
import android.os.StatFs
import net.ankio.ledger.BuildConfig
import net.ankio.ledger.LedgerApp
import net.ankio.ledger.capture.ChannelSettings
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * User-initiated diagnostics bundle. Produces a self-describing ZIP named 柒账-yyyyMMdd-HHmmss.zip
 * with a machine-readable manifest, automatic issue analysis and raw technical snapshots.
 * It never contains bill rows, account names, screenshots, merchant icons or keys.
 */
object DiagnosticsBundle {
    const val FORMAT = "qizhang-diagnostics-bundle"
    const val SCHEMA = 1
    private const val ISSUE_OK_ID = "no_issues_detected"

    private fun stamp(now: Long): String = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.ROOT).format(Date(now))

    fun fileName(now: Long = System.currentTimeMillis()): String = "柒账-${stamp(now)}.zip"

    private fun severityCount(issues: JSONArray, severity: String): Int {
        var count = 0
        for (index in 0 until issues.length()) {
            if (issues.optJSONObject(index)?.optString("severity") == severity) count++
        }
        return count
    }

    /** Automatic checks over permissions, channels, events, storage and recorded errors. */
    fun issues(app: LedgerApp, now: Long = System.currentTimeMillis()): JSONArray {
        val out = JSONArray()
        fun add(id: String, severity: String, area: String, title: String, detail: String, suggestion: String, evidence: JSONObject? = null) {
            out.put(
                JSONObject().put("id", id).put("severity", severity).put("area", area)
                    .put("title", title).put("detail", detail).put("suggestion", suggestion)
                    .apply { if (evidence != null) put("evidence", evidence) }
            )
        }

        val perm = runCatching { RecognitionDiagnostics.permissions(app) }.getOrElse { JSONObject() }
        val ocr = perm.optJSONObject("channels")?.optJSONObject("ocr") ?: JSONObject()
        val ocrEnabled = ocr.optBoolean("enabled", false)
        val auto = perm.optJSONObject("automatic") ?: JSONObject()
        val autoEnabled = auto.optBoolean("enabled", false)
        val selected = auto.optJSONArray("selectedPackages") ?: JSONArray()
        val connected = perm.optBoolean("accessibilityConnected", false)
        val health = perm.optJSONObject("captureHealth") ?: JSONObject()
        val background = perm.optJSONObject("backgroundConfirmations") ?: JSONObject()
        val batteryExempt = background.optBoolean("battery", false)
        val manufacturer = (Build.MANUFACTURER ?: "").lowercase(Locale.ROOT)
        val recognitionOn = autoEnabled || ocrEnabled

        if (autoEnabled && selected.length() == 0) {
            add(
                "auto_no_app", "warn", "支付自动识别",
                "已开启支付自动识别，但未选择任何应用",
                "自动识别只会检查你主动选择的应用，当前没有勾选微信或支付宝，因此不会自动记账。",
                "在「我的 → 支付自动识别」中打开微信或支付宝开关，并按引导完成页面识别授权。"
            )
        }
        if (recognitionOn && !connected) {
            add(
                "accessibility_not_connected", "error", "无障碍服务",
                "页面识别服务未连接",
                "已开启自动识别或摇一摇识别，但系统无障碍服务当前未运行（可能被系统关闭、强行停止或尚未授权）。",
                "打开 系统设置 → 无障碍 → 已下载的应用 → 「柒账 · 页面识别」，重新开启服务；部分系统还需要允许自启动并锁定后台。",
                JSONObject().put("blocker", health.optString("blocker", "")).put("healthMessage", health.optString("message", ""))
            )
        }
        if (recognitionOn && !batteryExempt) {
            add(
                "battery_optimization", "warn", "后台运行",
                "未忽略电池优化",
                "系统可能在后台冻结或清理柒账，导致支付成功后不自动识别、摇一摇无响应或延迟。",
                "在系统电池设置中允许柒账不受优化限制，并在最近任务中锁定卡片。"
            )
        }
        if (recognitionOn && manufacturer in setOf("xiaomi", "redmi", "oppo", "vivo", "huawei", "honor", "realme", "oneplus", "meizu")) {
            val autostart = background.optBoolean("autostart", false)
            val taskLock = background.optBoolean("task_lock", false)
            if (!autostart || !taskLock) {
                add(
                    "oem_background_limits", "warn", "后台运行",
                    "厂商后台策略可能拦截识别",
                    "${Build.MANUFACTURER} 系统需要在系统设置中手动允许自启动，并把柒账留在最近任务中，否则无障碍服务容易被回收。",
                    "完成自启动与后台锁定后，回到「我的 → 支付自动识别」完成确认。",
                    JSONObject().put("autostart", autostart).put("task_lock", taskLock)
                )
            }
        }
        if (Build.VERSION.SDK_INT >= 33) {
            val notifications = runCatching { app.getSystemService(android.app.NotificationManager::class.java).areNotificationsEnabled() }.getOrDefault(true)
            if (!notifications) {
                add(
                    "notifications_disabled", "warn", "通知权限",
                    "通知权限未开启",
                    "系统通知被关闭，识别结果反馈、截图保留提示与调试通知无法显示。",
                    "在 系统设置 → 应用 → 柒账 → 通知 中允许通知。"
                )
            }
        }
        if (recognitionOn && health.has("ready") && !health.optBoolean("ready", true)) {
            val blocker = health.optString("blocker", "")
            if (blocker.isNotEmpty() && blocker != "NONE" && blocker != "DISABLED") {
                add(
                    "capture_health_blocked", "error", "识别就绪状态",
                    "识别服务处于不可用状态（$blocker）",
                    health.optString("message", "采集健康检查未通过"),
                    "按提示补齐系统权限或服务后重新打开应用，再导出诊断包确认 blocker 是否消失。",
                    JSONObject().put("blocker", blocker)
                )
            }
        }

        val snapshot = runCatching { app.executionLog.snapshot() }.getOrNull() ?: JSONObject()
        val events = snapshot.optJSONArray("events") ?: JSONArray()
        val failureWords = Regex("fail|blocked|denied|error|skip|reject|timeout|cancel", RegexOption.IGNORE_CASE)
        val failures = mutableListOf<JSONObject>()
        for (index in 0 until events.length()) {
            val event = events.optJSONObject(index) ?: continue
            if (failureWords.containsMatchIn(event.optString("outcome", ""))) failures.add(event)
        }
        if (failures.isNotEmpty()) {
            val sample = failures.takeLast(5).joinToString("；") { "${it.optString("channel")}/${it.optString("stage")}=${it.optString("outcome")}" }
            add(
                "execution_events_failed",
                if (failures.size >= 3) "error" else "warn",
                "识别流程",
                "调试记录中发现 ${failures.size} 条未成功事件",
                sample,
                "对照 events.json 中同一时间点前后的同通道事件定位原因；blocked/permission 类请按无障碍与后台权限提示处理。",
                JSONObject().put("failedEvents", failures.size).put("totalEvents", events.length())
            )
        }

        val errors = ErrorLog.snapshot(app, now)
        val recentErrors = mutableListOf<JSONObject>()
        val cutoff = now - 7L * 24 * 60 * 60 * 1000
        for (index in 0 until errors.length()) {
            val item = errors.optJSONObject(index) ?: continue
            if (item.optLong("at", 0) >= cutoff) recentErrors.add(item)
        }
        if (recentErrors.isNotEmpty()) {
            val sample = recentErrors.takeLast(3).joinToString("；") { "${it.optString("category")}: ${it.optString("message").take(60)}" }
            add(
                "recent_app_errors",
                if (recentErrors.size >= 5) "error" else "warn",
                "应用异常",
                "近 7 天记录到 ${recentErrors.size} 条应用错误",
                sample,
                "在 errors.json 中查看堆栈定位；webview.js 类错误请对照当次页面操作，其余请结合时间点排查。",
                JSONObject().put("recentErrorCount", recentErrors.size)
            )
        }

        val freeBytes = runCatching { app.filesDir.usableSpace }.getOrDefault(0L)
        if (freeBytes in 1 until 300L * 1024 * 1024) {
            add(
                "storage_low", "warn", "存储空间",
                "可用存储空间不足 300 MB",
                "当前可用约 ${freeBytes / 1024 / 1024} MB，截图保存、账本写入或备份恢复可能失败。",
                "清理设备存储后重试。"
            )
        }

        if (out.length() == 0) {
            add(
                ISSUE_OK_ID, "info", "总体",
                "未发现明显配置问题",
                "当前权限、开关、事件、错误日志与存储检查均未发现异常。",
                "如仍遇到问题，请开启 15 分钟调试并复现一次后重新导出诊断包。"
            )
        }
        return out
    }

    private fun collectData(app: LedgerApp): JSONObject = runCatching {
        val db = app.store.readableDatabase
        fun count(table: String): Long = runCatching {
            db.rawQuery("SELECT COUNT(*) FROM $table", null).use { cursor -> if (cursor.moveToFirst()) cursor.getLong(0) else 0L }
        }.getOrDefault(0L)
        JSONObject()
            .put("records", count("records"))
            .put("pendingDeletions", count("record_deletions"))
            .put("recordIdentities", count("record_identities"))
            .put("accounts", count("accounts"))
            .put("accountTransfers", count("account_transfers"))
            .put("customCategories", count("custom_categories"))
            .put("captureHistory", count("capture_history"))
            .put("merchantIcons", count("merchant_icons"))
            .put("captureImages", count("capture_images"))
            .put("screenshotStorage", runCatching { app.screenshots.stats() }.getOrDefault(JSONObject()))
            .put("databaseSizeBytes", runCatching { java.io.File(db.path).length() }.getOrDefault(0L))
            .put("storeSchemaVersion", runCatching { db.version }.getOrDefault(0))
    }.getOrElse { JSONObject().put("error", it.message) }

    private fun deviceInfo(app: LedgerApp, now: Long): JSONObject {
        val activityManager = app.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val memory = ActivityManager.MemoryInfo()
        runCatching { activityManager?.getMemoryInfo(memory) }
        val power = app.getSystemService(PowerManager::class.java)
        val stat = runCatching { StatFs(app.filesDir.absolutePath) }.getOrNull()
        val runtime = Runtime.getRuntime()
        val fingerprint = Build.FINGERPRINT ?: ""
        val emulator = fingerprint.startsWith("generic") || fingerprint.contains("emulator") ||
            (Build.MODEL ?: "").contains("google_sdk") || (Build.MODEL ?: "").contains("Emulator") ||
            (Build.HARDWARE ?: "").contains("goldfish") || (Build.HARDWARE ?: "").contains("ranchu")
        return JSONObject()
            .put("manufacturer", Build.MANUFACTURER ?: "")
            .put("brand", Build.BRAND ?: "")
            .put("model", Build.MODEL ?: "")
            .put("device", Build.DEVICE ?: "")
            .put("product", Build.PRODUCT ?: "")
            .put("hardware", Build.HARDWARE ?: "")
            .put("sdkInt", Build.VERSION.SDK_INT)
            .put("release", Build.VERSION.RELEASE ?: "")
            .put("displayBuild", Build.DISPLAY ?: "")
            .put("abis", JSONArray(Build.SUPPORTED_ABIS?.toList() ?: emptyList<String>()))
            .put("isEmulator", emulator)
            .put("locale", Locale.getDefault().toString())
            .put("timeZone", TimeZone.getDefault().id)
            .put("uptimeMs", android.os.SystemClock.elapsedRealtime())
            .put("batteryOptimizationIgnored", runCatching { power?.isIgnoringBatteryOptimizations(app.packageName) ?: false }.getOrDefault(false))
            .put("notificationsEnabled", runCatching { app.getSystemService(android.app.NotificationManager::class.java).areNotificationsEnabled() }.getOrDefault(false))
            .put("accessibilityServiceConnected", net.ankio.ledger.capture.ScreenCaptureService.current != null)
            .put("accessibilityServiceEnabledInSettings", runCatching { app.channels.systemGranted(ChannelSettings.Channel.OCR) }.getOrDefault(false))
            .put("memory", JSONObject()
                .put("availBytes", memory.availMem).put("totalBytes", memory.totalMem).put("lowMemory", memory.lowMemory)
                .put("appMaxHeapBytes", runtime.maxMemory()).put("appUsedHeapBytes", runtime.totalMemory() - runtime.freeMemory()))
            .put("internalStorage", JSONObject()
                .put("freeBytes", stat?.availableBytes ?: 0L).put("totalBytes", stat?.totalBytes ?: 0L))
            .put("generatedAt", now)
    }

    private fun sha256(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes)
        .joinToString("") { "%02x".format(it) }

    private val readme = """
        柒账诊断包（ZIP）
        =================

        本压缩包由「我的 → 问题诊断 → 导出诊断包（ZIP）」在本机生成，文件名格式：
        柒账-yyyyMMdd-HHmmss.zip（导出当时的本地时间）。

        文件说明
        --------
        manifest.json   包格式标识（format=qizhang-diagnostics-bundle）、schema 版本、生成时间、应用版本、文件清单与 SHA-256。
        issues.json     自动检查结果：权限、无障碍连接、电池优化、厂商后台限制、通知、采集事件失败、应用错误、存储空间等；每条包含 id / severity / area / title / detail / suggestion / evidence。
        summary.json    总体状态（ok / warn / error）、问题计数、关键开关与数据统计摘要。
        device.json     机型、系统版本、ABI、语言、内存、存储、电池优化与无障碍连接状态。
        permissions.json 权限与应用内开关快照（通道、自动识别、采集健康、已请求权限等）。
        channels.json   识别通道、摇一摇运行时、微信支付监控状态。
        data.json       仅统计数量：账单、账户、转账、分类、截图、数据库大小，不含任何明细内容。
        events.json     限时调试采集的脱敏执行事件（最多 300 条，15 分钟窗口，一天后过期）。
        errors.json     近 14 天应用错误日志（未捕获异常、导入导出失败、WebView 脚本错误等，最多 80 条）。
        attempts.json   近期识别任务的技术尝试记录（不含截图与识别文本）。

        如何分析
        --------
        1. 先看 manifest.json 确认 format 与 schema；
        2. 阅读 summary.json 与 issues.json：severity=error 为明确故障，warn 为可能影响自动识别/后台运行的配置问题；
        3. 结合 errors.json 的堆栈与 events.json 的时间线定位出错步骤；
        4. 仓库外附带的 tools/analyze_qizhang_diagnostics.py 可直接读取本包并输出结论。

        隐私
        ----
        不包含账单明细、金额、账户名称、聊天内容、截图、商户图标或任何密钥；所有数据仅在本机生成并只导出到你主动选择的位置。
    """.trimIndent()

    /** Builds the complete ZIP in memory. Safe to call from a background dispatcher. */
    fun build(app: LedgerApp, now: Long = System.currentTimeMillis()): ByteArray {
        val zone = TimeZone.getDefault()
        val generatedText = SimpleDateFormat("yyyy-MM-dd HH:mm:ss Z", Locale.ROOT).apply { timeZone = zone }.format(Date(now))
        val perm = runCatching { RecognitionDiagnostics.permissions(app) }.getOrElse { JSONObject().put("error", it.message ?: "") }
        val issues = runCatching { issues(app, now) }.getOrElse {
            JSONArray().put(
                JSONObject().put("id", "analysis_failed").put("severity", "warn").put("area", "诊断")
                    .put("title", "自动问题分析生成失败").put("detail", it.message ?: "").put("suggestion", "请直接查看原始数据文件")
            )
        }
        val errors = ErrorLog.snapshot(app, now)
        val execution = runCatching { app.executionLog.snapshot() }.getOrElse { JSONObject() }
        val data = collectData(app)
        val counts = JSONObject()
            .put("errors", severityCount(issues, "error"))
            .put("warnings", severityCount(issues, "warn"))
            .put("notices", severityCount(issues, "info"))
        val status = when {
            severityCount(issues, "error") > 0 -> "error"
            severityCount(issues, "warn") > 0 -> "warn"
            else -> "ok"
        }
        val summary = JSONObject()
            .put("status", status)
            .put("issueCounts", counts)
            .put("autoRecognitionEnabled", perm.optJSONObject("automatic")?.optBoolean("enabled", false) ?: false)
            .put("autoSelectedApps", perm.optJSONObject("automatic")?.optJSONArray("selectedPackages") ?: JSONArray())
            .put("shakeRecognitionEnabled", perm.optJSONObject("channels")?.optJSONObject("ocr")?.optBoolean("enabled", false) ?: false)
            .put("accessibilityConnected", perm.optBoolean("accessibilityConnected", false))
            .put("executionLogActive", execution.optBoolean("active", false))
            .put("executionEvents", execution.optJSONArray("events")?.length() ?: 0)
            .put("recordedErrors", errors.length())
            .put("data", data)
        val channels = JSONObject()
            .put("ocr", perm.optJSONObject("channels")?.optJSONObject("ocr") ?: JSONObject())
            .put("automatic", perm.optJSONObject("automatic") ?: JSONObject())
            .put("captureHealth", perm.optJSONObject("captureHealth") ?: JSONObject())
            .put("shakeRuntime", runCatching { app.shakeRuntime.snapshot() }.getOrDefault(JSONObject()))
            .put("wechatPaymentMonitor", perm.optJSONObject("wechatPaymentMonitor") ?: JSONObject())
            .put("lastChannelStatus", runCatching { app.channels.lastStatus() }.getOrDefault(""))
        val attempts = runCatching { app.tasks.diagnosticExport() }.getOrElse { JSONArray() }

        val contents = linkedMapOf(
            "issues.json" to issues.toString(2),
            "summary.json" to summary.toString(2),
            "device.json" to deviceInfo(app, now).toString(2),
            "permissions.json" to perm.toString(2),
            "channels.json" to channels.toString(2),
            "data.json" to data.toString(2),
            "events.json" to execution.toString(2),
            "errors.json" to errors.toString(2),
            "attempts.json" to attempts.toString(2),
            "README.txt" to readme
        )
        val fileEntries = JSONArray()
        val payload = linkedMapOf<String, ByteArray>()
        for ((name, text) in contents) {
            val bytes = text.toByteArray(Charsets.UTF_8)
            payload[name] = bytes
            fileEntries.put(JSONObject().put("name", name).put("bytes", bytes.size).put("sha256", sha256(bytes)))
        }
        val manifest = JSONObject()
            .put("format", FORMAT)
            .put("schema", SCHEMA)
            .put("bundleName", fileName(now))
            .put("generatedAt", now)
            .put("generatedAtText", generatedText)
            .put("timeZone", zone.id)
            .put("app", JSONObject()
                .put("packageName", app.packageName)
                .put("versionName", BuildConfig.VERSION_NAME)
                .put("versionCode", BuildConfig.VERSION_CODE))
            .put("device", JSONObject().put("manufacturer", Build.MANUFACTURER ?: "").put("model", Build.MODEL ?: "").put("sdkInt", Build.VERSION.SDK_INT))
            .put("status", status)
            .put("issueCounts", counts)
            .put("privacy", "仅包含技术诊断信息：不含账单明细、账户名、截图、密钥或聊天内容")
            .put("files", fileEntries)
        val manifestBytes = manifest.toString(2).toByteArray(Charsets.UTF_8)

        val out = ByteArrayOutputStream()
        ZipOutputStream(out).use { zip ->
            fun write(name: String, bytes: ByteArray) {
                zip.putNextEntry(ZipEntry(name)); zip.write(bytes); zip.closeEntry()
            }
            write("manifest.json", manifestBytes)
            for ((name, bytes) in payload) write(name, bytes)
        }
        return out.toByteArray()
    }
}
