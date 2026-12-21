package net.ankio.ledger.keepalive

import android.content.Context
import org.json.JSONObject

/** Local preferences for optional background keep-alive. Defaults favor keeping recognition alive. */
class KeepAliveSettings(context: Context) {
    private val prefs = context.getSharedPreferences("keep_alive", Context.MODE_PRIVATE)

    var enabled: Boolean
        get() = prefs.getBoolean("enabled", true)
        set(value) = prefs.edit().putBoolean("enabled", value).apply()

    var notificationEnabled: Boolean
        get() = prefs.getBoolean("notification", true)
        set(value) = prefs.edit().putBoolean("notification", value).apply()

    var overlayEnabled: Boolean
        get() = prefs.getBoolean("overlay", true)
        set(value) = prefs.edit().putBoolean("overlay", value).apply()

    var bootEnabled: Boolean
        get() = prefs.getBoolean("boot", true)
        set(value) = prefs.edit().putBoolean("boot", value).apply()

    fun canNotify() = enabled && notificationEnabled
    fun canOverlay() = enabled && overlayEnabled

    fun snapshot(): JSONObject = JSONObject()
        .put("enabled", enabled)
        .put("notification", notificationEnabled)
        .put("overlay", overlayEnabled)
        .put("boot", bootEnabled)
}
