package net.ankio.ledger.keepalive

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import net.ankio.ledger.LedgerApp
import net.ankio.ledger.R
import net.ankio.ledger.capture.CaptureRuntime
import net.ankio.ledger.capture.ChannelSettings
import net.ankio.ledger.capture.ScreenCaptureService
import net.ankio.ledger.ledger
import net.ankio.ledger.ui.MainActivity
import org.json.JSONObject

/** Low-priority ongoing notification that accompanies the keep-alive foreground service. */
internal object KeepAliveNotification {
    const val ID = 4710
    private const val CHANNEL = "keep_alive"

    fun ensureChannel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL) != null) return
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL, "后台保活", NotificationManager.IMPORTANCE_LOW).apply {
                description = "保持页面识别服务在后台运行"
                setSound(null, null)
                enableVibration(false)
                setShowBadge(false)
            },
        )
    }

    fun statusText(app: LedgerApp): String {
        if (!app.channels.captureEnabled()) return "识别已关闭"
        val connected = ScreenCaptureService.current != null
        if (!connected) return "页面识别未连接，点击打开应用检查"
        val automatic = app.channels.automaticEnabled() && app.channels.selectedAutoPackages().isNotEmpty()
        val shake = app.channels.enabled(ChannelSettings.Channel.OCR)
        val labels = buildList {
            if (automatic) add("支付自动识别")
            if (shake) add(if (CaptureRuntime.running) "摇一摇补录" else "摇一摇待恢复")
        }
        return if (labels.isEmpty()) "页面识别已连接" else labels.joinToString("、") + "运行中"
    }

    fun build(context: Context): Notification {
        ensureChannel(context)
        val app = context.applicationContext as LedgerApp
        val open = Intent(context, MainActivity::class.java).apply {
            action = KeepAliveController.ACTION_OPEN_KEEP_ALIVE
            flags =
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pending =
            PendingIntent.getActivity(
                context,
                ID,
                open,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        val builder =
            NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.qizhang_notification_small)
                .setColor(context.getColor(R.color.qizhang_blue))
                .setContentTitle("柒账 · 后台保活")
                .setContentText(statusText(app))
                .setContentIntent(pending)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setLocalOnly(true)
        if (Build.VERSION.SDK_INT >= 31) {
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        }
        return builder.build()
    }

    fun startForeground(service: Service): Boolean {
        val notification = runCatching { build(service) }.getOrElse { error ->
            service.ledger.executionLog.event(
                "system",
                "keep_alive",
                "notification_build_failed",
                JSONObject().put("error", error.javaClass.simpleName),
            )
            return false
        }
        return try {
            // The manifest declares foregroundServiceType=specialUse.
            ServiceCompat.startForeground(
                service,
                ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MANIFEST,
            )
            true
        } catch (error: Throwable) {
            service.ledger.executionLog.event(
                "system",
                "keep_alive",
                "foreground_start_failed",
                JSONObject().put("error", error.javaClass.simpleName),
            )
            false
        }
    }

    fun update(context: Context) {
        if (!KeepAliveService.isRunning.value) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        runCatching { manager.notify(ID, build(context)) }
    }
}
