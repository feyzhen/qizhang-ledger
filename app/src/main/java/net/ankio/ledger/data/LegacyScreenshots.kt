package net.ankio.ledger.data

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteException
import java.io.File
import java.io.RandomAccessFile
import java.nio.channels.FileLock

/** Chunked reads support old 5 MiB BLOBs larger than Android's default cursor window. */
internal object LegacyScreenshots {
    fun read(db:SQLiteDatabase,table:String,idColumn:String,id:Long,size:Int):ByteArray {
        require(table in setOf("capture_images","tasks") && idColumn in setOf("record_id","id"))
        require(size in 1..5*1024*1024)
        val result=ByteArray(size)
        var offset=0
        while(offset<size) {
            val chunk=db.rawQuery("SELECT substr(image,?,?) FROM $table WHERE $idColumn=?",
                arrayOf((offset+1).toString(),minOf(size-offset,256*1024).toString(),id.toString())).use {
                check(it.moveToFirst());it.getBlob(0)
            }
            check(chunk.isNotEmpty());chunk.copyInto(result,offset);offset+=chunk.size
        }
        return result
    }
    /** Only a real, sizable legacy migration needs physical compaction; normal opens never VACUUM. */
    fun compact(db:SQLiteDatabase,migratedBytes:Long) {
        if(migratedBytes<1024*1024 || db.inTransaction())return
        try { db.execSQL("VACUUM") } catch(_:SQLiteException) {
            // A concurrent connection can be busy. Free pages remain reusable without data loss.
        }
    }

    private val monitor = Any()

    /**
     * Run a one-time schema/data migration under a file lock so the UI and :capture processes
     * cannot both execute it. The in-process monitor guards reentrant opens within one JVM.
     */
    inline fun <T> withMigrationLock(context: Context, name: String, block: () -> T): T? {
        synchronized(monitor) {
            val file = File(context.filesDir, ".migration-lock-$name")
            val channel = runCatching { RandomAccessFile(file, "rw").channel }.getOrNull() ?: return null
            val lock: FileLock? = runCatching { channel.lock() }.getOrNull()
            if (lock == null) { runCatching { channel.close() }; return null }
            try { return block() } finally {
                runCatching { lock.release() }
                runCatching { channel.close() }
            }
        }
    }
}
