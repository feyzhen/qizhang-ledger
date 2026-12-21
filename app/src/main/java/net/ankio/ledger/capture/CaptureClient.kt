package net.ankio.ledger.capture

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Bundle
import android.os.IBinder
import android.os.RemoteException
import android.util.Log

/**
 * Main-process facade over [ICaptureBridge].
 *
 * Phase 1: the bridge and the service run in this process, so before the asynchronous bind
 * completes we execute commands directly against the same static fields (`CaptureBridgeOps`),
 * preserving the exact behaviour of the old `ScreenCaptureService.current?.xxx` calls.
 * Phase 2: the bridge moves to :capture; the local statics are null in the UI process, so
 * commands queue until the remote bind completes.
 */
class CaptureClient(private val context: Context) {
    companion object { private const val TAG = "CaptureClient" }

    @Volatile private var bridge: ICaptureBridge? = null
    private val pending = java.util.Collections.synchronizedList(mutableListOf<(ICaptureBridge) -> Unit>())
    @Volatile private var bound = false

    /** Local binder used in phase 1 before the in-process bind completes. */
    private val localBridge = object : ICaptureBridge.Stub() {
        override fun getState(): Int = CaptureBridgeOps.state()
        override fun getDiagnostics(): Bundle = CaptureBridgeOps.diagnostics(context)
        override fun cancelRecognition() = CaptureBridgeOps.cancelRecognition()
        override fun cancelAutomaticRecognition(p: String?) = CaptureBridgeOps.cancelAutomaticRecognition(p)
        override fun cancelChannel(k: String?) = CaptureBridgeOps.cancelChannel(k)
        override fun checkPaymentPages() = CaptureBridgeOps.checkPaymentPages()
        override fun revoke() = CaptureBridgeOps.revoke()
        override fun performGlobalAction(a: Int): Boolean = CaptureBridgeOps.performGlobalAction(a)
        override fun refreshHealth() = CaptureBridgeOps.refreshHealth()
        override fun stopSafely() = CaptureBridgeOps.stopSafely()
        override fun registerCallback(cb: ICaptureCallback?) = Unit
        override fun unregisterCallback(cb: ICaptureCallback?) = Unit
        override fun installTestBackend(c: String?) = Unit
    }

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            val remote = ICaptureBridge.Stub.asInterface(service)
            bridge = remote
            val toFlush: List<(ICaptureBridge) -> Unit>
            synchronized(pending) { toFlush = pending.toList(); pending.clear() }
            toFlush.forEach { runCatching { it(remote) } }
        }
        override fun onServiceDisconnected(name: ComponentName?) { bridge = null; bound = false }
        override fun onBindingDied(name: ComponentName?) { bridge = null; bound = false }
    }

    fun connect() {
        if (bound) return
        val intent = Intent(context, CaptureBridgeService::class.java)
        runCatching {
            bound = context.bindService(intent, connection, Context.BIND_AUTO_CREATE)
            if (!bound) Log.w(TAG, "bindService returned false")
        }.onFailure { Log.w(TAG, "bindService failed", it) }
    }

    fun disconnect() {
        if (!bound) return
        runCatching { context.unbindService(connection) }
        bound = false
        bridge = null
    }

    /**
     * Execute against the remote bridge if connected; otherwise use the local binder when the
     * service is hosted in this very process (phase 1), else queue until the bind completes.
     */
    private fun command(block: (ICaptureBridge) -> Unit) {
        val current = bridge ?: localBridge.takeIf { CaptureBridgeOps.state() and BridgeState.CONNECTED != 0 }
        if (current != null) {
            runCatching { block(current) }.onFailure { if (it is RemoteException) bridge = null }
        } else {
            synchronized(pending) { pending.add(block) }
            connect()
        }
    }

    fun cancelRecognition() = command { it.cancelRecognition() }
    fun cancelAutomaticRecognition(packageName: String?) = command { it.cancelAutomaticRecognition(packageName) }
    fun cancelChannel(channel: ChannelSettings.Channel) = command { it.cancelChannel(channel.key) }
    fun checkPaymentPages() = command { it.checkPaymentPages() }
    fun revoke() = command { it.revoke() }
    fun refreshHealth() = command { it.refreshHealth() }
    fun stopSafely() = command { it.stopSafely() }

    fun registerCallback(cb: ICaptureCallback) = command { it.registerCallback(cb) }
    fun unregisterCallback(cb: ICaptureCallback) = command { it.unregisterCallback(cb) }

    fun state(): Int = bridge?.let { runCatching { it.getState() }.getOrDefault(0) }
        ?: CaptureBridgeOps.state()

    fun diagnostics(): Bundle = bridge?.let { runCatching { it.getDiagnostics() }.getOrNull() }
        ?: CaptureBridgeOps.diagnostics(context)

    private fun bundleJson(key: String): org.json.JSONObject {
        val raw = runCatching { diagnostics().getString(key) }.getOrNull()
        return if (raw.isNullOrBlank()) org.json.JSONObject()
        else runCatching { org.json.JSONObject(raw) }.getOrDefault(org.json.JSONObject())
    }

    /** Diagnostics gathered inside :capture, so static-field reads are always authoritative. */
    fun captureHealthJson(): org.json.JSONObject = bundleJson("captureHealth")
    fun shakeJson(): org.json.JSONObject = bundleJson("shake")
    fun paymentJson(): org.json.JSONObject = bundleJson("payment")

    fun shakeMessage(): String = runCatching { diagnostics().getString("shakeMessage") }
        .getOrNull()?.takeIf { it.isNotBlank() } ?: "摇动监听不可用，请使用截图导入"

    /** Synchronous because callers branch on the result. Falls back to local statics in phase 1. */
    fun performGlobalAction(action: Int): Boolean {
        val current = bridge ?: localBridge.takeIf { CaptureBridgeOps.state() and BridgeState.CONNECTED != 0 }
        return current?.let { runCatching { it.performGlobalAction(action) }.getOrDefault(false) } ?: false
    }

    /** Debug-only: install a scripted recognition backend in the capture process. */
    fun installTestBackend(configJson: String) = command { it.installTestBackend(configJson) }
}
