# 验证报告（阶段 3 端到端闭环）

> 项目：XMediaViewer（本地 + NAS 视频播放 / 漫画阅读 Android MVP）
> 日期：2026-12-27（2026-12-28 补充手动字幕选择自测修复；2027-01-01 发布 0.1.0，更新 XMV 图标与品牌字标）
> 对应 OpenSpec 变更：`deliver-mvp`（已归档至 `openspec/changes/archive/2027-01-01-deliver-mvp/`；现行 spec 在 `openspec/specs/`）
> 结论：**阶段 2 实现与阶段 3 自动化 + 模拟器端到端验证完成，主链路与异常链路通过**；未覆盖项与已知限制见第 8 节，请用户审核。

## 1. 验证环境

| 项 | 值 |
| --- | --- |
| 主机 | Linux x86_64（Fedora，JDK 17） |
| 应用 | React Native 0.89.1（新架构 / Fabric）/ React 19.3.0；`com.xmediaviewer` |
| 原生 | Kotlin 2.3.21、Gradle 9.4.1、Android SDK（compileSdk/targetSdk 36, minSdk 24）、NDK 28.2 |
| 视频内核 | react-native-video 6.20.0 + Media3/ExoPlayer 1.8.0（含 `patches/react-native-video+6.20.0.patch`） |
| 模拟器 | `emulator-5554`：sdk_gphone64_x86_64（Android 13 / API 33），竖屏 320×640 @160dpi，横屏 640×320 |
| SMB 服务端 | impacket 0.13.1 `smbserver.py -smb2support`（宿主机，模拟器经 `10.0.2.2` 访问） |
| 测试工具 | adb、uiautomator dump、Jest 35、Gradle `testDebugUnitTest`、OpenSpec 2.4.2、`scripts/verify.sh` |

## 2. 自动化检查结果

执行时间：2026-12-27（最后一次代码改动之后）；一键复现：`./scripts/verify.sh`。

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` | 通过（0 error） |
| ESLint | `npx eslint App.tsx src __tests__ jest.setup.js` | 通过（0 error；178 warnings：`no-inline-styles` 151、`no-void` 16、`no-bitwise` 8、`react/no-unstable-nested-components` 2、`no-shadow` 1） |
| Jest | `npx jest --silent` | 4 suites / **35 tests passed**（含手动字幕目录过滤、任意文件名建流、SMB 文件引用、语言后缀推断与错误路径） |
| Kotlin JVM 单测 | `./gradlew :app:testDebugUnitTest` | `HttpRangeTest` 3 + `StreamingTest` 6 + `SmbIdentityTest` 5 = **14 tests passed** |
| Debug 构建 | `./gradlew :app:assembleDebug` | BUILD SUCCESSFUL；APK `android/app/build/outputs/apk/debug/app-debug.apk`（约 176 MB，含调试符号） |
| Release 构建 | `./gradlew :app:assembleRelease` | BUILD SUCCESSFUL（10m 7s，282 tasks；4 个 ABI；产物 `android/app/build/outputs/apk/release/app-release.apk` 约 78 MB，模板 debug keystore 签名）；`adb install -r` 后**无需 Metro**独立启动，首页/播放/主题跟随均正常 |
| OpenSpec | `openspec validate --all` | 归档前 `change/deliver-mvp` 通过；归档后 6 个 `spec/*` 全部通过（6 passed, 0 failed） |
| 夹具脚本 | `python3 scripts/gen-fixtures.py --out <tmp>` | 冒烟通过（生成 14 个 XMVTest 夹具文件） |

Jest 覆盖：`location.test.ts`（URI 编解码、中文/空格、路径规范化与越界、自然排序、媒体类型、字幕语言与格式、大小/时长格式化）、`zip.test.ts`（字幕同目录匹配、任意文件名语言后缀推断、普通/存储/deflate/目录/Zip64/截断/随机字节 ZIP 目录解析）、`services.test.ts`（目录过滤排序、漫画筛选/自然排序/归档切片/stored/错误码、字幕发现与 SMB 父路径及失败静默、手动字幕目录过滤/错误上抛/任意文件名建流/语言推断/SMB 路径/非法格式与失败传播）、`stores.test.ts`（设置/连接/最近记录持久化、损坏 JSON 回落、校验、去重/上限/进度）。

Kotlin JVM 覆盖：`HttpRangeTest`（Range 解析、非法/越界、无 Range 回退）；`StreamingTest`（本地 Range 200/206/416/HEAD、404、stored/deflate 归档切片 Range、GBK/UTF-8 BOM/UTF-16LE/UTF-16BE → UTF-8 转码、release 后 404、**单本漫画资源 1100 页无按页上限且 `/c/<bookId>/<index>` 懒解析本地头并支持 Range/HEAD/释放后 404**）；`SmbIdentityTest`（Windows/NAS 账号 `域\用户名`、`MicrosoftAccount\邮箱`、`.\本地用户` 与异常反斜杠输入的解析）。

## 3. 测试夹具与 SMB 服务

- 夹具生成脚本：[`scripts/gen-fixtures.py`](../scripts/gen-fixtures.py)（纯 Python 生成 PNG/CBZ/字幕，不依赖 Pillow/ffmpeg）。
- 本地夹具推送位置：模拟器 `/sdcard/Movies/XMVTest/`；应用目录夹具：`/storage/emulated/0/Android/data/com.xmediaviewer/files/Samples/`。

| 类别 | 夹具 |
| --- | --- |
| 视频 | `bbb.mp4`（H.264，10s）、`bbb.webm`（10s）、`bbb.mkv`（Matroska/H.264，10s，自 test-videos.co.uk 下载）、`long.mp4`（`adb shell screenrecord --time-limit 32` 生成，实际 54s，用于续播）、`broken.mp4`（非视频内容，错误态） |
| 字幕（与 `bbb.*` 同名） | `bbb.srt`（UTF-8）、`bbb.zh.srt`（GB18030）、`bbb.ja.srt`（UTF-16LE BOM）、`bbb.en.vtt`、`bbb.ass`、`bbb.ttml`、`bbb.en.ttml`（共 7 条） |
| 漫画 | `冒险漫画-第01卷.cbz`（deflate，5 页，高宽比各异）、`Stored_Vol2.cbz`（ZIP_STORED，嵌套路径）、`中文条目.cbz`（中文文件名 + `__MACOSX` + `readme.txt`）、`broken.cbz`（非 ZIP）、`noimages.cbz`（无图片）、`encrypted.cbz`（加密标志位） |
| SMB 共享 | 根：`bbb.mp4`、`中文条目.cbz`；`Anime/2026/`：`bbb.mp4`、`bbb.srt`、`冒险漫画-第01卷.cbz`、`中文条目.cbz` |

SMB 服务命令（临时启动，验证后已停止并清理）：

```bash
# 匿名共享 share（端口 4450）
/tmp/smbenv/bin/python /tmp/smbenv/bin/smbserver.py -smb2support -ip 0.0.0.0 -port 4450 share /tmp/xmv-fixtures/smb-share
# 账号共享 nas（端口 4451，xmv / Secret123）
/tmp/smbenv/bin/python /tmp/smbenv/bin/smbserver.py -smb2support -ip 0.0.0.0 -port 4451 -username xmv -password Secret123 nas /tmp/xmv-fixtures/smb-share
```

SMB 错误码映射另用宿主机 JVM 探针（临时 `SmbProbeTest`，验证后删除）直连上述服务验证：
`testConnection`：正确 → OK；错误根路径 → `SMB_ROOT_NOT_FOUND`；错误共享 → `SMB_SHARE_NOT_FOUND`；错误端口 → `SMB_UNREACHABLE`；错误密码 → `SMB_AUTH_FAILED`；正确账号 → OK；缺失文件 `stat` → `exists=false`。

## 4. 端到端场景 ↔ 结果 ↔ 截图映射

截图保存在本地 `tmp/screenshots/`（已加入 `.gitignore`，不入库）；下表仅列截图文件名。

### 4.1 应用外壳、主题与设置

| 编号 | 场景（PRD / spec） | 实测结果 | 证据 |
| --- | --- | --- | --- |
| A1 | 冷启动 → 首页（有记录 / 无记录空态） | 首屏先展示水化加载，stores 加载后进入首页；有最近记录时显示"继续观看 / 最近漫画"卡片与进度条（视频显示"已观看 mm:ss / mm:ss"，漫画显示"第 n/N 页"）；清除记录后显示空态与快捷入口 | `01-home-recents.png`、`28-home-empty.png` |
| A2 | 设置页（外观三选、解码三选、权限行、默认阅读偏好、清除记录、关于版本） | 全部渲染并可操作；关于显示 `XMediaViewer 0.1.0`；分区滚动正常 | `24-settings-light.png`、`25-settings-scrolled.png` |
| A3 | 深色/浅色/跟随系统 | 深色：设置页与首页整体深色 token；浅色：浅色；跟随系统：选回后跟系统（浅色）；设置持久化：设为深色并重启后仍为深色 | `26-settings-dark.png`、`27-home-dark.png`、`27b-system-follow-dark.png`、`24-settings-light.png` |
| A4 | 跟随系统时系统配色变化 | 主题设为"跟随系统"后，`adb shell cmd uimode night yes/no` 切换系统夜间模式，应用首页实时跟随切换深色/浅色（无需重启，Release 独立包实测，恢复 `night no` 后回到浅色） | `27b-system-follow-dark.png`（对比 `01-home-recents.png`） |
| A7 | Release 独立包（无 Metro）冒烟 | Release APK 安装启动正常（无 Metro/无 adb reverse），加载持久化数据（连接/设置/最近记录），从首页记录进入播放器正常播放 | 步骤记录 + `01-home-recents.png` |
| A5 | 默认阅读偏好持久化并联动阅读器 | 设置"上下滚动 + 适应屏幕"→ 重启后设置仍保持 → 打开新漫画默认以纵向滚动 + 适应屏幕打开；随后恢复默认"左右翻页 / 适应宽度" | `19-comic-vertical-contain.png` |
| A6 | 清除最近记录 | 弹出确认框；确认后首页记录清空（空态），连接与设置不受影响 | `28-home-empty.png` |

### 4.2 本地来源、权限与文件浏览

| 编号 | 场景 | 实测结果 | 证据 |
| --- | --- | --- | --- |
| B1 | 本机存储浏览（`/storage/emulated/0`） | 目录优先 + 自然排序；行显示图标/类型/大小/日期；顶部筛选"全部/视频/漫画"生效（漫画筛选仅列出 6 个 `.cbz`） | `06-browser-local.png` |
| B2 | 存储权限未授予 | 撤销 `MANAGE_EXTERNAL_STORAGE` 后打开本机存储：显示"需要所有文件访问权限"提示与"去授权"按钮，不崩溃 | `08-browser-permission-denied.png` |
| B3 | 去授权 → 系统页 → 返回自动刷新 | 点击"去授权"打开系统 `AppManageExternalStorageActivity`；在系统页开启权限后返回应用，AppState=active 触发重新加载，目录正常显示（无需手动刷新） | 步骤记录 + `06-browser-local.png` |
| B4 | 应用目录兜底 | "来源 → 应用目录"直接列出应用外部目录下的 `Samples/`，不依赖存储授权；可打开其中的 CBZ 并正常渲染 | `06b-browser-app-dir.png`、`20b-comic-app-dir.png` |
| B5 | 目录导航与返回 | 进入多级目录（`Movies/XMVTest`）；页内返回/系统返回逐级回退，抵达来源根边界（本机 `/` 或 SMB `rootPath`）后再返回退出浏览页；返回后筛选保持 | 步骤记录 + `07-browser-smb-rootpath.png` |
| B6 | 加载/空/错误/刷新 | 浏览页含骨架加载；空目录与筛选为空有占位提示；错误态有重试/返回；刷新按钮与下拉刷新可用 | 代码路径 + 步骤记录 |

### 4.3 视频播放（本地）

| 编号 | 场景 | 实测结果 | 证据 |
| --- | --- | --- | --- |
| C1 | MP4（H.264）播放 | 经回环 HTTP 流播放正常，横屏全屏、控制层自动隐藏（3s）、点按显示 | `09-player-controls.png` |
| C2 | WebM 播放 + 同名外挂字幕 | `bbb.webm` 正常播放并自动命中 `bbb.ass` 字幕显示 | `11-player-webm-subtitle.png` |
| C3 | MKV 播放 + 同名外挂字幕 | `bbb.mkv`（Matroska/H.264）正常播放，自动加载 `bbb.ass` 并渲染中文字幕 | `11b-player-mkv-subtitle.png` |
| C4 | 外挂字幕自动/手动/关闭/未找到 | 7 条字幕按自然序列出并显示语言标签；自动默认第一条（ASS）；手动切到 `bbb.zh.srt`（GBK）正确显示中文；切换"关闭"后字幕消失；无同名侧车视频（`long.mp4`）显示"字幕：未找到" | `10-player-subtitle-gbk.png`、`13-player-subtitle-panel.png`、`15-player-resume-toast.png` |
| C5 | 字幕面板（横/竖屏） | 横屏右侧面板、竖屏底部面板；列表可滚动；显示条数/语言·格式/当前选中 | `13-player-subtitle-panel.png` |
| C6 | 横竖屏 | 进入自动横屏；顶部旋转按钮切换竖屏，竖屏下控制层与字幕面板布局正常；退出恢复竖屏 | `12-player-portrait.png` |
| C7 | 播放控制（暂停/播放、±10s、拖动、结束重播） | 暂停/播放切换正常；视频结束后按"快退10秒"回跳并续播；在进度条上点按/拖动跳转到目标位置（00:54 → 00:09）并继续播放；结束状态点播放从 0 重播 | 步骤记录（时间值截图） |
| C8 | 续播与进度保存 | 54s 长视频播放至 00:27 退出：首页记录显示进度；再次从首页打开显示"已从 00:27 继续播放"并从 00:28 继续；播放中每 5s 保存、退出/结束保存 | `15-player-resume-toast.png`、`01-home-recents.png` |
| C9 | 播放失败与重试 | 打开 `broken.mp4` 显示"播放失败，可能是不支持的文件格式"+ 重试/返回；重试重新走流创建并再次进入错误态；返回回到浏览页 | `14-player-error.png` |
| C10 | 解码方式三模式 | `优先软解`：`XMVDecoder: mode=software ... order=c2.android.avc.decoder,c2.goldfish.h264.decoder`；`优先硬解`：`order=c2.goldfish.h264.decoder,c2.android.avc.decoder`（均保留全部候选用于回退）；`自动`：走 `MediaCodecSelector.DEFAULT`（不打日志） | logcat 记录；设置见 `24-settings-light.png` |
| C11 | 解码设置即时生效范围 | 修改设置后在新的播放会话生效（重试/重开播放器重新读取 `decoderMode`） | 步骤记录（软/硬两次新会话日志） |
| C12 | 手动选择任意文件名字幕（本地） | `clip.mp4` 同目录无同名侧车字幕时面板显示"未找到字幕"并提供"选择其他字幕…"；选择器默认进入视频目录 `inner`，列出 `unmatched.srt`（不要求与视频同名）；选择后标注"手动添加"、立即渲染中文、播放位置保持 00:02 | 步骤记录（回归截图按用户要求不提交） |
| C13 | 手动字幕子目录 / 上级 / GBK / 多轨 | 选择器可进入 `sub/` 选 `child.zh.srt`（GBK）显示"中文 · SRT"并正常渲染中文；可点"上一级"到父目录看到 `parent.srt`；面板可容纳/滚动多条轨道并高亮当前轨道；重复点击已有轨道不重复建流 | 步骤记录（回归截图按用户要求不提交） |

### 4.4 漫画阅读（本地）

| 编号 | 场景 | 实测结果 | 证据 |
| --- | --- | --- | --- |
| D1 | CBZ 打开与首屏 | 解析中央目录、按名称自然排序、流式加载图片；进入阅读器默认第 1 页、左右翻页、适应宽度 | `17-comic-reader-page1.png` |
| D2 | 左右翻页与点击区域 | 右侧点击下一页、左侧点击上一页；点击中部隐藏/显示 UI；隐藏时状态栏一并隐藏 | 步骤记录 |
| D3 | 滑块跳页 | 点击进度滑块跳至第 3 / 5 页并同步页码与进度条 | `18-comic-slider-page3.png` |
| D4 | 上下滚动模式 + 适应屏幕 | 切换模式后保持当前页；适应屏幕在屏幕内 contain 居中显示；再次切换适配时保持当前页（修正了切换适配后偏位问题） | `19-comic-vertical-contain.png` |
| D5 | 续读 | 退出时保存当前页；重开同一 CBZ 回到上次页（第 3 / 5 页）；首页显示"继续阅读 冒险漫画-第01卷 · 第 3/5 页" | `01-home-recents.png` |
| D6 | 中文文件名与垃圾项过滤 | `中文条目.cbz` 正确解析 `第1页.png` 等中文条目，忽略 `__MACOSX/` 与 `readme.txt` | `20-comic-chinese-cbz.png` |
| D7 | 错误包 | `broken.cbz` → "压缩包损坏或格式不支持"；`noimages.cbz` → "未找到可阅读的图片"；`encrypted.cbz` → "暂不支持加密压缩包"；均可重试/返回 | `21-comic-error-broken.png`、`22-comic-error-noimages.png`、`23-comic-error-encrypted.png` |
| D8 | ZIP_STORED 条目 | `Stored_Vol2.cbz` 出现在漫画筛选列表，页面流参数覆盖 stored 分支（见 `services.test.ts` stored 用例）；UI 全链路主验证使用 deflate 包 | 夹具 + Jest 用例 |

### 4.5 NAS / SMB

| 编号 | 场景 | 实测结果 | 证据 |
| --- | --- | --- | --- |
| E1 | 添加匿名 SMB 连接（含 `rootPath=Anime/2026`） | 表单校验通过；"测试连接"成功显示绿色横幅；保存并浏览打开；路径栏显示 `share/Anime/2026`，仅显示根路径内文件（根目录 `bbb.mp4` 被隐藏，根边界生效） | `03-smb-form-filled.png`、`04-smb-form-test-success.png`、`07-browser-smb-rootpath.png` |
| E2 | SMB 视频播放与外挂字幕 | 经 SMB 随机读 + 回环流播放 `bbb.mp4` 正常；自动发现共享目录内 `bbb.srt` 并渲染（"Default subtitle: Big Buck Bunny"）；硬解偏好日志生效 | `16-player-smb.png`、`16b-player-smb-subtitle.png` |
| E3 | SMB 漫画阅读 | 通过 `stat`/`readRangesAt` 批量读中央目录与本地头、`createStreams` 流式解压页面，正常渲染 | `31-smb-comic.png` |
| E4 | SMB 连接空闲失效后自动恢复 | 长时间空闲后 SMB 连接被服务端断开（smbj 报 `DiskShare has already been closed`）；连接池检测到 `connection/share.isConnected=false` 或捕获传输失败后驱逐失效句柄并重建一次，视频/漫画打开成功（首次可能多 1–2s 重连加载） | 步骤记录 + `31-smb-comic.png` |
| E5 | 账号连接：错误凭据失败、正确凭据成功 | `xmv` + 错误密码：测试连接显示"用户名或密码错误，请检查后重试"；改为正确密码后测试成功，可保存并浏览 | `29-smb-auth-error.png` |
| E6 | 多连接并存 / 编辑 / 删除 | 同时存在匿名与账号两条连接；编辑表单回填并更新；删除弹确认框，确认后从列表移除 | `02-sources-connections.png`、`30-smb-delete-confirm.png` |
| E7 | 表单校验 | 空表单保存时展示必填错误（名称/地址/共享名/用户名等）且不跳转 | `05-smb-form-validation.png` |
| E8 | 连接错误分类 | 宿主机 JVM 探针验证 `SMB_ROOT_NOT_FOUND` / `SMB_SHARE_NOT_FOUND` / `SMB_UNREACHABLE` / `SMB_AUTH_FAILED` 映射；UI 层错误文案与表单横幅展示一致 | 第 3 节记录 |
| E9 | SMB 手动选择字幕 | 匿名 SMB（共享根为来源根）打开 `inner/clip.mp4`：选择器默认 `share/inner`，可进入 `subs/` 选择 GBK `smb-child.zh.srt` 显示中文，也可"上一级"到 `share` 选择 `parent.srt`；选择后 SMB 视频继续播放且位置恢复 | 步骤记录（回归截图按用户要求不提交） |

### 4.6 异常与边界

| 编号 | 场景 | 实测结果 | 证据 |
| --- | --- | --- | --- |
| F1 | 无存储权限 | 浏览页错误提示 + 去授权引导 + 返回自动刷新 | `08-browser-permission-denied.png` |
| F2 | 不支持/损坏视频 | 错误面板 + 重试/返回；不写入播放进度 | `14-player-error.png` |
| F3 | 损坏/空/加密漫画包 | 三种明确中文错误文案，均可重试/返回 | `21`–`23` |
| F4 | SMB 错误凭据 | 中文错误横幅；保存后进入浏览页显示错误重试态 | `29-smb-auth-error.png` |
| F5 | 字幕失败不影响播放 | `discoverSubtitles` 捕获异常返回空列表；无字幕视频正常播放并显示"未找到" | 代码 + `15-player-resume-toast.png` |
| F6 | 流资源释放 | 退出播放器/阅读器/重试时调用 `releaseStreams`；回环服务未知流返回 404（JVM 测试）；JVM 测试覆盖 release 后 404 | `StreamingTest` |
| F7 | 返回键作用域 | Browser 返回键仅在页面聚焦时拦截；Player/Reader 中按系统返回直接退出当前页且不改动底层浏览路径；退出播放器恢复竖屏 | 步骤记录 |

## 5. 需求验收映射（PRD）

| PRD 条目 | 验收要点 | 结果与证据 |
| --- | --- | --- |
| R1 视频播放 | mp4/webm/mkv 播放、暂停/seek/±10s、横竖屏、续播、字幕自动/手动选择/切换/关闭、解码偏好、失败提示 | 通过：C1–C13（截图 09–16b；logcat `XMVDecoder`；手动字幕回归步骤记录） |
| R2 漫画阅读 | zip/cbz 列表与翻页、左右/上下、适配、跳页、续读、损坏/空/加密提示 | 通过：D1–D8（截图 17–23） |
| R3 本地读取 | 本机存储 + 应用目录、权限引导与兜底、目录/筛选/刷新 | 通过：B1–B6（截图 06、06b、08） |
| R4 NAS / SMB | 匿名与账号、测试连接失败提示、多连接、rootPath 边界、浏览/视频/漫画/字幕（自动与手动） | 通过：E1–E9（截图 02–05、07、16、16b、29–31；手动字幕回归步骤记录） |
| R5 统一体验与基础能力 | 首页最近记录/空态、来源管理、设置、主题三模式与跟随系统、持久化、关于、清除记录 | 通过：A1–A6（截图 01、24–28） |
| R6 可迭代架构 | 原生桥契约、ProviderRef 抽象、资源释放、错误码归一、OpenSpec 校验、文档与一键验证脚本 | 通过：见第 2、3 节与 `docs/02-architecture.md`、`openspec validate --all` |

OpenSpec 能力映射：`app-shell` → A1–A6；`media-library` → B1/B5/B6、D1–D8；`local-storage` → B1–B4；`smb-sources` → E1–E8；`video-playback` → C1–C11；`comic-reader` → D1–D8、E3。

## 6. 验证中发现并修复的问题

| 问题 | 原因 | 修复 |
| --- | --- | --- |
| 调试包无法连接 Metro（cleartext blocked） | 主网络安全配置仅放行 loopback，RN 调试默认访问 `10.0.2.2:8081` | 新增 debug 专用清单与网络安全配置（仅 debug 放行 `10.0.2.2`），release 保持不变 |
| 外挂字幕不显示 / 选择竞态 | Media3 1.8 默认禁用旧字幕解码；具体 `MediaSource.Factory` 不合并 `subtitleConfigurations`；初始按 `title` 选择与轨道准备竞态 | RNV 补丁：侧载字幕走 `SubtitleExtractor` 提取为 `application/x-media3-cues` 并 `MergingMediaSource` 合并；JS 在 `onTextTracks` 后按 `index` 选择；首次挂载 `<Video>` 时一并传入 `source.textTracks` 避免重载 |
| 播放器打开时底层浏览器也被系统返回键改动路径 | Browser 的 `BackHandler` 在未聚焦时仍生效 | 改为 `useFocusEffect` 内注册/注销 |
| SMB 空闲后报 `DiskShare has already been closed` | smbj 连接/共享失效后连接池仍复用旧 holder；错误经内部映射后未触发重试 | 连接池复用前校验 `connection.isConnected && share.isConnected`；传输类失败（含 smbj 运行时关闭异常/SMB 会话过期状态）仅驱逐当前 holder 并重建重试一次；加锁打开避免并发双开互相关闭 |
| 字幕面板横屏列表超出无法选到下方字幕 | 面板内容未滚动 | 选项包入 ScrollView，横屏 `flex:1`、竖屏底部面板 `flexShrink` |
| 漫画切换"适应屏幕/宽度"后滚动位置错位 | 纵向模式页高改变但未重新对齐当前页 | 模式/适配变化后 `scrollToIndex` 当前页 |
| 编辑 SMB 表单底部"删除连接"被挤出 | 底部按钮与删除链接同行 | 底部改为按钮行 + 居中删除链接两行布局 |
| 列表行与设计稿不一致/重复页码 | 骨架样式与背景未统一；阅读器底部重复页码文本 | 卡片行补 `surface/border`；移除重复文本 |
| SMB 打开较大漫画失败（约 700MB，实测 1200 页） | 原实现打开时用 `readRangesAt` 预读全部本地头（批量上限 4096），并为每页调用 `createStreams` 注册流（上限 1024），大归档超限失败且 SMB 往返过多 | 改为 `createComic` 注册 1 个 book 资源，页地址稳定为 `/c/<bookId>/<index>`；原生首次请求该页时懒读 30B 本地头计算/缓存 `dataOffset`，按需解压；移除按页流与批量头上限。JVM 单测覆盖 1100 页；700MB/1200 页归档在本地与 impacket SMB 实测打开并跳到第 1183 页成功（回归截图按用户要求未提交） |
| 视频字幕文件名与视频名不严格对应时无法选择（用户自测） | 自动发现仅匹配 `<视频名>.<ext>` / `<视频名>.<语言>.<ext>`，字幕面板无手动入口 | 字幕面板新增"选择其他字幕…"；应用内选择器默认视频目录，支持子目录/上级与来源根边界，列出任意文件名支持格式字幕；选择后建流、标注"手动添加"并保持播放位置；详见 3.4 / C12 / C13 / E9 |

## 7. 复现步骤（摘要）

```bash
# 静态检查 / 单测 / 构建
./scripts/verify.sh

# 夹具（先把 bbb.mp4 / bbb.webm / bbb.mkv 放到 --out 目录，脚本会复制进 XMVTest/ 与 smb-share/）
python3 scripts/gen-fixtures.py --out /tmp/xmv-fixtures

# 模拟器
adb -s emulator-5554 push /tmp/xmv-fixtures/XMVTest/. /sdcard/Movies/XMVTest/
adb -s emulator-5554 install -r android/app/build/outputs/apk/release/app-release.apk   # 独立包，无需 Metro
# 或调试包：adb -s emulator-5554 reverse tcp:8081 tcp:8081 && adb -s emulator-5554 install -r android/app/build/outputs/apk/debug/app-debug.apk
adb -s emulator-5554 shell am start -n com.xmediaviewer/.MainActivity

# SMB 临时服务见第 3 节（4450 匿名 / 4451 账号）；测试模式下 adb reverse tcp:8081 tcp:8081 并 npx react-native start
```

## 8. 未覆盖项、限制与风险

| 项 | 说明 / 风险 | 处理建议 |
| --- | --- | --- |
| 真实 NAS / Windows 共享 | 仅用 impacket SMB2 服务验证匿名与账号认证、随机读、断线重连；不同 NAS 的方言/权限/签名字段可能有差异 | 首轮真机验收对接实际 NAS 观察；如遇兼容问题优先升级 smbj 或补充方言配置 |
| 空闲后首次 SMB 操作延迟 | 连接被服务端断开后需重连，首次打开可能多 1–2s（模拟器环境 impacket 重连偶发接近 10s） | 已保证自动恢复不报错；如需可后续加心跳保活 |
| 硬件/软解偏好 | 在 x86_64 模拟器验证的是 `MediaCodecSelector` 候选顺序与回退候选集合，未在真机测量硬/软解性能差异 | 真机上用 `logcat -s XMVDecoder` 确认候选顺序与最终选择 |
| 大文件/高码率/长视频 | 播放验证使用 10s 的小体积视频与 54s 屏幕录制片段；未做大文件、4K、HDR、长时间连续播放压力/内存测试 | 流式分块与 Range 已按设计实现；建议用真实 NAS 大文件补充验证 |
| 超大漫画（>700MB / 数千页 / >4GB Zip64） | 已覆盖 700MB、1200 页归档（含 700MB 填充偏移）在本地与 impacket SMB 上打开与跳页；未在真实大页数/多 GB 归档上长时间连续翻页，也未在真实品牌 NAS 上测；单页本地头损坏会延迟到该页请求时暴露 | 单本资源 + 懒解析本地头/按需解压；继续用真实大归档复测，必要时再加页级错误提示/缓存优化 |
| 字幕类型细节 | 目视验证了 ASS 默认字幕与 GBK SRT 渲染、面板 7 轨切换/关闭；UTF-16/VTT/TTML 的转码与建流由 JVM/Jest 覆盖并出现在轨道列表，未逐条目视渲染效果；ASS 高级特效依赖 Media3 SSA 解析能力 | 如需逐格式确认可补充目视截图 |
| 手动字幕会话保持与短暂切换 | 手动添加的字幕仅本次播放会话有效（重进恢复自动匹配）；首次手动添加会触发媒体源重新准备并恢复到原位置（短暂"正在切换字幕…"）；未做手动字幕选择持久化 | 设计为会话级以保持与选择模式一致；如需记住每个视频的字幕选择可另立需求（记录字幕路径并处理失效/权限） |
| Zip64 与数据描述符 | 由 `zip.test.ts` 合成夹具覆盖解析；未在 UI 上实际打开 Zip64 大包（生成脚本仅生成标准 ZIP） | 用真实大 CBZ 补充验证 |
| 漫画格式 | 仅 ZIP/CBZ；不支持 RAR/CBR、7z、文件夹图片序列、双页/切边（PRD 非目标/迭代） | 后续 OpenSpec change |
| 凭据安全 | SMB 密码按 MVP 设计明文存 AsyncStorage 应用私有沙箱；未接 Keystore 加密 | 后续 `CredentialVault` 替换点已预留（docs/02） |
| 旧 GBK 文件名 ZIP | 目录名按 UTF-8 解码；非 UTF-8 旧编码包可能乱码/不匹配图片后缀导致空包 | 文档已注明；迭代可加原生转码 |
| 平台与系统版本 | 仅在 Android 13（API 33）模拟器实测；iOS 未适配；未在 Android 14/15 实机验证 `MANAGE_EXTERNAL_STORAGE` 流程差异 | 首轮真机安装验收 |
| Release APK 签名 | Release 构建使用模板 debug keystore，仅用于安装验收，不能用于分发 | 正式发布需提供正式签名 |
| 系统"跟随系统"实时切换 | 已通过 `cmd uimode night yes/no` 在 Release 独立包验证实时跟随（A4）；未在真机各厂商 ROM 上验证系统深色样式差异 | 真机验收时复核 |

## 9. 结论与审核建议

- 阶段 2 实现与阶段 3 自动化/端到端验证已完成，主链路（本地/SMB × 视频/漫画/字幕/设置/主题/权限）与异常链路均按预期工作，自动化检查全绿。
- 证据：36 张模拟器截图（本地 `tmp/screenshots/`，未入库）、`XMVDecoder` / `onTextTracks` / SMB 错误日志、Jest 35 项与 Kotlin JVM 14 项测试、Debug/Release 构建（Release 独立包安装冒烟通过）、OpenSpec 校验；补充验证：700MB/1200 页 CBZ 本地与 SMB 打开及跳至第 1183 页通过，本地/SMB 手动字幕（当前目录、子目录、上级、GBK、位置保持）通过（以上回归截图按用户要求未入库）。
- 本报告与 0.1.0 版本已经用户审核确认；`deliver-mvp` 已于 2027-01-01 归档并合并至 `openspec/specs/`，临时服务与 `/tmp` 测试环境已在交付前清理。
