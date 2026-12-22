package net.ankio.ledger.keepalive

/**
 * Pure decision for keep-alive carriers. Authorization (system switch) is independent of
 * whether the accessibility service is currently bound, so a dropped binding must not
 * stop the foreground notification that is meant to keep the process alive.
 */
internal fun keepAliveAllowed(
    canNotify: Boolean,
    captureEnabled: Boolean,
    systemGranted: Boolean,
    specialUseAllowed: Boolean,
): Boolean = canNotify && captureEnabled && systemGranted && specialUseAllowed
