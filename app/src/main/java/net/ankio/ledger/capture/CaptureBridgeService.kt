package net.ankio.ledger.capture

import android.app.Service
import android.content.Intent
import android.os.Bundle
import android.os.IBinder
import android.os.RemoteCallbackList
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import net.ankio.ledger.BuildConfig
import net.ankio.ledger.isMainProcess
import net.ankio.ledger.ledger

/**
 * AIDL endpoint for the main process to command and inspect the accessibility service.
 *
 * Phase 1: declared in the main process alongside the service; every method delegates to the
 * same in-process static fields the UI used to touch directly, preserving behaviour.
 * Phase 2: moved to :capture together with the accessibility service, so these statics become
 * valid again inside this process while the UI can no longer reach them directly.
 */
class CaptureBridgeService : Service() {

    private val callbacks = object : RemoteCallbackList<ICaptureCallback>() {}

    private fun pushState() {
        val state = CaptureBridgeOps.state()
        val n = callbacks.beginBroadcast()
        for (i in 0 until n) runCatching { callbacks.getBroadcastItem(i).onStateChanged(state) }
        callbacks.finishBroadcast()
    }

    private fun pushDataChanged() {
        val n = callbacks.beginBroadcast()
        for (i in 0 until n) runCatching { callbacks.getBroadcastItem(i).onDataChanged() }
        callbacks.finishBroadcast()
    }

    override fun onCreate() {
        super.onCreate()
        // In :capture, forward revision bumps to the main process so its WebView refreshes.
        // In phase 1 (main process) the shared revision flow already handles this; skip to
        // avoid a feedback loop.
        if (!isMainProcess) {
            application.ledger.scope.launch {
                application.ledger.revision.drop(1).collect { pushDataChanged() }
            }
        }
    }

    private val binder = object : ICaptureBridge.Stub() {
        override fun getState(): Int = CaptureBridgeOps.state()

        override fun getDiagnostics(): Bundle = CaptureBridgeOps.diagnostics(applicationContext)

        override fun cancelRecognition() = CaptureBridgeOps.cancelRecognition()
        override fun cancelAutomaticRecognition(packageName: String?) = CaptureBridgeOps.cancelAutomaticRecognition(packageName)
        override fun cancelChannel(channelKey: String?) = CaptureBridgeOps.cancelChannel(channelKey)
        override fun checkPaymentPages() = CaptureBridgeOps.checkPaymentPages()
        override fun revoke() = CaptureBridgeOps.revoke()
        override fun performGlobalAction(action: Int): Boolean = CaptureBridgeOps.performGlobalAction(action)
        override fun refreshHealth() = CaptureBridgeOps.refreshHealth()
        override fun stopSafely() = CaptureBridgeOps.stopSafely()

        override fun registerCallback(cb: ICaptureCallback?) {
            if (cb == null) return
            callbacks.register(cb)
            runCatching { cb.onStateChanged(CaptureBridgeOps.state()) }
        }
        override fun unregisterCallback(cb: ICaptureCallback?) { if (cb != null) callbacks.unregister(cb) }

        override fun installTestBackend(configJson: String?) {
            // Phase 3 wires the scripted backend. No-op here so the interface compiles end to end.
            if (!BuildConfig.DEBUG) return
        }
    }

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onDestroy() {
        callbacks.kill()
        super.onDestroy()
    }
}
