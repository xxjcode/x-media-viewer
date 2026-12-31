# Design

## Context

全新仓库，仅有 RN 0.89.1 模板。Android SDK 37 / 模拟器 API 33（320×640@160dpi）可用；需在一个迭代内交付可验证的 MVP。完整架构与决策见 `docs/02-architecture.md`，UI 规范见 `docs/03-ui-design.md`，本文件只记录本次变更落地所需的架构要点与取舍。

## Goals / Non-Goals

**Goals:**
- 本地与 SMB 两种来源、视频与漫画两类媒体、统一的浏览/播放/阅读/进度闭环。
- 大文件流式访问（Range + SMB 随机读 + ZIP 按需解压），不整包进内存/不过桥。
- 原生与领域逻辑可单测，端到端在模拟器实测。
- 扩展点清晰：新协议（WebDAV/SFTP）、新归档格式可作为后续新的 change 接入。

**Non-Goals:**
- 加密 ZIP、cbr/rar/7z、WebDAV/SFTP、字幕/音轨/倍速/投屏、iOS 实机、凭据硬件加密（首版用私有沙箱存储并预留接口）。

## Decisions

1. **位置 URI 作为持久化标识**
   - `local:///abs/path`（路径做 URI 编码）与 `smb://<connectionId>/<share>/<相对路径>`。
   - 凭据不进入 URI/最近记录；打开时按 `connectionId` 从连接仓库解析。
   - 备选：保存完整 ProviderRef 到最近记录——被否决，会有凭据冗余与编辑连接后不同步问题。

2. **原生桥使用带判别字段的 ProviderRef**
   - JS 每次把解析后的原生请求（含 SMB 配置）传给 `MediaGateway`；原生按配置哈希缓存 smbj 连接。
   - 原生不持久化凭据，不感知业务。
   - 错误用固定字符串 `code` 拒绝，JS 统一映射中文提示。
   - 备选：TurboModule codegen——收益（类型生成/性能）对当前调用频率无实质影响，先沿用新架构互操作层（基线构建已通过）；若运行时互操作层不可用则切换 codegen 规格。

3. **回环 HTTP 流服务统一承载字节**
   - `createStreams(requests[])` 注册普通流资源（本地文件 / SMB 文件 / ZIP 条目切片），返回 `http://127.0.0.1:<随机端口>/s/<uuid>/<name>`。
   - `createComic(source, pages)` 为漫画注册 1 个 book 资源，页面 URL 为 `http://127.0.0.1:<随机端口>/c/<bookId>/<index>`；原生首次请求某页时读取 30B 本地头计算 `dataOffset` 并缓存，再流式解压/输出，避免为每页预注册流资源与一次性预读全部本地头（大归档 700MB+/数千页无压力）。
   - 支持 GET/HEAD、`Range`→206、非法范围→416、`Accept-Ranges: bytes`、`Connection: close`；64KB–256KB 分块写出。
   - 本地用 `RandomAccessFile`，SMB 用 smbj `File.read(buf, offset, len)`，ZIP 用流式 `Inflater(true)`（stored 直接读，deflate 解压；范围读取按解压流跳过）。
   - 离开页面 `releaseStreams(ids)`；普通流与 book 总数最多 1024 个资源（book 内的页不占名额）。
   - 备选：ExoPlayer 自定义 SMB DataSource（需改 react-native-video 原生代码，漫画侧仍要另做）；JS 读字节再 base64——被否决（性能/内存不可接受）。

4. **SMB 客户端 smbj 0.14.0**
   - 纯 Java，SMB2/3，明确的按偏移读 API；配 BouncyCastle 满足 NTLM 加密算法。
   - 连接池键为 host/port/user/password/share/匿名标志的哈希；失败时移除缓存；IO 在线程池执行，不阻塞 RN 模块线程。
   - 备选：jcifs-ng（依赖更重、API 较旧）；系统挂载（需 root/VpnService，不可行）。

5. **ZIP 解析在 JS、内容解压读在原生**
   - JS：读尾部 EOCD（含注释）、Zip64 EOCD/Locator、中央目录，产出页面描述 `{name, mime, localHeaderOffset, compressedSize, uncompressedSize, method}`；不预读全部本地头（本地头由原生在首次请求该页时读取 30B 解析并缓存）。
   - 过滤目录、`__MACOSX/`、隐藏项、非图片扩展名；自然排序；加密或非 0/8 压缩方法直接报错。
   - 文件名 UTF-8 解码（fflate `strFromU8`）；非 UTF-8 旧 GBK 包暂不支持（迭代项）。
   - 原生只做本地头解析、切片解压与 Range 输出。

6. **SMB 连接模型含可选根路径**
   - `SmbConnection = {id, name, host, port=445, share, rootPath='', username='', password='', anonymous, createdAt, updatedAt}`。
   - `rootPath` 规范化为共享内相对路径（去掉首尾 `/`、拒绝 `..`）；浏览器的根边界即 `rootPath`，不能向上越界；测试连接会校验该目录存在。
   - 最近记录仍保存共享内完整相对路径；`rootPath` 后续被修改时旧记录打开可能失败并给出错误提示（可删除），符合简单可预期原则。

7. **本地访问权限**
   - 使用 `MANAGE_EXTERNAL_STORAGE`（API 30+；低版本回退读权限检查），应用内提供状态与跳转系统授权页；`/storage/emulated/0` 下非应用私有目录在无权限时由原生返回 `PERMISSION_DENIED`；应用外部私有目录始终可读。

8. **状态与持久化**
   - Zustand：`connectionsStore`、`recentsStore`、`settingsStore`；AsyncStorage 版本键 `xmv/v1/*`；JSON 解析失败回退默认值。
   - 最近记录按 URI 去重、`updatedAt` 倒序、上限 50；视频进度秒、漫画进度页索引；写入节流（播放中每 5s + 暂停/退出/结束）。
   - 设置：`themeMode`（`dark/light/system`，默认 `system`）、`decoderMode`（`auto/hardware/software`，默认 `auto`）、`comicMode`、`comicFit`；设置页、阅读器、播放器共用同一 store。

9. **界面实现**
   - React Navigation 7：根部 native-stack（`Main` 页签 + `Browser/SmbForm/Player/ComicReader`），页签为 bottom-tabs。
   - 自研设计系统与 SVG 图标；进度条自绘 `PanResponder`（避免额外原生依赖与 RN 0.89 兼容风险）。
   - 主题：`darkTokens` / `lightTokens` 两套语义 token + `useAppTheme()`（`themeMode` 为 `system` 时结合 `useColorScheme()`）；`NavigationContainer` 主题、`StatusBar` 图标颜色、所有组件随主题切换；`Player` / `ComicReader` 固定黑色沉浸。浅色 token 见 `docs/03-ui-design.md` §3.1。
   - Browser 内部维护当前目录栈，顶部/系统返回优先回上级；`Player` 进入锁横屏，退出恢复竖屏；`ComicReader` 竖向、支持沉浸式。

10. **视频解码方式（用户评审新增要求）**
   - 设置项 `解码方式`：`自动`（默认）/ `优先硬解` / `优先软解`，默认 `自动`；持久化在 `settings.decoderMode`，`Player` 作为 `decoderMode` prop 传给 `Video`，作用于之后打开或重试重建的会话。
   - `react-native-video@6.20.0` 不暴露解码器选择；用 `patch-package`（`devDependency` + `postinstall`）维护 `patches/react-native-video+6.20.0.patch`：
     - `src/specs/VideoNativeComponent.ts` / `src/types/video.ts` 增加 `decoderMode?: 'auto'|'hardware'|'software'`。
     - Android `ReactExoplayerViewManager.kt` 增加 `@ReactProp(name="decoderMode")`；`ReactExoplayerView.java` 保存模式，在构造 `DefaultRenderersFactory` 时 `.setMediaCodecSelector(selector)`。
     - 选择器对 `MediaCodecUtil.getDecoderInfos(mimeType, secure, tunneling)` 结果按模式稳定排序：`hardware` 硬解在前、`software` 软解在前、`auto` 原序；始终保留两类候选以配合 `setEnableDecoderFallback(true)` 回退。软解判定优先用 `MediaCodecInfo.hardwareAccelerated`（API 29+），低版本按名称启发式（`c2.android`/`OMX.google`/`OMX.ffmpeg` 等）。
     - 打一条 `XMVDecoder` logcat 日志（模式与候选 codec 名称顺序）用于 E2E 验证。
   - 限制：不内置 FFmpeg 等第三方软解库，"软解"依赖设备自带软件解码器；设备缺少对应解码器时回退/正常报播放失败。
   - 备选：自研 ExoPlayer 原生模块（成本过高，否决）；只读展示解码信息（不满足"设置中可选项"的要求，否决）。

11. **外挂字幕（用户评审新增要求；含手动选择扩展）**
   - 自动发现：`subtitleService.discover(videoRef)` 列举视频所在目录（本地/SMB 走同一 `list`），按 `<stem>.<ext>` / `<stem>.<lang>.<ext>` 匹配 `srt/vtt/ass/ssa/ttml`（大小写不敏感）；语言标签映射（`zh`/`chs`/`cht`/`en`/`ja`/`ko` 等，未知标签直接展示）；按文件名自然序排序；其他文件忽略。
   - 手动选择：`subtitleService` 提供 `listSubtitleDirectory(dirRef)`（返回文件夹 + 全部字幕文件，忽略隐藏项/非字幕，目录优先自然序，错误上抛）与 `createSubtitleTrack(fileRef, name)`（任意文件名建流，`languageTagFromSubtitleName` 识别文件名尾部已知语言标签，未知不带标签）。播放器字幕面板提供"选择其他字幕…"；打开应用内选择器默认视频所在目录，支持进入子目录与返回上级，边界为来源 `rootPath`（`Player` 路由参数包含 `rootPath`，Browser 传 `source.rootPath`，首页最近记录按本地根或 SMB 连接 `rootPath` 推导）；不采用系统文件选择器（SAF `content://` 不兼容现有 path ProviderRef）。轨道身份用完整文件路径 `key`（含 SMB share）避免跨目录同名冲突，`textTracks.title` 传 `key`，UI 展示文件名/语言/格式，手动轨道标注"手动添加"；重复路径直接选中已有轨道。
   - 建流：对每个字幕文件调用 `createStreams([{source, mime, name, textConversion:'auto-utf8'}])`；原生按 BOM → 严格 UTF-8 解码 → GB18030 顺序探测并转 UTF-8 字节（上限 4MiB，内存缓存；超过返回错误），返回回环 URL。MIME 映射：srt=`application/x-subrip`、vtt=`text/vtt`、ttml=`application/ttml+xml`、ass/ssa=`text/x-ssa`。
   - 播放：`Video.source.textTracks = [{title: key, language, type, uri}]`（ASS/SSA 的 `text/x-ssa` 以字符串透传，Media3 1.8 含 `SsaParser`）；`selectedTextTrack` 控制显示：自动=选第一条自动匹配轨道（无匹配则 disabled），关闭=`{type:'disabled'}`，指定轨道=按 key/轨道索引；默认自动。手动添加新轨道会改变 `source.textTracks`，RNV `Source` 相等比较触发媒体源重新准备：播放器记录当前 `positionRef`/暂停状态，在 `onLoad` 时 `seek` 回原位置并清除"正在切换字幕…"状态；已存在轨道之间切换无需重新准备。选择与手动添加均为播放器组件会话状态，不落盘；重进恢复自动。
   - 释放：`streamIdsRef` 记录视频流、自动字幕流与手动添加字幕流；退出/重试时统一 `releaseStreams`；异步建流完成时校验会话代次，过期立即释放。
   - 限制：仅文本外挂字幕（srt/vtt/ass/ssa/ttml）；PGS/VobSub 图形字幕与内嵌字幕轨不进入菜单（内嵌轨保留 ExoPlayer 默认行为）；手动字幕不持久化。

12. **测试夹具与验证环境**
    - 视频：公开 10s 小样本 mp4/webm + 一份 mkv/mov（从公开样本下载）。
    - 漫画：脚本生成 PNG 页面 + `zip`/Python 打包普通 cbz、Zip64 cbz、中文名、目录/垃圾项、空包、坏包。
    - SMB：`impacket` SMB2 服务端（匿名与账号各验证），跑在宿主 4450 端口，模拟器经 `10.0.2.2` 访问。
    - 单测：Jest 覆盖领域/状态；Gradle JVM 单测覆盖 Range 解析、回环服务对本地文件与 ZIP 切片的 200/206/416/HEAD。

## Risks / Trade-offs

- [RN 0.89 新架构互操作层对旧式 NativeModule 支持变化] → 基线构建已通过；模块冒烟第一时间在模拟器验证，失败则切换 TurboModule codegen 规格，不影响业务层。
- [smbj 在 Android 上 NTLM/MD4 缺类] → 加入 BouncyCastle；用真实 SMB2 服务实测匿名与账号两种认证。
- [Android 明文 HTTP 策略拦截 127.0.0.1] → `networkSecurityConfig` 仅放行 `127.0.0.1`/`localhost`；播放器/图片加载实测确认。
- [模拟器小屏（320×640）布局溢出] → 按 320dp 设计、逐屏截图检查。
- [模拟器软件解码性能有限] → 选低分辨率/低码率样本确保可播放；验证指标为播放进度推进与 seek 响应，不做帧率考核。
- [GBK 编码旧 zip 乱码] → 文档声明限制与后续原生转码路径。
- [凭据明文存 AsyncStorage] → 仅应用私有目录、不出现在日志/URL；预留 CredentialVault 加密接口。
- [大漫画在 SMB 上打开失败或被页数限制] → 单本 book 资源 + 页 URL 稳定 + 本地头懒解析/缓存；不再按页注册流（原 1024 上限）或批量读全部本地头（原 4096 上限）。
- [patch-package 补丁与依赖升级/新架构 codegen 冲突] → 锁定 `react-native-video@6.20.0`；`postinstall` 应用补丁并在 `tsc`/Gradle 构建中验证；升级前重验补丁上下文与三模式实测。
- [浅色主题对比度不足或遗漏硬编码颜色] → 全部界面颜色只走主题 token（禁止直接写死 hex）；深/浅两套均截图核对。
- [设备缺少某类解码器导致"优先软解/硬解"不可用] → 模式均为"优先"并保留另一类回退；设置页文案明确不含第三方软解库；三模式均用模拟器实测与 logcat 佐证。
- [字幕轨道索引与 onTextTracks 顺序不一致] → 以轨道身份 `key` 作为 `title` 匹配为主、索引为辅；在模拟器用双字幕（zh/en）与手动添加字幕实测切换与关闭。
- [手动添加字幕触发媒体源重新准备导致进度/状态丢失或竞态] → 添加前记录 `positionRef`/暂停状态，`onLoad` 恢复并清状态；添加后重置 `nativeTracks` 等待新 `onTextTracks`；重复/自动同路径复用轨道；退出/重试统一释放所有流并在过期异步完成时回收。
- [手动选择器越过来源根路径] → 路由传递 `source.rootPath`，选择器 `normalize + isWithinRoot` 限制上级导航；本地/首页最近记录分别按本地根或父目录、SMB 连接 `rootPath` 推导。
- [字幕编码探测误判] → BOM 优先；严格 UTF-8 解码失败才落 GB18030；JVM 单测覆盖 UTF-8/UTF-8 BOM/UTF-16LE/UTF-16BE/GBK 样本。
- [ASS/SSA 样式兼容差异] → 仅保证文本内容与时间轴显示（Media3 SsaParser 基础样式）；样式渲染偏差不作为阻塞项，必要时在文档说明。

## Migration Plan

新项目无迁移。上线/回滚：纯新增代码与文档；依赖变更通过 `git checkout package.json package-lock.json && npm ci` 回滚；原生改动集中在 `gateway/` 包、清单与 gradle 依赖。

## Open Questions

无阻塞问题。后续迭代可在新 change 中讨论：WebDAV/SFTP 协议、cbr/7z、Keystore 凭据加密、阅读器双页/智能切边。
