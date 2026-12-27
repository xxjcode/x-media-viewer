package com.xmediaviewer.gateway

import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.file.Files
import java.util.zip.Deflater
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class StreamingTest {
    private lateinit var dir: java.io.File
    private lateinit var manager: StreamManager
    private lateinit var textFile: java.io.File

    @Before
    fun setUp() {
        dir = Files.createTempDirectory("xmv-stream-test").toFile()
        textFile = java.io.File(dir, "sample.txt")
        textFile.writeText("0123456789")
        manager = StreamManager(
            resolveSize = { (it as ProviderRef.Local).let { ref -> java.io.File(ref.path).length() } },
            openPlain = { LocalRangeSource((it as ProviderRef.Local).path) },
        )
    }

    @After
    fun tearDown() {
        manager.shutdown()
        dir.deleteRecursively()
    }

    private fun get(url: String, headers: Map<String, String> = emptyMap(), method: String = "GET"): Triple<Int, Map<String, String>, ByteArray> {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 3000
        conn.readTimeout = 5000
        headers.forEach { (k, v) -> conn.setRequestProperty(k, v) }
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val body = stream?.use { it.readBytes() } ?: ByteArray(0)
        val respHeaders = HashMap<String, String>()
        for ((key, values) in conn.headerFields) {
            if (key != null) respHeaders[key.lowercase()] = values.joinToString(",")
        }
        conn.disconnect()
        return Triple(code, respHeaders, body)
    }

    private fun registerLocal(file: java.io.File, mime: String = "text/plain", textConversion: String? = null): StreamInfo {
        val list = manager.register(
            listOf(
                StreamRequest(
                    source = ProviderRef.Local(file.absolutePath),
                    mime = mime,
                    name = file.name,
                    archive = null,
                    textConversion = textConversion,
                )
            )
        )
        return list.single()
    }

    @Test
    fun servesFullAndPartialRanges() {
        val info = registerLocal(textFile)
        assertTrue(info.url.startsWith("http://127.0.0.1:"))

        val (code, headers, body) = get(info.url)
        assertEquals(200, code)
        assertEquals("10", headers["content-length"])
        assertEquals("bytes", headers["accept-ranges"])
        assertArrayEquals("0123456789".toByteArray(), body)

        val (c206, h206, b206) = get(info.url, mapOf("Range" to "bytes=2-5"))
        assertEquals(206, c206)
        assertEquals("bytes 2-5/10", h206["content-range"])
        assertEquals("4", h206["content-length"])
        assertArrayEquals("2345".toByteArray(), b206)

        val (suffixCode, _, suffixBody) = get(info.url, mapOf("Range" to "bytes=-3"))
        assertEquals(206, suffixCode)
        assertArrayEquals("789".toByteArray(), suffixBody)

        val (rangeOpenCode, rangeHeaders, rangeOpenBody) = get(info.url, mapOf("Range" to "bytes=5-"))
        assertEquals(206, rangeOpenCode)
        assertEquals("bytes 5-9/10", rangeHeaders["content-range"])
        assertArrayEquals("56789".toByteArray(), rangeOpenBody)

        val (invalidCode, invalidHeaders, invalidBody) = get(info.url, mapOf("Range" to "bytes=50-"))
        assertEquals(416, invalidCode)
        assertEquals("bytes */10", invalidHeaders["content-range"])
        assertEquals(0, invalidBody.size)

        val (headCode, headHeaders, headBody) = get(info.url, method = "HEAD")
        assertEquals(200, headCode)
        assertEquals("10", headHeaders["content-length"])
        assertEquals(0, headBody.size)
    }

    @Test
    fun unknownStreamReturns404() {
        manager.ensureStarted()
        val port = manager.ensureStarted()
        val (code, _, _) = get("http://127.0.0.1:$port/s/00000000-0000-0000-0000-000000000000/x")
        assertEquals(404, code)
    }

    @Test
    fun servesStoredAndDeflatedArchiveSlicesWithRange() {
        val content = "hello zip world, 你好世界!".repeat(20).toByteArray()
        val deflatedZip = buildSingleEntryZip("page.txt", content, deflated = true)
        val zipFile = java.io.File(dir, "test.zip").apply { writeBytes(deflatedZip) }

        val deflatedReq = StreamRequest(
            source = ProviderRef.Local(zipFile.absolutePath),
            mime = "text/plain",
            name = "page.txt",
            archive = ArchiveSlice(
                dataOffset = 30L + "page.txt".length,
                compressedSize = deflatedCompressedSize,
                uncompressedSize = content.size.toLong(),
                method = 8,
            ),
            textConversion = null,
        )
        val deflatedInfo = manager.register(listOf(deflatedReq)).single()
        val full = get(deflatedInfo.url)
        assertEquals(200, full.first)
        assertArrayEquals(content, full.third)

        val part = get(deflatedInfo.url, mapOf("Range" to "bytes=10-39"))
        assertEquals(206, part.first)
        assertEquals("bytes 10-39/${content.size}", part.second["content-range"])
        assertArrayEquals(content.copyOfRange(10, 40), part.third)

        val storedZip = buildSingleEntryZip("stored.txt", content, deflated = false)
        val storedFile = java.io.File(dir, "stored.zip").apply { writeBytes(storedZip) }
        val storedReq = StreamRequest(
            source = ProviderRef.Local(storedFile.absolutePath),
            mime = "text/plain",
            name = "stored.txt",
            archive = ArchiveSlice(
                dataOffset = 30L + "stored.txt".length,
                compressedSize = content.size.toLong(),
                uncompressedSize = content.size.toLong(),
                method = 0,
            ),
            textConversion = null,
        )
        val storedInfo = manager.register(listOf(storedReq)).single()
        val storedPart = get(storedInfo.url, mapOf("Range" to "bytes=5-14"))
        assertEquals(206, storedPart.first)
        assertArrayEquals(content.copyOfRange(5, 15), storedPart.third)
    }

    @Test
    fun servesComicPagesThroughSingleBookResourceWithoutPerPageLimit() {
        val content = "comic page content, 第1页!".repeat(100).toByteArray()
        val deflatedZip = buildSingleEntryZip("001.jpg", content, deflated = true)
        val zipFile = java.io.File(dir, "large.cbz").apply { writeBytes(deflatedZip) }
        val page = ComicPageSpec(
            name = "001.jpg",
            mime = "image/jpeg",
            localHeaderOffset = 0,
            compressedSize = deflatedCompressedSize,
            uncompressedSize = content.size.toLong(),
            method = 8,
        )
        val info = manager.registerComic(
            ProviderRef.Local(zipFile.absolutePath),
            List(1100) { page },
        )
        assertEquals(1100, info.pageCount)
        assertTrue(info.baseUrl.endsWith("/c/${info.id}"))

        val full = get("${info.baseUrl}/1099")
        assertEquals(200, full.first)
        assertArrayEquals(content, full.third)

        val part = get("${info.baseUrl}/1099", mapOf("Range" to "bytes=10-39"))
        assertEquals(206, part.first)
        assertArrayEquals(content.copyOfRange(10, 40), part.third)

        val head = get("${info.baseUrl}/0", method = "HEAD")
        assertEquals(200, head.first)
        assertEquals(content.size.toString(), head.second["content-length"])

        val outOfRange = get("${info.baseUrl}/1100")
        assertEquals(404, outOfRange.first)

        manager.release(listOf(info.id))
        val released = get("${info.baseUrl}/0")
        assertEquals(404, released.first)
    }

    @Test
    fun convertsSubtitleEncodingsToUtf8() {
        val text = "1\n00:00:01,000 --> 00:00:03,000\n你好，字幕！\n"
        val gbk = java.nio.charset.Charset.forName("GBK").let { cs ->
            val encoder = cs.newEncoder()
            val buf = encoder.encode(java.nio.CharBuffer.wrap(text))
            ByteArray(buf.remaining()).also { buf.get(it) }
        }
        val utf8Bom = byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte()) + text.toByteArray(Charsets.UTF_8)
        val utf16le = byteArrayOf(0xFF.toByte(), 0xFE.toByte()) + text.toByteArray(Charsets.UTF_16LE)
        val utf16be = byteArrayOf(0xFE.toByte(), 0xFF.toByte()) + text.toByteArray(Charsets.UTF_16BE)

        assertArrayEquals(text.toByteArray(Charsets.UTF_8), TextCharset.toUtf8(gbk))
        assertArrayEquals(text.toByteArray(Charsets.UTF_8), TextCharset.toUtf8(utf8Bom))
        assertArrayEquals(text.toByteArray(Charsets.UTF_8), TextCharset.toUtf8(utf16le))
        assertArrayEquals(text.toByteArray(Charsets.UTF_8), TextCharset.toUtf8(utf16be))
        assertArrayEquals(text.toByteArray(Charsets.UTF_8), TextCharset.toUtf8(text.toByteArray(Charsets.UTF_8)))

        val gbkFile = java.io.File(dir, "sub.srt").apply { writeBytes(gbk) }
        val info = registerLocal(gbkFile, mime = "application/x-subrip", textConversion = "auto-utf8")
        val served = get(info.url)
        assertEquals(200, served.first)
        assertEquals("application/x-subrip", served.second["content-type"])
        assertArrayEquals(text.toByteArray(Charsets.UTF_8), served.third)
    }

    @Test
    fun releaseMakesStreamUnavailable() {
        val info = registerLocal(textFile)
        manager.release(listOf(info.id))
        val (code, _, _) = get(info.url)
        assertEquals(404, code)
    }

    private var deflatedCompressedSize: Long = 0

    /** Builds a minimal single-entry ZIP (local header + data + central directory + EOCD). */
    private fun buildSingleEntryZip(name: String, data: ByteArray, deflated: Boolean): ByteArray {
        val nameBytes = name.toByteArray(Charsets.UTF_8)
        val payload: ByteArray
        val method: Int
        val crc = java.util.zip.CRC32().apply { update(data) }.value
        if (deflated) {
            val deflater = Deflater(Deflater.DEFAULT_COMPRESSION, true)
            deflater.setInput(data)
            deflater.finish()
            val out = ByteArrayOutputStream()
            val buf = ByteArray(4096)
            while (!deflater.finished()) {
                val n = deflater.deflate(buf)
                out.write(buf, 0, n)
            }
            deflater.end()
            payload = out.toByteArray()
            method = 8
            deflatedCompressedSize = payload.size.toLong()
        } else {
            payload = data
            method = 0
        }
        val out = ByteArrayOutputStream()
        val local = ByteBuffer.allocate(30).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        local.putInt(0x04034b50)
        local.putShort(20)
        local.putShort(0x0800)
        local.putShort(method.toShort())
        local.putShort(0)
        local.putShort(0)
        local.putInt(crc.toInt())
        local.putInt(payload.size)
        local.putInt(data.size)
        local.putShort(nameBytes.size.toShort())
        local.putShort(0)
        out.write(local.array())
        out.write(nameBytes)
        out.write(payload)
        val centralOffset = out.size()
        val central = ByteBuffer.allocate(46).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        central.putInt(0x02014b50)
        central.putShort(20)
        central.putShort(20)
        central.putShort(0x0800)
        central.putShort(method.toShort())
        central.putShort(0)
        central.putShort(0)
        central.putInt(crc.toInt())
        central.putInt(payload.size)
        central.putInt(data.size)
        central.putShort(nameBytes.size.toShort())
        central.putShort(0)
        central.putShort(0)
        central.putShort(0)
        central.putShort(0)
        central.putInt(0)
        central.putInt(0)
        out.write(central.array())
        out.write(nameBytes)
        val centralSize = out.size() - centralOffset
        val eocd = ByteBuffer.allocate(22).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        eocd.putInt(0x06054b50)
        eocd.putShort(0)
        eocd.putShort(0)
        eocd.putShort(1)
        eocd.putShort(1)
        eocd.putInt(centralSize)
        eocd.putInt(centralOffset)
        eocd.putShort(0)
        out.write(eocd.array())
        return out.toByteArray()
    }
}
