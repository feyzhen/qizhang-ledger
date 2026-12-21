package net.ankio.ledger.capture

/** Flags returned by ICaptureBridge.getState and pushed via ICaptureCallback.onStateChanged. */
object BridgeState {
    const val CONNECTED = 1
    const val RUNNING = 2
}
