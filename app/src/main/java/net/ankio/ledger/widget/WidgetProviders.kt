package net.ankio.ledger.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Bundle

/** Shared AppWidgetProvider implementation; each subclass only fixes style + colour scheme. */
abstract class LedgerWidgetBase : AppWidgetProvider() {
    abstract val spec: WidgetSpec
    abstract val dark: Boolean

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        LedgerWidgets.update(context, appWidgetManager, spec, dark, appWidgetIds)
    }

    override fun onAppWidgetOptionsChanged(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int, newOptions: Bundle?) {
        LedgerWidgets.update(context, appWidgetManager, spec, dark, intArrayOf(appWidgetId))
    }
}

class SummaryWhiteWidget : LedgerWidgetBase() { override val spec = WidgetSpec.SUMMARY; override val dark = false }
class SummaryBlackWidget : LedgerWidgetBase() { override val spec = WidgetSpec.SUMMARY; override val dark = true }
class StandardWhiteWidget : LedgerWidgetBase() { override val spec = WidgetSpec.STANDARD; override val dark = false }
class StandardBlackWidget : LedgerWidgetBase() { override val spec = WidgetSpec.STANDARD; override val dark = true }
class StripWhiteWidget : LedgerWidgetBase() { override val spec = WidgetSpec.STRIP; override val dark = false }
class StripBlackWidget : LedgerWidgetBase() { override val spec = WidgetSpec.STRIP; override val dark = true }
class ChartWhiteWidget : LedgerWidgetBase() { override val spec = WidgetSpec.CHART; override val dark = false }
class ChartBlackWidget : LedgerWidgetBase() { override val spec = WidgetSpec.CHART; override val dark = true }
class CalendarWhiteWidget : LedgerWidgetBase() { override val spec = WidgetSpec.CALENDAR; override val dark = false }
class CalendarBlackWidget : LedgerWidgetBase() { override val spec = WidgetSpec.CALENDAR; override val dark = true }
class QuickWhiteWidget : LedgerWidgetBase() { override val spec = WidgetSpec.QUICK; override val dark = false }
class QuickBlackWidget : LedgerWidgetBase() { override val spec = WidgetSpec.QUICK; override val dark = true }
