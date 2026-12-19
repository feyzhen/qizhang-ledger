package net.ankio.ledger.capture

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.text.TextUtils
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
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
        this.activeMain=if(list.any {it.first==parsed.first})parsed.first else list.first().first
        this.activeSub=if(parsed.first==activeMain)parsed.second else ""
        if(android.animation.ValueAnimator.areAnimatorsEnabled())(bar.parent as? android.view.ViewGroup)?.let {
            android.transition.TransitionManager.beginDelayedTransition(it,android.transition.AutoTransition().apply {duration=200})
        }
        val content=LinearLayout(context).apply {
            orientation=LinearLayout.VERTICAL
            background=colors.background(colors.surface,18)
            setPadding(colors.dp(6),colors.dp(2),colors.dp(6),colors.dp(6))
        }
        val scroll=MintScrollFrame(context).apply {viewport.addView(content);tag="category-menu-scroll"}
        box=content
        rebuild()
        val measuredWidth=(bar.width-bar.paddingLeft-bar.paddingRight).coerceAtLeast(colors.dp(200))
        content.measure(View.MeasureSpec.makeMeasureSpec(measuredWidth,View.MeasureSpec.EXACTLY),View.MeasureSpec.makeMeasureSpec(0,View.MeasureSpec.UNSPECIFIED))
        val maxHeight=(context.resources.displayMetrics.heightPixels-colors.dp(320)).coerceAtLeast(colors.dp(120)).coerceAtMost(colors.dp(268))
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
        val active=list.firstOrNull {it.first==activeMain}?:list.first()
        activeMain=active.first
        content.removeAllViews()
        addGrid(content,colors,list.map {it.first},columns=5,selected={it==activeMain}) {name ->
            if(name==activeMain && activeSub.isEmpty()) {close();return@addGrid}
            val previousMain=activeMain
            activeMain=name;activeSub=""
            val problem=choose?.invoke(name)
            if(problem!=null) {activeMain=previousMain;report(problem);return@addGrid}
            val subs=list.firstOrNull {it.first==name}?.second.orEmpty()
            if(subs.isEmpty())close() else rebuild()
        }
        if(active.second.isEmpty())return
        val label=TextView(context).apply {
            text="${active.first} · 子分类";textSize=11.5f;setTextColor(colors.secondary)
            setPadding(colors.dp(4),colors.dp(8),colors.dp(4),colors.dp(1))
        }
        content.addView(label)
        addGrid(content,colors,active.second,columns=4,selected={it==activeSub}) {sub ->
            val value="${active.first} / $sub"
            val problem=choose?.invoke(value)
            if(problem!=null)report(problem) else {activeSub=sub;close()}
        }
    }

    private fun addGrid(box:LinearLayout,colors:ResultColors,items:List<String>,columns:Int,selected:(String)->Boolean,onPick:(String)->Unit) {
        var row:LinearLayout?=null
        items.forEachIndexed {index,name ->
            if(index%columns==0) {
                row=LinearLayout(context).apply {
                    orientation=LinearLayout.HORIZONTAL
                    layoutParams=LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,LinearLayout.LayoutParams.WRAP_CONTENT).apply {topMargin=if(index==0)colors.dp(2) else colors.dp(6)}
                    box.addView(this)
                }
            }
            val on=selected(name)
            val card=LinearLayout(context).apply {
                orientation=LinearLayout.VERTICAL
                gravity=Gravity.CENTER
                minimumHeight=colors.dp(66)
                background=colors.background(if(on)colors.primary else (if(colors.dark)0xff2c3632.toInt() else 0xfff2f6f7.toInt()),14)
                isClickable=true;isFocusable=true
                contentDescription=name+(if(on)"，已选中" else "")
                setOnClickListener {view -> view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);onPick(name)}
                layoutParams=LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1f).apply {
                    if(index%columns!=columns-1)rightMargin=colors.dp(6)
                }
                val glyph=TextView(context).apply {
                    text=name.take(1)
                    textSize=13f;gravity=Gravity.CENTER;includeFontPadding=false
                    setTextColor(if(on)Color.WHITE else colors.ink)
                    setTypeface(typeface,Typeface.BOLD)
                    background=colors.background(if(on)Color.WHITE else (if(colors.dark)0xff3b4550.toInt() else 0xffe2e8f2.toInt()),11)
                    if(on)setTextColor(if(colors.dark)0xff10233f.toInt() else colors.primary)
                    layoutParams=LinearLayout.LayoutParams(colors.dp(28),colors.dp(28)).apply {topMargin=colors.dp(7)}
                }
                addView(glyph)
                val label=TextView(context).apply {
                    text=name;textSize=10.5f;gravity=Gravity.CENTER;includeFontPadding=false;setSingleLine();ellipsize=TextUtils.TruncateAt.END
                    setTextColor(if(on)Color.WHITE else colors.ink)
                    layoutParams=LinearLayout.LayoutParams(-1,LinearLayout.LayoutParams.WRAP_CONTENT).apply {topMargin=colors.dp(5);bottomMargin=colors.dp(6);leftMargin=colors.dp(2);rightMargin=colors.dp(2)}
                }
                addView(label)
            }
            row!!.addView(card)
        }
        val remainder=items.size%columns
        if(remainder!=0 && row!=null)repeat(columns-remainder) {
            row!!.addView(View(context),LinearLayout.LayoutParams(0,1,1f).apply {rightMargin=colors.dp(6)})
        }
    }
}

/** Category tree synced from the web page (qizhang.categoryTree.v2) with built-in defaults as fallback. */
internal object ResultCategoryCatalog {
    private const val PREFS="category_tree"
    private const val KEY="tree"

    fun save(context:Context,json:String) {
        context.applicationContext.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit().putString(KEY,json).apply()
    }

    fun list(context:Context,direction:String):List<Pair<String,List<String>>> {
        val type=if(direction=="INCOME")"income" else "expense"
        val raw=context.applicationContext.getSharedPreferences(PREFS,Context.MODE_PRIVATE).getString(KEY,null)
        val array=raw?.let {runCatching {JSONObject(it).optJSONArray(type)}.getOrNull()}
        val out=ArrayList<Pair<String,List<String>>>()
        if(array!=null)for(i in 0 until array.length()) {
            val item=array.optJSONObject(i)?:continue
            val name=item.optString("name").trim().takeIf {it.isNotEmpty()}?:continue
            if(out.any {it.first==name})continue
            val subs=ArrayList<String>()
            item.optJSONArray("subs")?.let {subsArray ->
                for(j in 0 until subsArray.length()) {
                    val sub=subsArray.optString(j).trim()
                    if(sub.isNotEmpty() && !subs.contains(sub) && subs.size<40)subs.add(sub)
                }
            }
            out.add(name to subs)
        }
        return if(out.isEmpty())defaults(type) else out
    }

    private fun defaults(type:String):List<Pair<String,List<String>>> = if(type=="income")listOf(
        "工资" to listOf("月薪","加班费","补贴"),
        "奖金" to listOf("年终奖","绩效","提成"),
        "礼物" to listOf("红包","礼金"),
        "退款" to listOf("消费退款","退货"),
        "理财收益" to listOf("利息","基金","股票","分红"),
        "报销入账" to listOf("差旅","办公","医疗"),
        "兼职外快" to listOf("家教","实习","接单"),
        "其他收入" to emptyList()
    ) else listOf(
        "餐饮" to listOf("三餐","外卖","零食","饮料","夜宵"),
        "交通" to listOf("公交地铁","打车","加油","停车","火车"),
        "购物" to listOf("百货","服饰","数码","美妆","母婴"),
        "娱乐" to listOf("电影","游戏","聚会","会员","演出"),
        "居住" to listOf("房租房贷","水电燃气","物业","家居","维修"),
        "医疗" to listOf("门诊","药品","体检","牙科","保健"),
        "教育" to listOf("书籍","课程","培训","考试","文具"),
        "服饰" to listOf("上衣","鞋帽","配饰","箱包"),
        "日用" to listOf("纸品","洗护","清洁","收纳","厨房"),
        "通讯" to listOf("话费","流量","宽带","快递"),
        "人情" to listOf("红包礼金","礼物","请客","孝敬"),
        "其他" to emptyList()
    )
}
