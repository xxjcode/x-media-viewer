package com.xmediaviewer.gateway

/** Error carrying a stable machine code that JS maps to user-facing text. */
class GatewayException(val code: String, message: String, cause: Throwable? = null) : Exception(message, cause)

data class SmbConfig(
    val host: String,
    val port: Int,
    val username: String,
    val password: String,
    val anonymous: Boolean,
    val share: String,
    val rootPath: String = "",
)

sealed class ProviderRef {
    data class Local(val path: String) : ProviderRef()
    data class Smb(val config: SmbConfig, val path: String) : ProviderRef()
}

data class DirEntryInfo(
    val name: String,
    val path: String,
    val isDirectory: Boolean,
    val size: Long,
    val mtime: Long,
)

data class StatInfo(
    val exists: Boolean,
    val isDirectory: Boolean,
    val size: Long,
    val mtime: Long,
)

data class ArchiveSlice(
    val dataOffset: Long,
    val compressedSize: Long,
    val uncompressedSize: Long,
    val method: Int,
)

data class StreamRequest(
    val source: ProviderRef,
    val mime: String,
    val name: String,
    val archive: ArchiveSlice?,
    val textConversion: String?,
)

data class StreamInfo(val id: String, val url: String, val size: Long)

data class ComicPageSpec(
    val name: String,
    val mime: String,
    val localHeaderOffset: Long,
    val compressedSize: Long,
    val uncompressedSize: Long,
    val method: Int,
)

data class ComicBookInfo(val id: String, val baseUrl: String, val pageCount: Int)

data class LocalRoot(val path: String, val kind: String)

/** Path helpers shared by local and SMB sources. All returned paths are normalized. */
object PathRules {
    private const val MAX_DEPTH = 256

    fun normalizeRelative(raw: String?): String {
        if (raw.isNullOrEmpty()) return ""
        if (raw.indexOf('\u0000') >= 0) throw GatewayException("INVALID_ARGUMENT", "路径包含非法字符")
        val replaced = raw.replace('\\', '/')
        val parts = ArrayList<String>()
        for (part in replaced.split('/')) {
            if (part.isEmpty() || part == ".") continue
            if (part == "..") throw GatewayException("INVALID_ARGUMENT", "路径不能包含 ..")
            parts.add(part)
            if (parts.size > MAX_DEPTH) throw GatewayException("INVALID_ARGUMENT", "路径层级过深")
        }
        return parts.joinToString("/")
    }

    fun normalizeLocal(raw: String): String {
        if (raw.isEmpty() || !raw.startsWith("/")) throw GatewayException("INVALID_ARGUMENT", "本地路径必须为绝对路径")
        if (raw.indexOf('\u0000') >= 0) throw GatewayException("INVALID_ARGUMENT", "路径包含非法字符")
        val parts = ArrayList<String>()
        for (part in raw.split('/')) {
            if (part.isEmpty() || part == ".") continue
            if (part == "..") throw GatewayException("INVALID_ARGUMENT", "路径不能包含 ..")
            parts.add(part)
        }
        return "/" + parts.joinToString("/")
    }

    fun joinRelative(parent: String, name: String): String = if (parent.isEmpty()) name else "$parent/$name"

    fun isSafeName(name: String): Boolean =
        name.isNotEmpty() && name != "." && name != ".." &&
            name.indexOf('/') < 0 && name.indexOf('\\') < 0 && name.indexOf('\u0000') < 0

    fun parentRelative(path: String): String {
        val norm = normalizeRelative(path)
        val idx = norm.lastIndexOf('/')
        return if (idx < 0) "" else norm.substring(0, idx)
    }

    fun baseName(path: String): String = path.substringAfterLast('/')
}
