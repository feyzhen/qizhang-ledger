package net.ankio.ledger.data

import net.ankio.ledger.core.Direction
import net.ankio.ledger.core.Money
import java.util.UUID

enum class AccountType { ASSET, LIABILITY }

/** Current balance, adjusted transactionally by linked bills and explicit balance corrections. */
data class LedgerAccount(
    val id: Long = 0,
    val uid: String = UUID.randomUUID().toString(),
    val name: String,
    val description: String = "",
    val amountCents: Long,
    val kind: String = "custom",
    val type: AccountType = AccountType.ASSET,
    val includedInAssets: Boolean = true,
    val icon: String = "",
) {
    fun validate() {
        require(id >= 0) { "账户编号无效" }
        require(UUID.fromString(uid).toString() == uid) { "账户标识无效" }
        require(name.isNotBlank() && name.length <= 40 && name == name.trim()) { "账户名称需为 1 至 40 个字符" }
        require(description.length <= 80) { "账户说明最多 80 个字符" }
        require(amountCents in -Money.MAX_CENTS..Money.MAX_CENTS) { "账户余额无效" }
        require(kind in KINDS) { "账户类型无效" }
        require(icon.isEmpty() || icon.length<=120 && Regex("^/account-icon/[a-f0-9]{32}\\.(png|jpg|webp)$").matches(icon)) { "账户图标无效" }
    }

    companion object {
        const val MAX_EDITABLE_NAME_LENGTH = 20
        val EXTRA_KINDS = setOf("unionpay","jdpay","meituan","douyin","applepay","googlepay","paypal","visa","mastercard","mealcard","transit","stored","card","creditcard","huabei","baitiao","cash2")
        val KINDS = setOf("bank", "alipay", "wechat", "cash", "custom") + EXTRA_KINDS + AccountBanks.entries.map { it.kind }
        fun nameKey(name:String):String = java.text.Normalizer.normalize(name,java.text.Normalizer.Form.NFKC)
            // SQLite's UTF-16 binding consumes a leading BOM; compare the visible stored identity.
            .trim { it.isWhitespace() || it=='\uFEFF' }.lowercase(java.util.Locale.ROOT)
    }
}

/** Stable kind values reuse the existing account/backup schema, including legacy generic cards. */
object AccountBanks {
    data class Bank(val kind: String, val label: String, val icon: String)
    val entries = listOf(
        Bank("bank_icbc", "工商银行", "banks/icbc.png"),
        Bank("bank_ccb", "建设银行", "banks/ccb.png"),
        Bank("bank_abc", "农业银行", "banks/abc.png"),
        Bank("bank_boc", "中国银行", "banks/boc.png"),
        Bank("bank_bocom", "交通银行", "banks/bocom.png"),
        Bank("bank_psbc", "邮储银行", "brands/psbc.svg"),
        Bank("bank_cmb", "招商银行", "brands/cmb.svg"),
        Bank("bank_spdb", "浦发银行", "brands/spdb.svg"),
        Bank("bank_citic", "中信银行", "brands/citic.svg"),
        Bank("bank_ceb", "光大银行", "brands/ceb.svg"),
        Bank("bank_hxb", "华夏银行", "brands/hxb.svg"),
        Bank("bank_cmbc", "民生银行", "brands/cmbc.svg"),
        Bank("bank_cib", "兴业银行", "brands/cib.svg"),
        Bank("bank_cgb", "广发银行", "brands/cgb.svg"),
        Bank("bank_pab", "平安银行", "brands/pab.svg"),
        Bank("bank_czbank", "浙商银行", "brands/czbank.svg"),
        Bank("bank_bohai", "渤海银行", "brands/bohai.svg"),
        Bank("bank_hfbank", "恒丰银行", "brands/hfbank.svg"),
        Bank("bank_bob", "北京银行", "brands/bob.svg"),
        Bank("bank_bosc", "上海银行", "brands/bosc.svg"),
        Bank("bank_jsbank", "江苏银行", "brands/jsbank.svg"),
        Bank("bank_njcb", "南京银行", "brands/njcb.svg"),
        Bank("bank_nbcb", "宁波银行", "brands/nbcb.svg"),
        Bank("bank_hzbank", "杭州银行", "brands/hzbank.svg"),
        Bank("bank_hsbank", "徽商银行", "brands/hsbank.svg"),
        Bank("bank_csbank", "长沙银行", "brands/csbank.svg"),
        Bank("bank_cdbank", "成都银行", "brands/cdbank.svg"),
        Bank("bank_cqbank", "重庆银行", "brands/cqbank.svg"),
        Bank("bank_zzbank", "郑州银行", "brands/zzbank.svg"),
        Bank("bank_qdbank", "青岛银行", "brands/qdbank.svg"),
        Bank("bank_szbank", "苏州银行", "brands/szbank.svg"),
        Bank("bank_xabank", "西安银行", "brands/xabank.svg"),
        Bank("bank_gybank", "贵阳银行", "brands/gybank.svg"),
        Bank("bank_harbin", "哈尔滨银行", "brands/harbin.svg"),
        Bank("bank_jlbank", "吉林银行", "brands/jlbank.svg"),
        Bank("bank_sdbank", "盛京银行", "brands/sdbank.svg"),
        Bank("bank_bjrcb", "北京农商", "brands/bjrcb.svg"),
        Bank("bank_shrcb", "上海农商", "brands/shrcb.svg"),
        Bank("bank_gzrcb", "广州农商", "brands/gzrcb.svg"),
        Bank("bank_cqrcb", "重庆农商", "brands/cqrcb.svg"),
        Bank("bank_cdrcb", "成都农商", "brands/cdrcb.svg"),
        Bank("bank_mybank", "网商银行", "brands/mybank.svg"),
        Bank("bank_webank", "微众银行", "brands/webank.png"),
        Bank("bank_hsbc", "汇丰银行", "brands/hsbc.svg"),
        Bank("bank_citi", "花旗银行", "brands/citi.png"),
        Bank("bank_scb", "渣打银行", "brands/scb.png"),
        Bank("bank_hangseng", "恒生银行", "brands/hangseng.svg"),
        Bank("bank_dbs", "星展银行", "brands/dbs.svg"),
        Bank("bank_mufg", "三菱日联", "brands/mufg.svg"),
        Bank("bank_smbc", "三井住友", "brands/smbc.svg"),
        Bank("bank_jpm", "摩根大通", "brands/jpm.svg"),
        Bank("bank_db", "德意志银行", "brands/db.svg"),
        Bank("bank_bccb", "本溪市商业银行", "brands/bccb.svg"),
        Bank("bank_bgb", "广西北部湾银行", "brands/bgb.svg"),
        Bank("bank_bhb", "河北银行", "brands/bhb.svg"),
        Bank("bank_bobd", "保定银行", "brands/bobd.svg"),
        Bank("bank_bocy", "朝阳银行", "brands/bocy.svg"),
        Bank("bank_bocz", "沧州银行", "brands/bocz.svg"),
        Bank("bank_bod", "东莞银行", "brands/bod.svg"),
        Bank("bank_bodd", "丹东银行", "brands/bodd.svg"),
        Bank("bank_bohz", "湖州银行", "brands/bohz.svg"),
        Bank("bank_bolf", "廊坊银行", "brands/bolf.svg"),
        Bank("bank_boly", "辽阳银行", "brands/boly.svg"),
        Bank("bank_bop", "平顶山银行", "brands/bop.svg"),
        Bank("bank_bopj", "盘锦银行", "brands/bopj.svg"),
        Bank("bank_botl", "铁岭银行", "brands/botl.svg"),
        Bank("bank_bots", "唐山银行", "brands/bots.svg"),
        Bank("bank_boxz", "西藏银行", "brands/boxz.svg"),
        Bank("bank_boyk", "营口银行", "brands/boyk.svg"),
        Bank("bank_cabank", "长安银行", "brands/cabank.svg"),
        Bank("bank_ccqtgb", "重庆三峡银行", "brands/ccqtgb.svg"),
        Bank("bank_cts", "焦作中旅银行", "brands/cts.svg"),
        Bank("bank_czcb", "浙江稠州商业银行", "brands/czcb.svg"),
        Bank("bank_dccb", "达州银行", "brands/dccb.svg"),
        Bank("bank_dlb", "大连银行", "brands/dlb.svg"),
        Bank("bank_dtb", "大同银行", "brands/dtb.svg"),
        Bank("bank_dyccb", "东营银行", "brands/dyccb.svg"),
        Bank("bank_dzbank", "德州银行", "brands/dzbank.svg"),
        Bank("bank_fdbank", "富滇银行", "brands/fdbank.svg"),
        Bank("bank_fscb", "抚顺银行", "brands/fscb.svg"),
        Bank("bank_fxcb", "阜阳银行", "brands/fxcb.svg"),
        Bank("bank_glbank", "桂林银行", "brands/glbank.svg"),
        Bank("bank_gwb", "长城华西银行", "brands/gwb.svg"),
        Bank("bank_gzcb", "广州银行", "brands/gzcb.svg"),
        Bank("bank_hbc", "湖北银行", "brands/hbc.svg"),
        Bank("bank_hkb", "汉口银行", "brands/hkb.svg"),
        Bank("bank_hmccb", "哈密市商业银行", "brands/hmccb.svg"),
        Bank("bank_jinchb", "晋城银行", "brands/jinchb.svg"),
        Bank("bank_jjccb", "九江银行", "brands/jjccb.svg"),
        Bank("bank_jsb", "晋商银行", "brands/jsb.svg"),
        Bank("bank_jscjcb", "江苏长江商业银行", "brands/jscjcb.svg"),
        Bank("bank_jxb", "江西银行", "brands/jxb.svg"),
        Bank("bank_jxbank", "嘉兴银行", "brands/jxbank.svg"),
        Bank("bank_jzb", "晋中银行", "brands/jzb.svg"),
        Bank("bank_jzbank", "锦州银行", "brands/jzbank.svg"),
        Bank("bank_klb", "昆仑银行", "brands/klb.svg"),
        Bank("bank_lsbank", "莱商银行", "brands/lsbank.svg"),
        Bank("bank_lsbc", "临商银行", "brands/lsbc.svg"),
        Bank("bank_lsccb", "乐山市商业银行", "brands/lsccb.svg"),
        Bank("bank_lzbank", "兰州银行", "brands/lzbank.svg"),
        Bank("bank_lzccb", "柳州银行", "brands/lzccb.svg"),
        Bank("bank_mtbank", "浙江民泰商业银行", "brands/mtbank.svg"),
        Bank("bank_myccb", "绵阳市商业银行", "brands/myccb.svg"),
        Bank("bank_nbcmb", "宁波通商银行", "brands/nbcmb.svg"),
        Bank("bank_ndhb", "宁波东海银行", "brands/ndhb.svg"),
        Bank("bank_nxbank", "宁夏银行", "brands/nxbank.svg"),
        Bank("bank_nybank", "广东南粤银行", "brands/nybank.svg"),
        Bank("bank_qhbank", "青海银行", "brands/qhbank.svg"),
        Bank("bank_qhdbank", "秦皇岛银行", "brands/qhdbank.svg"),
        Bank("bank_qjcccb", "曲靖市商业银行", "brands/qjcccb.svg"),
        Bank("bank_qlbank", "齐鲁银行", "brands/qlbank.svg"),
        Bank("bank_qsb", "齐商银行", "brands/qsb.svg"),
        Bank("bank_rboz", "珠海华润银行", "brands/rboz.svg"),
        Bank("bank_rzb", "日照银行", "brands/rzb.svg"),
        Bank("bank_sctfb", "四川天府银行", "brands/sctfb.svg"),
        Bank("bank_snbank", "遂宁银行", "brands/snbank.svg"),
        Bank("bank_sxcb", "绍兴银行", "brands/sxcb.svg"),
        Bank("bank_szsbk", "石嘴山银行", "brands/szsbk.svg"),
        Bank("bank_taccb", "泰安银行", "brands/taccb.svg"),
        Bank("bank_tzbank", "台州银行", "brands/tzbank.svg"),
        Bank("bank_uccb", "乌鲁木齐市商业银行", "brands/uccb.svg"),
        Bank("bank_whbank", "乌海银行", "brands/whbank.svg"),
        Bank("bank_whccb", "威海市商业银行", "brands/whccb.svg"),
        Bank("bank_wzbank", "温州银行", "brands/wzbank.svg"),
        Bank("bank_xjb", "新疆银行", "brands/xjb.svg"),
        Bank("bank_xjhb", "新疆汇和银行", "brands/xjhb.svg"),
        Bank("bank_xmbank", "厦门银行", "brands/xmbank.svg"),
        Bank("bank_xmintb", "厦门国际银行", "brands/xmintb.svg"),
        Bank("bank_xtb", "邢台银行", "brands/xtb.svg"),
        Bank("bank_yaccb", "雅安市商业银行", "brands/yaccb.svg"),
        Bank("bank_ybccb", "宜宾市商业银行", "brands/ybccb.svg"),
        Bank("bank_ykyhb", "营口沿海银行", "brands/ykyhb.svg"),
        Bank("bank_ynhtbank", "云南红塔银行", "brands/ynhtbank.svg"),
        Bank("bank_yqccb", "阳泉市商业银行", "brands/yqccb.svg"),
        Bank("bank_ytb", "烟台银行", "brands/ytb.svg"),
        Bank("bank_visa", "Visa", "brands/visa.svg"),
        Bank("bank_mastercard", "万事达", "brands/mastercard.svg"),
    )
}

data class CustomCategory(val name: String, val direction: Direction) {
    fun validate() {
        require(name.isNotBlank() && name.length <= 40 && name == name.trim()) { "分类名称需为 1 至 40 个字符" }
    }
}
