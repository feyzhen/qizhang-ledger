package net.ankio.ledger.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Shader
import android.os.Handler
import android.os.Looper
import android.widget.RemoteViews
import net.ankio.ledger.LedgerApp
import net.ankio.ledger.R
import net.ankio.ledger.core.Money
import net.ankio.ledger.data.LedgerReadView
import net.ankio.ledger.ui.MainActivity
import java.util.Calendar
import java.util.Locale
import java.util.concurrent.Executors

/** Home-screen widget styles, ordered as they appear in the picker. */
enum class WidgetSpec(
    val layout: Int,
    val previewWidthDp: Int,
    val previewHeightDp: Int,
) {
    SUMMARY(R.layout.widget_summary, 164, 164),
    STANDARD(R.layout.widget_standard, 340, 160),
    STRIP(R.layout.widget_strip, 340, 70),
    CHART(R.layout.widget_chart, 340, 160),
    CALENDAR(R.layout.widget_calendar, 340, 352),
    QUICK(R.layout.widget_quick, 164, 164),
}

/**
 * Theme palettes shared with the app:
 * white scheme = white card + Klein blue (#002FA7) accent; black scheme = dark surface + #6E93FF accent.
 * Income / expense keep the app's green / red semantics.
 */
class WidgetPalette(val dark: Boolean) {
    val bg: Int = if (dark) Color.rgb(23, 28, 37) else Color.WHITE
    val ink: Int = if (dark) Color.rgb(232, 235, 242) else Color.rgb(27, 28, 30)
    val muted: Int = if (dark) Color.rgb(152, 162, 181) else Color.rgb(138, 141, 147)
    val faint: Int = if (dark) Color.rgb(110, 120, 137) else Color.rgb(180, 183, 188)
    val line: Int = if (dark) Color.rgb(42, 48, 62) else Color.rgb(236, 238, 242)
    val accent: Int = if (dark) Color.rgb(110, 147, 255) else Color.rgb(0, 47, 167)
    val onAccent: Int = Color.WHITE
    val income: Int = if (dark) Color.rgb(103, 199, 160) else Color.rgb(46, 125, 91)
    val expense: Int = if (dark) Color.rgb(232, 120, 120) else Color.rgb(192, 85, 63)
}

data class WidgetData(
    val monthTitle: String,
    val income: Long,
    val expense: Long,
    val todayExpense: Long,
    val dailyExpense: LongArray,
    val dailyNet: LongArray,
    val daysInMonth: Int,
    val today: Int,
    /** Monday-based column (0..6) of the first day of the month. */
    val firstWeekday: Int,
) {
    val net: Long get() = income - expense
}

object WidgetFormat {
    /** Plain amount with two decimals, e.g. 6840.00 (no symbol). */
    fun plain(cents: Long): String = Money.format(kotlin.math.abs(cents))

    /** Signed amount with currency mark, e.g. ¥ 4186.00 / −¥ 52.50. */
    fun withSymbol(cents: Long): String = (if (cents < 0) "−" else "") + "¥ " + Money.format(kotlin.math.abs(cents))

    /** Tiny signed net amount for calendar cells; empty when there was no activity. */
    fun calendarAmount(cents: Long): String {
        if (cents == 0L) return ""
        val sign = if (cents < 0) "−" else "+"
        val abs = kotlin.math.abs(cents)
        if (abs >= 1_000_000L) return sign + String.format(Locale.US, "%.1f", abs / 1_000_000.0) + "万"
        return sign + Money.format(abs).removeSuffix(".00").trimEnd('0').trimEnd('.')
    }
}

/** Entry describing one provider variant (style + colour scheme). */
class WidgetEntry(val spec: WidgetSpec, val dark: Boolean, val provider: Class<out LedgerWidgetBase>)

object LedgerWidgets {
    private val catalog: List<WidgetEntry>
        get() = listOf(
            WidgetEntry(WidgetSpec.SUMMARY, false, SummaryWhiteWidget::class.java),
            WidgetEntry(WidgetSpec.SUMMARY, true, SummaryBlackWidget::class.java),
            WidgetEntry(WidgetSpec.STANDARD, false, StandardWhiteWidget::class.java),
            WidgetEntry(WidgetSpec.STANDARD, true, StandardBlackWidget::class.java),
            WidgetEntry(WidgetSpec.STRIP, false, StripWhiteWidget::class.java),
            WidgetEntry(WidgetSpec.STRIP, true, StripBlackWidget::class.java),
            WidgetEntry(WidgetSpec.CHART, false, ChartWhiteWidget::class.java),
            WidgetEntry(WidgetSpec.CHART, true, ChartBlackWidget::class.java),
            WidgetEntry(WidgetSpec.CALENDAR, false, CalendarWhiteWidget::class.java),
            WidgetEntry(WidgetSpec.CALENDAR, true, CalendarBlackWidget::class.java),
            WidgetEntry(WidgetSpec.QUICK, false, QuickWhiteWidget::class.java),
            WidgetEntry(WidgetSpec.QUICK, true, QuickBlackWidget::class.java),
        )

    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    @Volatile private var queued = false

    /** Coalesces bursts of ledger updates into one widget refresh shortly after changes settle. */
    fun requestRefresh(context: Context) {
        val appContext = context.applicationContext
        if (queued) return
        queued = true
        main.postDelayed({
            queued = false
            worker.execute { runCatching { refreshAll(appContext) } }
        }, 350)
    }

    fun loadData(context: Context): WidgetData {
        val now = Calendar.getInstance()
        val year = now.get(Calendar.YEAR)
        val monthIndex = now.get(Calendar.MONTH)
        val month = String.format(Locale.US, "%04d-%02d", year, monthIndex + 1)
        val daysInMonth = now.getActualMaximum(Calendar.DAY_OF_MONTH)
        val today = now.get(Calendar.DAY_OF_MONTH)
        val first = Calendar.getInstance().apply {
            set(year, monthIndex, 1, 12, 0, 0)
            set(Calendar.MILLISECOND, 0)
        }
        val firstWeekday = (first.get(Calendar.DAY_OF_WEEK) + 5) % 7
        val dailyIncome = LongArray(daysInMonth)
        val dailyExpense = LongArray(daysInMonth)
        val app = context.applicationContext as? LedgerApp
        if (app != null) {
            runCatching {
                val summary = LedgerReadView(app.store).summary(month, "")
                val days = summary.optJSONArray("days") ?: org.json.JSONArray()
                for (i in 0 until days.length()) {
                    val row = days.optJSONObject(i) ?: continue
                    val day = row.optInt("day")
                    if (day !in 1..daysInMonth) continue
                    val amount = row.optLong("amount")
                    if (row.optString("direction") == "INCOME") dailyIncome[day - 1] += amount else dailyExpense[day - 1] += amount
                }
            }
        }
        val income = dailyIncome.sum()
        val expense = dailyExpense.sum()
        val dailyNet = LongArray(daysInMonth) { dailyIncome[it] - dailyExpense[it] }
        return WidgetData(
            monthTitle = "${year}年${monthIndex + 1}月",
            income = income,
            expense = expense,
            todayExpense = dailyExpense[today - 1],
            dailyExpense = dailyExpense,
            dailyNet = dailyNet,
            daysInMonth = daysInMonth,
            today = today,
            firstWeekday = firstWeekday,
        )
    }

    fun update(context: Context, manager: AppWidgetManager, spec: WidgetSpec, dark: Boolean, ids: IntArray) {
        if (ids.isEmpty()) return
        val appContext = context.applicationContext
        val data = loadData(appContext)
        val views = buildViews(appContext, spec, dark, data)
        for (id in ids) manager.updateAppWidget(id, views)
    }

    fun refreshAll(context: Context) {
        val appContext = context.applicationContext
        val manager = AppWidgetManager.getInstance(appContext)
        val data = loadData(appContext)
        for (entry in catalog) {
            val ids = manager.getAppWidgetIds(ComponentName(appContext, entry.provider))
            if (ids.isEmpty()) continue
            val views = buildViews(appContext, entry.spec, entry.dark, data)
            for (id in ids) manager.updateAppWidget(id, views)
        }
    }

    fun openIntent(context: Context, page: String): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            action = MainActivity.OPEN_PAGE
            putExtra(MainActivity.EXTRA_PAGE, page)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        val code = when (page) {
            "ledger" -> 1; "stats" -> 2; "assets" -> 3; "settings" -> 4; "manual" -> 5; "search" -> 6; else -> 7
        }
        return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    fun buildViews(context: Context, spec: WidgetSpec, dark: Boolean, data: WidgetData): RemoteViews {
        val palette = WidgetPalette(dark)
        val views = RemoteViews(context.packageName, spec.layout)
        views.setInt(R.id.widget_root, "setBackgroundResource", if (dark) R.drawable.widget_bg_black else R.drawable.widget_bg_white)
        views.setOnClickPendingIntent(R.id.widget_root, openIntent(context, "ledger"))
        when (spec) {
            WidgetSpec.SUMMARY -> {
                bindChrome(views, context, palette, dark)
                views.setTextColor(R.id.summary_income_label, palette.muted)
                views.setTextColor(R.id.summary_expense_label, palette.muted)
                views.setTextViewText(R.id.summary_income, WidgetFormat.plain(data.income))
                views.setTextViewText(R.id.summary_expense, WidgetFormat.plain(data.expense))
                views.setTextColor(R.id.summary_income, palette.income)
                views.setTextColor(R.id.summary_expense, palette.expense)
            }

            WidgetSpec.STANDARD -> {
                bindChrome(views, context, palette, dark)
                views.setTextColor(R.id.standard_net_label, palette.muted)
                views.setTextColor(R.id.standard_income_label, palette.muted)
                views.setTextColor(R.id.standard_expense_label, palette.muted)
                views.setTextViewText(R.id.standard_net, WidgetFormat.withSymbol(data.net))
                views.setTextViewText(R.id.standard_income, WidgetFormat.plain(data.income))
                views.setTextViewText(R.id.standard_expense, WidgetFormat.plain(data.expense))
                views.setTextColor(R.id.standard_net, if (data.net < 0) palette.expense else palette.accent)
                views.setTextColor(R.id.standard_income, palette.income)
                views.setTextColor(R.id.standard_expense, palette.expense)
            }

            WidgetSpec.STRIP -> {
                bindChrome(views, context, palette, dark)
                views.setTextColor(R.id.strip_today_label, palette.muted)
                views.setTextColor(R.id.strip_income_label, palette.muted)
                views.setTextColor(R.id.strip_net_label, palette.muted)
                views.setTextViewText(R.id.strip_today, WidgetFormat.plain(data.todayExpense))
                views.setTextViewText(R.id.strip_income, WidgetFormat.plain(data.income))
                views.setTextViewText(R.id.strip_net, WidgetFormat.withSymbol(data.net))
                views.setTextColor(R.id.strip_today, palette.expense)
                views.setTextColor(R.id.strip_income, palette.income)
                views.setTextColor(R.id.strip_net, if (data.net < 0) palette.expense else palette.accent)
            }

            WidgetSpec.CHART -> {
                bindChrome(views, context, palette, dark)
                views.setTextColor(R.id.chart_label, palette.muted)
                views.setTextViewText(R.id.chart_total, "¥ " + WidgetFormat.plain(data.expense))
                views.setTextColor(R.id.chart_total, palette.ink)
                views.setImageViewBitmap(R.id.chart_image, chartBitmap(data, palette))
            }

            WidgetSpec.CALENDAR -> {
                bindChrome(views, context, palette, dark)
                views.setTextViewText(R.id.cal_month, data.monthTitle)
                views.setTextColor(R.id.cal_month, palette.ink)
                for (id in CalendarCellIds.WEEKDAYS) views.setTextColor(id, palette.muted)
                val offset = data.firstWeekday
                for (i in 0 until 42) {
                    val day = i - offset + 1
                    if (day !in 1..data.daysInMonth) continue
                    val dayView = CalendarCellIds.DAY[i]
                    val amountView = CalendarCellIds.AMOUNT[i]
                    val isToday = day == data.today
                    views.setTextViewText(dayView, day.toString())
                    views.setTextViewText(amountView, WidgetFormat.calendarAmount(data.dailyNet[day - 1]))
                    if (isToday) {
                        views.setInt(dayView, "setBackgroundResource", if (dark) R.drawable.widget_day_black else R.drawable.widget_day_white)
                        views.setTextColor(dayView, palette.onAccent)
                        views.setTextColor(amountView, palette.onAccent)
                    } else {
                        val net = data.dailyNet[day - 1]
                        views.setTextColor(dayView, palette.ink)
                        views.setTextColor(amountView, when {
                            net > 0 -> palette.income
                            net < 0 -> palette.expense
                            else -> palette.muted
                        })
                    }
                }
            }

            WidgetSpec.QUICK -> {
                val pages = arrayOf("manual", "stats", "search", "assets")
                val tiles = intArrayOf(R.id.quick_tile1, R.id.quick_tile2, R.id.quick_tile3, R.id.quick_tile4)
                val iconViews = intArrayOf(R.id.quick_icon1, R.id.quick_icon2, R.id.quick_icon3, R.id.quick_icon4)
                val labels = intArrayOf(R.id.quick_label1, R.id.quick_label2, R.id.quick_label3, R.id.quick_label4)
                val lightIcons = intArrayOf(
                    R.drawable.ic_widget_edit_light, R.drawable.ic_widget_stats_light,
                    R.drawable.ic_widget_search_light, R.drawable.ic_widget_wallet_light,
                )
                val darkIcons = intArrayOf(
                    R.drawable.ic_widget_edit_dark, R.drawable.ic_widget_stats_dark,
                    R.drawable.ic_widget_search_dark, R.drawable.ic_widget_wallet_dark,
                )
                val tileDrawable = if (dark) R.drawable.widget_tile_black else R.drawable.widget_tile_white
                for (i in 0 until 4) {
                    views.setInt(tiles[i], "setBackgroundResource", tileDrawable)
                    views.setImageViewResource(iconViews[i], if (dark) darkIcons[i] else lightIcons[i])
                    views.setTextColor(labels[i], palette.ink)
                    views.setOnClickPendingIntent(tiles[i], openIntent(context, pages[i]))
                }
            }
        }
        return views
    }

    private fun bindChrome(views: RemoteViews, context: Context, palette: WidgetPalette, dark: Boolean) {
        views.setTextColor(R.id.widget_brand_mark, palette.accent)
        views.setTextColor(R.id.widget_brand, palette.ink)
        views.setInt(R.id.widget_plus, "setBackgroundResource", if (dark) R.drawable.widget_plus_black else R.drawable.widget_plus_white)
        views.setTextColor(R.id.widget_plus, palette.onAccent)
        views.setOnClickPendingIntent(R.id.widget_plus, openIntent(context, "manual"))
    }

    /** Monochrome smooth line chart for this month's daily expenses. */
    private fun chartBitmap(data: WidgetData, palette: WidgetPalette): Bitmap {
        val width = 600
        val height = 140
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.RGB_565)
        val canvas = Canvas(bitmap)
        canvas.drawColor(palette.bg)
        val padLeft = 8f
        val padRight = 8f
        val padTop = 12f
        val padBottom = 12f
        val bottom = height - padBottom
        val baseline = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = palette.line
            strokeWidth = 2f
            style = Paint.Style.STROKE
            pathEffect = DashPathEffect(floatArrayOf(9f, 8f), 0f)
        }
        canvas.drawLine(padLeft, bottom, width - padRight, bottom, baseline)
        val values = data.dailyExpense
        val peak = values.maxOrNull() ?: 0L
        if (peak <= 0L || values.size < 2) {
            val quiet = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = palette.faint
                strokeWidth = 4f
                style = Paint.Style.STROKE
                strokeCap = Paint.Cap.ROUND
            }
            val mid = (padTop + bottom) / 2f
            canvas.drawLine(padLeft, mid, width - padRight, mid, quiet)
            return bitmap
        }
        val n = values.size
        val stepX = (width - padLeft - padRight) / (n - 1)
        val xs = FloatArray(n)
        val ys = FloatArray(n)
        for (i in 0 until n) {
            xs[i] = padLeft + i * stepX
            ys[i] = padTop + (1f - values[i].toFloat() / peak.toFloat()) * (bottom - padTop)
        }
        val line = Path()
        line.moveTo(xs[0], ys[0])
        for (i in 0 until n - 1) {
            val x0 = xs[maxOf(i - 1, 0)]
            val y0 = ys[maxOf(i - 1, 0)]
            val x1 = xs[i]
            val y1 = ys[i]
            val x2 = xs[i + 1]
            val y2 = ys[i + 1]
            val x3 = xs[minOf(i + 2, n - 1)]
            val y3 = ys[minOf(i + 2, n - 1)]
            val c1x = x1 + (x2 - x0) / 6f
            val c1y = (y1 + (y2 - y0) / 6f).coerceIn(padTop - 4f, bottom)
            val c2x = x2 - (x3 - x1) / 6f
            val c2y = (y2 - (y3 - y1) / 6f).coerceIn(padTop - 4f, bottom)
            line.cubicTo(c1x, c1y, c2x, c2y, x2, y2)
        }
        val fill = Path(line)
        fill.lineTo(xs[n - 1], bottom)
        fill.lineTo(xs[0], bottom)
        fill.close()
        val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            shader = LinearGradient(
                0f, padTop, 0f, bottom,
                Color.argb(if (palette.dark) 96 else 54, Color.red(palette.accent), Color.green(palette.accent), Color.blue(palette.accent)),
                Color.argb(0, Color.red(palette.accent), Color.green(palette.accent), Color.blue(palette.accent)),
                Shader.TileMode.CLAMP,
            )
        }
        canvas.drawPath(fill, fillPaint)
        val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = palette.accent
            strokeWidth = 5f
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        canvas.drawPath(line, stroke)
        val dotOuter = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL; color = palette.bg }
        val dotInner = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL; color = palette.accent }
        canvas.drawCircle(xs[n - 1], ys[n - 1], 10f, dotOuter)
        canvas.drawCircle(xs[n - 1], ys[n - 1], 6.5f, dotInner)
        return bitmap
    }
}
