package net.ankio.ledger.capture

import android.accessibilityservice.AccessibilityServiceInfo
import android.content.ComponentName
import android.content.Context
import android.view.accessibility.AccessibilityManager

class ChannelSettings(private val context: Context) {
    private val preferences = context.getSharedPreferences("channels", Context.MODE_PRIVATE)
    private val store = CaptureStateStore(context)

    // Retired keys remain only for decoding old backups; none can request permissions or run.
    enum class Channel(val key: String) { OCR("ocr"), PAGE("page"), SMS("sms"), NOTIFICATION("notification"); val capture get()=this==OCR }

    init {
        // One-time migration from the legacy SharedPreferences to the cross-process store.
        // Both processes share capture_state.db, so once seeded the store is authoritative for
        // both the UI process and :capture. Retired keys are always cleaned from prefs.
        val edit = preferences.edit().remove("page").remove("page_consent_v1").remove("sms").remove("notification")
        edit.remove("shake_permission_feedback")
        if (!preferences.contains("auto_apps_v1")) {
            // Preserve only the previously explicit WeChat grant. New applications are opt-in.
            val previous = preferences.getBoolean("wechat_auto_consent_v1", false)
            edit.putStringSet("auto_apps_v1", if (previous) setOf("com.tencent.mm") else emptySet())
                .putBoolean("automatic_enabled", previous && preferences.getBoolean("ocr", false))
        }
        edit.apply()

        if (!store.contains(MIGRATED)) {
            store.putBoolean("ocr", preferences.getBoolean("ocr", false))
            store.putBoolean("automatic_enabled", preferences.getBoolean("automatic_enabled", false))
            store.putStringSet("auto_apps_v1", preferences.getStringSet("auto_apps_v1", emptySet()).orEmpty())
            preferences.getString("last_status", "")?.let { store.putString("last_status", it) }
            store.putBoolean(MIGRATED, true)
        }
    }

    private fun generationKey(channel: Channel) = "generation:${channel.key}"
    private fun autoGenerationKey(packageName: String) = "generation:auto:$packageName"

    fun captureEnabled()=enabled(Channel.OCR) || automaticEnabled()
    fun automaticEnabled()=store.getBoolean("automatic_enabled", false)
    fun selectedAutoPackages():Set<String> = store.getStringSet("auto_apps_v1")
        .intersect(net.ankio.ledger.core.PaymentApps.entries.map { it.packageName }.toSet())
    fun autoAllowed(packageName:String)=automaticEnabled() && packageName in selectedAutoPackages()
    /** A new individual enable must not reactivate stale selections from an old master switch. */
    @Synchronized fun enablePaymentApplication(packageName:String) {
        require(net.ankio.ledger.core.PaymentApps.entries.any { it.packageName==packageName })
        if(!automaticEnabled())selectedAutoPackages().filter { it!=packageName }.forEach { setAutoPackage(it,false) }
        setAutoPackage(packageName,true)
        setAutomaticEnabled(true)
    }
    @Synchronized fun pauseForMissingPermission() {
        set(Channel.OCR,false)
        setAutomaticEnabled(false)
        selectedAutoPackages().forEach { setAutoPackage(it,false) }
    }
    fun automaticGeneration(packageName:String)=store.getString(autoGenerationKey(packageName), "0").toLongOrNull() ?: 0L
    @Synchronized fun setAutomaticEnabled(enabled:Boolean) {
        if(enabled==automaticEnabled())return
        net.ankio.ledger.core.PaymentApps.entries.forEach { store.incrementAndGet(autoGenerationKey(it.packageName)) }
        store.putBoolean("automatic_enabled",enabled)
    }
    @Synchronized fun setAutoPackage(packageName:String,enabled:Boolean) {
        require(net.ankio.ledger.core.PaymentApps.entries.any { it.packageName==packageName })
        val selected=selectedAutoPackages().toMutableSet()
        if((packageName in selected)==enabled)return
        if(enabled)selected.add(packageName) else selected.remove(packageName)
        store.incrementAndGet(autoGenerationKey(packageName))
        store.putStringSet("auto_apps_v1",selected)
    }
    fun wechatAutoConsented()="com.tencent.mm" in selectedAutoPackages() && automaticEnabled()
    fun wechatAutoEnabled()=autoAllowed("com.tencent.mm")
    @Synchronized fun setWechatAuto(enabled:Boolean) {
        setAutoPackage("com.tencent.mm",enabled)
        setAutomaticEnabled(enabled)
    }
    fun enabled(channel: Channel): Boolean = channel == Channel.OCR && store.getBoolean("ocr", false)
    @Synchronized fun set(channel: Channel, enabled: Boolean) {
        if(channel!=Channel.OCR) return
        store.incrementAndGet(generationKey(channel))
        store.putBoolean("ocr",enabled)
        (context.applicationContext as? net.ankio.ledger.LedgerApp)?.executionLog?.event(channel.key,"switch",if(enabled)"enabled" else "disabled")
    }
    fun generation(channel: Channel): Long = store.getString(generationKey(channel), "0").toLongOrNull() ?: 0L
    fun status(message: String) = store.putString("last_status", message)
    fun lastStatus(): String = store.getString("last_status", "")
    fun permitted(channel: Channel): Boolean = when (channel) {
        Channel.SMS, Channel.NOTIFICATION, Channel.PAGE -> false
        Channel.OCR -> (context.getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager)
            .getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
            .any { ComponentName(it.resolveInfo.serviceInfo.packageName, it.resolveInfo.serviceInfo.name) ==
                captureServiceComponent(context) }
    }
    companion object { private const val MIGRATED = "channels_migrated_v1" }
}
