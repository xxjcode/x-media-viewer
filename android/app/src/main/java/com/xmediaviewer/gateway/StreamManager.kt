package com.xmediaviewer.gateway

import java.io.IOException
import java.util.UUID

data class StreamResource(
    val id: String,
    val source: ProviderRef,
    val mime: String,
    val name: String,
    val archive: ArchiveSlice?,
    val size: Long,
    val inlineData: ByteArray?,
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
                    if (resources.size + 1 > maxResources) {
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
            for (id in ids) resources.remove(id)
        }
    }

    override fun lookup(id: String): StreamResource? = synchronized(lock) { resources[id] }

    override fun openBody(resource: StreamResource, start: Long, endInclusive: Long): BodyStream {
        val length = (endInclusive - start + 1).coerceAtLeast(0)
        if (length == 0L) return ByteArrayBodyStream(ByteArray(0), 0, 0)
        val inline = resource.inlineData
        if (inline != null) return ByteArrayBodyStream(inline, start, length)
        val archive = resource.archive
        return try {
            when {
                archive == null -> RangeSourceBodyStream(openPlainChecked(resource.source), start, length)
                archive.method == 0 -> {
                    val underlying = openPlainChecked(resource.source)
                    val sliced = StreamRangeSource(underlying, archive.dataOffset, archive.uncompressedSize)
                    RangeSourceBodyStream(sliced, start, length)
                }
                else -> {
                    val underlying = openPlainChecked(resource.source)
                    LimitedBodyStream(InflatedArchiveBodyStream(underlying, archive, start), length)
                }
            }
        } catch (e: GatewayException) {
            throw IOException(e.message, e)
        }
    }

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
        synchronized(lock) { resources.clear() }
    }

    companion object {
        const val MAX_TEXT_BYTES = 4L * 1024 * 1024
    }
}
