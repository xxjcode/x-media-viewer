package com.xmediaviewer.gateway

import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/**
 * Minimal loopback-only HTTP/1.1 server serving registered stream resources.
 * Supports GET, HEAD, Range (single range) and replies 200 / 206 / 304-less 404 / 405 / 416.
 */
class LoopbackServer(private val access: Access) {
    interface Access {
        fun lookup(id: String): StreamResource?

        fun lookupComicPage(bookId: String, pageIndex: Int): StreamResource? = null

        @Throws(IOException::class)
        fun openBody(resource: StreamResource, start: Long, endInclusive: Long): BodyStream
    }

    private sealed interface StreamTarget {
        data class Stream(val id: String) : StreamTarget
        data class ComicPage(val bookId: String, val pageIndex: Int) : StreamTarget
    }

    @Volatile
    private var serverSocket: ServerSocket? = null

    @Volatile
    private var closed = false
    private var executor: ExecutorService? = null

    @Synchronized
    fun ensureStarted(): Int {
        val existing = serverSocket
        if (existing != null && !existing.isClosed) return existing.localPort
        closed = false
        val socket = ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"))
        serverSocket = socket
        executor = Executors.newCachedThreadPool { r -> Thread(r, "xmv-http").apply { isDaemon = true } }
        Thread({ acceptLoop(socket) }, "xmv-http-accept").apply { isDaemon = true }.start()
        return socket.localPort
    }

    @Synchronized
    fun shutdown() {
        closed = true
        try {
            serverSocket?.close()
        } catch (_: IOException) {
        }
        serverSocket = null
        executor?.shutdownNow()
        executor = null
    }

    private fun acceptLoop(server: ServerSocket) {
        while (!closed && !server.isClosed) {
            val client = try {
                server.accept()
            } catch (e: IOException) {
                if (closed || server.isClosed) break
                continue
            }
            try {
                executor?.execute { handleClient(client) } ?: closeQuietly(client)
            } catch (_: RejectedExecutionException) {
                closeQuietly(client)
            }
        }
    }

    private fun handleClient(client: Socket) {
        try {
            client.soTimeout = 15000
            val input = BufferedInputStream(client.getInputStream())
            val output = BufferedOutputStream(client.getOutputStream())
            val requestLine = readLine(input, 8192)
            if (requestLine.isNullOrEmpty()) return
            var headerBytes = requestLine.length
            val headers = HashMap<String, String>()
            while (true) {
                val line = readLine(input, 8192) ?: return
                if (line.isEmpty()) break
                headerBytes += line.length
                if (headerBytes > 16384) {
                    respondText(output, 431, "Request Header Fields Too Large")
                    return
                }
                val colon = line.indexOf(':')
                if (colon > 0) {
                    headers[line.substring(0, colon).trim().lowercase()] = line.substring(colon + 1).trim()
                }
            }

            val parts = requestLine.split(' ')
            if (parts.size < 2) {
                respondText(output, 400, "Bad Request")
                return
            }
            val method = parts[0].uppercase()
            if (method != "GET" && method != "HEAD") {
                respondText(output, 405, "Method Not Allowed", "Allow: GET, HEAD\r\n")
                return
            }

            val target = parseTarget(parts[1]) ?: return respondText(output, 404, "Not Found")
            val resource = when (target) {
                is StreamTarget.Stream -> access.lookup(target.id)
                is StreamTarget.ComicPage -> access.lookupComicPage(target.bookId, target.pageIndex)
            } ?: return respondText(output, 404, "Not Found")

            if (resource.size <= 0) {
                val head = buildString {
                    append("HTTP/1.1 200 OK\r\n")
                    append("Content-Type: ").append(resource.mime).append("\r\n")
                    append("Content-Length: 0\r\n")
                    append("Accept-Ranges: bytes\r\n")
                    append("Cache-Control: no-store\r\n")
                    append("Connection: close\r\n\r\n")
                }
                output.write(head.toByteArray(Charsets.US_ASCII))
                output.flush()
                return
            }

            when (val range = HttpRange.parse(headers["range"], resource.size)) {
                is RangeResult.Invalid -> {
                    val head = "HTTP/1.1 416 Range Not Satisfiable\r\n" +
                        "Content-Range: bytes */${resource.size}\r\n" +
                        "Content-Length: 0\r\n" +
                        "Accept-Ranges: bytes\r\n" +
                        "Connection: close\r\n\r\n"
                    output.write(head.toByteArray(Charsets.US_ASCII))
                    output.flush()
                    return
                }

                is RangeResult.None -> writeResponse(output, resource, 0, resource.size - 1, false, method, 200)
                is RangeResult.Partial -> writeResponse(output, resource, range.start, range.endInclusive, true, method, 206)
            }
        } catch (_: IOException) {
            // Client went away or timed out; nothing useful to report.
        } catch (_: Exception) {
        } finally {
            closeQuietly(client)
        }
    }

    private fun writeResponse(
        output: BufferedOutputStream,
        resource: StreamResource,
        start: Long,
        endInclusive: Long,
        partial: Boolean,
        method: String,
        status: Int,
    ) {
        val length = endInclusive - start + 1
        val reason = if (status == 206) "Partial Content" else "OK"
        val head = buildString {
            append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\r\n")
            append("Content-Type: ").append(resource.mime).append("\r\n")
            append("Content-Length: ").append(length).append("\r\n")
            append("Accept-Ranges: bytes\r\n")
            if (partial) {
                append("Content-Range: bytes ").append(start).append('-').append(endInclusive)
                    .append('/').append(resource.size).append("\r\n")
            }
            append("Cache-Control: no-store\r\n")
            append("Connection: close\r\n\r\n")
        }
        output.write(head.toByteArray(Charsets.US_ASCII))
        if (method == "GET" && length > 0) {
            val body = access.openBody(resource, start, endInclusive)
            try {
                val buffer = ByteArray(64 * 1024)
                var remaining = length
                while (remaining > 0) {
                    val n = body.read(buffer, 0, minOf(buffer.size.toLong(), remaining).toInt())
                    if (n < 0) break
                    if (n == 0) continue
                    output.write(buffer, 0, n)
                    remaining -= n
                }
            } finally {
                try {
                    body.close()
                } catch (_: IOException) {
                }
            }
        }
        output.flush()
    }

    private fun respondText(output: BufferedOutputStream, status: Int, text: String, extraHeaders: String = "") {
        val body = text.toByteArray(Charsets.UTF_8)
        val head = "HTTP/1.1 $status $text\r\n" +
            "Content-Type: text/plain; charset=utf-8\r\n" +
            "Content-Length: ${body.size}\r\n" +
            extraHeaders +
            "Connection: close\r\n\r\n"
        output.write(head.toByteArray(Charsets.US_ASCII))
        output.write(body)
        output.flush()
    }

    private fun parseTarget(target: String): StreamTarget? {
        val path = target.substringBefore('?')
        if (path.startsWith("/s/")) {
            val rest = path.substring(3)
            val id = rest.substringBefore('/')
            return if (isValidId(id)) StreamTarget.Stream(id) else null
        }
        if (path.startsWith("/c/")) {
            val rest = path.substring(3)
            val slash = rest.indexOf('/')
            if (slash <= 0) return null
            val id = rest.substring(0, slash)
            val indexPart = rest.substring(slash + 1)
            if (!isValidId(id)) return null
            if (indexPart.isEmpty() || indexPart.length > 9 || indexPart.any { it !in '0'..'9' }) {
                return null
            }
            val pageIndex = indexPart.toIntOrNull() ?: return null
            return StreamTarget.ComicPage(id, pageIndex)
        }
        return null
    }

    private fun isValidId(id: String): Boolean {
        if (id.length < 8 || id.length > 64) return false
        for (ch in id) {
            val ok = ch in '0'..'9' || ch in 'a'..'f' || ch in 'A'..'F' || ch == '-'
            if (!ok) return false
        }
        return true
    }

    private fun readLine(input: BufferedInputStream, maxLength: Int): String? {
        val out = ByteArrayOutputStream(128)
        while (true) {
            val b = input.read()
            if (b == -1) return if (out.size() == 0) null else out.toString("UTF-8")
            if (b == '\n'.code) break
            if (b == '\r'.code) continue
            if (out.size() >= maxLength) return null
            out.write(b)
        }
        return out.toString("UTF-8")
    }

    private fun closeQuietly(socket: Socket) {
        try {
            socket.close()
        } catch (_: IOException) {
        }
    }
}
