package net.ankio.ledger.keepalive

import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.view.Gravity
import android.view.View
import android.view.WindowManager

/**
 * 1x1 fully transparent overlay owned by the accessibility service.
 * TYPE_ACCESSIBILITY_OVERLAY needs no SYSTEM_ALERT_WINDOW permission and never intercepts touch.
 */
internal class KeepAliveOverlay(private val context: Context) : AutoCloseable {
    private val windowManager = context.getSystemService(WindowManager::class.java)
    private val view = View(context).apply {
        setBackgroundColor(Color.TRANSPARENT)
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
    private var attached = false
    var lastError: String = ""
        private set

    val isAttached: Boolean
        get() = attached

    fun attach(): Boolean {
        if (attached) return true
        val manager = windowManager ?: return false
        return try {
            val params = WindowManager.LayoutParams(
                1,
                1,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                PixelFormat.TRANSLUCENT,
            ).apply {
                alpha = 0f
                gravity = Gravity.START or Gravity.TOP
                packageName = context.packageName
            }
            manager.addView(view, params)
            attached = true
            lastError = ""
            true
        } catch (error: Throwable) {
            lastError = error.javaClass.simpleName
            runCatching { if (view.isAttachedToWindow) manager.removeViewImmediate(view) }
            false
        }
    }

    override fun close() {
        if (!attached) return
        attached = false
        runCatching { windowManager?.removeViewImmediate(view) }
    }
}
