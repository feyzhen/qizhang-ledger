package net.ankio.ledger.keepalive

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.widget.Toast
import net.ankio.ledger.LedgerApp
import net.ankio.ledger.capture.ChannelSettings
import net.ankio.ledger.ui.MainActivity

/**
 * Quick-settings tile. Active state tracks the live keep-alive service/overlay.
 * Tapping toggles the master switch, or revives an enabled keep-alive that was killed.
 */
class KeepAliveTileService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        updateTile()
    }

    override fun onTileAdded() {
        super.onTileAdded()
        updateTile()
    }

    override fun onClick() {
        super.onClick()
        val app = applicationContext as? LedgerApp ?: return
        val settings = app.keepAliveSettings
        if (!KeepAliveController.isEligible(app)) {
            KeepAliveController.refresh(app)
            updateTile()
            unlockAndRun { openKeepAlivePage() }
            return
        }
        val active = KeepAliveController.isTileActive(this)
        when {
            !settings.enabled -> {
                settings.enabled = true
                KeepAliveController.refresh(app)
                toast(app, "后台保活已开启")
            }
            active || (!settings.notificationEnabled && !settings.overlayEnabled) -> {
                settings.enabled = false
                KeepAliveController.refresh(app)
                toast(app, "后台保活已关闭")
            }
            else -> {
                KeepAliveController.refresh(app)
                toast(app, "已请求恢复后台保活")
            }
        }
        updateTile()
    }

    private fun updateTile() {
        val tile = qsTile ?: return
        val active = KeepAliveController.isTileActive(this)
        tile.state = if (active) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.label = "柒账保活"
        tile.updateTile()
    }

    private fun openKeepAlivePage() {
        val intent = Intent(this, MainActivity::class.java).apply {
            action = KeepAliveController.ACTION_OPEN_KEEP_ALIVE
            flags =
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        runCatching {
            if (Build.VERSION.SDK_INT >= 34) {
                startActivityAndCollapse(
                    PendingIntent.getActivity(
                        this,
                        0,
                        intent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                    ),
                )
            } else {
                @Suppress("DEPRECATION")
                startActivityAndCollapse(intent)
            }
        }
    }

    private fun toast(context: android.content.Context, message: String) {
        val appContext = context.applicationContext
        Handler(Looper.getMainLooper()).post {
            runCatching { Toast.makeText(appContext, message, Toast.LENGTH_SHORT).show() }
        }
    }
}
