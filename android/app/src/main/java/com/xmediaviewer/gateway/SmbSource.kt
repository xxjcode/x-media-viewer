package com.xmediaviewer.gateway

import com.hierynomus.msdtyp.AccessMask
import com.hierynomus.msfscc.FileAttributes
import com.hierynomus.msfscc.fileinformation.FileStandardInformation
import com.hierynomus.mssmb2.SMB2CreateDisposition
import com.hierynomus.mssmb2.SMB2ShareAccess
import com.hierynomus.mssmb2.SMBApiException
import com.hierynomus.protocol.transport.TransportException
import com.hierynomus.smbj.common.SMBRuntimeException
import com.hierynomus.smbj.SMBClient
import com.hierynomus.smbj.SmbConfig as SmbjConfig
import com.hierynomus.smbj.auth.AuthenticationContext
import com.hierynomus.smbj.connection.Connection
import com.hierynomus.smbj.session.Session
import com.hierynomus.smbj.share.DiskShare
import com.hierynomus.smbj.share.File as SmbFile
import java.io.IOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.EnumSet
import java.util.concurrent.TimeUnit

/**
 * Parses an optional `DOMAIN\user` identity. Windows 10 Microsoft accounts can be
 * entered as `MicrosoftAccount\you@example.com`; `.\user` is treated as local.
 */
internal fun parseSmbIdentity(raw: String): Pair<String, String?> {
    val trimmed = raw.trim()
    val sep = trimmed.indexOf('\\')
    if (sep <= 0 || sep >= trimmed.length - 1) return trimmed to null
    val domain = trimmed.substring(0, sep)
    val user = trimmed.substring(sep + 1)
    if (user.isEmpty() || user.contains('\\')) return trimmed to null
    return user to if (domain == ".") null else domain
}

/** SMB2/3 client backed by smbj with a small per-config connection pool. */
class SmbSource {
    private class Holder(
        val client: SMBClient,
        val connection: Connection,
        val session: Session,
        val share: DiskShare,
    ) {
        fun closeQuietly() {
            try {
                share.close()
            } catch (_: Exception) {
            }
            try {
                session.close()
            } catch (_: Exception) {
            }
            try {
                connection.close()
            } catch (_: Exception) {
            }
            try {
                client.close()
            } catch (_: Exception) {
            }
        }
    }

    private val pool = object : LinkedHashMap<String, Holder>(8, 0.75f, true) {}
    private val lock = Any()

    private fun poolKey(config: SmbConfig): String {
        val (user, domain) = parseSmbIdentity(config.username)
        val base =
            "${config.host}|${config.port}|${domain ?: ""}|${user}|${config.anonymous}|${config.share}"
        return base + "|" + sha256Hex(config.password)
    }

    private fun acquire(config: SmbConfig): Holder {
        val key = poolKey(config)
        synchronized(lock) {
            val existing = pool[key]
            if (existing != null && existing.connection.isConnected && existing.share.isConnected) {
                return existing
            }
            if (existing != null) {
                pool.remove(key)
                existing.closeQuietly()
            }
            val holder = openHolder(config)
            pool[key] = holder
            return holder
        }
    }

    /** Evicts the pool entry only if it still points at the failing holder. */
    private fun evict(config: SmbConfig, holder: Holder) {
        val key = poolKey(config)
        val removed = synchronized(lock) {
            if (pool[key] === holder) pool.remove(key) else null
        }
        removed?.closeQuietly()
    }

    private fun openHolder(config: SmbConfig): Holder {
        val client = SMBClient(
            SmbjConfig.builder()
                .withTimeout(15, TimeUnit.SECONDS)
                .withSoTimeout(20000)
                .build()
        )
        var connection: Connection? = null
        var session: Session? = null
        var share: DiskShare? = null
        try {
            connection = try {
                client.connect(config.host, config.port)
            } catch (e: Exception) {
                throw mapConnect(e)
            }
            val auth = if (config.anonymous) {
                AuthenticationContext.anonymous()
            } else {
                val (user, domain) = parseSmbIdentity(config.username)
                AuthenticationContext(user, config.password.toCharArray(), domain)
            }
            session = try {
                connection.authenticate(auth)
            } catch (e: Exception) {
                if (config.anonymous) {
                    try {
                        connection.authenticate(AuthenticationContext.guest())
                    } catch (e2: Exception) {
                        throw mapAuth(e2)
                    }
                } else {
                    throw mapAuth(e)
                }
            }
            val rawShare = try {
                session.connectShare(config.share)
            } catch (e: Exception) {
                throw mapShare(e)
            }
            if (rawShare !is DiskShare) {
                try {
                    rawShare.close()
                } catch (_: Exception) {
                }
                throw GatewayException("SMB_SHARE_NOT_FOUND", "共享不存在或不是磁盘共享")
            }
            share = rawShare
            return Holder(client, connection, session, rawShare)
        } catch (e: Exception) {
            try {
                share?.close()
            } catch (_: Exception) {
            }
            try {
                session?.close()
            } catch (_: Exception) {
            }
            try {
                connection?.close()
            } catch (_: Exception) {
            }
            try {
                client.close()
            } catch (_: Exception) {
            }
            throw if (e is GatewayException) e else GatewayException("SMB_ERROR", e.message ?: "SMB 连接失败", e)
        }
    }

    private fun <T> withShare(config: SmbConfig, block: (DiskShare) -> T): T {
        var attempt = 0
        while (true) {
            val holder = acquire(config)
            try {
                return block(holder.share)
            } catch (e: GatewayException) {
                if (attempt == 0 && isTransportFailure(e)) {
                    evict(config, holder)
                    attempt++
                    continue
                }
                throw e
            } catch (e: Exception) {
                if (attempt == 0 && isTransportFailure(e)) {
                    evict(config, holder)
                    attempt++
                    continue
                }
                throw mapOperationError(e)
            }
        }
    }

    private fun isTransportFailure(e: Throwable): Boolean {
        var cur: Throwable? = e
        while (cur != null) {
            if (cur is SMBApiException) {
                val status = cur.statusCode
                if (status == STATUS_NETWORK_SESSION_EXPIRED ||
                    status == STATUS_NETWORK_NAME_DELETED ||
                    status == STATUS_USER_SESSION_DELETED ||
                    status == STATUS_CONNECTION_DISCONNECTED
                ) {
                    return true
                }
            } else if (cur is IOException || cur is TransportException) {
                return true
            } else if (cur is SMBRuntimeException) {
                // Non-API smbj runtime errors (e.g. "DiskShare has already been closed").
                return true
            }
            cur = cur.cause
        }
        return false
    }

    private fun rootPathOrEmpty(config: SmbConfig): String = PathRules.normalizeRelative(config.rootPath)

    fun testConnection(config: SmbConfig) {
        val root = rootPathOrEmpty(config)
        val holder = openHolder(config)
        try {
            holder.share.list(root)
        } catch (e: Exception) {
            val status = statusCodeOf(e)
            if (status == STATUS_OBJECT_NAME_NOT_FOUND ||
                status == STATUS_OBJECT_PATH_NOT_FOUND ||
                status == STATUS_NO_SUCH_FILE ||
                status == STATUS_NOT_A_DIRECTORY ||
                status == STATUS_BAD_NETWORK_NAME
            ) {
                throw GatewayException("SMB_ROOT_NOT_FOUND", "根路径不存在或不是目录", e)
            }
            throw mapOperationError(e)
        } finally {
            holder.closeQuietly()
        }
    }

    fun list(config: SmbConfig, rawPath: String): List<DirEntryInfo> {
        val path = PathRules.normalizeRelative(rawPath)
        return withShare(config) { share ->
            val entries = try {
                share.list(path)
            } catch (e: Exception) {
                throw mapOperationError(e)
            }
            val result = ArrayList<DirEntryInfo>(entries.size)
            for (info in entries) {
                val name = info.fileName
                if (!PathRules.isSafeName(name)) continue
                val isDir = (info.fileAttributes and FileAttributes.FILE_ATTRIBUTE_DIRECTORY.value) != 0L
                result.add(
                    DirEntryInfo(
                        name = name,
                        path = PathRules.joinRelative(path, name),
                        isDirectory = isDir,
                        size = if (isDir) 0L else info.endOfFile,
                        mtime = info.lastWriteTime.toEpochMillis(),
                    )
                )
            }
            result
        }
    }

    fun stat(config: SmbConfig, rawPath: String): StatInfo {
        val path = PathRules.normalizeRelative(rawPath)
        return withShare(config) { share ->
            if (path.isEmpty()) {
                StatInfo(true, true, 0, 0)
            } else {
                try {
                    val info = share.getFileInformation(path)
                    val std = info.getStandardInformation()
                    val basic = info.getBasicInformation()
                    val mtime = try {
                        basic?.getLastWriteTime()?.toEpochMillis() ?: 0L
                    } catch (_: Exception) {
                        0L
                    }
                    StatInfo(true, std.isDirectory, std.endOfFile, mtime)
                } catch (e: Exception) {
                    if (isNotFoundCode(statusCodeOf(e))) StatInfo(false, false, 0, 0) else throw mapOperationError(e)
                }
            }
        }
    }

    fun readRange(config: SmbConfig, rawPath: String, offset: Long, length: Int): ByteArray {
        if (offset < 0) throw GatewayException("INVALID_ARGUMENT", "偏移量不能为负")
        if (length <= 0 || length > MAX_SINGLE_RANGE) throw GatewayException("INVALID_ARGUMENT", "读取长度非法")
        val path = PathRules.normalizeRelative(rawPath)
        return withShare(config) { share ->
            val file = openSmbFile(share, path)
            try {
                readAt(file, offset, length)
            } finally {
                file.close()
            }
        }
    }

    fun readRangesAt(config: SmbConfig, rawPath: String, offsets: LongArray, length: Int): List<ByteArray> {
        if (offsets.isEmpty()) return emptyList()
        if (offsets.size > MAX_BATCH_COUNT) throw GatewayException("INVALID_ARGUMENT", "批量读取数量过多")
        if (length <= 0 || length > MAX_BATCH_RANGE) throw GatewayException("INVALID_ARGUMENT", "读取长度非法")
        if (offsets.any { it < 0 }) throw GatewayException("INVALID_ARGUMENT", "偏移量不能为负")
        val path = PathRules.normalizeRelative(rawPath)
        return withShare(config) { share ->
            val file = openSmbFile(share, path)
            try {
                val result = ArrayList<ByteArray>(offsets.size)
                for (off in offsets) {
                    result.add(readAt(file, off, length))
                }
                result
            } finally {
                file.close()
            }
        }
    }

    fun sizeOf(config: SmbConfig, rawPath: String): Long {
        val path = PathRules.normalizeRelative(rawPath)
        return withShare(config) { share ->
            val file = openSmbFile(share, path)
            try {
                file.getFileInformation(FileStandardInformation::class.java).endOfFile
            } finally {
                file.close()
            }
        }
    }

    fun openRangeSource(config: SmbConfig, rawPath: String): RangeSource {
        val path = PathRules.normalizeRelative(rawPath)
        return withShare(config) { share ->
            val file = openSmbFile(share, path)
            val size = try {
                file.getFileInformation(FileStandardInformation::class.java).endOfFile
            } catch (e: Exception) {
                try {
                    file.close()
                } catch (_: Exception) {
                }
                throw mapOperationError(e)
            }
            SmbRangeSource(file, size)
        }
    }

    fun closeAll() {
        val holders = synchronized(lock) {
            val copy = pool.values.toList()
            pool.clear()
            copy
        }
        holders.forEach { it.closeQuietly() }
    }

    private fun openSmbFile(share: DiskShare, path: String): SmbFile {
        if (path.isEmpty()) throw GatewayException("INVALID_ARGUMENT", "文件路径不能为空")
        return try {
            share.openFile(
                path,
                EnumSet.of(AccessMask.GENERIC_READ),
                null,
                SMB2ShareAccess.ALL,
                SMB2CreateDisposition.FILE_OPEN,
                null,
            )
        } catch (e: Exception) {
            throw mapOperationError(e)
        }
    }

    private fun readAt(file: SmbFile, offset: Long, maxLength: Int): ByteArray {
        val out = ByteArray(maxLength)
        var filled = 0
        while (filled < maxLength) {
            val chunk = minOf(maxLength - filled, READ_CHUNK)
            val n = file.read(out, offset + filled, filled, chunk)
            if (n < 0) break
            if (n == 0) break
            filled += n
        }
        return if (filled == maxLength) out else out.copyOf(filled)
    }

    private fun statusCodeOf(e: Throwable): Long? {
        var cur: Throwable? = e
        while (cur != null) {
            if (cur is SMBApiException) return cur.statusCode
            cur = cur.cause
        }
        return null
    }

    private fun isNotFoundCode(status: Long?): Boolean =
        status == STATUS_OBJECT_NAME_NOT_FOUND ||
            status == STATUS_OBJECT_PATH_NOT_FOUND ||
            status == STATUS_NO_SUCH_FILE

    private fun mapConnect(e: Exception): GatewayException = when (e) {
        is GatewayException -> e
        is UnknownHostException, is ConnectException, is NoRouteToHostException, is SocketTimeoutException ->
            GatewayException("SMB_UNREACHABLE", "无法连接服务器，请检查地址、端口与网络", e)
        is IOException -> GatewayException("SMB_UNREACHABLE", "无法连接服务器，请检查地址、端口与网络", e)
        else -> GatewayException("SMB_UNREACHABLE", e.message ?: "无法连接服务器", e)
    }

    private fun mapAuth(e: Exception): GatewayException {
        val status = statusCodeOf(e)
        if (status == STATUS_LOGON_FAILURE ||
            status == STATUS_ACCESS_DENIED ||
            status == STATUS_ACCOUNT_DISABLED ||
            status == STATUS_ACCOUNT_RESTRICTION ||
            status == STATUS_ACCOUNT_LOCKED_OUT ||
            status == STATUS_PASSWORD_EXPIRED ||
            status == STATUS_WRONG_PASSWORD ||
            status == STATUS_NO_SUCH_USER ||
            status == STATUS_PASSWORD_MUST_CHANGE
        ) {
            return GatewayException("SMB_AUTH_FAILED", "用户名或密码错误，请检查后重试", e)
        }
        if (isTransportFailure(e)) {
            return GatewayException("SMB_UNREACHABLE", "无法连接服务器，请检查地址、端口与网络", e)
        }
        return GatewayException("SMB_AUTH_FAILED", e.message ?: "认证失败", e)
    }

    private fun mapShare(e: Exception): GatewayException {
        val status = statusCodeOf(e)
        if (status == STATUS_BAD_NETWORK_NAME ||
            status == STATUS_OBJECT_NAME_NOT_FOUND ||
            status == STATUS_OBJECT_PATH_NOT_FOUND ||
            status == STATUS_ACCESS_DENIED
        ) {
            return GatewayException("SMB_SHARE_NOT_FOUND", "共享不存在或当前账号无权访问", e)
        }
        if (isTransportFailure(e) && status == null) {
            return GatewayException("SMB_UNREACHABLE", "无法连接服务器，请检查地址、端口与网络", e)
        }
        return GatewayException("SMB_ERROR", e.message ?: "无法访问共享", e)
    }

    private fun mapOperationError(e: Exception): GatewayException {
        if (e is GatewayException) return e
        val status = statusCodeOf(e)
        return when {
            isNotFoundCode(status) -> GatewayException("NOT_FOUND", "文件或目录不存在", e)
            status == STATUS_ACCESS_DENIED -> GatewayException("SMB_ERROR", "无权访问该共享路径", e)
            status == STATUS_BAD_NETWORK_NAME -> GatewayException("SMB_SHARE_NOT_FOUND", "共享不存在或当前账号无权访问", e)
            else -> GatewayException("SMB_ERROR", e.message ?: "SMB 操作失败", e)
        }
    }

    private class SmbRangeSource(private val file: SmbFile, override val size: Long) : RangeSource {
        override fun readAt(offset: Long, buffer: ByteArray, bufferOffset: Int, length: Int): Int {
            if (offset < 0 || offset >= size) return -1
            val want = minOf(length.toLong(), size - offset, READ_CHUNK.toLong()).toInt()
            if (want <= 0) return -1
            val n = try {
                file.read(buffer, offset, bufferOffset, want)
            } catch (e: Exception) {
                throw IOException(e.message ?: "SMB 读取失败", e)
            }
            return if (n < 0) -1 else n
        }

        override fun close() {
            try {
                file.close()
            } catch (_: Exception) {
            }
        }
    }

    companion object {
        private const val READ_CHUNK = 64 * 1024
        private const val MAX_SINGLE_RANGE = 8 * 1024 * 1024
        private const val MAX_BATCH_RANGE = 1024 * 1024
        private const val MAX_BATCH_COUNT = 4096

        private const val STATUS_NO_SUCH_FILE = 0xC000000FL
        private const val STATUS_ACCESS_DENIED = 0xC0000022L
        private const val STATUS_OBJECT_NAME_NOT_FOUND = 0xC0000034L
        private const val STATUS_OBJECT_PATH_NOT_FOUND = 0xC000003AL
        private const val STATUS_NO_SUCH_USER = 0xC0000064L
        private const val STATUS_WRONG_PASSWORD = 0xC000006AL
        private const val STATUS_LOGON_FAILURE = 0xC000006DL
        private const val STATUS_ACCOUNT_RESTRICTION = 0xC000006EL
        private const val STATUS_PASSWORD_EXPIRED = 0xC0000071L
        private const val STATUS_ACCOUNT_DISABLED = 0xC0000072L
        private const val STATUS_PASSWORD_MUST_CHANGE = 0xC0000224L
        private const val STATUS_ACCOUNT_LOCKED_OUT = 0xC0000234L
        private const val STATUS_BAD_NETWORK_NAME = 0xC00000CCL
        private const val STATUS_NOT_A_DIRECTORY = 0xC0000103L
        private const val STATUS_USER_SESSION_DELETED = 0xC0000203L
        private const val STATUS_CONNECTION_DISCONNECTED = 0xC000020CL
        private const val STATUS_NETWORK_SESSION_EXPIRED = 0xC000035CL
        private const val STATUS_NETWORK_NAME_DELETED = 0xC00000C9L
    }
}
