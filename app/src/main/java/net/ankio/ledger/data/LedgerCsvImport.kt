package net.ankio.ledger.data

import net.ankio.ledger.core.*
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.UUID

/** Explicit, previewed financial import. CSV never grants capture permissions or loads image URLs. */
object LedgerCsvImport {
    const val MAX_BYTES = 8 * 1024 * 1024
    private const val MAX_ROWS = 50_000
    private val general = listOf("时间","分类","类型","金额","币种","商户","备注","账单UID","交易订单号","识别来源","来源应用","录入时间","时间来源","原付款金额","已退款金额","退款渠道","退款模式","退款单号","账单状态")
    private val qianji = listOf("时间","分类","二级分类","类型","金额","账户1","账户2","备注","账单标记","手续费","优惠券","标签","账单图片")

    /** Supported external export formats. Keys match LedgerCsvExport.Format and the bridge argument. */
    private val formatNames = mapOf(
        "general" to "柒账通用 CSV", "qianji" to "钱迹 V10 模板",
        "alipay" to "支付宝账单", "wechat" to "微信账单"
    )
    private val alipayHeaderNames = setOf("交易时间","交易分类","交易对方","商品说明","收/支","金额","收/付款方式","交易状态","交易订单号","商家订单号")
    private val wechatHeaderNames = setOf("交易时间","交易类型","交易对方","商品","收/支","金额(元)","支付方式","当前状态","交易单号","商户单号")

    data class RowError(val row:Int, val message:String)
    data class Document(val format:String, val records:List<LedgerRecord>, val errors:List<RowError>, val totalRows:Int)
    data class Preview(val format:String, val total:Int, val ready:Int, val duplicates:Int, val errors:List<RowError>, val samples:List<LedgerRecord>)
    data class Result(val imported:Int, val duplicates:Int, val invalid:Int)

    fun read(input:InputStream, expected:String=""):Document {
        val bytes=ByteArrayOutputStream()
        val buffer=ByteArray(8192)
        while(true) {
            val count=input.read(buffer)
            if(count<0)break
            require(bytes.size()+count<=MAX_BYTES) { "账单文件超过 8 MB，请分批导入" }
            bytes.write(buffer,0,count)
        }
        val raw=bytes.toByteArray()
        val rows=if(isZip(raw)) workbookRows(raw) else parse(decode(raw).removePrefix("\uFEFF"))
        require(rows.isNotEmpty()) { "账单文件没有表头" }
        val header=rows.first()
        val own=(header.size==general.size && header.toSet()==general.toSet()) ||
            (header.size==general.size+1 && header.toSet()==(general+"标签").toSet()) ||
            (header.size==general.size+2 && header.toSet()==(general+listOf("标签","需要报销")).toSet())
        val qi=header.size==qianji.size && header.toSet()==qianji.toSet()
        if(own || qi) {
            require(expected.isEmpty() || expected=="general" || expected=="qianji") { "所选格式与文件不符：识别为${if(own)"柒账通用 CSV" else "钱迹 V10 模板"}" }
            val records=mutableListOf<LedgerRecord>()
            val errors=mutableListOf<RowError>()
            val occurrences=mutableMapOf<String,Int>()
            for((index,row) in rows.drop(1).withIndex()) {
                try {
                    require(row.size==header.size) { "列数与表头不一致" }
                    val fields=header.zip(row).toMap()
                    // Only the two exact, known export schemas are decoded. Arbitrary CSV is never evaluated.
                    val normalized=fields.mapValues { (_,value) -> unescape(value) }
                    val record=if(own)generalRecord(normalized) else {
                        // The file may reorder columns; identity follows the known schema's order.
                        val signature=qianji.joinToString("") { key -> normalized.getValue(key).let { "${it.length}:$it" } }
                        val occurrence=occurrences.getOrDefault(signature,0)
                        occurrences[signature]=occurrence+1
                        qianjiRecord(normalized,UUID.nameUUIDFromBytes(("qianji-v10\u0000$signature\u0000$occurrence").toByteArray()).toString())
                    }
                    records.add(record)
                } catch(error:IllegalArgumentException) {
                    errors.add(RowError(index+2,error.message ?: "字段无效"))
                }
            }
            return Document(if(own)"柒账通用 CSV" else "钱迹 V10 模板",records,errors,rows.size-1)
        }
        val detected=detectExternal(rows) ?: throw IllegalArgumentException("无法识别账单格式：请选择柒账通用 CSV、钱迹 V10 模板，或支付宝/微信导出的账单 CSV / xlsx")
        val (key, headerIndex, headerRow)=detected
        require(expected.isEmpty() || expected==key) { "所选格式与文件不符：识别为${formatNames[key]}" }
        val records=mutableListOf<LedgerRecord>()
        val errors=mutableListOf<RowError>()
        val occurrences=mutableMapOf<String,Int>()
        val columns=headerRow.mapIndexedNotNull { index,name -> name.trim().takeIf { it.isNotEmpty() }?.let { it to index } }.toMap()
        fun indexOf(vararg names:String):Int=names.firstNotNullOfOrNull { columns[it] } ?: -1
        val timeIndex=indexOf("交易时间","交易日期","付款时间","创建时间")
        val amountIndex=indexOf(if(key=="wechat") "金额(元)" else "金额","交易金额","发生额")
        val directionIndex=indexOf("收/支","收/付")
        val merchantIndex=indexOf("交易对方","交易对手","商户名称","商户")
        val itemIndex=indexOf(if(key=="wechat") "商品" else "商品说明","商品名称","摘要")
        val statusIndex=indexOf(if(key=="wechat") "当前状态" else "交易状态")
        val categoryIndex=indexOf("交易分类")
        val txnIndex=indexOf(if(key=="wechat") "交易单号" else "交易订单号","交易号")
        val typeIndex=indexOf("交易类型")
        val noteIndex=indexOf("备注")
        // Footer summaries and dashed separator lines of official exports carry too few columns.
        val dataRows=rows.drop(headerIndex+1).map { line -> line.map(String::trim) }.filter { row ->
            row.any(String::isNotBlank) && row.size>=4 && !row[0].startsWith("---") && !row[0].startsWith("共") &&
                !(row.count { it.isNotEmpty() }<=1 && !row[0].contains("-"))
        }
        val totalRows=dataRows.size
        for((offset,rawRow) in dataRows.withIndex()) {
            val lineNumber=headerIndex+2+offset
            val row=rawRow
            try {
                require(row.any(String::isNotBlank)) { "空行" }
                fun cell(index:Int):String=if(index in row.indices) row[index] else ""
                val timeText=cell(timeIndex)
                val amountText=moneyText(cell(amountIndex))
                val directionText=cell(directionIndex)
                val status=cell(statusIndex)
                require(timeText.isNotEmpty()) { "缺少交易时间" }
                require(amountText.isNotEmpty()) { "缺少金额" }
                val direction=when(directionText) {
                    "支出" -> Direction.EXPENSE
                    "收入" -> Direction.INCOME
                    else -> throw IllegalArgumentException("不计收支或无法识别的收支方向，已跳过")
                }
                validateStatus(key,status)
                val amount=money(amountText)
                val at=date(excelDate(timeText))
                val merchant=cell(merchantIndex).ifBlank { "未命名商户" }.take(120)
                val item=cell(itemIndex).takeIf { it.isNotBlank() && it!="/" }.orEmpty()
                val rawCategory=if(categoryIndex>=0) cell(categoryIndex) else ""
                val rawType=if(typeIndex>=0) cell(typeIndex) else ""
                val category=categoryFor("$rawCategory $rawType $merchant $item",direction,key)
                val note=buildList {
                    if(item.isNotBlank())add(item)
                    val remark=cell(noteIndex)
                    if(remark.isNotBlank() && remark!="/" && remark!=item)add(remark)
                }.joinToString("；").take(500)
                val signature=rawRow.joinToString("\u0001")
                val occurrence=occurrences.getOrDefault(signature,0)
                occurrences[signature]=occurrence+1
                val uid=UUID.nameUUIDFromBytes(("$key-csv\u0000$signature\u0000$occurrence").toByteArray()).toString()
                val transactionId=cell(txnIndex).take(160).ifBlank { null }
                records.add(LedgerRecord(uid=uid,capture=Capture(Source.MANUAL,"csv:$key","",at),
                    bill=ParsedBill(amount,direction,merchant,category,at,transactionId,true,"",true),
                    state=RecordState.POSTED,note=note))
            } catch(error:IllegalArgumentException) {
                errors.add(RowError(lineNumber,error.message ?: "字段无效"))
            }
        }
        return Document(formatNames.getValue(key),records,errors,totalRows)
    }

    private fun isZip(bytes:ByteArray):Boolean = bytes.size>=4 && bytes[0]=='P'.code.toByte() && bytes[1]=='K'.code.toByte() &&
        bytes[2]==3.toByte() && bytes[3]==4.toByte()

    /** Official WeChat / Alipay bills are often exported as single-sheet xlsx workbooks. */
    private fun workbookRows(bytes:ByteArray):List<List<String>> {
        val entries=linkedMapOf<String,ByteArray>()
        try {
            java.util.zip.ZipInputStream(bytes.inputStream()).use { zip ->
                var total=0
                while(true) {
                    val entry=zip.nextEntry ?: break
                    val name=entry.name
                    if(entry.isDirectory || name!="xl/sharedStrings.xml" && !Regex("^xl/worksheets/sheet\\d+\\.xml$").matches(name))continue
                    val out=ByteArrayOutputStream();val buffer=ByteArray(8192)
                    while(true) {
                        val count=zip.read(buffer)
                        if(count<0)break
                        total+=count
                        require(total<=24*1024*1024) { "表格内容过大，请分批导入" }
                        out.write(buffer,0,count)
                    }
                    entries[name]=out.toByteArray()
                }
            }
        } catch(error:IllegalArgumentException) { throw error }
        catch(_:Exception) { throw IllegalArgumentException("Excel 表格解析失败，请从微信或支付宝重新导出账单") }
        val shared=entries["xl/sharedStrings.xml"]?.let(::sharedStrings).orEmpty()
        val sheetName=if(entries.containsKey("xl/worksheets/sheet1.xml")) "xl/worksheets/sheet1.xml" else
            entries.keys.filter { it.startsWith("xl/worksheets/sheet") }.minByOrNull { it.length }
            ?: throw IllegalArgumentException("Excel 表格中没有工作表")
        return sheetRows(entries.getValue(sheetName),shared)
    }

    private fun sharedStrings(xml:ByteArray):List<String> = try {
        val parser=android.util.Xml.newPullParser()
        parser.setInput(java.io.InputStreamReader(xml.inputStream(),Charsets.UTF_8))
        val list=mutableListOf<String>();val current=StringBuilder()
        var inside=false;var text=false
        var event=parser.eventType
        while(event!=org.xmlpull.v1.XmlPullParser.END_DOCUMENT) {
            when(event) {
                org.xmlpull.v1.XmlPullParser.START_TAG -> when(parser.name) {
                    "si" -> { inside=true;current.setLength(0) }
                    "t" -> if(inside)text=true
                }
                org.xmlpull.v1.XmlPullParser.TEXT -> if(text)current.append(parser.text)
                org.xmlpull.v1.XmlPullParser.END_TAG -> when(parser.name) {
                    "t" -> text=false
                    "si" -> { if(inside)list.add(current.toString());inside=false }
                }
            }
            event=parser.next()
        }
        list
    } catch(_:Exception) { throw IllegalArgumentException("Excel 表格解析失败，请从微信或支付宝重新导出账单") }

    private fun sheetRows(xml:ByteArray,shared:List<String>):List<List<String>> = try {
        val parser=android.util.Xml.newPullParser()
        parser.setInput(java.io.InputStreamReader(xml.inputStream(),Charsets.UTF_8))
        val rows=mutableListOf<List<String>>()
        var row:MutableList<String>?=null
        var cellType="";var cellColumn=-1;var value:StringBuilder?=null;var inValue=false
        var event=parser.eventType
        while(event!=org.xmlpull.v1.XmlPullParser.END_DOCUMENT) {
            when(event) {
                org.xmlpull.v1.XmlPullParser.START_TAG -> when(parser.name) {
                    "row" -> row=mutableListOf()
                    "c" -> {
                        cellType=parser.getAttributeValue(null,"t").orEmpty()
                        val reference=parser.getAttributeValue(null,"r")
                        cellColumn=if(reference!=null) columnIndex(reference) else (row?.size ?: 0)
                        value=StringBuilder();inValue=false
                    }
                    "v" -> if(value!=null)inValue=true
                    "t" -> if(value!=null && cellType=="inlineStr")inValue=true
                }
                org.xmlpull.v1.XmlPullParser.TEXT -> if(inValue && value!=null)value?.append(parser.text)
                org.xmlpull.v1.XmlPullParser.END_TAG -> when(parser.name) {
                    "v","t" -> inValue=false
                    "c" -> {
                        val target=row;val raw=value?.toString().orEmpty()
                        if(target!=null && cellColumn>=0) {
                            while(target.size<=cellColumn)target.add("")
                            target[cellColumn]=when(cellType) {
                                "s" -> raw.trim().toIntOrNull()?.let(shared::getOrNull).orEmpty()
                                "b" -> if(raw.trim()=="1")"TRUE" else "FALSE"
                                else -> raw
                            }
                        }
                        value=null;inValue=false;cellType=""
                    }
                    "row" -> { row?.let { if(it.any(String::isNotBlank))rows.add(it) };row=null }
                }
            }
            event=parser.next()
        }
        rows
    } catch(_:Exception) { throw IllegalArgumentException("Excel 表格解析失败，请从微信或支付宝重新导出账单") }

    private fun columnIndex(reference:String):Int {
        var index=0;var letters=0
        for(ch in reference) {
            val digit=when(ch) { in 'A'..'Z' -> ch-'A'+1; in 'a'..'z' -> ch-'a'+1; else -> 0 }
            if(digit==0)break
            index=index*26+digit;letters++
        }
        require(letters in 1..4) { "列名无效" }
        return index-1
    }

    /** Excel stores timestamps as days since 1899-12-30; WeChat xlsx exports use that serial form. */
    private val excelSerial=Regex("^\\d{5}(\\.\\d+)?$")
    private fun excelDate(value:String):String {
        val serial=value.trim().takeIf { excelSerial.matches(it) }?.toDoubleOrNull() ?: return value
        if(serial<20_000 || serial>80_000)return value
        val days=serial.toLong()
        val seconds=Math.round((serial-days)*86400.0)
        return java.time.LocalDate.of(1899,12,30).plusDays(days).atStartOfDay().plusSeconds(seconds)
            .format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss",Locale.ROOT))
    }

    private fun decode(bytes:ByteArray):String {
        try {
            return Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString()
        } catch(_:CharacterCodingException) { /* 支付宝导出通常是 GBK 编码 */ }
        return try {
            java.nio.charset.Charset.forName("GB18030").newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString()
        } catch(_:CharacterCodingException) { throw IllegalArgumentException("CSV 编码不受支持，请导出为 UTF-8 或 GBK") }
    }

    /** Finds the official Alipay / WeChat bill header inside the preamble-wrapped exports. */
    private fun detectExternal(rows:List<List<String>>):Triple<String,Int,List<String>>? {
        for((index,row) in rows.take(40).withIndex()) {
            val cells=row.map { it.trim() }
            val names=cells.filter { it.isNotEmpty() }.toSet()
            if("交易时间" !in names || "收/支" !in names)continue
            val hasAmount=names.any { it=="金额" || it=="金额(元)" || it=="交易金额" || it=="发生额" }
            if(!hasAmount)continue
            val alipay=names.any { it in alipayHeaderNames && it!="交易时间" } || "交易订单号" in names || "交易分类" in names
            val wechat=names.any { it in wechatHeaderNames && it!="交易时间" } || "当前状态" in names || "交易单号" in names
            if(alipay && !wechat)return Triple("alipay",index,cells)
            if(wechat && !alipay)return Triple("wechat",index,cells)
            if(alipay && wechat) {
                if("交易订单号" in names || "交易分类" in names || "商品说明" in names)return Triple("alipay",index,cells)
                return Triple("wechat",index,cells)
            }
        }
        return null
    }

    private fun validateStatus(key:String,status:String) {
        if(status.isEmpty())return
        // Reversed / closed / cancelled rows are never posted bills. Partial refunds keep their own
        // row in WeChat exports ("已退款¥x" plus a separate refund income row), so totals still match.
        val blocked=Regex("关闭|失败|撤销|取消|未支付|等待|处理中|全额退款|退款成功|已退回|已退还|已过期")
        if(blocked.containsMatchIn(status))throw IllegalArgumentException("交易状态为「$status」，已跳过")
        if(key=="alipay")require(status.contains("成功") || status.contains("完成")) { "交易状态为「$status」，已跳过" }
        if(key=="wechat")require(Regex("成功|已存入|已收钱|已到账|已收款|已退款|已收").containsMatchIn(status)) { "交易状态为「$status」，已跳过" }
    }

    private fun moneyText(value:String):String =
        value.replace("¥","").replace("￥","").replace(",","").replace(" ","").replace("\u00A0","").trim().removePrefix("+")

    /** Keywords follow the default category tree in category-tree.js so imports stay in the same buckets. */
    private val categoryRules=listOf(
        "餐饮" to listOf("餐饮","餐厅","饭店","美食","外卖","咖啡","奶茶","茶饮","烧烤","火锅","面包","蛋糕","小吃","零食","食堂","饮料","水果","烟酒","食品"),
        "交通" to listOf("交通","出行","打车","滴滴","地铁","公交","铁路","火车","机票","航空","加油","停车","高速","单车","骑行","电单车","网约车","出租车","充电桩"),
        "购物" to listOf("购物","淘宝","天猫","京东","拼多多","超市","商城","便利店","百货","数码","电器"),
        "娱乐" to listOf("娱乐","电影","游戏","steam","视频","音乐","会员","ktv","景点","门票","演出","休闲"),
        "医疗" to listOf("医疗","医院","药店","药房","药品","诊所","挂号","体检","牙科"),
        "教育" to listOf("教育","学费","培训","课程","书籍","书店","学院","学校","大学","校园","考试","文具","缴费平台"),
        "居住" to listOf("居住","住房","房租","物业","水电","燃气","电费","水费","家居","家装","维修"),
        "服饰" to listOf("服饰","服装","鞋帽","鞋服"),
        "日用" to listOf("日用","洗护","纸品","清洁","生活用品","生活服务","淋浴","饮水","美容","美发","理发"),
        "通讯" to listOf("通讯","话费","流量","宽带","通信","充值缴费"),
        "人情" to listOf("人情","红包","礼金","礼物","赞赏码")
    )
    private val alipayCategoryMap=mapOf(
        "餐饮美食" to "餐饮","交通出行" to "交通","日用百货" to "日用","服饰装扮" to "服饰","家居家装" to "居住",
        "教育培训" to "教育","文化休闲" to "娱乐","医疗健康" to "医疗","充值缴费" to "通讯","转账红包" to "人情",
        "数码电器" to "购物","美容美发" to "日用","生活服务" to "日用","投资理财" to "理财收益","商业服务" to "其他"
    )
    private val wechatTypeMap=mapOf(
        "微信红包" to "人情","微信红包（群红包）" to "人情","微信红包-退款" to "人情","赞赏码" to "人情"
    )

    private fun categoryFor(text:String,direction:Direction,key:String):String {
        if(direction==Direction.INCOME)return when {
            text.contains("退款") || text.contains("退货") -> "退款"
            text.contains("红包") || text.contains("礼金") || text.contains("礼物") -> "礼物"
            text.contains("利息") || text.contains("收益") || text.contains("基金") || text.contains("分红") -> "理财收益"
            text.contains("工资") || text.contains("薪资") -> "工资"
            text.contains("奖金") || text.contains("年终奖") || text.contains("绩效") || text.contains("提成") -> "奖金"
            text.contains("报销") -> "报销入账"
            text.contains("兼职") || text.contains("外快") -> "兼职外快"
            else -> "其他收入"
        }
        val lower=text.lowercase(Locale.ROOT)
        val hit=categoryRules.firstOrNull { (_,keys)->keys.any { lower.contains(it) } }
        if(hit!=null)return hit.first
        // Fall back to the provider's own category name when no keyword matched.
        return if(key=="alipay") alipayCategoryMap.entries.firstOrNull { text.contains(it.key) }?.value ?: "其他"
        else wechatTypeMap.entries.firstOrNull { text.contains(it.key) }?.value ?: "其他"
    }

    fun preview(store:LedgerStore,document:Document):Preview=synchronized(store) {
        val selected=select(store,document.records)
        Preview(document.format,document.totalRows,selected.size,document.records.size-selected.size,document.errors,selected.take(3))
    }

    /** Recheck under the store monitor: recognition may finish while the preview is open. */
    fun apply(store:LedgerStore,document:Document):Result=synchronized(store) {
        val db=store.writableDatabase
        db.beginTransaction()
        try {
            val selected=select(store,document.records)
            val count=store.merge(selected)
            db.setTransactionSuccessful()
            Result(count,document.records.size-count,document.errors.size)
        } finally { db.endTransaction() }
    }

    private fun select(store:LedgerStore,incoming:List<LedgerRecord>):List<LedgerRecord> {
        val existing=store.all()
        val uids=existing.mapTo(mutableSetOf()) { it.uid }
        fun identities(record:LedgerRecord)=record.identities+TransactionIdentities.from(record.capture,record.bill)
        val byIdentity=mutableMapOf<TransactionIdentity,MutableList<LedgerRecord>>()
        fun index(record:LedgerRecord) { identities(record).distinct().forEach { byIdentity.getOrPut(it) { mutableListOf() }.add(record) } }
        existing.forEach(::index)
        return incoming.filter { record ->
            val keys=identities(record)
            val duplicate=keys.flatMap { byIdentity[it].orEmpty() }.distinctBy { it.uid }.any { old ->
                val oldKeys=identities(old)
                keys.any { it in oldKeys } && old.bill.amountCents==record.bill.amountCents &&
                    old.bill.direction==record.bill.direction &&
                    keys.none { key -> oldKeys.any { it.scope==key.scope && it.value!=key.value } }
            }
            if(record.uid in uids || duplicate)false
            else { uids.add(record.uid);index(record);true }
        }
    }

    private fun generalRecord(f:Map<String,String>):LedgerRecord {
        fun field(key:String,max:Int=1024)=f.getValue(key).also { require(it.length<=max) { "$key 过长" } }
        require(field("币种").uppercase(Locale.ROOT) in setOf("CNY","RMB","人民币")) { "仅支持人民币" }
        require(field("账单状态")=="已入账") { "仅支持已入账账单" }
        val uid=field("账单UID",160).also {
            val canonical=runCatching { UUID.fromString(it).toString() }.getOrNull()
            require(canonical==it) { "账单 UID 须为规范 UUID" }
        }
        val direction=direction(field("类型"))
        val amount=money(field("金额"),true)
        val original=field("原付款金额")
        val refunded=field("已退款金额")
        val refund=if(original.isNotEmpty() || refunded.isNotEmpty()) {
            val originalCents=money(original)
            val refundedCents=money(refunded)
            val provider=field("退款渠道")
            val mode=field("退款模式")
            val refundId=field("退款单号",160).ifBlank { null }
            require(direction==Direction.EXPENSE && provider in setOf("wechat","alipay") &&
                mode in setOf("single","cumulative") && refundedCents<=originalCents &&
                amount==originalCents-refundedCents && (mode!="single" || refundId!=null)) { "退款净额或退款信息不一致" }
            RefundInfo(provider,originalCents,refundedCents,mode,refundId)
        } else null
        require(amount>0 || refund!=null) { "零金额账单缺少完整退款信息" }
        val source=when(field("识别来源")) {
            "屏幕识别" -> Source.OCR;"图片导入" -> Source.IMAGE;"短信识别" -> Source.SMS
            "通知识别" -> Source.NOTIFICATION;"手动记账" -> Source.MANUAL
            else -> throw IllegalArgumentException("识别来源不支持")
        }
        val explicit=field("时间来源").also { require(it in setOf("交易时间","识别时间")) { "时间来源无效" } }=="交易时间"
        val tags=f["标签"]?.let(BillTags::decode) ?: emptyList()
        val reimbursement=f["需要报销"]?.let { require(it in listOf("是","否")) { "需要报销须为是或否" };it=="是" }
            ?: (BillTags.LEGACY_REIMBURSEMENT in tags)
        return LedgerRecord(uid=uid,capture=Capture(source,field("来源应用"),"",date(field("录入时间"))),
            bill=ParsedBill(amount,direction,field("商户").ifBlank { "未命名商户" },field("分类").ifBlank { "其他" },
                date(field("时间")),field("交易订单号",160).ifBlank { null },true,"",explicit,refund),
            state=RecordState.POSTED,note=field("备注",500),tags=tags-BillTags.LEGACY_REIMBURSEMENT,requiresReimbursement=reimbursement)
    }

    private fun qianjiRecord(f:Map<String,String>,uid:String):LedgerRecord {
        require(f.values.all { it.length<=1024 }) { "字段过长" }
        val direction=direction(f.getValue("类型"))
        val amount=money(f.getValue("金额"))
        require(f.getValue("账单标记").isBlank()) {
            if(f.getValue("账单标记")=="不计收支")"暂不支持不计收支账单，请用通用 CSV 保留退款记录" else "账单标记不支持"
        }
        require(listOf("手续费","优惠券").all { key -> f.getValue(key).isBlank() || money(f.getValue(key),true)==0L }) { "含手续费或优惠券，请先整理为最终金额" }
        val rawNote=f.getValue("备注")
        val merchant=Regex("^商户：([^；]*)").find(rawNote)?.groupValues?.get(1).orEmpty().ifBlank { "导入账单" }
        val transaction=Regex("(?:^|；)交易订单号：([^；]+)").find(rawNote)?.groupValues?.get(1)
        val at=date(f.getValue("时间"))
        val category=listOf(f.getValue("分类"),f.getValue("二级分类")).filter { it.isNotBlank() }.joinToString("/").ifBlank { "其他" }
        val note=buildList {
            if(rawNote.isNotBlank())add(rawNote)
            if(f.getValue("标签").isNotBlank())add("标签：${f.getValue("标签")}")
        }.joinToString("；").also { require(it.length<=500) { "备注超过 500 字" } }
        return LedgerRecord(uid=uid,capture=Capture(Source.MANUAL,"csv:qianji","",at),
            bill=ParsedBill(amount,direction,merchant,category,at,transaction,true,"",true),state=RecordState.POSTED,note=note)
    }

    private fun direction(value:String)=when(value) {
        "支出" -> Direction.EXPENSE;"收入" -> Direction.INCOME
        else -> throw IllegalArgumentException("仅支持支出或收入，不支持转账")
    }
    private fun money(value:String,zero:Boolean=false):Long {
        require(value.matches(Regex("[0-9]+(?:\\.[0-9]{1,2})?"))) { "金额须为非负数字，最多两位小数" }
        val parts=value.split('.')
        val whole=parts[0].toLongOrNull() ?: throw IllegalArgumentException("金额过大")
        require(whole<=Money.MAX_CENTS/100) { "金额过大" }
        val cents=whole*100+(parts.getOrNull(1) ?: "").padEnd(2,'0').toLong()
        require(cents in (if(zero)0 else 1)..Money.MAX_CENTS) { "金额须大于零且在支持范围内" }
        return cents
    }
    private fun date(value:String):Long {
        for(pattern in listOf("yyyy-MM-dd HH:mm:ss","yyyy-MM-dd HH:mm")) {
            val format=SimpleDateFormat(pattern,Locale.ROOT).apply { isLenient=false }
            val position=ParsePosition(0)
            val parsed=format.parse(value,position)
            if(parsed!=null && position.index==value.length && format.format(parsed)==value && parsed.time in 1..4_102_444_800_000L)return parsed.time
        }
        throw IllegalArgumentException("时间格式须为 yyyy-MM-dd HH:mm[:ss]")
    }
    private fun unescape(value:String):String {
        if(!value.startsWith("'"))return value
        val rest=value.substring(1)
        return if(rest.startsWith("'") || rest.length>=15 && rest.all(Char::isDigit) || rest.trimStart().firstOrNull() in listOf('=','+','-','@') ||
            rest.startsWith('\t') || rest.startsWith('\r') || rest.startsWith('\n'))rest else value
    }

    private fun parse(text:String):List<List<String>> {
        val rows=mutableListOf<List<String>>()
        var row=mutableListOf<String>()
        val cell=StringBuilder()
        var quoted=false;var closed=false;var i=0
        fun addCell() { require(row.size<64) { "CSV 列数过多" };row.add(cell.toString());cell.setLength(0);closed=false }
        fun addRow() { addCell();if(row.any { it.isNotEmpty() })rows.add(row);row=mutableListOf();require(rows.size<=MAX_ROWS+1) { "最多导入 50000 笔，请分批导入" } }
        while(i<text.length) {
            val c=text[i++]
            if(quoted) {
                if(c=='"') { if(i<text.length && text[i]=='"') { cell.append('"');i++ } else { quoted=false;closed=true } }
                else cell.append(c)
            } else when(c) {
                '"' -> { require(cell.isEmpty() && !closed) { "CSV 引号格式错误" };quoted=true }
                ',' -> addCell()
                '\r' -> { require(i<text.length && text[i++]=='\n') { "CSV 换行格式错误" };addRow() }
                '\n' -> addRow()
                else -> { require(!closed && c!='\u0000') { "CSV 字段格式错误" };cell.append(c) }
            }
            require(cell.length<=32_768) { "CSV 单元格过长" }
        }
        require(!quoted) { "CSV 引号未闭合，文件可能不完整" }
        if(cell.isNotEmpty() || row.isNotEmpty() || closed)addRow()
        return rows
    }
}
