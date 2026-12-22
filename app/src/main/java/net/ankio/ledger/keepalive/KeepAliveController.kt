package net.ankio.ledger.keepalive

import android.Manifest
import android.app.AppOpsManager
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Process
import net.ankio.ledger.LedgerApp
import net.ankio.ledger.capture.ChannelSettings
import net.ankio.ledger.capture.ScreenCaptureService
import org.json.JSONObject

/** Single entry point that reconciles keep-alive settings with the running process/services. */
object KeepAliveController {
    const val ACTION_OPEN_KEEP_ALIVE = "net.ankio.ledger.OPEN_KEEP_ALIVE"

    fun specialUseAllowed(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < 34) return true
        return runCatching {
            val appOps = context.getSystemService(AppOpsManager::class.java)
            val mode =
                appOps.unsafeCheckOpNoThrow(
                    "android:foreground_service_special_use",
                    Process.myUid(),
                    context.packageName,
                )
            mode != AppOpsManager.MODE_IGNORED && mode != AppOpsManager.MODE_ERRORED
        }.getOrDefault(true)
    }

    fun notificationsGranted(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < 33) return true
        if (
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) !=
                PackageManager.PERMISSION_GRANTED
        ) {
            return false
        }
        return runCatching {
            context.getSystemService(NotificationManager::class.java)?.areNotificationsEnabled() ?: true
        }.getOrDefault(true)
    }

    fun isEligible(context: Context): Boolean {
        val app = context.applicationContext as? LedgerApp ?: return false
        return app.channels.captureEnabled() &&
            app.channels.systemGranted(ChannelSettings.Channel.OCR)
    }

    fun shouldRunNotification(context: Context): Boolean {
        val app = context.applicationContext as? LedgerApp ?: return false
        val settings = app.keepAliveSettings
        return keepAliveAllowed(
            canNotify = settings.canNotify(),
            captureEnabled = app.channels.captureEnabled(),
            systemGranted = app.channels.systemGranted(ChannelSettings.Channel.OCR),
            specialUseAllowed = specialUseAllowed(app),
        )
    }

    /** Reconciles foreground service, notification content, accessibility overlay and tile state. */
    fun refresh(context: Context) {
        val app = context.applicationContext as? LedgerApp ?: return
        val settings = app.keepAliveSettings
        val shouldRun =
            keepAliveAllowed(
                canNotify = settings.canNotify(),
                captureEnabled = app.channels.captureEnabled(),
                systemGranted = app.channels.systemGranted(ChannelSettings.Channel.OCR),
                specialUseAllowed = specialUseAllowed(app),
            )
        if (shouldRun) {
            KeepAliveNotification.ensureChannel(app)
            if (KeepAliveService.isRunning.value) {
                KeepAliveNotification.update(app)
            } else {
                KeepAliveService.start(app)
            }
        } else if (KeepAliveService.isRunning.value) {
            KeepAliveService.stop(app)
        }
        ScreenCaptureService.current?.syncKeepAliveOverlay()
    }

    fun onBoot(context: Context) {
        val app = context.applicationContext as? LedgerApp ?: return
        val settings = app.keepAliveSettings
        if (!settings.enabled || !settings.bootEnabled) return
        if (!isEligible(app)) return
        app.executionLog.event("system", "keep_alive", "boot_restore")
        refresh(app)
    }

    fun overlayVisible(context: Context): Boolean {
        val app = context.applicationContext as? LedgerApp ?: return false
        return app.keepAliveSettings.canOverlay() &&
            app.channels.captureEnabled() &&
            app.channels.systemGranted(ChannelSettings.Channel.OCR) &&
            ScreenCaptureService.current?.keepAliveOverlayAttached() == true
    }

    fun isTileActive(context: Context): Boolean {
        val app = context.applicationContext as? LedgerApp ?: return false
        if (!app.keepAliveSettings.enabled) return false
        if (!isEligible(app)) return false
        return KeepAliveService.isRunning.value ||
            ScreenCaptureService.current?.keepAliveOverlayAttached() == true
    }

    /** Technical snapshot for diagnostics; contains no bill content or credentials. */
    fun snapshot(context: Context): JSONObject {
        val app = context.applicationContext as? LedgerApp ?: return JSONObject()
        val notificationManager = app.getSystemService(NotificationManager::class.java)
        return app.keepAliveSettings
            .snapshot()
            .put("captureEnabled", app.channels.captureEnabled())
            .put("permitted", app.channels.permitted(ChannelSettings.Channel.OCR))
            .put("systemGranted", app.channels.systemGranted(ChannelSettings.Channel.OCR))
            .put("notificationGranted", notificationsGranted(app))
            .put(
                "notificationsEnabled",
                runCatching { notificationManager?.areNotificationsEnabled() ?: false }.getOrDefault(false),
            )
            .put("specialUseAllowed", specialUseAllowed(app))
            .put("serviceRunning", KeepAliveService.isRunning.value)
            .put("overlayAttached", overlayVisible(app))
            .put("tileActive", isTileActive(app))
    }
}
