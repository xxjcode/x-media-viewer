# Tasks

## 1. 工程脚手架与设计系统

- [x] 1.1 配置 Android 清单（权限、网络安全配置仅放行 127.0.0.1 明文）、`app/build.gradle` 引入 smbj 与 BouncyCastle，验证 `:app:assembleDebug` 通过
- [x] 1.2 建立 `src/` 分层目录、theme tokens、通用组件（Button/IconButton/Input/Card/ListRow/EmptyState/ErrorView/Banner/Badge/Segmented/Slider/ProgressBar）与 SVG 图标集，验证 `tsc --noEmit` 与 `eslint` 通过
- [x] 1.3 配置 React Navigation 根栈（Main 页签 + Browser/SmbForm/Player/ComicReader）与三页签骨架，验证模拟器可启动并显示三个页签
- [x] 1.4 实现主题系统（dark/light 两套 token、`themeMode=dark|light|system` 默认 `system`、`useAppTheme` 解析系统配色、NavigationContainer/StatusBar 联动、持久化；播放器/阅读器固定黑色），验证浅/深色切换与重启保持、`useColorScheme` 变化跟随

## 2. 原生能力层（Kotlin MediaGateway）

- [x] 2.1 实现 `LocalSource`（目录列举、stat、readRange、批量 readRanges、存储权限判定、本地根入口）并编写 JVM 单测验证读取与权限错误码
- [x] 2.2 实现 `HttpRange` 解析与 `LoopbackHttpServer`（GET/HEAD、200/206/416、本地文件与 ZIP 切片流），JVM 单测覆盖 Range 解析与 HTTP 响应
- [x] 2.3 实现 `SmbSource`（smbj 连接池、list/stat/readRange/readRanges/testConnection、匿名与账号认证、错误码分类）并通过临时 SMB2 服务实测列表、认证失败与随机读
- [x] 2.4 实现 `MediaGatewayModule` 桥接（list/stat/readRange/readRanges/testConnection/createStreams/releaseStreams/getLocalRoots/getStorageAccess/openStorageAccessSettings/setOrientation/getAppVersion）与 `MediaGatewayPackage` 注册，验证模拟器上 JS 调用返回正确数据（含旧式模块互操作层可用性）
- [x] 2.5 编写 `gateway` 关键逻辑单测并验证 `./gradlew :app:testDebugUnitTest` 通过
- [x] 2.6 为 `react-native-video@6.20.0` 实现解码方式补丁（`patch-package` + `patches/react-native-video+6.20.0.patch`：`decoderMode` prop → Android `MediaCodecSelector` 按 auto/hardware/software 排序并保留回退 + `XMVDecoder` 日志），验证 `postinstall` 应用补丁后 `assembleDebug` 通过，并在模拟器确认三种模式播放与 logcat 候选顺序
- [x] 2.7 实现字幕文本转码（`StreamRequest.textConversion='auto-utf8'`：上限 4MiB、BOM/严格 UTF-8/GB18030 探测 → UTF-8 字节缓存与 Range 输出）并编写 JVM 单测覆盖 UTF-8/UTF-8 BOM/UTF-16LE/UTF-16BE/GBK 样本

## 3. 领域层与数据层

- [x] 3.1 实现 location URI（local/smb）编解码、路径与自然排序工具，Jest 单测覆盖中文/空格、根路径、规范化与越界拒绝
- [x] 3.2 实现媒体类型识别、错误码到中文文案映射与 `ProviderRef` 构建（含 SMB 根路径语义），Jest 单测覆盖各类型/错误
- [x] 3.3 实现 ZIP 中央目录解析（EOCD 注释、Zip64、加密位、压缩方法、UTF-8 名、本地头切片）并 Jest 单测覆盖普通/中文/Zip64/数据描述符/空包/坏包/加密
- [x] 3.4 实现 `comicService`（页面筛选/自然排序/批量建流/进度恢复）、`sourceService`（浏览条目分类排序）与 `videoService`（建流），Jest 单测用 mock gateway 验证核心流程
- [x] 3.5 实现 AsyncStorage 仓库与 Zustand stores（connections/recents/settings，含 SMB 根路径字段、失效连接、去重上限、损坏 JSON 回落），Jest 单测覆盖状态行为
- [x] 3.6 实现 `subtitleService`（同目录匹配 `<stem>.<ext>` / `<stem>.<lang>.<ext>`，srt/vtt/ass/ssa/ttml MIME 与语言标签映射，自然序，批量建流转 UTF-8）并编写 Jest 单测覆盖本地/SMB ProviderRef、语言后缀、无字幕、忽略非字幕

## 4. 页面与交互实现

- [x] 4.1 实现首页（最近观看/阅读卡片、快捷入口、空状态）并验证三态渲染
- [x] 4.2 实现来源页（本机入口、SMB 连接列表、空态、编辑入口）
- [x] 4.3 实现 SMB 表单页（新增/编辑、根路径字段、匿名开关、测试连接、保存并浏览、删除确认）并验证错误提示
- [x] 4.4 实现文件浏览页（目录导航、返回上级、类型筛选、刷新、权限提示、加载/空/错误态）
- [x] 4.5 实现视频播放器（流创建/释放、控制层、进度条拖动、±10s、横竖屏、续播与进度保存、错误重试）
- [x] 4.6 实现漫画阅读器（归档解析与加载态、左右/上下模式、适配切换、点击区域、滑块跳页、进度保存与恢复、错误态、流释放）
- [x] 4.7 实现设置页（外观主题三模式、播放解码方式三模式、权限状态与授权、默认阅读偏好、清除记录确认、关于）并验证主题切换、偏好持久化及与阅读器/播放器联动
- [x] 4.8 实现视频播放器解码方式透传（`settings.decoderMode` → `Video` 的 `decoderMode` prop，重试/重建会话重新读取）并验证设置修改后新会话生效
- [x] 4.9 实现播放器"字幕"按钮与选择面板（自动/关闭/轨道列表/未找到字幕；`selectedTextTrack` 联动立即生效；退出释放字幕流；重进恢复自动）并验证双字幕切换、关闭与无字幕视频
- [x] 4.10 实现播放器"选择其他字幕"手动选择器（默认视频目录、子目录/上级导航与来源根边界、任意文件名建流、语言推断、重复复用、源重载恢复播放位置与暂停状态、会话级流释放），并补充 Jest 与模拟器验证

## 5. 集成与端到端闭环验证

- [x] 5.1 生成测试夹具（mp4/webm/mkv 视频；普通/中文/Zip64/空/坏 cbz；字幕 demo.srt(UTF-8)、demo.zh.srt(GBK)、demo.en.vtt、demo.utf16.srt(UTF-16)、损坏字幕；SMB 共享目录）并启动临时 SMB2 服务验证可访问
- [x] 5.2 模拟器验证本地视频（播放/暂停/seek/横竖屏/续播/退出重进、解码三模式播放与 logcat 顺序/回退、外挂字幕自动加载/GBK/UTF-16/切换/关闭/无字幕）与本地漫画（翻页/跳页/模式/适配/续读），并验证主题三模式切换、跟随系统、重启保持与浅色界面截图
- [x] 5.3 模拟器验证 SMB 匿名与账号连接（测试失败场景）、浏览、视频播放与拖动（含解码偏好与 SMB 同目录字幕）、漫画阅读、重启持久化、多连接与根路径约束并保存截图
- [x] 5.4 模拟器验证异常链路（无存储权限引导、错误凭据/不可达、损坏/空压缩包、不支持文件类型）并保存截图
- [x] 5.5 执行 `tsc --noEmit`、`eslint`、`jest`、`./gradlew :app:testDebugUnitTest`、`./gradlew :app:assembleDebug` 并确认全部通过
- [x] 5.6 编写 `docs/04-test-report.md`（场景 ↔ 证据/截图映射）、更新 `README.md` 与 `docs/05-env-changes.md`，运行 `openspec validate --all` 通过
- [x] 5.7 模拟器验证本地/SMB 手动字幕：默认目录、子目录与上级导航、任意文件名、GBK 中文、位置保持与重复/失败路径（截图按用户要求不提交）

## Workflow follow-up

- 提交阶段 2 / 阶段 3 产物给用户审核（审核通过前不归档变更）。
- 审核通过后运行 `openspec archive deliver-mvp` 将 spec 增量合并进 `openspec/specs/`，并停止临时 SMB 服务。
