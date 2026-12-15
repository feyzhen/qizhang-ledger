package net.ankio.ledger.data

import android.content.Context
import java.io.File
import java.util.UUID

/** Local custom account icons uploaded from the gallery; files never leave the device. */
object AccountIconStore {
    private const val DIR="account-icons"
    private fun dir(context:Context)=File(context.applicationContext.filesDir,DIR).apply { mkdirs() }

    fun save(context:Context,bytes:ByteArray):String {
        require(bytes.isNotEmpty() && bytes.size<=300_000) { "图片过大，请选择较小图片" }
        val ext=when {
            bytes.size>=3 && bytes[0]==0x89.toByte() && bytes[1]=='P'.code.toByte() && bytes[2]=='N'.code.toByte() -> "png"
            bytes.size>=3 && bytes[0]==0xFF.toByte() && bytes[1]==0xD8.toByte() -> "jpg"
            bytes.size>=12 && String(bytes,0,4,Charsets.US_ASCII)=="RIFF" -> "webp"
            else -> throw IllegalArgumentException("图片格式不受支持，请选择 PNG、JPG 或 WebP")
        }
        val key=UUID.nameUUIDFromBytes(bytes).toString().replace("-","")
        File(dir(context),"$key.$ext").writeBytes(bytes)
        return "/account-icon/$key.$ext"
    }

    fun read(context:Context,name:String):Pair<ByteArray,String>? {
        if(!Regex("^[a-f0-9]{32}\\.(png|jpg|webp)$").matches(name))return null
        val file=File(dir(context),name).takeIf { it.isFile }?:return null
        val mime=when {
            name.endsWith(".png") -> "image/png"
            name.endsWith(".jpg") -> "image/jpeg"
            else -> "image/webp"
        }
        return file.readBytes() to mime
    }
}
