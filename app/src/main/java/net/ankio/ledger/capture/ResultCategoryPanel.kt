package net.ankio.ledger.capture

import android.content.Context
import android.graphics.Typeface
import android.text.TextUtils
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import net.ankio.ledger.R
import net.ankio.ledger.ui.MintScrollFrame
import org.json.JSONObject

/** Two-level category choices expand inline in the successful result's one window. */
internal class ResultCategoryPanel(private val context:Context) {
    private var root:View?=null
    private var menu:View?=null
    private var onClose:(()->Unit)?=null
    private var box:LinearLayout?=null
    private var direction="EXPENSE"
    private var activeMain=""
    private var activeSub=""
    private var choose:((String)->String?)?=null
    private var onDirection:((String)->String?)?=null
    val showing get()=menu!=null
    fun contains(view:View)=root===view

    fun show(bar:LinearLayout,direction:String,current:String,choose:(String)->String?,closed:()->Unit,onDirection:((String)->String?)?=null):Boolean {
        close(false)
        val colors=ResultColors(context)
        val target=bar.findViewWithTag<LinearLayout>("category-menu-host")?:return false
        val list=ResultCategoryCatalog.list(context,direction)
        if(list.isEmpty())return false
        this.direction=direction;this.choose=choose;this.onDirection=onDirection
        val parsed=split(current)
        this.activeMain=if(list.any {it.name==parsed.first})parsed.first else list.first().name
        val selected=list.firstOrNull {it.name==activeMain}
        this.activeSub=if(parsed.first==activeMain && selected?.subs?.contains(parsed.second)==true)parsed.second else ""
        if(android.animation.ValueAnimator.areAnimatorsEnabled())(bar.parent as? android.view.ViewGroup)?.let {
            android.transition.TransitionManager.beginDelayedTransition(it,android.transition.AutoTransition().apply {duration=200})
        }
        val content=LinearLayout(context).apply {
            orientation=LinearLayout.VERTICAL
            background=colors.background(colors.surface,18)
            setPadding(colors.dp(4),colors.dp(4),colors.dp(4),colors.dp(6))
        }
        val scroll=MintScrollFrame(context).apply {viewport.addView(content);tag="category-menu-scroll"}
        box=content
        rebuild()
        val measuredWidth=(bar.width-bar.paddingLeft-bar.paddingRight).coerceAtLeast(colors.dp(200))
        content.measure(View.MeasureSpec.makeMeasureSpec(measuredWidth,View.MeasureSpec.EXACTLY),View.MeasureSpec.makeMeasureSpec(0,View.MeasureSpec.UNSPECIFIED))
        val maxHeight=(context.resources.displayMetrics.heightPixels-colors.dp(320)).coerceAtLeast(colors.dp(120)).coerceAtMost(colors.dp(292))
        target.removeAllViews()
        target.addView(scroll,LinearLayout.LayoutParams(-1,content.measuredHeight.coerceAtMost(maxHeight)))
        root=bar;menu=scroll;onClose=closed
        return true
    }

    fun close(notify:Boolean=true) {
        val callback=onClose;onClose=null
        if(notify && android.animation.ValueAnimator.areAnimatorsEnabled())(root?.parent as? android.view.ViewGroup)?.let {
            android.transition.TransitionManager.beginDelayedTransition(it,android.transition.AutoTransition().apply {duration=200})
        }
        menu?.let {(it.parent as? android.view.ViewGroup)?.removeView(it)}
        menu=null;root=null;box=null;choose=null;onDirection=null
        if(notify)callback?.invoke()
    }

    private fun split(value:String):Pair<String,String> {
        val text=value.trim()
        val match=Regex("^(.*?)\\s*[/／]\\s*(.+)$").find(text)
        return if(match!=null)match.groupValues[1].trim() to match.groupValues[2].trim() else text to ""
    }

    private fun report(message:String) {
        val error=(root as? LinearLayout)?.findViewWithTag<View>("result-error") as? TextView ?: return
        error.text=message;error.visibility=View.VISIBLE
    }

    private fun rebuild() {
        val content=box?:return
        val colors=ResultColors(context)
        val list=ResultCategoryCatalog.list(context,direction)
        val active=list.firstOrNull {it.name==activeMain}?:list.first()
        activeMain=active.name
        content.removeAllViews()
        var index=0
        while(index<list.size) {
            val chunk=list.subList(index,minOf(index+5,list.size))
            val row=LinearLayout(context).apply {orientation=LinearLayout.HORIZONTAL;layoutParams=LinearLayout.LayoutParams(-1,-2)}
            for(item in chunk) {
                val cell=categoryCell(colors,item) {
                    if(item.name==activeMain && activeSub.isEmpty()) { close();return@categoryCell }
                    val previousMain=activeMain;val previousSub=activeSub
                    activeMain=item.name;activeSub=""
                    val problem=choose?.invoke(item.name)
                    if(problem!=null) { activeMain=previousMain;activeSub=previousSub;report(problem);return@categoryCell }
                    if(item.subs.isEmpty()) close() else rebuild()
                }
                row.addView(cell)
            }
            repeat(5-chunk.size) { row.addView(View(context),LinearLayout.LayoutParams(0,1,1f)) }
            content.addView(row)
            if(chunk.any {it.name==activeMain} && active.subs.isNotEmpty()) {
                content.addView(subPanel(colors,active) { sub ->
                    val value="${active.name} / $sub"
                    val problem=choose?.invoke(value)
                    if(problem!=null)report(problem) else {activeSub=sub;close()}
                })
            }
            index+=5
        }
    }

    /** Main categories mirror the in-app manual entry: circular Font Awesome glyph + short label. */
    private fun categoryCell(colors:ResultColors,item:ResultCategoryCatalog.Entry,onClick:()->Unit):LinearLayout {
        val on=item.name==activeMain
        val cell=LinearLayout(context).apply {
            orientation=LinearLayout.VERTICAL;gravity=Gravity.CENTER
            minimumHeight=colors.dp(60)
            setPadding(0,colors.dp(3),0,colors.dp(3))
            isClickable=true;isFocusable=true
            contentDescription=item.name+(if(on)"，已选中" else "")
            foreground=colors.ripple()
            setOnClickListener { view -> view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);onClick() }
            layoutParams=LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1f)
        }
        val glyph=ResultCategoryGlyphs.glyph(context,item.icon)
        val icon=TextView(context).apply {
            if(glyph!=null) { text=glyph;textSize=17f;setTypeface(ResultCategoryGlyphs.typeface(context),Typeface.NORMAL) }
            else { text=item.name.take(1);textSize=14f;setTypeface(typeface,Typeface.BOLD) }
            gravity=Gravity.CENTER;includeFontPadding=false
            setTextColor(if(on)android.graphics.Color.WHITE else if(colors.dark)0xffAEB9D6.toInt() else 0xff5A5F69.toInt())
            background=colors.circle(if(on)colors.primary else colors.well)
            if(on)elevation=colors.dp(3).toFloat()
            layoutParams=LinearLayout.LayoutParams(colors.dp(40),colors.dp(40))
        }
        cell.addView(icon)
        val label=TextView(context).apply {
            text=item.name;textSize=11f;gravity=Gravity.CENTER;includeFontPadding=false;setSingleLine();ellipsize=TextUtils.TruncateAt.END
            setTextColor(if(on)colors.ink else colors.secondary)
            if(on)setTypeface(typeface,Typeface.BOLD)
            layoutParams=LinearLayout.LayoutParams(-1,LinearLayout.LayoutParams.WRAP_CONTENT).apply {topMargin=colors.dp(4);leftMargin=colors.dp(2);rightMargin=colors.dp(2)}
        }
        cell.addView(label)
        return cell
    }

    /** Subcategories live in a rounded well strip under the active main-category row. */
    private fun subPanel(colors:ResultColors,entry:ResultCategoryCatalog.Entry,onPick:(String)->Unit):LinearLayout {
        val panel=LinearLayout(context).apply {
            orientation=LinearLayout.VERTICAL
            background=colors.background(colors.well,14)
            setPadding(colors.dp(4),colors.dp(6),colors.dp(4),colors.dp(5))
            layoutParams=LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                leftMargin=colors.dp(4);rightMargin=colors.dp(4);bottomMargin=colors.dp(2)
            }
        }
        panel.addView(TextView(context).apply {
            text="${entry.name} · 子分类";textSize=11.5f;setTextColor(colors.secondary);includeFontPadding=false
            setPadding(colors.dp(4),0,colors.dp(4),colors.dp(1))
        })
        var index=0
        while(index<entry.subs.size) {
            val chunk=entry.subs.subList(index,minOf(index+5,entry.subs.size))
            val row=LinearLayout(context).apply {orientation=LinearLayout.HORIZONTAL;layoutParams=LinearLayout.LayoutParams(-1,-2)}
            for(sub in chunk) {
                val on=sub==activeSub
                val cell=LinearLayout(context).apply {
                    orientation=LinearLayout.VERTICAL;gravity=Gravity.CENTER
                    setPadding(0,colors.dp(3),0,colors.dp(3))
                    isClickable=true;isFocusable=true
                    contentDescription="子分类 $sub"+(if(on)"，已选中" else "")
                    foreground=colors.ripple()
                    setOnClickListener { view -> view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);onPick(sub) }
                    layoutParams=LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1f)
                }
                cell.addView(TextView(context).apply {
                    text=sub.take(1);textSize=12f;gravity=Gravity.CENTER;includeFontPadding=false;setTypeface(typeface,Typeface.BOLD)
                    setTextColor(if(on)android.graphics.Color.WHITE else colors.secondary)
                    background=colors.circle(if(on)colors.primary else (if(colors.dark)0xff2B3446.toInt() else android.graphics.Color.WHITE))
                    if(on)elevation=colors.dp(2).toFloat()
                    layoutParams=LinearLayout.LayoutParams(colors.dp(30),colors.dp(30))
                })
                cell.addView(TextView(context).apply {
                    text=sub;textSize=10.5f;gravity=Gravity.CENTER;includeFontPadding=false;setSingleLine();ellipsize=TextUtils.TruncateAt.END
                    setTextColor(if(on)colors.primary else colors.secondary)
                    if(on)setTypeface(typeface,Typeface.BOLD)
                    layoutParams=LinearLayout.LayoutParams(-1,LinearLayout.LayoutParams.WRAP_CONTENT).apply {topMargin=colors.dp(3);leftMargin=colors.dp(2);rightMargin=colors.dp(2)}
                })
                row.addView(cell)
            }
            repeat(5-chunk.size) { row.addView(View(context),LinearLayout.LayoutParams(0,1,1f)) }
            panel.addView(row)
            index+=5
        }
        return panel
    }
}

/** Font Awesome solid glyphs shared with the web manual-entry category grid. */
internal object ResultCategoryGlyphs {
    private var loaded=false
    private var typeface:Typeface?=null
    private var glyphs:Map<String,String>?=null
    private val RULE=Regex("""((?:\.fa-[a-z0-9-]+:before,)*\.fa-[a-z0-9-]+:before)\{content:"\\([0-9a-fA-F]+)"\}""")

    fun typeface(context:Context):Typeface? {
        if(!loaded) { loaded=true;typeface=runCatching { context.applicationContext.resources.getFont(R.font.fa_solid) }.getOrNull() }
        return typeface
    }

    fun glyph(context:Context,icon:String):String? {
        val name=icon.trim();if(name.isEmpty())return null
        val map=glyphs?:run {
            val result=HashMap<String,String>()
            runCatching {
                context.applicationContext.assets.open("web/vendor/css/all.min.css").bufferedReader().use { reader ->
                    val text=reader.readText()
                    RULE.findAll(text).forEach { match ->
                        val code=match.groupValues[2].toIntOrNull(16) ?: return@forEach
                        val char=runCatching { String(Character.toChars(code)) }.getOrNull() ?: return@forEach
                        match.groupValues[1].split(',').forEach { selector ->
                            val key=selector.removePrefix(".fa-").removeSuffix(":before")
                            result.putIfAbsent(key,char)
                        }
                    }
                }
            }
            glyphs=result;result
        }
        return map[name]
    }
}

/** Category tree synced from the web page (qizhang.categoryTree.v2) with built-in defaults as fallback. */
internal object ResultCategoryCatalog {
    data class Entry(val name:String,val icon:String,val subs:List<String>)
    private const val PREFS="category_tree"
    private const val KEY="tree"

    fun save(context:Context,json:String) {
        context.applicationContext.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit().putString(KEY,json).apply()
    }

    fun list(context:Context,direction:String):List<Entry> {
        val type=if(direction=="INCOME")"income" else "expense"
        val raw=context.applicationContext.getSharedPreferences(PREFS,Context.MODE_PRIVATE).getString(KEY,null)
        val array=raw?.let {runCatching {JSONObject(it).optJSONArray(type)}.getOrNull()}
        val out=ArrayList<Entry>()
        if(array!=null)for(i in 0 until array.length()) {
            val item=array.optJSONObject(i)?:continue
            val name=item.optString("name").trim().takeIf {it.isNotEmpty()}?:continue
            if(out.any {it.name==name})continue
            val subs=ArrayList<String>()
            item.optJSONArray("subs")?.let {subsArray ->
                for(j in 0 until subsArray.length()) {
                    val sub=subsArray.optString(j).trim()
                    if(sub.isNotEmpty() && !subs.contains(sub) && subs.size<40)subs.add(sub)
                }
            }
            val icon=item.optString("icon").trim().ifBlank { defaultIcon(type,name) }
            out.add(Entry(name,icon,subs))
        }
        return if(out.isEmpty())defaults(type) else out
    }

    private fun defaultIcon(type:String,name:String):String=defaults(type).firstOrNull {it.name==name}?.icon ?: "tag"

    private fun defaults(type:String):List<Entry> = if(type=="income")listOf(
        Entry("工资","briefcase",listOf("月薪","加班费","补贴")),
        Entry("奖金","trophy",listOf("年终奖","绩效","提成")),
        Entry("礼物","gift",listOf("红包","礼金")),
        Entry("退款","rotate-left",listOf("消费退款","退货")),
        Entry("理财收益","chart-line",listOf("利息","基金","股票","分红")),
        Entry("报销入账","file-invoice",listOf("差旅","办公","医疗")),
        Entry("兼职外快","laptop",listOf("家教","实习","接单")),
        Entry("其他收入","ellipsis",emptyList())
    ) else listOf(
        Entry("餐饮","utensils",listOf("三餐","外卖","零食","饮料","夜宵")),
        Entry("交通","bus",listOf("公交地铁","打车","加油","停车","火车")),
        Entry("购物","bag-shopping",listOf("百货","服饰","数码","美妆","母婴")),
        Entry("娱乐","gamepad",listOf("电影","游戏","聚会","会员","演出")),
        Entry("居住","house",listOf("房租房贷","水电燃气","物业","家居","维修")),
        Entry("医疗","plus",listOf("门诊","药品","体检","牙科","保健")),
        Entry("教育","graduation-cap",listOf("书籍","课程","培训","考试","文具")),
        Entry("服饰","shirt",listOf("上衣","鞋帽","配饰","箱包")),
        Entry("日用","basket-shopping",listOf("纸品","洗护","清洁","收纳","厨房")),
        Entry("通讯","phone",listOf("话费","流量","宽带","快递")),
        Entry("人情","gift",listOf("红包礼金","礼物","请客","孝敬")),
        Entry("其他","ellipsis",emptyList())
    )
}
