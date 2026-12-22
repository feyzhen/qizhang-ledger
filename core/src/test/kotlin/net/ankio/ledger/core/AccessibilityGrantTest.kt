package net.ankio.ledger.core

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AccessibilityGrantTest {
    private val pkg = "com.qizhang.ledger"
    private val cls = "com.google.android.accessibility.selecttospeak.SelectToSpeakService"

    @Test fun matchesLongAndShortForms() {
        assertTrue(AccessibilityGrant.contains("$pkg/$cls", pkg, cls))
        assertTrue(AccessibilityGrant.contains("other.app/.Service:$pkg/$cls:li.songe.gkd/.Service", pkg, cls))
        assertTrue(AccessibilityGrant.contains("$pkg/.Service", pkg, "$pkg.Service"))
        assertTrue(AccessibilityGrant.contains("$pkg/Service", pkg, "$pkg.Service"))
    }

    @Test fun rejectsMissingOtherPackageOrBlankSettings() {
        assertFalse(AccessibilityGrant.contains(null, pkg, cls))
        assertFalse(AccessibilityGrant.contains("", pkg, cls))
        assertFalse(AccessibilityGrant.contains("null", pkg, cls))
        assertFalse(AccessibilityGrant.contains("li.songe.gkd/.Service", pkg, cls))
        assertFalse(AccessibilityGrant.contains("$pkg/.OtherService", pkg, cls))
        assertFalse(AccessibilityGrant.contains("$pkg", pkg, cls))
        assertFalse(AccessibilityGrant.contains("$pkg/", pkg, cls))
    }
}
