package net.ankio.ledger.ui

import android.app.StatusBarManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.Drawable
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import net.ankio.ledger.R
import net.ankio.ledger.capture.ScreenCaptureService
import net.ankio.ledger.keepalive.KeepAliveController
import net.ankio.ledger.keepalive.KeepAliveService
import net.ankio.ledger.keepalive.KeepAliveTileService
import net.ankio.ledger.ledger

/** Native "后台保活" settings sheet, opened from 我的 → 后台保活 or the persistent notification. */
internal class KeepAliveSettingsDialog(
    private val activity: MainActivity,
    private val onClosed: () -> Unit,
) {
    private val app get() = activity.ledger
    private val settings get() = app.keepAliveSettings
    private val sheet = MintDialog(activity, "后台保活", "降低页面识别被系统清理的概率")
    private val refreshers = mutableListOf<() -> Unit>()
    private val statusView: TextView
    private val notificationSettingsButton: View

    init {
        sheet.dialog.setOnDismissListener { onClosed() }
        sheet.label("运行状态")
        statusView = sheet.text("", 13, MintDialog.MUTED)
        sheet.content.addView(statusView)
        sheet.label("应用措施")
        toggleRow("后台保活", { settings.enabled }, { enabled ->
            settings.enabled = enabled
            if (enabled) activity.requestKeepAliveNotificationPermission()
        }, detail = {
            if (settings.enabled) "总开关已开启，关闭后暂停全部保活措施" else "已关闭，常驻通知与透明悬浮窗暂停"
        })
        toggleRow("常驻通知", { settings.notificationEnabled }, { enabled ->
            settings.notificationEnabled = enabled
            if (enabled) activity.requestKeepAliveNotificationPermission()
        }, detail = {
            when {
                !settings.notificationEnabled -> "点击开启低优先级常驻通知"
                !KeepAliveController.notificationsGranted(activity) -> "通知权限未开启：常驻通知当前不可见，点击可授权"
                !KeepAliveController.specialUseAllowed(activity) -> "系统限制了特殊用途前台服务，常驻通知无法启动"
                else -> "低优先级常驻通知运行中"
            }
        })
        notificationSettingsButton = sheet.button("打开系统通知设置").apply {
            setOnClickListener { openNotificationSettings() }
        }
        sheet.content.addView(
            notificationSettingsButton,
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                topMargin = sheet.dp(4)
            },
        )
        toggleRow("透明悬浮窗保活", { settings.overlayEnabled }, { settings.overlayEnabled = it }, detail = {
            when {
                !settings.overlayEnabled -> "点击开启透明悬浮层"
                ScreenCaptureService.current?.keepAliveOverlayAttached() == true -> "已挂载 1×1 透明悬浮层，不拦截触摸"
                else -> "页面识别连接后自动挂载，不申请悬浮窗权限"
            }
        })
        toggleRow("开机自启", { settings.bootEnabled }, { settings.bootEnabled = it }, detail = {
            if (settings.bootEnabled) "开机或更新后自动恢复保活服务（不代替无障碍授权）" else "点击开启开机自启"
        })
        refreshers += {
            statusView.text = statusSummary()
            val missingNotification = Build.VERSION.SDK_INT >= 33 &&
                settings.notificationEnabled &&
                !KeepAliveController.notificationsGranted(activity)
            notificationSettingsButton.visibility = if (missingNotification) View.VISIBLE else View.GONE
        }
        sheet.label("快捷开关磁贴")
        sheet.content.addView(
            sheet.text(
                "将「柒账保活」磁贴加入通知栏：点击可开启或关闭后台保活；后台服务被系统清理后，下拉通知栏并点击磁贴可尝试重新拉起。",
                13,
                MintDialog.MUTED,
            ),
        )
        addButton("添加「柒账保活」磁贴") { addTile() }
        sheet.label("系统设置")
        actionRow("忽略电池优化", { if (batteryExempt()) "已允许后台运行" else "尚未允许，点击去设置" }) {
            openBatterySettings()
        }
        addButton("打开后台运行设置（自启动 / 最近任务）") {
            sheet.dismiss()
            activity.showBackgroundSetup(false)
        }
        sheet.content.addView(
            sheet.text(
                "说明：后台保活只能降低被系统清理的概率。若系统关闭页面识别、将服务标记为故障或强行停止应用，仍需在系统「无障碍」设置中手动重新开启；后续可通过 Shizuku 等特权方式实现自动恢复。",
                12,
                MintDialog.MUTED,
            ).apply { setPadding(0, sheet.dp(14), 0, 0) },
        )
    }

    val isShowing: Boolean
        get() = sheet.dialog.isShowing

    fun show() {
        refresh()
        sheet.show()
    }

    fun dismiss() {
        sheet.dismiss()
    }

    fun refresh() {
        refreshers.forEach { it() }
    }

    private fun toggleRow(
        title: String,
        value: () -> Boolean,
        onChange: (Boolean) -> Unit,
        detail: () -> String,
    ) {
        val row = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(sheet.dp(4), sheet.dp(12), sheet.dp(4), sheet.dp(12))
            isClickable = true
            background = selectableBackground()
        }
        val texts = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        val titleView = sheet.text(title, 15, MintDialog.INK, true)
        val detailView = sheet.text("", 12, MintDialog.MUTED)
        texts.addView(titleView)
        texts.addView(detailView)
        val stateView = sheet.text("", 13, MintDialog.ACCENT, true).apply {
            setPadding(sheet.dp(8), 0, 0, 0)
        }
        row.addView(texts, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(stateView)
        row.setOnClickListener {
            onChange(!value())
            KeepAliveController.refresh(activity)
            refresh()
            sheet.content.postDelayed({ if (isShowing) refresh() }, 400)
        }
        sheet.content.addView(row)
        refreshers += {
            val on = value()
            stateView.text = if (on) "已开启" else "已关闭"
            stateView.alpha = if (on) 1f else 0.55f
            detailView.text = detail()
        }
    }

    private fun actionRow(title: String, detail: () -> String, onClick: () -> Unit) {
        val row = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(sheet.dp(4), sheet.dp(12), sheet.dp(4), sheet.dp(12))
            isClickable = true
            background = selectableBackground()
        }
        val texts = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        val titleView = sheet.text(title, 15, MintDialog.INK, true)
        val detailView = sheet.text("", 12, MintDialog.MUTED)
        texts.addView(titleView)
        texts.addView(detailView)
        val arrow = sheet.text("›", 18, MintDialog.MUTED).apply { setPadding(sheet.dp(8), 0, 0, 0) }
        row.addView(texts, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(arrow)
        row.setOnClickListener {
            onClick()
            refresh()
            sheet.content.postDelayed({ if (isShowing) refresh() }, 400)
        }
        sheet.content.addView(row)
        refreshers += { detailView.text = detail() }
    }

    private fun addButton(label: String, onClick: () -> Unit) {
        val button = sheet.button(label).apply { setOnClickListener { onClick() } }
        sheet.content.addView(
            button,
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                topMargin = sheet.dp(8)
            },
        )
    }

    private fun statusSummary(): String {
        val s = settings
        if (!s.enabled) return "后台保活已关闭"
        if (!app.channels.captureEnabled()) return "尚未开启支付自动识别或摇一摇识别"
        if (!app.channels.systemGranted(net.ankio.ledger.capture.ChannelSettings.Channel.OCR)) return "页面识别权限尚未开启"
        if (ScreenCaptureService.current == null) return "页面识别服务未连接，请重新开关无障碍"
        val parts = mutableListOf<String>()
        parts += when {
            !s.notificationEnabled -> "常驻通知已关闭"
            KeepAliveService.isRunning.value -> "常驻通知运行中"
            !KeepAliveController.specialUseAllowed(activity) -> "前台服务受系统限制"
            else -> "常驻通知未运行"
        }
        parts += when {
            !s.overlayEnabled -> "透明悬浮窗已关闭"
            ScreenCaptureService.current?.keepAliveOverlayAttached() == true -> "透明悬浮窗已挂载"
            else -> "透明悬浮窗待挂载"
        }
        if (Build.VERSION.SDK_INT >= 33 && !KeepAliveController.notificationsGranted(activity)) parts += "通知权限未开启"
        return parts.joinToString(" · ")
    }

    private fun batteryExempt(): Boolean =
        activity.getSystemService(android.os.PowerManager::class.java)
            .isIgnoringBatteryOptimizations(activity.packageName)

    private fun openBatterySettings() {
        val intent =
            if (batteryExempt()) {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", activity.packageName, null))
            } else {
                BackgroundBatteryPolicy.request(activity.packageName)
            }
        runCatching { activity.startActivity(intent) }.onFailure { toast("无法打开电池优化设置") }
    }

    private fun openNotificationSettings() {
        val intent =
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
        runCatching { activity.startActivity(intent) }.onFailure { toast("无法打开通知设置") }
    }

    private fun addTile() {
        if (Build.VERSION.SDK_INT < 33) {
            toast("请在快捷开关编辑中手动添加「柒账保活」磁贴")
            return
        }
        val manager = activity.getSystemService(StatusBarManager::class.java)
        if (manager == null) {
            toast("请在快捷开关编辑中手动添加「柒账保活」磁贴")
            return
        }
        val icon = Icon.createWithResource(activity, R.drawable.qizhang_notification_small)
        try {
            manager.requestAddTileService(
                ComponentName(activity, KeepAliveTileService::class.java),
                "柒账保活",
                icon,
                activity.mainExecutor,
            ) { result ->
                val message = when (result) {
                    StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED -> "已添加「柒账保活」磁贴"
                    StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED -> "「柒账保活」磁贴已在快捷开关中"
                    StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_NOT_ADDED -> "已取消添加「柒账保活」磁贴"
                    else -> "无法自动添加，请在快捷开关编辑中手动添加「柒账保活」"
                }
                toast(message)
            }
        } catch (_: Throwable) {
            toast("请在快捷开关编辑中手动添加「柒账保活」磁贴")
        }
    }

    private fun selectableBackground(): Drawable {
        val value = TypedValue()
        if (activity.theme.resolveAttribute(android.R.attr.selectableItemBackground, value, true) && value.resourceId != 0) {
            activity.getDrawable(value.resourceId)?.let { return it }
        }
        return ColorDrawable(Color.TRANSPARENT)
    }

    private fun toast(message: String) {
        runCatching { Toast.makeText(activity, message, Toast.LENGTH_SHORT).show() }
    }
}
