package net.ankio.ledger.keepalive

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Restores keep-alive after boot or app update only when the user already enabled recognition. */
class KeepAliveBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED ->
                KeepAliveController.onBoot(context)
        }
    }
}
