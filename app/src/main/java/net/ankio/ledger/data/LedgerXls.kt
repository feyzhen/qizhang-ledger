package net.ankio.ledger.data

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.charset.StandardCharsets
import java.util.Locale
import kotlin.math.min

/**
 * Minimal read-only BIFF8 (.xls) reader for ledger exports.
 *
 * Only the record types needed to recover cell text are decoded:
 * BOF / SST (+ CONTINUE) / LABELSST / NUMBER / RK / MULRK / LABEL / RSTRING / NUMBER / BOOLERR /
 * DIMENSIONS and the OLE2 FAT chain that carries the Workbook stream. Formulas, styles,
 * dates and embedded objects are intentionally ignored. Unsupported structures fail closed.
 */
internal object LedgerXls {
    private const val MAX_CELLS = 50_000
    private const val MAX_SST = 200_000

    fun isOle2(bytes: ByteArray): Boolean = bytes.size >= 8 &&
        bytes[0] == 0xD0.toByte() && bytes[1] == 0xCF.toByte() &&
        bytes[2] == 0x11.toByte() && bytes[3] == 0xE0.toByte() &&
        bytes[4] == 0xA1.toByte() && bytes[5] == 0xB1.toByte() &&
        bytes[6] == 0x1A.toByte() && bytes[7] == 0xE1.toByte()

    /** Returns the rows of the first worksheet, with the first row as header. */
    fun rows(bytes: ByteArray): List<List<String>> {
        val ole = Ole(bytes)
        val workbook = ole.stream("Workbook") ?: throw IllegalArgumentException("Excel 中没有 Workbook 数据流")
        return sheet(workbook)
    }

    // ---------------------------------------------------------------- OLE2 ----------------------------------------------------------------

    private class Ole(private val data: ByteArray) {
        private val sectorSize: Int
        private val miniSectorSize: Int
        private val miniCutoff: Int
        private val fat: IntArray
        private val miniFat: IntArray
        private val miniStart: Int
        private val rootStart: Long
        private val rootSize: Long
        private val streamStart: Long
        private val streamLength: Long

        init {
            require(data.size >= 512) { "Excel 文件不完整" }
            sectorSize = 1 shl u16(30)
            miniSectorSize = 1 shl u16(32)
            require(sectorSize in setOf(512, 4096)) { "Excel 扇区大小不支持" }
            val fatCount = u32(44)
            val dirStart = u32(48)
            miniCutoff = u32(56)
            miniStart = u32(60)
            val miniCount = u32(64)
            val difatStart = u32(68)
            val difatCount = u32(72)
            require(fatCount <= 4096 && !isEnd(dirStart)) { "Excel FAT 信息无效" }

            val fatSectors = mutableListOf<Int>()
            for (i in 0 until 109) {
                val sector = u32(76 + i * 4)
                if (!isEnd(sector)) fatSectors.add(sector)
            }
            var difat = difatStart
            repeat(min(difatCount, 4096)) {
                if (isEnd(difat)) return@repeat
                val block = sector(difat)
                require(block.size >= sectorSize) { "Excel DIFAT 不完整" }
                for (i in 0 until sectorSize / 4 - 1) {
                    val sector = le32(block, i * 4)
                    if (!isEnd(sector)) fatSectors.add(sector)
                }
                difat = le32(block, sectorSize - 4)
            }
            fat = IntArray(fatCount * (sectorSize / 4))
            fatSectors.take(fatCount).forEachIndexed { index, sector ->
                val block = sector(sector)
                require(block.size >= sectorSize) { "Excel FAT 不完整" }
                val base = index * (sectorSize / 4)
                for (i in 0 until sectorSize / 4) fat[base + i] = u32at(block, i * 4)
            }

            miniFat = if (miniCount > 0 && !isEnd(miniStart)) {
                val out = IntArray(miniCount * (sectorSize / 4))
                chain(miniStart, fat).take(miniCount).forEachIndexed { index, sector ->
                    val block = sector(sector)
                    require(block.size >= sectorSize) { "Excel MiniFAT 不完整" }
                    val base = index * (sectorSize / 4)
                    for (i in 0 until sectorSize / 4) out[base + i] = u32at(block, i * 4)
                }
                out
            } else IntArray(0)

            val directory = streamFromChain(dirStart, fat, -1)
            var foundStart = -1L
            var foundSize = 0L
            var rootStart = -1L
            var rootSize = 0L
            var offset = 0
            while (offset + 128 <= directory.size) {
                val nameLength = u16at(directory, offset + 64)
                val type = directory[offset + 66].toInt() and 0xFF
                val start = u32at(directory, offset + 116)
                val size = u64at(directory, offset + 120)
                if (nameLength in 2..64) {
                    val name = String(directory, offset, nameLength - 2, StandardCharsets.UTF_16LE)
                    if (name == "Root Entry" && type == 5) { rootStart = start.toLong(); rootSize = size }
                    if (name == "Workbook" && type == 2) { foundStart = start.toLong(); foundSize = size }
                }
                offset += 128
            }
            this.rootStart = rootStart
            this.rootSize = rootSize
            require(foundStart >= 0 && foundSize in 1..64 * 1024 * 1024) { "Excel 中没有可用的 Workbook 流" }
            streamStart = foundStart
            streamLength = foundSize
        }

        fun stream(name: String): ByteArray? = if (name == "Workbook") readStream(streamStart, streamLength) else null

        private fun readStream(start: Long, size: Long): ByteArray {
            require(size >= 0 && size <= 64 * 1024 * 1024) { "Excel 数据流过大" }
            if (size < miniCutoff) {
                require(rootStart >= 0 && rootSize in 1..64 * 1024 * 1024) { "Excel Mini 流信息无效" }
                val root = streamFromChain(rootStart.toInt(), fat, -1)
                val out = ByteArray(size.toInt())
                var cursor = start.toInt()
                var written = 0
                while (written < size && !isEnd(cursor)) {
                    val blockOffset = cursor * miniSectorSize
                    require(blockOffset + miniSectorSize <= root.size) { "Excel Mini 流不完整" }
                    val take = min(miniSectorSize, size.toInt() - written)
                    System.arraycopy(root, blockOffset, out, written, take)
                    written += take
                    cursor = (if (cursor < miniFat.size) miniFat[cursor] else END).toInt()
                }
                require(written == size.toInt()) { "Excel Mini 流不完整" }
                return out
            }
            return streamFromChain(start.toInt(), fat, size.toInt())
        }

        private fun streamFromChain(start: Int, table: IntArray, limit: Int): ByteArray {
            if (isEnd(start)) return ByteArray(0)
            val out = java.io.ByteArrayOutputStream()
            var cursor = start
            var guard = 0
            while (!isEnd(cursor) && guard++ < MAX_CELLS) {
                val block = sector(cursor)
                require(block.size >= sectorSize) { "Excel 扇区不完整" }
                val take = if (limit >= 0 && out.size() + sectorSize > limit) limit - out.size() else sectorSize
                if (take <= 0) break
                out.write(block, 0, take)
                cursor = (if (cursor < table.size) table[cursor] else END).toInt()
            }
            return out.toByteArray()
        }

        private fun chain(start: Int, table: IntArray): List<Int> {
            val out = mutableListOf<Int>()
            var cursor = start
            while (!isEnd(cursor) && out.size < MAX_CELLS) {
                out.add(cursor)
                cursor = (if (cursor < table.size) table[cursor] else END).toInt()
            }
            return out
        }

        private fun sector(index: Int): ByteArray {
            val offset = (index.toLong() + 1) * sectorSize
            if (offset < 0 || offset + sectorSize > data.size) return ByteArray(0)
            return data.copyOfRange(offset.toInt(), offset.toInt() + sectorSize)
        }

        private fun u16(offset: Int) = u16at(data, offset)
        private fun u32(offset: Int) = u32at(data, offset)
        private fun le32(bytes: ByteArray, offset: Int) = u32at(bytes, offset)
        private fun u16at(bytes: ByteArray, offset: Int) =
            (bytes[offset].toInt() and 0xFF) or ((bytes[offset + 1].toInt() and 0xFF) shl 8)
        private fun u32at(bytes: ByteArray, offset: Int) =
            (bytes[offset].toInt() and 0xFF) or ((bytes[offset + 1].toInt() and 0xFF) shl 8) or
                ((bytes[offset + 2].toInt() and 0xFF) shl 16) or ((bytes[offset + 3].toInt() and 0xFF) shl 24)
        private fun u64at(bytes: ByteArray, offset: Int) =
            (u32at(bytes, offset).toLong() and 0xFFFFFFFFL) or (u32at(bytes, offset + 4).toLong() shl 32)
    }

    // ---------------------------------------------------------------- BIFF8 ----------------------------------------------------------------

    private const val END: Int = -1
    private fun isEnd(value: Int): Boolean = value < 0
    private const val BOF = 0x0809
    private const val EOF = 0x000A
    private const val SST = 0x00FC
    private const val CONTINUE = 0x003C
    private const val LABELSST = 0x00FD
    private const val LABEL = 0x0204
    private const val RSTRING = 0x00D6
    private const val NUMBER = 0x0203
    private const val RK = 0x027E
    private const val MULRK = 0x00BD
    private const val FORMULA = 0x0006
    private const val DIMENSIONS = 0x0200

    private data class Record(val id: Int, val body: ByteArray)

    private fun sheet(workbook: ByteArray): List<List<String>> {
        val records = mutableListOf<Record>()
        var pos = 0
        while (pos + 4 <= workbook.size) {
            val id = u16(workbook, pos)
            val length = u16(workbook, pos + 2)
            if (pos + 4 + length > workbook.size) break
            records.add(Record(id, workbook.copyOfRange(pos + 4, pos + 4 + length)))
            pos += 4 + length
            // Workbook streams hold several sub-streams; cell data lives after the globals EOF.
        }
        require(records.isNotEmpty() && records[0].id == BOF) { "Excel 数据流格式不支持" }

        val sst = mutableListOf<String>()
        val sstIndex = records.indexOfFirst { it.id == SST }
        if (sstIndex >= 0) {
            val parts = mutableListOf(records[sstIndex].body)
            var i = sstIndex + 1
            while (i < records.size && records[i].id == CONTINUE) { parts.add(records[i].body); i++ }
            readSst(parts, sst)
        }

        val cells = mutableMapOf<Pair<Int, Int>, String>()
        var maxRow = -1
        var maxCol = -1
        for (record in records) {
            when (record.id) {
                LABELSST -> {
                    val b = record.body
                    if (b.size >= 10) {
                        val row = u16(b, 0); val col = u16(b, 2); val index = u32(b, 6)
                        if (index < sst.size) { cells[row to col] = sst[index]; maxRow = maxOf(maxRow, row); maxCol = maxOf(maxCol, col) }
                    }
                }
                LABEL -> {
                    val b = record.body
                    if (b.size >= 8) {
                        val row = u16(b, 0); val col = u16(b, 2)
                        val text = shortString(b, 6)
                        cells[row to col] = text; maxRow = maxOf(maxRow, row); maxCol = maxOf(maxCol, col)
                    }
                }
                RSTRING -> {
                    val b = record.body
                    if (b.size >= 8) {
                        val row = u16(b, 0); val col = u16(b, 2)
                        val text = shortString(b, 6)
                        cells[row to col] = text; maxRow = maxOf(maxRow, row); maxCol = maxOf(maxCol, col)
                    }
                }
                NUMBER -> {
                    val b = record.body
                    if (b.size >= 14) {
                        val row = u16(b, 0); val col = u16(b, 2)
                        val value = ByteBuffer.wrap(b, 6, 8).order(ByteOrder.LITTLE_ENDIAN).double
                        cells[row to col] = numberText(value); maxRow = maxOf(maxRow, row); maxCol = maxOf(maxCol, col)
                    }
                }
                RK -> {
                    val b = record.body
                    if (b.size >= 10) {
                        val row = u16(b, 0); val col = u16(b, 2)
                        cells[row to col] = rkText(u32(b, 6)); maxRow = maxOf(maxRow, row); maxCol = maxOf(maxCol, col)
                    }
                }
                MULRK -> {
                    val b = record.body
                    if (b.size >= 10) {
                        val row = u16(b, 0); val first = u16(b, 2); val count = (b.size - 6) / 6
                        for (i in 0 until count) {
                            val col = first + i
                            cells[row to col] = rkText(u32(b, 4 + i * 6))
                            maxRow = maxOf(maxRow, row); maxCol = maxOf(maxCol, col)
                        }
                    }
                }
            }
        }
        require(maxRow >= 0 && maxCol >= 0 && cells.isNotEmpty()) { "Excel 工作表中没有单元格数据" }
        require(cells.size <= MAX_CELLS) { "Excel 单元格过多，请分批导出" }
        val rows = (0..maxRow).map { r -> (0..maxCol).map { c -> cells[r to c].orEmpty() } }
        return rows.dropWhile { it.all(String::isBlank) }
    }

    /** Reads the shared string table, handling CONTINUE boundaries and rich/phonetic runs. */
    private fun readSst(parts: List<ByteArray>, out: MutableList<String>) {
        val first = parts[0]
        require(first.size >= 8) { "Excel 共享字符串表损坏" }
        val unique = u32(first, 4)
        require(unique in 1..MAX_SST) { "Excel 共享字符串数量异常" }
        var partIndex = 0
        var part = first
        var pos = 8
        var options = 0
        var remaining = 0
        var chars = StringBuilder()
        repeat(unique) {
            var nchars = -1
            var rtCount = 0
            var phoSize = 0
            while (nchars < 0) {
                if (pos + 2 <= part.size) {
                    nchars = u16(part, pos)
                    pos += 2
                } else {
                    partIndex++; part = parts[partIndex]; pos = 0
                }
            }
            options = nextByte(parts, partIndex, pos).first
            pos = nextByte(parts, partIndex, pos).second
            if (options and 0x08 != 0) { rtCount = nextU16(parts, partIndex, pos).first; pos = nextU16(parts, partIndex, pos).second }
            if (options and 0x04 != 0) { phoSize = nextI32(parts, partIndex, pos).first; pos = nextI32(parts, partIndex, pos).second }
            chars.setLength(0)
            var got = 0
            while (got < nchars) {
                val available = if (options and 0x01 != 0) (part.size - pos) / 2 else part.size - pos
                val need = nchars - got
                val take = min(available, need)
                require(take > 0) { "Excel 共享字符串不完整" }
                val length = if (options and 0x01 != 0) take * 2 else take
                val chunk = part.copyOfRange(pos, pos + length)
                chars.append(if (options and 0x01 != 0) String(chunk, StandardCharsets.UTF_16LE) else String(chunk, StandardCharsets.ISO_8859_1))
                pos += length
                got += take
                if (got < nchars) {
                    // A CONTINUE record that carries string data starts with a one-byte option mask.
                    partIndex++
                    part = parts[partIndex]
                    pos = 0
                    options = part[0].toInt() and 0xFF
                    pos = 1
                }
            }
            out.add(chars.toString())
            for (i in 0 until rtCount) {
                if (pos >= part.size) { partIndex++; part = parts[partIndex]; pos = 0 }
                pos = min(pos + 4, part.size)
            }
            pos += phoSize
            while (pos >= part.size && partIndex + 1 < parts.size) {
                pos -= part.size
                partIndex++
                part = parts[partIndex]
            }
        }
    }

    private fun nextByte(parts: List<ByteArray>, index: Int, pos: Int): Pair<Int, Int> {
        if (pos < parts[index].size) return parts[index][pos].toInt() and 0xFF to pos + 1
        val next = index + 1
        return parts[next][0].toInt() and 0xFF to 1
    }

    private fun nextU16(parts: List<ByteArray>, index: Int, pos: Int): Pair<Int, Int> {
        if (pos + 2 <= parts[index].size) return u16(parts[index], pos) to pos + 2
        val next = index + 1
        return u16(parts[next], 0) to 2
    }

    private fun nextI32(parts: List<ByteArray>, index: Int, pos: Int): Pair<Int, Int> {
        if (pos + 4 <= parts[index].size) return u32(parts[index], pos) to pos + 4
        val next = index + 1
        return u32(parts[next], 0) to 4
    }

    private fun shortString(body: ByteArray, offset: Int): String {
        val length = u16(body, offset)
        val flags = body.getOrNull(offset + 2)?.toInt()?.and(0xFF) ?: 0
        val start = offset + 3
        return if (flags and 0x01 != 0)
            String(body.copyOfRange(start, min(start + length * 2, body.size)), StandardCharsets.UTF_16LE)
        else
            String(body.copyOfRange(start, min(start + length, body.size)), StandardCharsets.ISO_8859_1)
    }

    private fun numberText(value: Double): String {
        if (!value.isFinite()) return ""
        if (value == Math.floor(value)) return value.toLong().toString()
        return String.format(Locale.ROOT, "%.10f", value).trimEnd('0').trimEnd('.')
    }

    private fun rkText(rk: Int): String {
        val scaled = rk and 0x02 != 0
        val integer = rk and 0x01 != 0
        val value = if (integer) (rk shr 2).toDouble() else
            ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putInt(0, rk and 0xFFFFFFFC.toInt()).double
        return numberText(if (scaled) value / 100.0 else value)
    }

    private fun u16(bytes: ByteArray, offset: Int) =
        (bytes[offset].toInt() and 0xFF) or ((bytes[offset + 1].toInt() and 0xFF) shl 8)
    private fun u32(bytes: ByteArray, offset: Int) =
        (bytes[offset].toInt() and 0xFF) or ((bytes[offset + 1].toInt() and 0xFF) shl 8) or
            ((bytes[offset + 2].toInt() and 0xFF) shl 16) or ((bytes[offset + 3].toInt() and 0xFF) shl 24)
}
