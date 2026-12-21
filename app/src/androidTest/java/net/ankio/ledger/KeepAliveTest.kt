package net.ankio.ledger

import android.app.Notification
import android.app.UiAutomation
import android.os.SystemClock
import android.provider.Settings
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import net.ankio.ledger.capture.CaptureRuntime
import net.ankio.ledger.capture.ChannelSettings
import net.ankio.ledger.capture.ScreenCaptureService
import net.ankio.ledger.capture.captureServiceComponent
import net.ankio.ledger.keepalive.KeepAliveController
import net.ankio.ledger.keepalive.KeepAliveNotification
import net.ankio.ledger.keepalive.KeepAliveService
import net.ankio.ledger.ui.MainActivity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class KeepAliveTest {
    private val app get() = ApplicationProvider.getApplicationContext<LedgerApp>()

    private fun waitFor(check: () -> Boolean) {
        val until = SystemClock.elapsedRealtime() + 8000
        while (!check() && SystemClock.elapsedRealtime() < until) SystemClock.sleep(80)
        assertTrue(check())
    }

    @Test
    fun foregroundNotificationAndAccessibilityOverlayFollowSettings() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val automation = instrumentation.getUiAutomation(UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES)
        val resolver = app.contentResolver
        val services = Settings.Secure.getString(resolver, "enabled_accessibility_services")
        val enabled = Settings.Secure.getInt(resolver, "accessibility_enabled", 0)
        val shake = app.channels.enabled(ChannelSettings.Channel.OCR)
        val automatic = app.channels.automaticEnabled()
        val packages = app.channels.selectedAutoPackages()
        val keepAlive = app.getSharedPreferences("keep_alive", 0)
        val keepAliveBefore = keepAlive.all
        val feedback = app.getSharedPreferences("notification_feedback", 0)
        val feedbackBefore = feedback.all
        feedback.edit().putBoolean("requested", true).commit()
        automation.adoptShellPermissionIdentity("android.permission.WRITE_SECURE_SETTINGS")
        try {
            Settings.Secure.putString(resolver, "enabled_accessibility_services", captureServiceComponent(app).flattenToString())
            Settings.Secure.putInt(resolver, "accessibility_enabled", 1)
            waitFor { ScreenCaptureService.current != null && app.channels.permitted(ChannelSettings.Channel.OCR) }
            keepAlive.edit().clear().commit()
            app.channels.set(ChannelSettings.Channel.OCR, true)
            CaptureRuntime.refreshHealth()
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                val web = WebUiProbe(scenario)
                web.ready()
                val notification = KeepAliveNotification.build(app)
                assertEquals("keep_alive", notification.channelId)
                assertEquals("柒账 · 后台保活", notification.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
                assertTrue(notification.flags and Notification.FLAG_ONGOING_EVENT != 0)
                waitFor {
                    CaptureRuntime.running &&
                        KeepAliveService.isRunning.value &&
                        ScreenCaptureService.current?.keepAliveOverlayAttached() == true
                }
                assertTrue(app.keepAliveSettings.enabled)
                // Turning the notification off stops the foreground service but keeps the overlay.
                app.keepAliveSettings.notificationEnabled = false
                KeepAliveController.refresh(app)
                waitFor { !KeepAliveService.isRunning.value }
                waitFor { ScreenCaptureService.current?.keepAliveOverlayAttached() == true }
                // Turn the notification back on; both carriers run again.
                app.keepAliveSettings.notificationEnabled = true
                KeepAliveController.refresh(app)
                waitFor { KeepAliveService.isRunning.value }
                // Overlay switch detaches/re-attaches only the transparent accessibility window.
                app.keepAliveSettings.overlayEnabled = false
                KeepAliveController.refresh(app)
                waitFor { ScreenCaptureService.current?.keepAliveOverlayAttached() == false }
                app.keepAliveSettings.overlayEnabled = true
                KeepAliveController.refresh(app)
                waitFor { ScreenCaptureService.current?.keepAliveOverlayAttached() == true }
                // Master switch stops both; re-enabling starts both again.
                app.keepAliveSettings.enabled = false
                KeepAliveController.refresh(app)
                waitFor {
                    !KeepAliveService.isRunning.value &&
                        ScreenCaptureService.current?.keepAliveOverlayAttached() == false
                }
                app.keepAliveSettings.enabled = true
                KeepAliveController.refresh(app)
                waitFor {
                    KeepAliveService.isRunning.value &&
                        ScreenCaptureService.current?.keepAliveOverlayAttached() == true
                }
                // Settings entry opens the native keep-alive sheet through the WebView bridge.
                web.run("go('settings')")
                web.await("Boolean(document.querySelector('#keep-alive-entry'))")
                web.run("document.querySelector('#keep-alive-entry').click()")
                val dialogDeadline = SystemClock.elapsedRealtime() + 6000
                var dialogFound = false
                while (!dialogFound && SystemClock.elapsedRealtime() < dialogDeadline) {
                    instrumentation.waitForIdleSync()
                    SystemClock.sleep(200)
                    val nodes = automation.rootInActiveWindow?.findAccessibilityNodeInfosByText("后台保活")
                    dialogFound = !nodes.isNullOrEmpty()
                }
                assertTrue("Keep-alive settings sheet must open from the settings entry", dialogFound)
            }
        } finally {
            app.channels.set(ChannelSettings.Channel.OCR, shake)
            net.ankio.ledger.core.PaymentApps.entries.forEach {
                app.channels.setAutoPackage(it.packageName, it.packageName in packages)
            }
            app.channels.setAutomaticEnabled(automatic)
            keepAlive.edit().clear().commit()
            val edit = keepAlive.edit()
            keepAliveBefore.forEach { (key, value) -> if (value is Boolean) edit.putBoolean(key, value) }
            edit.commit()
            feedback.edit().clear().commit()
            val feedbackEdit = feedback.edit()
            feedbackBefore.forEach { (key, value) -> if (value is Boolean) feedbackEdit.putBoolean(key, value) }
            feedbackEdit.commit()
            KeepAliveController.refresh(app)
            Settings.Secure.putString(resolver, "enabled_accessibility_services", services)
            Settings.Secure.putInt(resolver, "accessibility_enabled", enabled)
            automation.dropShellPermissionIdentity()
            app.changed()
        }
    }
}
