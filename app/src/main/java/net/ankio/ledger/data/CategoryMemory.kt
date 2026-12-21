package net.ankio.ledger.data

import android.content.Context
import net.ankio.ledger.core.Direction
import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import java.util.Locale

/**
 * Tiny on-device merchant -> category memory (at most 120 entries, stored in SharedPreferences).
 * Used by the successful-result card to preselect the last category when a new bill is very
 * similar to an earlier one. Falls back to recent ledger history; never leaves the device.
 */
object CategoryMemory {
    private const val PREFS="category_memory"
    private const val KEY="entries"
    private const val MAX_ENTRIES=120

    private data class Entry(val merchantKey:String,val direction:String,val amountCents:Long,val category:String,val at:Long)

    fun normalize(name:String):String=Normalizer.normalize(name,Normalizer.Form.NFKC).lowercase(Locale.ROOT)
        .replace(Regex("[（(][^）)]*[）)]"),"")
        .replace(Regex("[\\s\\p{Punct}，。、；：·“”‘’（）【】《》]"),"")
        .replace(Regex("(有限责任公司|股份有限公司|有限公司|公司)$"),"")
        .trim()

    private fun load(context:Context):MutableList<Entry> {
        val list=mutableListOf<Entry>()
        runCatching {
            val raw=context.applicationContext.getSharedPreferences(PREFS,Context.MODE_PRIVATE).getString(KEY,null) ?: return list
            val array=JSONArray(raw)
            for(i in 0 until array.length()) {
                val o=array.optJSONObject(i) ?: continue
                val m=o.optString("m");val d=o.optString("d");val c=o.optString("c")
                if(m.isBlank() || c.isBlank() || d.isBlank())continue
                list.add(Entry(m,d,o.optLong("a"),c,o.optLong("t")))
            }
        }
        return list
    }

    private fun save(context:Context,list:List<Entry>) {
        runCatching {
            val array=JSONArray()
            list.take(MAX_ENTRIES).forEach { e ->
                array.put(JSONObject().put("m",e.merchantKey).put("d",e.direction).put("a",e.amountCents).put("c",e.category).put("t",e.at))
            }
            context.applicationContext.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit().putString(KEY,array.toString()).apply()
        }
    }

    /** Remembers the latest category chosen for this merchant + direction (amount only refines matching). */
    @Synchronized fun remember(context:Context,direction:Direction,merchant:String,amountCents:Long,category:String) {
        val key=normalize(merchant);val clean=category.trim().take(64)
        if(key.isEmpty() || clean.isEmpty())return
        val entries=load(context)
        entries.removeAll {it.merchantKey==key && it.direction==direction.name}
        entries.add(0,Entry(key,direction.name,amountCents,clean,System.currentTimeMillis()))
        save(context,entries)
    }

    private fun score(query:String,qAmount:Long,key:String,amount:Long):Int=when {
        key.isEmpty() -> 0
        key==query -> if(amount==qAmount) 5 else 3
        query.length>=2 && key.length>=2 && (key.contains(query) || query.contains(key)) -> if(amount==qAmount) 4 else 2
        else -> 0
    }

    /** 转账/收款类商户不套用历史分类，避免催收话术被误记为餐饮等消费分类。 */
    private fun isTransferMerchant(name:String):Boolean {
        val compact=name.filterNot(Char::isWhitespace)
        return compact.contains("转账") || compact.contains("确认收款") || compact.contains("汇入汇款") ||
            compact.contains("他人转入") || compact.contains("转给他人") || compact.contains("收款人")
    }

    /** Returns the most likely previous category, or null when no similar bill is known. */
    @Synchronized fun recall(context:Context,store:LedgerStore,direction:Direction,merchant:String,amountCents:Long):String? {
        val query=normalize(merchant);if(query.isEmpty())return null
        if(isTransferMerchant(query))return null
        var bestScore=0;var bestAt=Long.MIN_VALUE;var bestCategory:String?=null
        for(e in load(context)) {
            if(e.direction!=direction.name)continue
            val sc=score(query,amountCents,e.merchantKey,e.amountCents)
            if(sc>bestScore || (sc==bestScore && sc>0 && e.at>bestAt)) { bestScore=sc;bestAt=e.at;bestCategory=e.category }
        }
        if(bestCategory!=null)return bestCategory
        for(record in store.all()) {
            if(record.bill.direction!=direction)continue
            val category=record.bill.category.trim().takeIf { it.isNotEmpty() && it!="其他" && it!="其他收入" } ?: continue
            val sc=score(query,amountCents,normalize(record.bill.merchant),record.bill.amountCents?:0L)
            if(sc>bestScore || (sc==bestScore && sc>0 && record.bill.occurredAt>bestAt)) { bestScore=sc;bestAt=record.bill.occurredAt;bestCategory=category }
        }
        return bestCategory
    }
}
