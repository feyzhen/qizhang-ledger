package net.ankio.ledger.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FuzzyMatchTest {
    @Test
    fun normalizationIgnoresWidthCaseSpacesAndPunctuation() {
        assertEquals("starbucks咖啡", FuzzyMatch.normalize(" Ｓｔａｒｂｕｃｋｓ · 咖啡 "))
        assertTrue(FuzzyMatch.matches("星巴克", listOf("星巴克 咖啡")))
        assertTrue(FuzzyMatch.matches("ｋａｆｅｉ", listOf("Kafei Coffee")))
        assertTrue(FuzzyMatch.matches("咖啡 早餐", listOf("瑞幸咖啡", "早餐套餐")))
    }

    @Test
    fun subsequenceAndTyposAreTolerated() {
        assertTrue(FuzzyMatch.matches("mt", listOf("Meituan Waimai")))
        assertTrue(FuzzyMatch.matches("starbuks", listOf("Starbucks")))
        assertTrue(FuzzyMatch.matches("星吧克", listOf("星巴克")))
        assertTrue(FuzzyMatch.matches("美団外", listOf("美团外卖")))
    }

    @Test
    fun shortQueriesStayExactToAvoidNoise() {
        assertFalse(FuzzyMatch.matches("高铁", listOf("地铁")))
        assertFalse(FuzzyMatch.matches("咖啡", listOf("奶茶")))
        assertFalse(FuzzyMatch.matches("未匹配", listOf("瑞幸咖啡", "餐饮", "早餐")))
    }

    @Test
    fun everyTokenMustHitSomeField() {
        assertFalse(FuzzyMatch.matches("咖啡 打车", listOf("瑞幸咖啡", "餐饮", "早餐")))
        assertTrue(FuzzyMatch.matches("coffee", listOf("", "Coffee", "")))
        assertTrue(FuzzyMatch.score("  ", listOf("任意")) > 0)
        assertTrue(FuzzyMatch.score("咖啡", listOf("咖啡")) > FuzzyMatch.score("咖啡", listOf("咖啡外卖套餐超长名称")))
        assertTrue(FuzzyMatch.score("咖啡", listOf("咖啡外卖套餐超长名称")) > FuzzyMatch.score("咖啡", listOf("瑞幸咖啡")))
    }
}
