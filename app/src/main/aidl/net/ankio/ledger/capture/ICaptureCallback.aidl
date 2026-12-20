package net.ankio.ledger.capture;

/** Main-process callbacks pushed from the capture process. */
interface ICaptureCallback {
    /** A bill was written by the capture process; the main process must refresh its UI. */
    void onDataChanged();
    /** Connectivity/runtime state changed. state is a bitmask of BridgeState flags. */
    void onStateChanged(int state);
    /** A short status message originated in the capture process. */
    void onFeedback(String message, String channelKey);
}
