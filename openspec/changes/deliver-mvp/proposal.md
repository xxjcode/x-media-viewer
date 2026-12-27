# Proposal

## Why

用户需要一个在手机上看视频和读漫画的统一工具：媒体既在本地存储，也在家里的 NAS（SMB）上；现有文件管理器与播放器割裂，NAS 上直接起播/翻页体验差。本次交付一个可迭代的 MVP，把"本地/SMB 浏览 → 视频播放 → 漫画阅读 → 最近进度"做成完整闭环。

## What Changes

- 新增三层应用外壳：首页（继续观看/阅读 + 快捷入口）、来源（本机 + 已保存 NAS 连接）、设置（权限、阅读偏好、清除记录、关于）。
- 新增统一文件浏览：本地存储与 SMB 共享共用同一套目录/文件列表、筛选、排序、返回与空/错/无权限状态。
- 新增 SMB 连接管理：多个连接并存、持久化、匿名或账号认证、连接测试、编辑/删除；每条连接支持可选的**根路径（共享内子目录）**作为该来源的浏览根。
- 新增视频播放器：支持常用容器（mp4/mkv/webm/mov/ts/flv/3gp/avi 等，取决于设备解码器），播放/暂停、拖动进度、±10s、横竖屏切换、缓冲与错误提示、续播进度、资源释放。
- 新增漫画阅读器：打开 zip/cbz（含 Zip64），过滤非图片、自然排序、左右分页与上下滚动模式、适应屏幕/宽度、跳页、阅读进度记忆、损坏/空/加密包错误提示。
- 新增本机回环流服务与原生桥：本地文件、SMB 文件、ZIP 条目统一以 HTTP Range 流输出，播放/阅读不整文件下载、不整文件过 JS 桥。
- 新增本地持久化：SMB 连接、最近记录（进度）、阅读偏好、主题模式与解码方式。
- 新增主题三模式：深色 / 浅色 / 跟随系统（默认跟随系统，立即生效并持久化）；播放器与阅读器保持黑色沉浸。
- 新增视频解码方式偏好：自动（默认，硬解优先 + 失败回退设备软解）/ 优先硬解 / 优先软解，作用于 ExoPlayer 系统解码器选择顺序；不内置第三方软解库（如 FFmpeg）。
- 新增外挂字幕支持：打开本地/SMB 视频时自动发现同目录匹配的文本字幕（`<视频名>.srt|vtt|ass|ssa|ttml` 及 `<视频名>.<语言>.<ext>`），自动识别 UTF-8 / UTF-16 / GB18030 编码并转 UTF-8 渲染；播放器提供"字幕"菜单（自动 / 关闭 / 轨道列表）及"选择其他字幕"手动选择器（默认视频当前目录，支持子目录与上级浏览、不越过来源根路径，文件名不要求匹配视频），无字幕、字幕损坏或手动选择失败不影响播放。
- 本轮仅交付并实测 Android；iOS 保留可移植结构，不做实机验证。

## Capabilities

### New Capabilities
- `app-shell`: 底部三页签与栈页面导航、主题三模式（深色/浅色/跟随系统）与设置页分区、存储权限入口与状态、阅读默认偏好、清除记录、关于信息。
- `media-library`: 首页最近观看/阅读记录、进度保存与续播、去重/排序/上限、失效连接记录处理、空状态引导。
- `local-storage`: 本地存储根（内部存储/应用目录）、权限引导、目录浏览、排序与类型筛选、打开媒体。
- `smb-sources`: SMB 连接模型与持久化（多连接、根路径子目录、匿名/账号）、测试连接与错误区分、共享内浏览、随机读流式访问。
- `video-playback`: 本地/SMB 视频起播、播放控制、解码方式偏好（自动/优先硬解/优先软解）、外挂字幕自动发现/编码转 UTF-8/选择面板、横竖屏、续播、错误与重试、流资源生命周期。
- `comic-reader`: zip/cbz 归档解析与过滤排序、错误分类、左右/上下阅读模式、适配方式、页码与进度持久化、流资源生命周期。

### Modified Capabilities
（无，项目初始能力基线。）

## Impact

- 新增 JS 代码：`src/`（domain / data / native / stores / ui / features / app）。
- 新增 Android 原生代码：`android/app/src/main/java/com/xmediaviewer/gateway/`（Kotlin），`AndroidManifest.xml` 权限与网络安全配置，`app/build.gradle` 引入 smbj 与 BouncyCastle。
- 新增运行时依赖：React Navigation、react-native-screens、react-native-video、react-native-svg、AsyncStorage、zustand。
- 数据：AsyncStorage 键 `xmv/v1/connections|recents|settings`（schema v1）。
- 验证：模拟器端到端 + impacket SMB2 测试服务 + Jest/Kotlin 单测；不改动已有系统配置。
- 设计细节见 `docs/02-architecture.md`、`docs/03-ui-design.md`；需求验收来源基线为 `docs/01-prd.md` 与本变更的 specs。
