# XMediaViewer

本地 + NAS（SMB）媒体查看器 MVP：Android 端视频播放与漫画（CBZ/ZIP）阅读，React Native 0.89（新架构）+ Kotlin 原生能力层。

+- 需求基线：[`docs/01-prd.md`](docs/01-prd.md)；OpenSpec 现行 spec：[`openspec/specs/`](openspec/specs/)（6 个能力：`app-shell`、`media-library`、`local-storage`、`smb-sources`、`video-playback`、`comic-reader`），`deliver-mvp` 已归档至 [`openspec/changes/archive/2027-01-01-deliver-mvp/`](openspec/changes/archive/2027-01-01-deliver-mvp/)
- 架构设计：[`docs/02-architecture.md`](docs/02-architecture.md)、交互式架构图 [`docs/design/architecture.html`](docs/design/architecture.html)
- UI 规范与视觉稿：[`docs/03-ui-design.md`](docs/03-ui-design.md)、[`docs/design/ui-mockup.html`](docs/design/ui-mockup.html)
- 验证报告：[`docs/04-test-report.md`](docs/04-test-report.md)；界面截图仅本地保留于 `tmp/screenshots/`（已加入 `.gitignore`，不入库）
- 开发流程：[`docs/00-process.md`](docs/00-process.md)；系统环境变更记录为本地文件 `tmp/05-env-changes.md`（已加入 `.gitignore`，不入库）
- 需求池（GitHub Issues + Projects）：流程说明见 [`docs/05-requirement-pool.md`](docs/05-requirement-pool.md)，条目在 [GitHub Issues](https://github.com/xxjcode/x-media-viewer/issues) 管理

## 功能范围（MVP）

| 能力 | 实现 |
| --- | --- |
| 本地来源 | 本机存储（`MANAGE_EXTERNAL_STORAGE` 引导授权；未授权时可用应用目录兜底）与内置应用目录 |
| NAS / SMB | SMB2/3（smbj 0.14.0）：多连接并存、匿名/账号（支持 `域\用户名`，如 `PCNAME\user`、`MicrosoftAccount\邮箱`）、可选 `rootPath` 根边界、测试连接、编辑/删除、连接池失效自动重建 |
| 文件浏览 | 目录优先 + 自然排序、目录/视频/漫画筛选、刷新与下拉刷新、隐藏文件/`__MACOSX` 过滤、空/错误/加载/无权限状态 |
| 视频播放 | ExoPlayer（Media3 1.8，react-native-video 6.20.0）：流式 Range 播放、控制层、±10s、拖动、横竖屏、续播（>5s 且距结尾 >10s）、进度保存、错误重试 |
| 解码方式 | 设置项 `自动 / 优先硬解 / 优先软解`，通过 `patch-package` 补丁透传到 Android `MediaCodecSelector`，`logcat -s XMVDecoder` 可查看候选顺序 |
| 外挂字幕 | 自动匹配同目录同名或带语言后缀（`srt/vtt/ass/ssa/ttml`）、自动转 UTF-8（BOM / 严格 UTF-8 / GB18030 / UTF-16）、播放器字幕面板（自动/关闭/指定轨道/未找到）；支持"选择其他字幕…"手动选择任意文件名（默认视频目录，可浏览子目录/上级，受来源根路径约束）并保持播放位置 |
| 漫画阅读 | CBZ/ZIP 中央目录解析（Zip64、stored/deflate、UTF-8 文件名、加密/坏包/空包拒绝）、单本流资源 + 页 URL 按需解析本地头/解压（支持 700MB+ 与数千页）、左右翻页/上下滚动、适应宽度/适应屏幕、点击区域、滑块跳页、续读（按页保存） |
| 主题与设置 | 深色/浅色/跟随系统（默认跟随系统；播放器与阅读器始终黑色沉浸）；阅读默认偏好；清除最近记录 |
| 持久化 | AsyncStorage JSON（键 `xmv/v1/connections`、`xmv/v1/recents`、`xmv/v1/settings`）；最近记录上限 50，去重按 URI |

## 技术架构

- **JS/TS**：`src/domain/` 纯领域逻辑（URI、媒体类型、ZIP 解析、流/字幕/漫画服务）；`src/data/` 与 `src/stores/`（Zustand + AsyncStorage）；`src/ui/` 设计系统与自绘 SVG 图标；`src/features/` 7 个页面；`src/navigation/` React Navigation 7 原生栈 + 底部页签。
- **原生 Kotlin（`android/app/src/main/java/com/xmediaviewer/gateway/`）**：`MediaGateway` 原生模块（`list/stat/readRange/readRangesAt/testConnection/createStreams/createComic/releaseStreams/getLocalRoots/getStorageAccess/openStorageAccessSettings/setOrientation/getAppVersion`）；本地/SMB 随机读；`127.0.0.1` 回环 HTTP 流服务（`/s/<id>` 普通流与 `/c/<bookId>/<index>` 漫画页；Range/206/416/HEAD；ZIP stored/deflate 切片流式解压；本地头懒解析缓存；字幕转码缓存）。
- **补丁**：`patches/react-native-video+6.20.0.patch`（由 `npm postinstall` 自动应用）：解码方式 `decoderMode` + `XMVDecoder` 日志；Media3 1.8 侧载字幕以 `SubtitleExtractor` 提取为 `application/x-media3-cues` 并与主媒体合并（`src/types/video.ts`、`lib/types/video.d.ts`、`src/specs/VideoNativeComponent.ts` 同步补类型）。
- **网络安全**：主清单 `network_security_config` 仅放行 `127.0.0.1/localhost` 明文；`src/debug` 清单额外仅对调试构建放行 `10.0.2.2:8081`（模拟器访问 Metro）。
- **权限**：`READ_EXTERNAL_STORAGE`（≤API32）、`WRITE_EXTERNAL_STORAGE`（≤API28）、`MANAGE_EXTERNAL_STORAGE`、`ACCESS_NETWORK_STATE`；无权限时浏览页展示提示与"去授权"。

## 目录结构

```text
XMediaViewer/
├─ App.tsx                    # 根组件：加载 stores + SafeAreaProvider + AppNavigator
├─ index.js
├─ src/
│  ├─ app/                    # （预留；当前 AppNavigator 位于 navigation/）
│  ├─ data/repositories.ts    # AsyncStorage JSON 读写与串行写队列
│  ├─ domain/                 # errors/location/mediaTypes/models/subtitles/zip/services
│  ├─ features/               # home/sources/settings/smb/browser/player/reader
│  ├─ native/                 # NativeModules.MediaGateway 类型化封装
│  ├─ navigation/             # AppNavigator + 路由类型
│  ├─ stores/                 # settings/connections/recents（Zustand）
│  └─ ui/                     # theme/icons/components
├─ __tests__/                 # Jest 单测（location/zip/services/stores）
├─ android/app/src/main/java/com/xmediaviewer/gateway/   # Kotlin 原生能力层
├─ android/app/src/test/java/com/xmediaviewer/gateway/   # JVM 单测（HttpRange/Streaming）
├─ patches/                   # patch-package 补丁
├─ scripts/                   # gen-fixtures.py / verify.sh
├─ docs/                      # 00~05 文档与 design/
├─ tmp/                       # 本地截图与环境变更记录（已忽略，不入库）
└─ openspec/                  # 需求变更与能力 specs
```

## 环境要求

- Node.js ≥ 22.11（`package.json` engines；开发时 v26 可用）、npm
- JDK 17（`JAVA_HOME`）
- Android SDK（`ANDROID_HOME`，compileSdk/targetSdk 37、buildTools 37.0.0、minSdk 24）与 Android NDK 28.2.13676358（新架构构建需要；另需 SDK 自带的 CMake/Ninja）
- 已启动的 Android 模拟器或真机（adb 可用）
- 首次构建需联网下载 npm 依赖、Gradle 9.4.1 wrapper、Google Maven 与 Maven Central 依赖（网络受限时需为 npm/Gradle 配置代理）

## 快速开始

```bash
# 1. 安装依赖（postinstall 会执行 patch-package 应用 react-native-video 补丁）
npm install

# 2. 启动 Metro（调试包需要）
npm start -- --port 8081
# 另一个终端：adb reverse tcp:8081 tcp:8081

# 3. 构建并安装 Debug APK
cd android && ./gradlew :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n com.xmediaviewer/.MainActivity
```

- 独立运行（不依赖 Metro）可构建 Release 包（当前使用模板 debug keystore 签名，仅用于内部安装验证）：
  ```bash
  cd android && ./gradlew :app:assembleRelease
  adb install -r app/build/outputs/apk/release/app-release.apk
  ```
- 首次使用"本机存储"：在"来源"或浏览页点击"去授权"，在系统"所有文件访问权限"页授予；未授权时仍可使用"应用目录"。

> 构建若需代理下载依赖，可在执行 Gradle 前设置 `HTTPS_PROXY` / `HTTP_PROXY` 环境变量。

## 测试与验证

```bash
# 一键静态检查 + Jest + Kotlin JVM 单测 + Debug 构建
./scripts/verify.sh

# 生成 E2E 测试夹具（漫画 CBZ/中文名/坏包/加密标志/空包、字幕 UTF-8/GBK/UTF-16/VTT/ASS/TTML、SMB 目录树）
# 将 bbb.mp4/bbb.webm/bbb.mkv 预先放到 --out 目录即可一并复制
python3 scripts/gen-fixtures.py --out /tmp/xmv-fixtures
```

- 手工端到端（模拟器）步骤、SMB 临时服务命令与完整结果见 [`docs/04-test-report.md`](docs/04-test-report.md)。
- 推测/未覆盖项与已知限制同样记录在该报告的"未覆盖项与限制"章节。

## 已知限制与设计权衡（摘要）

- **凭据存储**：SMB 账号密码按 MVP 设计以 JSON 存 AsyncStorage 应用私有目录（明文，仅本 App 沙箱），后续迭代 `CredentialVault`（Keystore/Keychain）。
- **SMB 兼容性**：使用 smbj SMB2/3（不支持 SMB1）；E2E 用 impacket SMB2 服务实测，未逐一验证所有品牌 NAS 的方言/权限差异。
- **解码偏好**：`优先硬解/优先软解` 通过候选排序 + 保留回退实现，不是强制禁用；实际生效取决于设备 MediaCodec，可用 `logcat -s XMVDecoder` 验证。
- **字幕**：支持外挂文本字幕（`srt/vtt/ass/ssa/ttml`）：同目录自动匹配 + 任意文件手动选择（可浏览目录，默认视频所在目录，受来源根路径约束）；手动添加与选择仅当前播放会话有效。不支持内嵌字幕抽取、图形字幕（PGS/VobSub）、在线字幕下载；字幕样式用 Media3 默认。非 UTF-8 的 ZIP 文件名（旧 GBK 包）暂不支持。
- **漫画**：支持 ZIP/CBZ（stored/deflate，含 Zip64）；不支持 RAR/CBR、7z、文件夹图片序列、双页/切边。
- **平台**：Android 实测（API 33 模拟器 320×640）；iOS 未适配。
- **Release 签名**：使用模板 debug keystore，仅用于自测安装，不用于分发。

## OpenSpec 工作流

- 变更 `deliver-mvp` 已通过 `openspec validate --all` 并归档至 `openspec/changes/archive/2027-01-01-deliver-mvp/`；实现任务见归档内 `tasks.md`。
- `openspec/specs/` 现为 0.1.0 行为基线；后续需求变更按 OpenSpec 流程新建 change，审核与验证通过后再归档。
