package net.ankio.ledger.widget

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** In-app preview of every widget style/colour; also used by verification tooling. */
class WidgetPreviewActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val density = resources.displayMetrics.density
        fun dp(value: Int) = (value * density).toInt()
        val scroll = ScrollView(this)
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(24), dp(18), dp(32))
            setBackgroundColor(Color.rgb(15, 17, 21))
        }
        scroll.addView(column)
        val data = LedgerWidgets.loadData(this)
        for (dark in booleanArrayOf(false, true)) {
            column.addView(TextView(this).apply {
                text = if (dark) "黑色系列" else "白色系列"
                setTextColor(Color.rgb(245, 245, 247))
                textSize = 17f
                setPadding(dp(2), dp(14), 0, dp(2))
            })
            for (spec in WidgetSpec.entries) {
                column.addView(TextView(this).apply {
                    text = spec.title() + if (dark) " · 黑" else " · 白"
                    setTextColor(Color.rgb(156, 160, 172))
                    textSize = 12f
                    setPadding(dp(2), dp(10), 0, dp(5))
                })
                val host = FrameLayout(this)
                column.addView(host)
                val views = LedgerWidgets.buildViews(this, spec, dark, data)
                val inflated = views.apply(this, host)
                host.addView(inflated, FrameLayout.LayoutParams(dp(spec.previewWidthDp), dp(spec.previewHeightDp)))
            }
        }
        setContentView(scroll)
    }

    private fun WidgetSpec.title() = when (this) {
        WidgetSpec.SUMMARY -> "记账小结"
        WidgetSpec.STANDARD -> "标准结余"
        WidgetSpec.STRIP -> "今日概览"
        WidgetSpec.CHART -> "月度图表"
        WidgetSpec.CALENDAR -> "月历"
        WidgetSpec.QUICK -> "快捷记账"
    }
}
