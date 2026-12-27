package com.xmediaviewer.gateway

import java.io.IOException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class ComicBookResource(
    val id: String,
    val source: ProviderRef,
    val pages: List<ComicPageSpec>,
) {
    val dataOffsets = ConcurrentHashMap<Int, Long>()
}

data class ComicPageHandle(
    val book: ComicBookResource,
    val pageIndex: Int,
)

data class StreamResource(
    val id: String,
    val source: ProviderRef,
    val mime: String,
    val name: String,
    val archive: ArchiveSlice?,
    val size: Long,
    val inlineData: ByteArray?,
    val comic: ComicPageHandle? = null,
)

/**
 * Registers stream resources and opens range body streams for the loopback HTTP server.
 * Pure JVM (no Android/RN imports) so the streaming path can be unit-tested on the host.
 */
class StreamManager(
    private val resolveSize: (ProviderRef) -> Long,
    private val openPlain: (ProviderRef) -> RangeSource,
    private val maxResources: Int = 1024,
) : LoopbackServer.Access {
    private val lock = Any()
    private val resources = LinkedHashMap<String, StreamResource>()
    private val books = LinkedHashMap<String, ComicBookResource>()
    private val server = LoopbackServer(this)

    @Synchronized
    fun ensureStarted(): Int = server.ensureStarted()

    fun register(requests: List<StreamRequest>): List<StreamInfo> {
        if (requests.isEmpty()) return emptyList()
        val port = server.ensureStarted()
        val created = ArrayList<StreamInfo>(requests.size)
        val ids = ArrayList<String>(requests.size)
        try {
            for (req in requests) {
                val resource = buildResource(req)
                synchronized(lock) {
                    if (resources.size + books.size + 1 > maxResources) {
                        throw GatewayException("STREAM_FAILED", "流资源数量超出上限，请关闭部分页面后重试")
                    }
                    resources[resource.id] = resource
                }
                ids.add(resource.id)
                created.add(StreamInfo(resource.id, buildUrl(port, resource), resource.size))
            }
            return created
        } catch (e: Exception) {
            release(ids)
            throw if (e is GatewayException) e else GatewayException("IO_ERROR", e.message ?: "创建流失败", e)
        }
    }

    /**
     * Registers one book resource for a comic. Page URLs are stable (`/c/<bookId>/<index>`)
     * and resolved on demand, so archives with tens of thousands of pages do not consume
     * one stream resource per page.
     */
    fun registerComic(source: ProviderRef, pages: List<ComicPageSpec>): ComicBookInfo {
        if (pages.isEmpty()) {
            throw GatewayException("ARCHIVE_EMPTY", "未找到可阅读的图片")
        }
        for (page in pages) {
            if (page.method != 0 && page.method != 8) {
                throw GatewayException("ARCHIVE_UNSUPPORTED_METHOD", "不支持的压缩方式: ${page.method}")
            }
            if (
                page.localHeaderOffset < 0 ||
                page.compressedSize < 0 ||
                page.uncompressedSize < 0
            ) {
                throw GatewayException("INVALID_ARGUMENT", "归档切片参数非法")
            }
            if (page.method == 0 && page.compressedSize < page.uncompressedSize) {
                throw GatewayException("INVALID_ARGUMENT", "归档切片长度不一致")
            }
        }
        val port = server.ensureStarted()
        val id = UUID.randomUUID().toString()
        val book = ComicBookResource(id, source, pages)
        synchronized(lock) {
            if (resources.size + books.size + 1 > maxResources) {
                throw GatewayException("STREAM_FAILED", "流资源数量超出上限，请关闭部分页面后重试")
            }
            books[id] = book
        }
        return ComicBookInfo(id, "http://127.0.0.1:$port/c/$id", pages.size)
    }

    private fun buildResource(req: StreamRequest): StreamResource {
        val id = UUID.randomUUID().toString()
        val mime = req.mime.ifBlank { "application/octet-stream" }
        val name = req.name.ifBlank { "stream" }
        val archive = req.archive
        if (archive != null) {
            if (archive.method != 0 && archive.method != 8) {
                throw GatewayException("ARCHIVE_UNSUPPORTED_METHOD", "不支持的压缩方式: ${archive.method}")
            }
            if (archive.dataOffset < 0 || archive.compressedSize < 0 || archive.uncompressedSize < 0) {
                throw GatewayException("INVALID_ARGUMENT", "归档切片参数非法")
            }
            if (archive.method == 0 && archive.compressedSize < archive.uncompressedSize) {
                throw GatewayException("INVALID_ARGUMENT", "归档切片长度不一致")
            }
            return StreamResource(id, req.source, mime, name, archive, archive.uncompressedSize, null)
        }
        if (req.textConversion == "auto-utf8") {
            val raw = readAll(req.source)
            val converted = TextCharset.toUtf8(raw)
            return StreamResource(id, req.source, mime, name, null, converted.size.toLong(), converted)
        }
        val size = try {
            resolveSize(req.source)
        } catch (e: GatewayException) {
            throw e
        } catch (e: Exception) {
            throw GatewayException("IO_ERROR", e.message ?: "读取文件信息失败", e)
        }
        return StreamResource(id, req.source, mime, name, null, size, null)
    }

    private fun buildUrl(port: Int, resource: StreamResource): String {
        val rawName = resource.name.substringAfterLast('/')
        val safeName = buildString {
            for (ch in rawName) {
                if (ch.isLetterOrDigit() || ch == '.' || ch == '_' || ch == '-') append(ch) else append('_')
            }
        }.ifBlank { "media" }
        return "http://127.0.0.1:$port/s/${resource.id}/$safeName"
    }

    fun release(ids: List<String>) {
        if (ids.isEmpty()) return
        synchronized(lock) {
            for (id in ids) {
                resources.remove(id)
                books.remove(id)
            }
        }
    }

    override fun lookup(id: String): StreamResource? = synchronized(lock) { resources[id] }

    override fun lookupComicPage(bookId: String, pageIndex: Int): StreamResource? {
        val book = synchronized(lock) { books[bookId] } ?: return null
        if (pageIndex !in book.pages.indices) return null
        val page = book.pages[pageIndex]
        return StreamResource(
            id = book.id,
            source = book.source,
            mime = page.mime.ifBlank { "application/octet-stream" },
            name = page.name.ifBlank { "page" },
            archive = null,
            size = page.uncompressedSize,
            inlineData = null,
            comic = ComicPageHandle(book, pageIndex),
        )
    }

    override fun openBody(resource: StreamResource, start: Long, endInclusive: Long): BodyStream {
        val length = (endInclusive - start + 1).coerceAtLeast(0)
        if (length == 0L) return ByteArrayBodyStream(ByteArray(0), 0, 0)
        val inline = resource.inlineData
        if (inline != null) return ByteArrayBodyStream(inline, start, length)
        val comic = resource.comic
        if (comic != null) {
            val underlying = openPlainChecked(resource.source)
            try {
                val slice = resolveComicSlice(underlying, comic)
                return openArchiveBody(underlying, slice, start, length)
            } catch (e: Exception) {
                try {
                    underlying.close()
                } catch (_: Exception) {
                }
                throw when (e) {
                    is IOException -> e
                    is GatewayException -> IOException(e.message, e)
                    else -> IOException(e.message ?: "打开漫画页面失败", e)
                }
            }
        }
        val archive = resource.archive
        return try {
            if (archive == null) {
                RangeSourceBodyStream(openPlainChecked(resource.source), start, length)
            } else {
                openArchiveBody(openPlainChecked(resource.source), archive, start, length)
            }
        } catch (e: GatewayException) {
            throw IOException(e.message, e)
        }
    }

    private fun openArchiveBody(
        underlying: RangeSource,
        archive: ArchiveSlice,
        start: Long,
        length: Long,
    ): BodyStream = when (archive.method) {
        0 -> RangeSourceBodyStream(
            StreamRangeSource(underlying, archive.dataOffset, archive.uncompressedSize),
            start,
            length,
        )
        else -> LimitedBodyStream(
            InflatedArchiveBodyStream(underlying, archive, start),
            length,
        )
    }

    private fun resolveComicSlice(source: RangeSource, handle: ComicPageHandle): ArchiveSlice {
        val page = handle.book.pages[handle.pageIndex]
        var dataOffset = handle.book.dataOffsets[handle.pageIndex]
        if (dataOffset == null) {
            val header = ByteArray(30)
            val got = readFullyAt(source, page.localHeaderOffset, header, 0, 30)
            if (got < 30) throw IOException("归档本地文件头不完整")
            if (readU32LE(header, 0) != 0x04034b50L) throw IOException("归档本地文件头无效")
            val nameLength = readU16LE(header, 26)
            val extraLength = readU16LE(header, 28)
            dataOffset = page.localHeaderOffset + 30 + nameLength + extraLength
            if (dataOffset < 0) throw IOException("归档条目偏移非法")
            handle.book.dataOffsets[handle.pageIndex] = dataOffset
        }
        if (dataOffset > source.size || page.compressedSize > source.size - dataOffset) {
            throw IOException("归档条目越界")
        }
        return ArchiveSlice(dataOffset, page.compressedSize, page.uncompressedSize, page.method)
    }

    private fun readU16LE(bytes: ByteArray, offset: Int): Int =
        (bytes[offset].toInt() and 0xff) or ((bytes[offset + 1].toInt() and 0xff) shl 8)

    private fun readU32LE(bytes: ByteArray, offset: Int): Long =
        (bytes[offset].toLong() and 0xffL) or
            ((bytes[offset + 1].toLong() and 0xffL) shl 8) or
            ((bytes[offset + 2].toLong() and 0xffL) shl 16) or
            ((bytes[offset + 3].toLong() and 0xffL) shl 24)

    private fun openPlainChecked(ref: ProviderRef): RangeSource {
        return try {
            openPlain(ref)
        } catch (e: GatewayException) {
            throw e
        } catch (e: Exception) {
            throw GatewayException("IO_ERROR", e.message ?: "打开文件失败", e)
        }
    }

    private fun readAll(ref: ProviderRef): ByteArray {
        val source = openPlainChecked(ref)
        source.use { src ->
            if (src.size > MAX_TEXT_BYTES) throw GatewayException("INVALID_ARGUMENT", "字幕文件过大（超过 4MB）")
            val out = ByteArray(src.size.toInt())
            val got = readFullyAt(src, 0, out, 0, out.size)
            return if (got == out.size) out else out.copyOf(got)
        }
    }

    @Synchronized
    fun shutdown() {
        server.shutdown()
        synchronized(lock) {
            resources.clear()
            books.clear()
        }
    }

    companion object {
        const val MAX_TEXT_BYTES = 4L * 1024 * 1024
    }
}
