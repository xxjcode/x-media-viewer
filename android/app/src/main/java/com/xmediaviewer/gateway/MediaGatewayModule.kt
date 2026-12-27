package com.xmediaviewer.gateway

import android.content.Intent
import android.content.pm.ActivityInfo
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/** React Native bridge exposing filesystem, SMB and loopback streaming capabilities to JS. */
class MediaGatewayModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val localSource = LocalSource(reactContext)
    private val smbSource = SmbSource()
    private val ioExecutor: ExecutorService =
        Executors.newCachedThreadPool { r -> Thread(r, "xmv-gateway").apply { isDaemon = true } }

    private val streamManager = StreamManager(
        resolveSize = { ref ->
            when (ref) {
                is ProviderRef.Local -> localSource.sizeOf(ref.path)
                is ProviderRef.Smb -> smbSource.sizeOf(ref.config, ref.path)
            }
        },
        openPlain = { ref ->
            when (ref) {
                is ProviderRef.Local -> localSource.openRangeSource(ref.path)
                is ProviderRef.Smb -> smbSource.openRangeSource(ref.config, ref.path)
            }
        },
    )

    override fun getName(): String = "MediaGateway"

    override fun invalidate() {
        super.invalidate()
        try {
            streamManager.shutdown()
        } catch (_: Exception) {
        }
        try {
            smbSource.closeAll()
        } catch (_: Exception) {
        }
        ioExecutor.shutdownNow()
    }

    @ReactMethod
    fun list(ref: ReadableMap, promise: Promise) = runAsync(promise) {
        val parsed = parseProviderRef(ref)
        val entries = when (parsed) {
            is ProviderRef.Local -> localSource.list(parsed.path)
            is ProviderRef.Smb -> smbSource.list(parsed.config, parsed.path)
        }
        val arr = Arguments.createArray()
        for (entry in entries) arr.pushMap(entryToMap(entry))
        arr
    }

    @ReactMethod
    fun stat(ref: ReadableMap, promise: Promise) = runAsync(promise) {
        val parsed = parseProviderRef(ref)
        val info = when (parsed) {
            is ProviderRef.Local -> localSource.stat(parsed.path)
            is ProviderRef.Smb -> smbSource.stat(parsed.config, parsed.path)
        }
        Arguments.createMap().apply {
            putBoolean("exists", info.exists)
            putBoolean("isDirectory", info.isDirectory)
            putDouble("size", info.size.toDouble())
            putDouble("mtime", info.mtime.toDouble())
        }
    }

    @ReactMethod
    fun readRange(ref: ReadableMap, offset: Double, length: Double, promise: Promise) = runAsync(promise) {
        val parsed = parseProviderRef(ref)
        val bytes = when (parsed) {
            is ProviderRef.Local -> localSource.readRange(parsed.path, offset.toLong(), length.toInt())
            is ProviderRef.Smb -> smbSource.readRange(parsed.config, parsed.path, offset.toLong(), length.toInt())
        }
        Base64.encodeToString(bytes, Base64.NO_WRAP)
    }

    @ReactMethod
    fun readRangesAt(ref: ReadableMap, offsets: ReadableArray, length: Double, promise: Promise) = runAsync(promise) {
        val parsed = parseProviderRef(ref)
        val offs = LongArray(offsets.size()) { idx ->
            if (offsets.isNull(idx)) throw GatewayException("INVALID_ARGUMENT", "偏移量为空")
            offsets.getDouble(idx).toLong()
        }
        val chunks = when (parsed) {
            is ProviderRef.Local -> localSource.readRangesAt(parsed.path, offs, length.toInt())
            is ProviderRef.Smb -> smbSource.readRangesAt(parsed.config, parsed.path, offs, length.toInt())
        }
        val arr = Arguments.createArray()
        for (chunk in chunks) arr.pushString(Base64.encodeToString(chunk, Base64.NO_WRAP))
        arr
    }

    @ReactMethod
    fun testConnection(cfg: ReadableMap, promise: Promise) = runAsync(promise) {
        smbSource.testConnection(parseSmbConfig(cfg))
        null
    }

    @ReactMethod
    fun createStreams(reqs: ReadableArray, promise: Promise) = runAsync(promise) {
        val list = ArrayList<StreamRequest>(reqs.size())
        for (i in 0 until reqs.size()) {
            val map = reqs.getMap(i) ?: throw GatewayException("INVALID_ARGUMENT", "流请求为空")
            list.add(parseStreamRequest(map))
        }
        val infos = streamManager.register(list)
        val arr = Arguments.createArray()
        for (info in infos) {
            arr.pushMap(Arguments.createMap().apply {
                putString("id", info.id)
                putString("url", info.url)
                putDouble("size", info.size.toDouble())
            })
        }
        arr
    }

    @ReactMethod
    fun createComic(source: ReadableMap, pages: ReadableArray, promise: Promise) = runAsync(promise) {
        val parsedSource = parseProviderRef(source)
        val list = ArrayList<ComicPageSpec>(pages.size())
        for (i in 0 until pages.size()) {
            val page = pages.getMap(i) ?: throw GatewayException("INVALID_ARGUMENT", "漫画页参数为空")
            list.add(
                ComicPageSpec(
                    name = page.str("name"),
                    mime = page.str("mime").ifBlank { "application/octet-stream" },
                    localHeaderOffset = page.requiredNumber("localHeaderOffset").toLong(),
                    compressedSize = page.requiredNumber("compressedSize").toLong(),
                    uncompressedSize = page.requiredNumber("uncompressedSize").toLong(),
                    method = page.requiredNumber("method").toInt(),
                )
            )
        }
        val info = streamManager.registerComic(parsedSource, list)
        Arguments.createMap().apply {
            putString("id", info.id)
            putString("baseUrl", info.baseUrl)
            putInt("pageCount", info.pageCount)
        }
    }

    @ReactMethod
    fun releaseStreams(ids: ReadableArray, promise: Promise) = runAsync(promise) {
        val list = ArrayList<String>(ids.size())
        for (i in 0 until ids.size()) {
            ids.getString(i)?.let { list.add(it) }
        }
        streamManager.release(list)
        null
    }

    @ReactMethod
    fun getLocalRoots(promise: Promise) = runAsync(promise) {
        val arr = Arguments.createArray()
        for (root in localSource.localRoots()) {
            arr.pushMap(Arguments.createMap().apply {
                putString("path", root.path)
                putString("kind", root.kind)
            })
        }
        arr
    }

    @ReactMethod
    fun getStorageAccess(promise: Promise) = runAsync(promise) {
        if (localSource.hasAllFilesAccess()) "granted" else "denied"
    }

    @ReactMethod
    fun openStorageAccessSettings(promise: Promise) = runAsync(promise) {
        val pkg = reactContext.packageName
        val intent = if (Build.VERSION.SDK_INT >= 30) {
            Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$pkg"))
        } else {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg"))
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            reactContext.startActivity(intent)
        } catch (e: Exception) {
            if (Build.VERSION.SDK_INT >= 30) {
                try {
                    reactContext.startActivity(
                        Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                } catch (e2: Exception) {
                    throw GatewayException("INVALID_ARGUMENT", "无法打开系统授权页面", e2)
                }
            } else {
                throw GatewayException("INVALID_ARGUMENT", "无法打开系统授权页面", e)
            }
        }
        null
    }

    @ReactMethod
    fun setOrientation(mode: String, promise: Promise) {
        val activity = reactContext.currentActivity
        if (activity == null) {
            promise.reject("INVALID_ARGUMENT", "当前没有可用页面")
            return
        }
        val orientation = when (mode) {
            "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            "portrait" -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
        activity.runOnUiThread {
            try {
                activity.requestedOrientation = orientation
                promise.resolve(null)
            } catch (e: Exception) {
                promise.reject("INVALID_ARGUMENT", e.message ?: "无法设置屏幕方向", e)
            }
        }
    }

    @ReactMethod
    fun getAppVersion(promise: Promise) = runAsync(promise) {
        val info = reactContext.packageManager.getPackageInfo(reactContext.packageName, 0)
        Arguments.createMap().apply {
            putString("versionName", info.versionName ?: "1.0")
        }
    }

    private fun runAsync(promise: Promise, work: () -> Any?) {
        try {
            ioExecutor.execute {
                try {
                    promise.resolve(work())
                } catch (e: GatewayException) {
                    promise.reject(e.code, e.message ?: e.code, e)
                } catch (e: Throwable) {
                    promise.reject("IO_ERROR", e.message ?: "操作失败", e)
                }
            }
        } catch (e: RejectedExecutionException) {
            promise.reject("IO_ERROR", "服务已关闭", e)
        }
    }

    private fun ReadableMap.str(key: String): String =
        if (hasKey(key) && !isNull(key)) getString(key) ?: "" else ""

    private fun ReadableMap.bool(key: String): Boolean =
        hasKey(key) && !isNull(key) && getBoolean(key)

    private fun ReadableMap.requiredNumber(key: String): Double {
        if (!hasKey(key) || isNull(key)) throw GatewayException("INVALID_ARGUMENT", "缺少字段 $key")
        return getDouble(key)
    }

    private fun parseSmbConfig(map: ReadableMap): SmbConfig {
        val host = map.str("host").trim()
        if (host.isEmpty()) throw GatewayException("INVALID_ARGUMENT", "服务器地址不能为空")
        val port = if (map.hasKey("port") && !map.isNull("port")) map.getDouble("port").toInt() else 445
        if (port !in 1..65535) throw GatewayException("INVALID_ARGUMENT", "端口必须在 1-65535 之间")
        val share = map.str("share").trim()
        if (share.isEmpty() || share.contains('/') || share.contains('\\')) {
            throw GatewayException("INVALID_ARGUMENT", "共享名不合法")
        }
        val anonymous = map.bool("anonymous")
        val username = if (anonymous) "" else map.str("username").trim()
        val password = if (anonymous) "" else map.str("password")
        if (!anonymous && username.isEmpty()) throw GatewayException("INVALID_ARGUMENT", "用户名不能为空")
        val rootPath = PathRules.normalizeRelative(
            if (map.hasKey("rootPath") && !map.isNull("rootPath")) map.getString("rootPath") else ""
        )
        return SmbConfig(host, port, username, password, anonymous, share, rootPath)
    }

    private fun parseProviderRef(map: ReadableMap): ProviderRef {
        return when (val scheme = map.str("scheme")) {
            "local" -> ProviderRef.Local(PathRules.normalizeLocal(map.str("path")))
            "smb" -> ProviderRef.Smb(parseSmbConfig(map), PathRules.normalizeRelative(map.str("path")))
            else -> throw GatewayException("INVALID_ARGUMENT", "未知的来源类型: $scheme")
        }
    }

    private fun parseStreamRequest(map: ReadableMap): StreamRequest {
        val sourceMap = map.getMap("source") ?: throw GatewayException("INVALID_ARGUMENT", "缺少 source")
        val archive = if (map.hasKey("archive") && !map.isNull("archive")) {
            val a = map.getMap("archive") ?: throw GatewayException("INVALID_ARGUMENT", "archive 非法")
            ArchiveSlice(
                dataOffset = a.requiredNumber("dataOffset").toLong(),
                compressedSize = a.requiredNumber("compressedSize").toLong(),
                uncompressedSize = a.requiredNumber("uncompressedSize").toLong(),
                method = a.requiredNumber("method").toInt(),
            )
        } else {
            null
        }
        val textConversion = if (map.hasKey("textConversion") && !map.isNull("textConversion")) {
            map.getString("textConversion")
        } else {
            null
        }
        return StreamRequest(
            source = parseProviderRef(sourceMap),
            mime = map.str("mime").ifBlank { "application/octet-stream" },
            name = map.str("name"),
            archive = archive,
            textConversion = textConversion,
        )
    }

    private fun entryToMap(e: DirEntryInfo): WritableMap = Arguments.createMap().apply {
        putString("name", e.name)
        putString("path", e.path)
        putBoolean("isDirectory", e.isDirectory)
        putDouble("size", e.size.toDouble())
        putDouble("mtime", e.mtime.toDouble())
    }
}
