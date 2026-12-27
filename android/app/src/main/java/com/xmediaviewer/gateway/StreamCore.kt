package com.xmediaviewer.gateway

import java.io.Closeable
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction
import java.security.MessageDigest
import java.util.zip.DataFormatException
import java.util.zip.Inflater

/** Random-access byte source. Implementations must be safe for sequential use from one thread. */
interface RangeSource : Closeable {
    val size: Long

    @Throws(IOException::class)
    fun readAt(offset: Long, buffer: ByteArray, bufferOffset: Int, length: Int): Int
}

/** Sequential body stream used to write HTTP responses. read() returns -1 on EOF. */
interface BodyStream : Closeable {
    @Throws(IOException::class)
    fun read(buffer: ByteArray, offset: Int, length: Int): Int
}

class LocalRangeSource(path: String) : RangeSource {
    private val raf: RandomAccessFile

    init {
        try {
            raf = RandomAccessFile(File(path), "r")
        } catch (e: FileNotFoundException) {
            throw GatewayException("NOT_FOUND", "文件不存在或无法读取", e)
        } catch (e: SecurityException) {
            throw GatewayException("PERMISSION_DENIED", "没有读取该文件的权限", e)
        }
    }

    override val size: Long = raf.length()

    override fun readAt(offset: Long, buffer: ByteArray, bufferOffset: Int, length: Int): Int {
        if (offset >= size) return -1
        val want = minOf(length.toLong(), size - offset).toInt()
        if (want <= 0) return -1
        synchronized(this) {
            raf.seek(offset)
            val n = raf.read(buffer, bufferOffset, want)
            return if (n < 0) -1 else n
        }
    }

    override fun close() {
        try {
            raf.close()
        } catch (_: IOException) {
        }
    }
}

/** Maps a logical range [0, size) onto an underlying source starting at [baseOffset]. */
class StreamRangeSource(
    private val source: RangeSource,
    private val baseOffset: Long,
    override val size: Long,
) : RangeSource {
    override fun readAt(offset: Long, buffer: ByteArray, bufferOffset: Int, length: Int): Int {
        if (offset < 0 || offset >= size) return -1
        val want = minOf(length.toLong(), size - offset).toInt()
        if (want <= 0) return -1
        return source.readAt(baseOffset + offset, buffer, bufferOffset, want)
    }

    override fun close() {
        source.close()
    }
}

fun readFullyAt(source: RangeSource, offset: Long, buffer: ByteArray, bufferOffset: Int, length: Int): Int {
    var filled = 0
    while (filled < length) {
        val n = source.readAt(offset + filled, buffer, bufferOffset + filled, length - filled)
        if (n < 0) break
        if (n == 0) break
        filled += n
    }
    return filled
}

class RangeSourceBodyStream(
    private val source: RangeSource,
    private val start: Long,
    private val length: Long,
) : BodyStream {
    private var position = start
    private val endExclusive = start + length

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (position >= endExclusive) return -1
        val want = minOf(length.toLong(), endExclusive - position).toInt()
        if (want <= 0) return -1
        val n = readFullyAt(source, position, buffer, offset, want)
        if (n <= 0) return -1
        position += n
        return n
    }

    override fun close() {
        source.close()
    }
}

class ByteArrayBodyStream(
    private val data: ByteArray,
    start: Long,
    length: Long,
) : BodyStream {
    private var position = start.coerceAtLeast(0)
    private val endExclusive = minOf(data.size.toLong(), start.coerceAtLeast(0) + length.coerceAtLeast(0))

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (position >= endExclusive) return -1
        val want = minOf(length.toLong(), endExclusive - position).toInt()
        if (want <= 0) return -1
        System.arraycopy(data, position.toInt(), buffer, offset, want)
        position += want
        return want
    }

    override fun close() = Unit
}

class LimitedBodyStream(private val delegate: BodyStream, maxLength: Long) : BodyStream {
    private var remaining = maxLength.coerceAtLeast(0)

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (remaining <= 0) return -1
        val want = minOf(length.toLong(), remaining).toInt()
        val n = delegate.read(buffer, offset, want)
        if (n > 0) remaining -= n
        return n
    }

    override fun close() {
        delegate.close()
    }
}

/**
 * Streams a ZIP entry's decompressed bytes (stored method 0 or raw deflate method 8).
 * [skip] uncompressed bytes are discarded before the first returned byte, supporting Range on images.
 */
class InflatedArchiveBodyStream(
    private val source: RangeSource,
    private val slice: ArchiveSlice,
    skip: Long,
) : BodyStream {
    private val inflater = Inflater(true)
    private val input = ByteArray(64 * 1024)
    private val scratch = ByteArray(64 * 1024)
    private var sourcePos = slice.dataOffset
    private var remainingCompressed = slice.compressedSize
    private var totalProduced = 0L
    private var pendingSkip = skip.coerceAtLeast(0)
    private var finished = false
    private var closed = false

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (closed || length <= 0) return -1
        try {
            while (pendingSkip > 0) {
                val want = minOf(scratch.size.toLong(), pendingSkip).toInt()
                val n = inflateInto(scratch, 0, want)
                if (n <= 0) {
                    finished = true
                    return -1
                }
                pendingSkip -= n
                totalProduced += n
            }
            if (finished || totalProduced >= slice.uncompressedSize) return -1
            val want = minOf(length.toLong(), slice.uncompressedSize - totalProduced).toInt()
            if (want <= 0) return -1
            val n = inflateInto(buffer, offset, want)
            if (n <= 0) {
                finished = true
                return -1
            }
            totalProduced += n
            return n
        } catch (e: GatewayException) {
            throw IOException(e.message, e)
        }
    }

    private fun inflateInto(out: ByteArray, outOffset: Int, want: Int): Int {
        var written = 0
        while (written < want && !finished) {
            val n = try {
                inflater.inflate(out, outOffset + written, want - written)
            } catch (e: DataFormatException) {
                throw IOException("压缩数据损坏", e)
            }
            if (n > 0) {
                written += n
                continue
            }
            if (inflater.finished()) {
                finished = true
                break
            }
            if (inflater.needsDictionary()) {
                throw IOException("不支持的压缩字典")
            }
            if (inflater.needsInput()) {
                if (remainingCompressed <= 0) {
                    if (written > 0) break
                    throw IOException("压缩数据被截断")
                }
                val wantIn = minOf(input.size.toLong(), remainingCompressed).toInt()
                val got = readFullyAt(source, sourcePos, input, 0, wantIn)
                if (got <= 0) throw IOException("归档读取提前结束")
                sourcePos += got
                remainingCompressed -= got
                inflater.setInput(input, 0, got)
            } else {
                break
            }
        }
        return written
    }

    override fun close() {
        if (closed) return
        closed = true
        try {
            inflater.end()
        } catch (_: Exception) {
        }
        source.close()
    }
}

/** Text decoding helper for subtitle sidecar files (BOM / strict UTF-8 / GB18030 -> UTF-8). */
object TextCharset {
    private val GB18030: Charset = Charset.forName("GB18030")

    fun toUtf8(bytes: ByteArray): ByteArray {
        if (bytes.isEmpty()) return bytes
        if (bytes.size >= 3 && bytes[0] == 0xEF.toByte() && bytes[1] == 0xBB.toByte() && bytes[2] == 0xBF.toByte()) {
            return bytes.copyOfRange(3, bytes.size)
        }
        if (bytes.size >= 2 && bytes[0] == 0xFF.toByte() && bytes[1] == 0xFE.toByte()) {
            return String(bytes, 2, bytes.size - 2, Charsets.UTF_16LE).toByteArray(Charsets.UTF_8)
        }
        if (bytes.size >= 2 && bytes[0] == 0xFE.toByte() && bytes[1] == 0xFF.toByte()) {
            return String(bytes, 2, bytes.size - 2, Charsets.UTF_16BE).toByteArray(Charsets.UTF_8)
        }
        if (isValidUtf8(bytes)) return bytes
        return try {
            val text = GB18030.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(bytes))
                .toString()
            text.toByteArray(Charsets.UTF_8)
        } catch (_: Exception) {
            bytes
        }
    }

    private fun isValidUtf8(bytes: ByteArray): Boolean {
        return try {
            Charsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(bytes))
            true
        } catch (_: CharacterCodingException) {
            false
        }
    }
}

fun sha256Hex(text: String): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8))
    val sb = StringBuilder(digest.size * 2)
    for (b in digest) {
        sb.append(String.format("%02x", b))
    }
    return sb.toString()
}

fun Throwable.isTransportLike(): Boolean =
    this is IOException || this is com.hierynomus.protocol.transport.TransportException
