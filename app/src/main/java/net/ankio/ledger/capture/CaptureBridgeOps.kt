package net.ankio.ledger.capture

import android.content.Context
import android.os.Bundle
import net.ankio.ledger.ledger

/**
 * The command/state implementation shared by the AIDL stub and the in-process fallback.
 * All access is to the static fields of whichever process hosts the accessibility service.
 */
internal object CaptureBridgeOps {
    fun state(): Int {
        var state = 0
        if (ScreenCaptureService.current != null) state = state or BridgeState.CONNECTED
        if (CaptureRuntime.running) state = state or BridgeState.RUNNING
        return state
    }

    fun diagnostics(context: Context): Bundle = Bundle().apply {
        val app = context.applicationContext.ledger
        putString("captureHealth", app.captureHealth.snapshot().toString())
        putString("shake", app.shakeRuntime.snapshot().toString())
        putString("shakeMessage", app.shakeRuntime.statusMessage())
        putString("payment", ScreenCaptureService.current?.paymentDiagnostics()?.toString().orEmpty())
        putString("sensor", CaptureRuntime.sensorStatus())
        putInt("state", state())
    }

    fun cancelRecognition() { ScreenCaptureService.current?.cancelRecognition() }
    fun cancelAutomaticRecognition(packageName: String?) { ScreenCaptureService.current?.cancelAutomaticRecognition(packageName) }
    fun cancelChannel(channelKey: String?) {
        val channel = ChannelSettings.Channel.entries.firstOrNull { it.key == channelKey } ?: return
        ScreenCaptureService.current?.cancelChannel(channel)
    }
    fun checkPaymentPages() { ScreenCaptureService.current?.checkPaymentPages() }
    fun revoke() { ScreenCaptureService.current?.revoke() }
    fun performGlobalAction(action: Int): Boolean = ScreenCaptureService.current?.performGlobalAction(action) == true
    fun refreshHealth() { CaptureRuntime.refreshHealth() }
    fun stopSafely() { CaptureRuntime.stopSafely() }
}
