# 架构设计与技术决策

> 交互式架构图（HTML，浏览器直接打开，可缩放/聚焦/查看详情）：`docs/design/architecture.html`（由 Archify 生成；本文件的文字与表格为权威细节，图用于快速评审整体结构与链路）。

## 1. 总体架构

```mermaid
flowchart TB
  subgraph UI["表现层 src/features + src/ui"]
    Screens["Screens: Home / Sources / Settings / Browser / SmbForm / Player / ComicReader"]
    DS["Design System: theme tokens / components / SVG icons"]
  end
  subgraph APP["应用层 src/app + src/stores"]
    Nav["React Navigation 7 (native-stack + bottom-tabs)"]
    Stores["Zustand stores: connections / recents / settings"]
  end
  subgraph DOMAIN["领域层 src/domain"]
    URI["Location URI + path utils"]
    Media["媒体类型识别 / 自然排序"]
    Zip["ZIP 中央目录解析 (Zip64)"]
    Services["sourceService / comicService / playbackService / errors"]
  end
  subgraph INFRA["基础设施 src/data + src/native"]
    Persist["AsyncStorage repositories (xmv/v1/*)"]
    Bridge["NativeGateway TS 封装 (类型 + 错误归一)"]
  end
  subgraph NATIVE["原生能力层 Android Kotlin (com.xmediaviewer.gateway)"]
    Module["MediaGatewayModule (RN NativeModule)"]
    Local["LocalSource (RandomAccessFile / File)"]
    Smb["SmbSource (smbj, SMB2/3, 连接池)"]
    Registry["StreamRegistry + Loopback HttpServer (Range/206/HEAD/416)"]
    Archive["ArchiveSlicer (stored/deflate 解压流)"]
    Sys["系统辅助: 权限 / 方向"]
  end
  UI --> APP --> DOMAIN --> INFRA --> NATIVE
```

依赖方向自上而下；领域层为纯 TypeScript（不依赖 React Native 运行时，可直接 Jest 测试）。原生层仅暴露数据能力，不含业务规则。

## 2. 核心设计决策（ADR）

| # | 决策 | 理由 / 权衡 |
| --- | --- | --- |
| ADR-1 | RN 0.89 新架构 + TypeScript；Android 优先交付，JS 层跨平台 | 当前环境有 Android SDK/模拟器可做端到端实测；业务层不写死平台 API |
| ADR-2 | 导出符号少、直连 import，避免 barrel 文件 | 利于 tree-shaking 与包体（Callstack skill） |
| ADR-3 | 视频用 `react-native-video@6`（ExoPlayer/Media3） | 成熟、支持新架构、覆盖主流容器；解码由系统硬/软解决定 |
| ADR-4 | 统一位置 URI：`local:///abs/path` 与 `smb://<connId>/<share>/<path>` | 持久化只存"位置"，不存凭据；SMB 凭据集中在连接仓库，删除连接后旧记录可识别失效。`<path>` 为共享内完整相对路径（不受根路径影响） |
| ADR-5 | 本机回环 HTTP 流服务（Kotlin）承载所有媒体字节 | 一套实现同时服务本地/SMB/压缩包条目；ExoPlayer/Fresco 原生支持 HTTP Range 与缓存；避免大块二进制过 RN 桥 |
| ADR-6 | SMB 客户端用 `smbj`（SMB2/3，纯 Java） | 明确的随机读 API `File.read(buf, offset, len)`，适配 Range 请求；Android 兼容性好 |
| ADR-7 | ZIP 解析在 JS（读中央目录），条目内容由原生流服务按需解压 | 格式规则可单测、易扩展（后续 cbz 变体/7z 只改 JS 解析 + 原生解压器）；图片不经过 JS 内存 |
| ADR-8 | 状态用 Zustand；持久化 AsyncStorage（JSON，带版本键） | 轻量、原子订阅减少重渲染；无需额外数据库 |
| ADR-9 | 本地浏览走 `MANAGE_EXTERNAL_STORAGE` + 应用内引导；应用目录兜底 | MVP 直接按路径浏览体验最好；不引入 SAF 文档树复杂度，留作迭代 |
| ADR-10 | 自研轻量组件：SVG 图标、自绘进度条、无 UI 库 | 减少与 RN 0.89 的兼容面；统一视觉语言 |
| ADR-11 | 清晰凭据存储暂用应用沙箱 AsyncStorage | 先保证闭环；架构预留 `CredentialVault` 接口，迭代接入 Android Keystore 加密（见 §9） |
| ADR-12 | 主题三种模式：深色 / 浅色 / 跟随系统（默认跟随系统），持久化；播放器/阅读器始终黑色沉浸 | 用户明确要求；所有界面颜色走语义 token（`ThemeTokens` 两套值），`useAppTheme()` 解析 `themeMode + useColorScheme()`；导航主题、状态栏图标颜色随主题联动。备选"仅深色"被否决（不满足用户对浅色/跟随系统的要求） |
| ADR-13 | 视频解码方式偏好：`自动 / 优先硬解 / 优先软解`，默认 `自动` | `react-native-video@6.20.0` 默认硬解优先 + 自动回退（`setEnableDecoderFallback(true)`），但不暴露选择器；为满足设置项，用 `patch-package` 给其 Android ExoPlayer 视图加 `decoderMode` 属性：按模式构造 `MediaCodecSelector` 对 `MediaCodecUtil.getDecoderInfos` 结果排序（hardwareAccelerated / 名称启发式），列表仍保留另一类解码器作为回退。不内置 FFmpeg 等第三方软解库；"软解"=设备自带软件解码器，设备不支持时自动回退硬解或正常报播放失败。备选：自研播放器原生模块（成本过高）、只读展示（不满足设置选项要求） |
| ADR-14 | 外挂字幕：域层发现同目录字幕 + 手动选择器 + 回环流服务可选转码为 UTF-8 + `react-native-video` `source.textTracks`（SUBRIP/VTT/TTML/SSA mime） | 打开视频时由 `subtitleService` 列举视频所在目录，匹配 `<basename>.<ext>` 与 `<basename>.<lang>.<ext>`（大小写不敏感），扩展名 `srt/vtt/ass/ssa/ttml` → mime（`application/x-subrip` / `text/vtt` / `text/x-ssa` / `application/ttml+xml`）；字幕文件同样经 `createStreams` 生成回环地址（请求带 `textConversion:'auto-utf8'`），原生探测 BOM/严格 UTF-8/GB18030 后转成 UTF-8 字节供 ExoPlayer 解析，避免中文 GBK/UTF-16 乱码。播放器用 `selectedTextTrack` 控制 自动/关闭/指定轨道；选择仅本次会话。手动选择：“选择其他字幕…”打开应用内选择器，默认视频目录，可浏览子目录/上级（受来源 `rootPath` 约束），列出任意文件名字幕文件并用 `createSubtitleTrack` 建流；新轨道导致媒体源重新准备时记录并在 `onLoad` 恢复播放位置；手动轨道同样仅本次会话有效。Media3 1.8 已含 SRT/VTT/TTML/SSA 解析器。备选：JS 端解码转码（Hermes 无 GBK 解码能力，否决）；仅支持 UTF-8（中文常见 GBK 不可用，体验差）；系统 SAF 文件选择器（content:// 不兼容现有 path ProviderRef，否决） |

### 2.1 主题与解码偏好落地

- 主题：`src/ui/theme.ts` 提供 `darkTokens` / `lightTokens` 两套语义 token 与 `useAppTheme()`（读取 `settings.themeMode`，为 `system` 时用 `useColorScheme()` 解析）；`NavigationContainer` 的 theme、`StatusBar` 图标颜色、所有 Screen/组件样式都消费当前 token。`Player` 与 `ComicReader` 强制黑色沉浸，不参与主题切换。主题切换后立即重渲染并写入 `xmv/v1/settings`。
- 解码：`Player` 在创建/重试时把 `settings.decoderMode` 作为 `decoderMode` prop 传给 `Video`。Android 侧通过 `patches/react-native-video+6.20.0.patch`（`patch-package`，`postinstall` 自动应用）修改 `ReactExoplayerView`：在构造 `DefaultRenderersFactory` 时设置 `MediaCodecSelector`：
  - `auto`：不干预（硬解优先 + `setEnableDecoderFallback(true)`）。
  - `hardware`：硬解解码器排前、软解排后（保留回退）。
  - `software`：软解解码器排前、硬解排后（保留回退；设备无对应软解时仍可用硬解）。
  - `hardwareAccelerated` 不可用的旧 API 用解码器名称启发式（`c2.android` / `OMX.google` / `OMX.ffmpeg` / `OMX.SEC` 软解关键字）区分；补丁输出 `XMVDecoder` logcat 日志（模式与实际候选顺序）供 E2E 校验。
- 解码方式修改只影响之后打开（或重试重建）的播放器会话，不中断正在播放的视频。

## 3. 原生桥接协议（MediaGateway）

TS 类型定义位于 `src/native/types.ts`，原生实现位于 `android/app/src/main/java/com/xmediaviewer/gateway/`。

### 3.1 数据模型

```ts
type ProviderRef =
  | { scheme: 'local'; path: string }                       // 绝对路径
  | { scheme: 'smb'; connectionId: string; host: string; port: number;
      username: string; password: string; anonymous: boolean;
      share: string; path: string };                         // path 为共享内相对路径（'' 或 'a/b'）

interface DirEntry { name: string; path: string; isDirectory: boolean; size: number; mtime: number }
interface SmbConfig { host: string; port: number; username: string; password: string; anonymous: boolean; share: string; rootPath?: string }
// rootPath：可选的共享内子目录（规范化后不带首尾 '/'，默认 '' = 共享根）；仅用于连接测试与浏览起点，原生所有操作的 path 始终是共享内完整相对路径
interface ArchiveSlice { dataOffset: number; compressedSize: number; uncompressedSize: number; method: number }
interface StreamRequest { source: ProviderRef; mime: string; name: string; archive?: ArchiveSlice; textConversion?: 'auto-utf8' }
// textConversion='auto-utf8'：仅用于文本字幕文件；原生整文件读取（上限 4MiB），探测 BOM/UTF-8/GB18030 后转 UTF-8 再提供流（size 为转码后字节数）
interface StreamInfo { id: string; url: string; size: number }
```

### 3.2 方法

| 方法 | 语义 | 错误码 |
| --- | --- | --- |
| `list(ref): Promise<DirEntry[]>` | 列出目录（本地/SMB 共享内） | `PERMISSION_DENIED` `NOT_FOUND` `SMB_*` `IO_ERROR` |
| `stat(ref): Promise<{exists,isDirectory,size,mtime}>` | 文件/目录元信息（不存在时 `exists:false`） | 同上 |
| `readRange(ref, offset, length): Promise<string>` | 读指定区间，返回 base64（用于 ZIP 尾部/中央目录解析，单次上限 8MiB） | `NOT_FOUND` `SMB_*` `IO_ERROR` |
| `readRangesAt(ref, offsets[], length): Promise<string[]>` | 对同一文件按 `offsets` 数组批量读等长块（接口保留，单次长度上限 1MiB、批量上限 4096；漫画主路径不再使用） | 同上 |
| `testConnection(cfg: SmbConfig): Promise<{ok:true}>` | 建连 + 认证 + 共享存在 + 校验 `rootPath`（留空则共享根）为可列目录 | `SMB_UNREACHABLE` `SMB_AUTH_FAILED` `SMB_SHARE_NOT_FOUND` `SMB_ROOT_NOT_FOUND` |
| `createStreams(reqs: StreamRequest[]): Promise<StreamInfo[]>` | 注册流资源，返回回环 URL；支持普通文件、ZIP 切片与 `textConversion:'auto-utf8'` 字幕转码 | `NOT_FOUND` `ARCHIVE_UNSUPPORTED_METHOD` `STREAM_FAILED` |
| `createComic(source, pages): Promise<{id,baseUrl,pageCount}>` | 注册 1 个漫画 book 资源（pages 为 `{name,mime,localHeaderOffset,compressedSize,uncompressedSize,method}[]`），返回页面基地址 `/c/<id>`；不按页消耗流资源 | `ARCHIVE_EMPTY` `ARCHIVE_UNSUPPORTED_METHOD` `INVALID_ARGUMENT` `STREAM_FAILED` |
| `releaseStreams(ids: string[])` | 注销资源（普通流或漫画 book；注销 book 后其全部页 URL 404） | — |
| `getLocalRoots(): Promise<{path,kind}[]>` | 返回"内部存储（`storage`）/应用目录（`app`）"根路径 | — |
| `getStorageAccess(): Promise<'granted'|'denied'>` | 是否具备所有文件访问权限 | — |
| `openStorageAccessSettings()` | 跳系统"所有文件访问"授权页 | — |
| `setOrientation(mode: 'portrait'|'landscape')` | 锁定当前 Activity 方向 | — |
| `getAppVersion(): Promise<{versionName:string}>` | 关于页展示 | — |

### 3.3 错误归一

- 原生 `Promise.reject(code, message)`；JS `toAppError()` 按 `code` 映射为用户可读中文，并保留 `detail` 供日志。
- 完整错误码：`PERMISSION_DENIED`、`NOT_FOUND`、`SMB_UNREACHABLE`、`SMB_AUTH_FAILED`、`SMB_SHARE_NOT_FOUND`、`SMB_ROOT_NOT_FOUND`、`SMB_ERROR`、`IO_ERROR`、`INVALID_ARGUMENT`、`ARCHIVE_INVALID`、`ARCHIVE_EMPTY`、`ARCHIVE_ENCRYPTED`、`ARCHIVE_UNSUPPORTED_METHOD`、`STREAM_FAILED`、`PLAYBACK_FAILED`、`CONNECTION_DELETED`（后几项可由 JS 领域层产生或归一）。

### 3.4 阶段 2 实现口径补充

- 方法命名以 3.2 表为准：`readRangesAt(ref, offsets[], length)` 取代初版设想的 `readRanges(ref, offset, length, count)`；`getLocalRoots()` 实际返回 `{path, kind:'storage'|'app'}[]`；`testConnection` 成功返回 `null`（Promise resolve），失败按上表 reject。
- **SMB 连接池**：键 = `host|port|domain|username|anonymous|share|sha256(password)`（`域\用户名` 解析后 domain/user 分开）；复用前校验 `connection.isConnected && share.isConnected`；读取时遇到 `SMBRuntimeException`（如 “DiskShare has already been closed”）/网络会话过期状态码视为传输失败，仅驱逐当前失效 holder 并重建连接重试一次（幂等只读操作）。
- **漫画流资源（大文件修复）**：`openComic` 不再调用 `readRangesAt` 预读全部本地头，也不再为每页调用 `createStreams`；改为 `createComic(source, pages)` 注册 **1 个 book 资源**，页 URL 稳定为 `http://127.0.0.1:<port>/c/<bookId>/<index>`。原生首次请求某页时才打开源文件读取 30B 本地头、计算并缓存 `dataOffset`（校验签名/边界），随后按页流式解压/范围输出；`releaseStreams([bookId])` 一次释放。由此移除 1024 个流/4096 个批量头/全量 SMB 往返对漫画的限制。
- **侧载字幕（react-native-video 6.20.0 + Media3 1.8 补丁）**：Media3 1.8 的 `TextRenderer` 默认关闭旧解码路径，而 `ProgressiveMediaSource`/DASH 等具体 Factory 不会合并 `MediaItem.subtitleConfigurations`。补丁在 `ReactExoplayerView#buildMediaSource` 中将侧载字幕构造成 `ProgressiveMediaSource(SubtitleExtractor(DefaultSubtitleParserFactory))`，在提取阶段解析为 `application/x-media3-cues` 后与主媒体 `MergingMediaSource` 合并；播放器侧监听 `onTextTracks` 获得平铺索引（`index/title/language`），优先以 `selectedTextTrack={type:'index', value}` 选择，避免初始 `title` 选择与轨道准备竞态；`source.textTracks` 在首次挂载 `<Video>` 前随字幕发现结果一起传入，避免 source 变化触发重载。仅解码方式补丁与上述字幕修复合并在 `patches/react-native-video+6.20.0.patch`（同时更新 `src/types/video.ts`、`lib/types/video.d.ts`、`src/specs/VideoNativeComponent.ts` 类型）。
- **Debug 构建清单**：`android/app/src/debug/AndroidManifest.xml` + `network_security_config_debug.xml` 仅对 debug 构建额外放行 `10.0.2.2:8081`（模拟器访问宿主机 Metro），release/主清单仍只允许 `127.0.0.1`/`localhost` 明文。
- **浏览器返回键**：硬件返回键注册在 `useFocusEffect` 内，仅当 Browser 页面处于焦点时拦截，避免在 Player/ComicReader 播放时误改底层浏览路径；页面返回按钮/根边界退出走 `navigation.goBack()`。
- **手动字幕选择（阶段 3 自测补充）**：`subtitleService` 新增 `listSubtitleDirectory(dirRef)`（列出文件夹与全部 `srt/vtt/ass/ssa/ttml`，隐藏/非字幕过滤，目录优先自然排序，错误上抛）与 `createSubtitleTrack(fileRef, name)`（任意文件名建流并推断常见语言后缀）；`discoverSubtitles` 改为复用同一建流逻辑，轨道增加 `key`（完整路径身份）/`path`/`origin:'auto'|'manual'`。`Player` 路由参数新增 `rootPath`（Browser 传 `source.rootPath`；首页最近记录按本地根或 SMB 连接 `rootPath` 推导），选择器用 `normalize + isWithinRoot` 限制上一级不越过来源根。选择器默认视频目录，支持子目录/上级，重复路径复用已有轨道；新轨道会使 `source.textTracks` 变化触发媒体源重新准备，播放器用 `pendingRestoreRef` 记录当前位置并在 `onLoad` 时 `seek` 回去，同时重置 `nativeTracks` 等待新 `onTextTracks`；`streamIdsRef` 管理器统一释放视频/自动字幕/手动字幕流，异步建流以会话代次校验防止卸载后泄漏。

## 4. 回环流服务（Loopback Stream Server）

- 绑定 `127.0.0.1:0`（系统分配端口），仅本机可访问；路径 `/s/<uuid>/<name>`（普通流）与 `/c/<bookId>/<pageIndex>`（漫画页），token 随机不可枚举。
- 请求解析：GET / HEAD；限制请求头 16KB、读超时；`Connection: close`，线程池（daemon）处理并发。
- 响应：
  - 无 `Range` → `200`，`Content-Length`、`Accept-Ranges: bytes`、`Content-Type`。
  - `Range: bytes=start-end` → `206` + `Content-Range: bytes start-end/size`；非法范围 → `416`（`Content-Range: bytes */size`）。
  - `HEAD` 不带 body。
- 数据源四类：
  1. 本地文件：`RandomAccessFile.seek(start)` 分块（64KB）输出。
  2. SMB 文件：复用连接池（键 = 连接参数哈希），复用前检查连接/共享存活（失效则驱逐重建一次），每次请求打开/关闭文件句柄，`File.read(buf, offset, len)` 分块读（64KB 块，带超时）。
  3. 归档条目：按 `ArchiveSlice` 从源读取压缩数据（stored 直接拷贝；deflate 用 `Inflater(true)`），输出解压后字节；Range 通过在解压流上跳过 `start` 字节实现（图片场景通常无 Range）。漫画页由 book 资源在首次 GET 时懒解析本地头得到 `ArchiveSlice`，并缓存 `dataOffset`。
  4. 字幕转码资源（`textConversion:'auto-utf8'`）：注册时读取整个字幕文件（上限 4MiB），按 BOM → 严格 UTF-8 解码 → GB18030 顺序探测编码并转为 UTF-8 字节缓存（内存），后续按普通字节流提供（含 Range/HEAD）。探测失败回退 UTF-8 原字节，交给 ExoPlayer 解析；解析失败不影响视频。
- 资源生命周期：`createStreams` 注册（仅元数据，不持有句柄），`createComic` 注册 1 个 book（页描述元数据，不持有句柄），`releaseStreams` 注销；普通注册表与 book 总数上限 1024 个资源，超限拒绝并提示（book 内的页数不占资源名额）。视频退出/漫画退出必须释放。
- 内存：永远流式分块输出，不整文件/整页进 Java 堆（deflate 使用流式 Inflater，最多 64KB 块）。

```mermaid
sequenceDiagram
  participant UI as JS 页面
  participant GW as MediaGateway
  participant SRV as Loopback Server
  participant SRC as 本地 / SMB 源
  participant PLAYER as ExoPlayer / Fresco
  UI->>GW: createStreams([source, archive?])
  GW-->>UI: [{id, url}]
  UI->>PLAYER: source={{uri: url}}
  PLAYER->>SRV: GET /s/id Range: bytes=0-65535
  SRV->>SRC: 按偏移读取 / 解压
  SRC-->>SRV: bytes
  SRV-->>PLAYER: 206 Partial Content
  UI->>GW: releaseStreams([id]) (离开页面)
```

## 5. ZIP / CBZ 解析设计

1. 尾部读取 `min(size, 65557)` 字节定位 EOCD（`0x06054b50`），校验注释长度；若字段为哨兵值（`0xFFFF/0xFFFFFFFF`）则解析 Zip64 EOCD Locator + Zip64 EOCD。
2. 分块读取中央目录（每次 ≤ 4MiB），遍历文件头（`0x02014b50`）：名称、通用标志（加密位 bit0 / UTF-8 位 bit11）、压缩方式、压缩/原始大小、本地头偏移；解析 Zip64 扩展字段（`0x0001`）。
3. 过滤：跳过目录、`__MACOSX/`、任意路径段以 `.` 开头（隐藏/资源分支）；仅保留图片扩展名 `jpg jpeg png webp`；自然排序（数字按数值比较，大小写不敏感）。
4. 不再预读全部本地头：只向 `createComic` 传递每页 `{localHeaderOffset, compressedSize, uncompressedSize, method, name, mime}`；原生在首次请求某页的 `/c/<bookId>/<index>` 时读取该页本地文件头（30 字节）校验签名并计算 `dataOffset = localHeaderOffset + 30 + nameLen + extraLen`，缓存后按需解压。单页本地头损坏会在该页请求时暴露，不会阻塞整个归档打开。
5. 校验：加密（标志 bit0）→ `ARCHIVE_ENCRYPTED`；压缩方式非 0/8 → `ARCHIVE_UNSUPPORTED_METHOD`；无图片 → `ARCHIVE_EMPTY`；JS 侧校验偏移/大小基本边界，原生校验本地头签名与数据边界。
6. 页面流：`createComic(source, pages)` 注册单本资源，生成稳定页 URL `.../c/<bookId>/<index>`；页面图片由 Fresco 按需请求，HTTP 200/206/HEAD 与普通流一致。
7. 文件名编码：优先 UTF-8；`fflate.strFromU8` 解码。非 UTF-8 的 GBK 旧包暂不支持（文档记录，迭代可加原生转码）。

## 6. 数据模型与持久化

AsyncStorage 键（前缀 `xmv/v1/`）：

| 键 | 结构 | 说明 |
| --- | --- | --- |
| `connections` | `SmbConnection[]` | `{id,name,host,port,share,rootPath,username,password,anonymous,createdAt,updatedAt}`；`rootPath` 为共享内相对子目录，`''` = 共享根。浏览页以 `rootPath` 为不可越过的根边界；最近记录仍存共享内完整相对路径 |
| `recents` | `RecentItem[]`（上限 50，按 `updatedAt` 倒序） | `{uri,kind,title,sourceLabel,progress,total,updatedAt}`；`progress` 视频为秒、漫画为页码（0 基） |
| `settings` | `{themeMode:'dark'|'light'|'system', decoderMode:'auto'|'hardware'|'software', comicMode:'horizontal'|'vertical', comicFit:'contain'|'width'}` | 偏好设置；默认 `themeMode:'system'`、`decoderMode:'auto'`、`comicMode:'horizontal'`、`comicFit:'width'` |

- 存储实现说明：AsyncStorage 是键值接口，Android 上底层由 SQLite（`RKStorage`）承载，但本项目**不自建 SQLite 业务表**，每个键存一份 JSON 文档；数据量小、易迁移，未来需要书架/检索等再通过 OpenSpec change 引入表结构并做一次性迁移。

约束：进去重复 URI 覆盖更新；进度保存节流（播放中每 5s + 暂停/退出/结束时落盘）；JSON 损坏时回落默认值不崩溃；SMB 连接被删除后，打开其历史记录提示"连接已被删除"并允许从首页清除。

## 7. 媒体类型与格式

- 视频扩展名：`mp4 m4v mov mkv webm ts m2ts flv 3gp avi ogv`（`mediaType.ts` 判定，播放交给 ExoPlayer；不支持的编码由播放器报错并映射为 `PLAYBACK_FAILED`）。
- 漫画归档：`zip cbz`（打开时按 ZIP 解析；不依赖扩展名区分内容，只要含图片条目即按漫画打开；`.zip` 中无图片时按普通压缩包标记为"不支持预览"）。
- 外挂字幕：`srt`（`application/x-subrip`）、`vtt`（`text/vtt`）、`ass`/`ssa`（`text/x-ssa`，Media3 `SsaParser`）、`ttml`（`application/ttml+xml`）；同目录匹配规则：`<视频去扩展名>.<字幕扩展名>` 或 `<视频去扩展名>.<语言标签>.<字幕扩展名>`（语言标签如 `zh`/`chs`/`cht`/`en`/`ja` 等由域层解析展示，未知标签也作为轨道名展示）；手动选择规则：任意文件名均可，从默认视频目录的应用内选择器选取，支持子目录/上级/来源根边界，文件名尾部已知语言标签尽力展示。
- 其他文件：显示为普通文件，点击提示"暂不支持打开此类型"（或忽略）。

## 8. 性能与并发

- JS 主线程不读大文件、不解压；ZIP 目录与本地头为小数据块。
- SMB 连接池 + 单句柄顺序读；Range 分块 256KB，避免桥接/拷贝放大。
- 列表使用 `FlatList`（`keyExtractor`、`getItemLayout`/`removeClippedSubviews`、行组件 `React.memo`）；漫画页 `FlatList` 分页 + `windowSize` 控制，仅渲染邻近页。
- 进度条使用 `PanResponder` 局部状态，拖动时避免频繁重渲染整页。
- 原生模块方法在 RN 原生模块线程执行，SMB/文件 IO 不阻塞主线程；HTTP 服务独立线程池。

## 9. 安全与隐私

- 回环服务仅绑定 `127.0.0.1`，随机 UUID token，URL 不含凭据；离开页面即释放。
- `networkSecurityConfig` 仅允许 `127.0.0.1` / `localhost` 明文，其余域名仍禁止明文。
- SMB 凭据仅存应用私有沙箱；日志不打印密码；错误提示不回显密码。
- **已知权衡**：MVP 凭据明文落 AsyncStorage。迭代项：`CredentialVault`（Android Keystore AES-GCM 加密 / iOS Keychain），接口已在 `src/data/repositories.ts` 预留替换点。
- 路径处理：SMB 路径分段编码，禁止 `..` 越界（服务端共享目录限制 + 规范化）。

## 10. 可扩展性与迭代路线

| 扩展点 | 当前 | 后续 |
| --- | --- | --- |
| 存储协议 | `StorageProvider` 概念 + `ProviderRef` 判别联合 | 新增 `webdav`/`sftp`：扩展 ProviderRef、原生 Source 实现、URI scheme，UI 复用浏览器 |
| 归档格式 | `ZipDirectoryParser` 接口 | `RarArchive`/`SevenZip` 解析器 + 原生解压器；图片序列文件夹 |
| 播放能力 | ExoPlayer 默认能力 | 字幕/音轨/倍速/画中画 |
| 漫画能力 | 左右翻页/上下滚动/两种适配 | 双页、智能切边、书架、封面缓存 |
| 字幕能力 | 外挂文本字幕（srt/vtt/ass/ssa/ttml）自动匹配 + 手动目录选择（当前/子目录/上级）+ 编码转 UTF-8 + 选择面板 | 内嵌字幕轨选择、在线字幕下载/匹配、图形字幕（PGS/VobSub）、字幕样式设置、手动字幕持久化 |
| 凭据 | AsyncStorage | Keystore/Keychain 加密 |
| 平台 | Android 实测 | iOS 原生适配与验证 |

## 11. 测试策略

| 层 | 工具 | 重点 |
| --- | --- | --- |
| 领域纯函数 | Jest | `location` URI 编解码与路径运算、媒体类型、自然排序、ZIP 解析（普通/Zip64/加密/超长注释/数据描述符/坏包）、字幕同目录匹配、任意文件名语言后缀推断、手动字幕目录过滤与建流、错误映射 |
| 状态仓库 | Jest | 连接 CRUD、最近记录去重/上限/进度更新、JSON 损坏回落（mock AsyncStorage） |
| 原生纯逻辑 | Gradle JVM 单测（`./gradlew testDebugUnitTest`） | Range 头解析、Loopback HTTP 服务对本地文件与 ZIP 条目的 200/206/416/HEAD 行为、字幕文本转码（UTF-8/UTF-16/GB18030 → UTF-8）、流注册表 |
| 构建 | Gradle | `assembleDebug`、`compileDebugKotlin`、`tsc --noEmit`、`eslint` |
| 端到端 | 模拟器 + adb + impacket SMB2 | 本地/SMB × 视频/漫画、外挂字幕（自动加载/GBK/UTF-16/切换/关闭/无字幕/手动选择器当前目录/子目录/上级/任意文件名/位置保持）、异常态、重启持久化、主题三模式与浅色界面截图、解码三模式播放与 logcat 校验、截图目检 |

不使用对整个 App 的脆性快照测试；E2E 以"业务可观察结果"（播放进度变化、页码变化、文件列表内容、页面截图）为准。
