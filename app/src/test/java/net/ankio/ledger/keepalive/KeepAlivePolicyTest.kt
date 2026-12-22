package net.ankio.ledger.keepalive

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KeepAlivePolicyTest {
    @Test fun grantedButDisconnectedKeepsNotificationCarrierRunning() {
        assertTrue(keepAliveAllowed(canNotify = true, captureEnabled = true, systemGranted = true, specialUseAllowed = true))
    }

    @Test fun revokedOrDisabledOrBlockedStopsCarrier() {
        assertFalse(keepAliveAllowed(canNotify = true, captureEnabled = true, systemGranted = false, specialUseAllowed = true))
        assertFalse(keepAliveAllowed(canNotify = true, captureEnabled = false, systemGranted = true, specialUseAllowed = true))
        assertFalse(keepAliveAllowed(canNotify = false, captureEnabled = true, systemGranted = true, specialUseAllowed = true))
        assertFalse(keepAliveAllowed(canNotify = true, captureEnabled = true, systemGranted = true, specialUseAllowed = false))
    }
}
