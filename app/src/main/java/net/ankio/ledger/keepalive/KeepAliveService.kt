package net.ankio.ledger.keepalive

import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import net.ankio.ledger.LedgerApp
import net.ankio.ledger.ledger
import org.json.JSONObject

/**
 * Foreground service with a low-priority ongoing notification. It uses the system-approved
 * specialUse foreground service type and never starts an activity on its own.
 */
class KeepAliveService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var startedForeground = false

    override fun onCreate() {
        super.onCreate()
        if (!KeepAliveController.shouldRunNotification(this)) {
            stopSelf()
            return
        }
        if (!KeepAliveNotification.startForeground(this)) {
            stopSelf()
            return
        }
        startedForeground = true
        _isRunning.value = true
        ledger.executionLog.event("system", "keep_alive", "foreground_started")
        scope.launch {
            ledger.revision.collectLatest {
                delay(250)
                if (!KeepAliveController.shouldRunNotification(this@KeepAliveService)) {
                    stopSelf()
                } else {
                    KeepAliveNotification.update(this@KeepAliveService)
                }
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!KeepAliveController.shouldRunNotification(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (!startedForeground) {
            if (!KeepAliveNotification.startForeground(this)) {
                stopSelf()
                return START_NOT_STICKY
            }
            startedForeground = true
            _isRunning.value = true
            ledger.executionLog.event("system", "keep_alive", "foreground_started")
        } else {
            KeepAliveNotification.update(this)
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        val wasForeground = startedForeground
        startedForeground = false
        _isRunning.value = false
        scope.cancel()
        if (wasForeground) {
            ledger.executionLog.event("system", "keep_alive", "foreground_stopped")
        }
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        private val _isRunning = MutableStateFlow(false)
        val isRunning: StateFlow<Boolean> = _isRunning

        fun start(context: Context) {
            val app = context.applicationContext as? LedgerApp ?: return
            try {
                app.startForegroundService(Intent(app, KeepAliveService::class.java))
            } catch (error: Throwable) {
                app.executionLog.event(
                    "system",
                    "keep_alive",
                    "foreground_request_failed",
                    JSONObject().put("error", error.javaClass.simpleName),
                )
            }
        }

        fun stop(context: Context) {
            val app = context.applicationContext
            app.stopService(Intent(app, KeepAliveService::class.java))
        }
    }
}
