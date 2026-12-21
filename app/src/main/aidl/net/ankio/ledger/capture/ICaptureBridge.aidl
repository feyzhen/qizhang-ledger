package net.ankio.ledger.capture;

import android.os.Bundle;
import net.ankio.ledger.capture.ICaptureCallback;

/**
 * Command/state bridge between the main process and the accessibility service process.
 * All methods are safe to call before the service is connected: they degrade to no-ops.
 */
interface ICaptureBridge {
    /** Bitmask of BridgeState flags describing connectivity and runtime. */
    int getState();
    /** Aggregated diagnostics previously read from in-process static fields. */
    Bundle getDiagnostics();

    void cancelRecognition();
    void cancelAutomaticRecognition(String packageName);
    void cancelChannel(String channelKey);
    void checkPaymentPages();
    void revoke();
    boolean performGlobalAction(int action);
    void refreshHealth();
    void stopSafely();

    void registerCallback(ICaptureCallback cb);
    void unregisterCallback(ICaptureCallback cb);

    /** Debug builds only: install a scripted recognition backend for instrumentation tests. */
    void installTestBackend(String configJson);
}
