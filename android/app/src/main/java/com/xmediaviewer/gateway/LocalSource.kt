package com.xmediaviewer.gateway

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import java.io.File

/** Local device filesystem access with Android all-files permission handling. */
class LocalSource(private val context: Context) {
    private val externalRoot: String by lazy { Environment.getExternalStorageDirectory().absolutePath.trimEnd('/') }
    private val appPrivatePrefixes: List<String> by lazy {
        listOfNotNull(
            context.getExternalFilesDir(null)?.absolutePath,
            context.getExternalCacheDir()?.absolutePath,
            context.filesDir?.absolutePath,
        ).map { it.trimEnd('/') }
    }

    fun hasAllFilesAccess(): Boolean =
        if (Build.VERSION.SDK_INT >= 30) {
            Environment.isExternalStorageManager()
        } else {
            context.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
        }

    fun localRoots(): List<LocalRoot> {
        val roots = ArrayList<LocalRoot>()
        roots.add(LocalRoot(externalRoot, "storage"))
        val appDir = (context.getExternalFilesDir(null) ?: context.filesDir)?.absolutePath
        if (!appDir.isNullOrEmpty()) roots.add(LocalRoot(appDir, "app"))
        return roots
    }

    private fun isUnder(path: String, prefix: String): Boolean = path == prefix || path.startsWith("$prefix/")

    private fun ensureReadAccess(path: String) {
        if (!isUnder(path, externalRoot)) return
        if (appPrivatePrefixes.any { isUnder(path, it) }) return
        if (!hasAllFilesAccess()) {
            throw GatewayException("PERMISSION_DENIED", "需要“所有文件访问”权限才能浏览设备存储")
        }
    }

    fun list(rawPath: String): List<DirEntryInfo> {
        val path = PathRules.normalizeLocal(rawPath)
        ensureReadAccess(path)
        val file = File(path)
        if (!file.exists()) throw GatewayException("NOT_FOUND", "目录不存在")
        if (!file.isDirectory) throw GatewayException("INVALID_ARGUMENT", "不是目录")
        val children = try {
            file.listFiles()
        } catch (e: SecurityException) {
            throw GatewayException("PERMISSION_DENIED", "没有读取该目录的权限", e)
        }
        if (children == null) {
            if (!file.canRead()) throw GatewayException("PERMISSION_DENIED", "没有读取该目录的权限")
            throw GatewayException("IO_ERROR", "无法读取目录")
        }
        val result = ArrayList<DirEntryInfo>(children.size)
        for (child in children) {
            val name = child.name
            if (!PathRules.isSafeName(name)) continue
            val isDir = child.isDirectory
            result.add(
                DirEntryInfo(
                    name = name,
                    path = PathRules.normalizeLocal(child.absolutePath),
                    isDirectory = isDir,
                    size = if (isDir) 0L else child.length(),
                    mtime = child.lastModified(),
                )
            )
        }
        return result
    }

    fun stat(rawPath: String): StatInfo {
        val path = PathRules.normalizeLocal(rawPath)
        ensureReadAccess(path)
        val file = File(path)
        if (!file.exists()) return StatInfo(false, false, 0, 0)
        return StatInfo(true, file.isDirectory, if (file.isDirectory) 0 else file.length(), file.lastModified())
    }

    fun readRange(rawPath: String, offset: Long, length: Int): ByteArray {
        if (offset < 0) throw GatewayException("INVALID_ARGUMENT", "偏移量不能为负")
        if (length <= 0 || length > MAX_SINGLE_RANGE) throw GatewayException("INVALID_ARGUMENT", "读取长度非法")
        val path = PathRules.normalizeLocal(rawPath)
        ensureReadAccess(path)
        val source = openRangeSource(path)
        source.use { src ->
            if (offset >= src.size) return ByteArray(0)
            val want = minOf(length.toLong(), src.size - offset).toInt()
            val out = ByteArray(want)
            val got = readFullyAt(src, offset, out, 0, want)
            return if (got == want) out else out.copyOf(got)
        }
    }

    fun readRangesAt(rawPath: String, offsets: LongArray, length: Int): List<ByteArray> {
        if (offsets.isEmpty()) return emptyList()
        if (offsets.size > MAX_BATCH_COUNT) throw GatewayException("INVALID_ARGUMENT", "批量读取数量过多")
        if (length <= 0 || length > MAX_BATCH_RANGE) throw GatewayException("INVALID_ARGUMENT", "读取长度非法")
        if (offsets.any { it < 0 }) throw GatewayException("INVALID_ARGUMENT", "偏移量不能为负")
        val path = PathRules.normalizeLocal(rawPath)
        ensureReadAccess(path)
        val source = openRangeSource(path)
        source.use { src ->
            val result = ArrayList<ByteArray>(offsets.size)
            for (off in offsets) {
                if (off >= src.size) {
                    result.add(ByteArray(0))
                    continue
                }
                val want = minOf(length.toLong(), src.size - off).toInt()
                val out = ByteArray(want)
                val got = readFullyAt(src, off, out, 0, want)
                result.add(if (got == want) out else out.copyOf(got))
            }
            return result
        }
    }

    fun sizeOf(rawPath: String): Long {
        val path = PathRules.normalizeLocal(rawPath)
        ensureReadAccess(path)
        val file = File(path)
        if (!file.exists()) throw GatewayException("NOT_FOUND", "文件不存在")
        if (file.isDirectory) throw GatewayException("INVALID_ARGUMENT", "目标是目录")
        return file.length()
    }

    fun openRangeSource(rawPath: String): RangeSource {
        val path = PathRules.normalizeLocal(rawPath)
        ensureReadAccess(path)
        val file = File(path)
        if (!file.exists()) throw GatewayException("NOT_FOUND", "文件不存在")
        if (file.isDirectory) throw GatewayException("INVALID_ARGUMENT", "目标是目录")
        return try {
            LocalRangeSource(path)
        } catch (e: GatewayException) {
            throw e
        } catch (e: Exception) {
            throw GatewayException("IO_ERROR", e.message ?: "打开文件失败", e)
        }
    }

    companion object {
        private const val MAX_SINGLE_RANGE = 8 * 1024 * 1024
        private const val MAX_BATCH_RANGE = 1024 * 1024
        private const val MAX_BATCH_COUNT = 4096
    }
}
