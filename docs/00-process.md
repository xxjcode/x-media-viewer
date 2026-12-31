# 开发流程与交付计划

> 项目：XMediaViewer（视频播放 + 漫画阅读，MVP）
> 输入：`docs/start.txt`
> 原则：先闭环、再扩展；每个节点有明确出口条件与可验证产物。
> 协作规则（用户补充）：**每个阶段产物先交用户审核，通过后才进入下一阶段**；对系统环境的所有变更（skill、工具、依赖、临时服务等）记录在本地 `tmp/05-env-changes.md`（不入库）。

## 1. 流程节点总览

```mermaid
flowchart LR
  N1["1 需求基线<br/>PRD + 验收清单"] --> N2["2 架构设计<br/>ADR + 桥接协议"]
  N2 --> N3["3 设计规范<br/>信息架构 + 视觉"]
  N3 --> N4["4 工程搭建<br/>依赖 + 构建通路"]
  N4 --> N5["5 垂直切片实现<br/>原生层 → 领域层 → UI"]
  N5 --> N6["6 自动化验证<br/>Jest + Kotlin 单测 + 静态检查"]
  N6 --> N7["7 端到端闭环验证<br/>模拟器 + SMB 服务实测"]
  N7 --> N8["8 交付评审<br/>报告 + 截图 + 使用说明"]
  N7 -. 缺陷 .-> N5
```

**审核门**：阶段 1（节点 1–3：规划与设计）完成后暂停，提交 `docs/00-process.md`、`docs/01-prd.md`、`docs/02-architecture.md`、`docs/03-ui-design.md` 与本地 `tmp/05-env-changes.md` 供审核；通过后再进入阶段 2（节点 4–5 实现），阶段 2 完成后再审核，最后进入阶段 3（节点 6–8 验证与交付）。任何阶段未获确认不继续。

| 节点 | 出口条件（Gate） | 产物 |
| --- | --- | --- |
| 1 需求基线 | 每条原始需求有可执行验收标准；范围/非目标明确 | `docs/01-prd.md` |
| 2 架构设计 | 分层、URI、原生契约、流服务、存储模型、ADR 完整；可扩展协议/格式 | `docs/02-architecture.md` |
| 需求基线（OpenSpec） | 6 个能力 spec 含可测场景；`openspec validate deliver-mvp --strict` 通过；每条场景可在验收报告中找到对应证据 | 现行 `openspec/specs/`；归档 `openspec/changes/archive/2027-01-01-deliver-mvp/` |
| 3 设计规范 | 导航图、视觉 token、每屏布局与全状态（加载/空/错误）定义 | `docs/03-ui-design.md` |
| 4 工程搭建 | 依赖版本锁定；Android debug 构建通过；导航骨架可运行 | `package.json`、可安装 APK |
| 5 垂直切片实现 | 本地 + SMB 的浏览/播放/阅读全链路可用；无占位实现 | `src/`、`android/.../gateway/` |
| 6 自动化验证 | `tsc`、`eslint`、Jest、Kotlin JVM 单测全部通过 | 测试代码 + 结果 |
| 7 闭环验证 | 模拟器上四条主链路 + 异常链路全部实测通过；截图佐证业务视觉 | `docs/04-test-report.md`、本地 `tmp/screenshots/`（不入库） |
| 8 交付评审 | 评审人只看整体思路即可判断需求是否满足 | `README.md`、总结汇报 |

## 2. 验证策略（业务闭环）

| 验证层 | 工具 | 覆盖内容 |
| --- | --- | --- |
| 静态检查 | TypeScript、ESLint | 类型、代码规范、不安全写法 |
| JS 单元测试 | Jest | URI 解析、媒体类型识别、ZIP 中央目录解析（含 Zip64/坏包）、自然排序、状态仓库逻辑 |
| 原生单元测试 | Gradle JVM 测试 | HTTP Range 解析、本地文件流服务（Range/206/416/HEAD）、ZIP 条目解压流服务、资源注册表 |
| 构建验证 | Gradle `assembleDebug` | 新架构下第三方原生库与自研模块编译、打包 |
| 端到端实测 | Android 模拟器 + adb + impacket SMB2 服务 | 本地视频、本地漫画、SMB 浏览/视频/漫画；错误凭据、损坏压缩包、空压缩包、无权限等异常；截图目检 UI |

测试素材自己生成：ffmpeg 生成 mp4/mkv/webm（带画面文字便于确认播放与进度），Python 生成漫画 zip/cbz（中英文文件名、目录项、非图片文件、`__MACOSX` 垃圾项、Zip64 场景单测）。

## 3. 技能（Skill）使用记录

通过 `find-skills` 检索并按安装量/来源筛选后，安装到用户级 `~/.agents/skills`：

| Skill | 来源 / 安装量 | 采用要点 |
| --- | --- | --- |
| `vercel-react-native-skills` | vercel-labs/agent-skills（323K+） | 列表使用 `FlatList` 虚拟化；`Pressable` 代替 `TouchableOpacity`；原生栈导航；SafeArea 处理；样式 `StyleSheet.create`；状态最小订阅 |
| `react-native-best-practices` | callstackincubator/agent-skills（36.8K） | 原生模块重活放后台线程；避免桥接大块二进制（用本机 HTTP 流转发）；Zustand 原子订阅；不提前做无证据的 memo 化 |
| OpenSpec skills（`openspec` / `openspec-propose` / `openspec-apply-change` / `openspec-archive-change` / `openspec-explore` / `openspec-sync-specs` / `openspec-update-change`） | `openspec init --tools oh-my-pi --scope project` 生成到项目 `.agents/skills/` | 需求/变更管理：提案、规范增量、任务跟踪、校验、归档（详见 §6） |
| `code-review`（mattpocock/skills） | mattpocock/skills（1M+ installs） | 辅助：阶段提交前代码评审；不承担需求台账 |
| `archify`（tt-a1i/archify） | GitHub 114k stars、skills.sh 210K installs；因仓库较大改用 sparse checkout 安装到 `~/.agents/skills/archify` | 交互式架构图：`docs/design/architecture.html`（validate / deliver / check 通过；本机无 Chrome 故 browser-check 跳过，已用可用浏览器人工目检） |

未安装 UI 类 skill：设计规范由本仓库 `docs/03-ui-design.md` 固化，避免外部风格漂移。

## 6. OpenSpec 需求管理（用户确认采用，2026-12-27）

- **职责边界**：`openspec/` 管"需求是什么 / 改了什么 / 做完没有"；`docs/` 管架构设计（02）、UI 规范（03）、验证报告（04）、环境变更（05）。
- **基线**：变更 `deliver-mvp` 包含 6 个能力 spec：`app-shell`、`media-library`、`local-storage`、`smb-sources`、`video-playback`、`comic-reader`，全部为带 WHEN/THEN 场景的可测需求；`openspec validate deliver-mvp --strict` 通过。
- **阶段映射**：阶段 2 实现期间按 `tasks.md` 勾选并执行 `openspec-apply-change` 流程；阶段 3 验证报告每条结论回指 spec 场景；`deliver-mvp` 已于 2027-01-01 归档，spec 已合并进 `openspec/specs/`（6 个能力成为现行行为基线）。
- **需求池**：使用 GitHub Issues + Projects 看板（仓库 Projects → `需求池`；模板 `.github/ISSUE_TEMPLATE/requirement.yml`；标签 `type/requirement` 与 `area/*`；状态 `待评估 / 已排期 / 进行中 / 已完成`）。新需求先创建 Issue，不直接改现行 specs、不实现；用户确认排期后在 `openspec/changes/<slug>/proposal.md` 写 `Refs #<issue>` 并新建 OpenSpec change；实现/归档完成后关闭 Issue。流程与迁移底稿见 `docs/05-requirement-pool.md`。
- **后续迭代**：任何新需求/行为变更（如 WebDAV、cbr、Keystore 凭据、SMB 共享枚举）新建 OpenSpec change，先改 spec 再实现，不直接改现行 specs。
- **审核门**：阶段 1 已于 2026-12-27 经用户确认（"用 OpenSpec，mattpocock作为辅助，全局安装，加根路径字段"）。

## 4. 风险与应对

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| RN 0.89 新架构与第三方库（react-native-video / screens / svg）不兼容 | 构建失败 | 第 4 节点先打通 `assembleDebug`；不兼容则换纯 JS/自研方案替代，保持功能等价 |
| 旧式 NativeModule 在新架构互操作层行为差异 | 原生桥不可用 | 首选 TurboModule codegen 规范或验证互操作层；运行时实测 |
| SMB 客户端库在 Android 缺依赖（如 MD4 加密） | NTLM 认证失败 | 引入 BouncyCastle；用真实 SMB2 服务端实测认证与随机读 |
| Android 分区存储限制本地浏览 | 本地读取不完整 | 申请 `MANAGE_EXTERNAL_STORAGE` 并做应用内引导，提供应用目录兜底 |
| 明文 HTTP 回环被 Android 拦截 | 播放/图片加载失败 | `networkSecurityConfig` 仅对 `127.0.0.1/localhost` 放行明文 |
| 模拟器 320×640 小屏 | UI 溢出 | 按 320dp 最小宽度设计，列表行/控件自适应，实测截图检查 |

## 5. 交付物清单

- 评审用 HTML：`docs/design/ui-mockup.html`（18 个界面/状态视觉稿）、`docs/design/architecture.html`（交互式架构图）
- 可运行 APK：`android/app/build/outputs/apk/debug/app-debug.apk`（同时输出 release 未混淆包可选）
- 源码：`src/`（JS/TS）+ `android/app/src/main/java/com/xmediaviewer/gateway/`（Kotlin）
- 文档：`docs/00-process.md` ~ `docs/05-requirement-pool.md`、`README.md`
- 截图：本地 `tmp/screenshots/*.png`（主链路 + 错误态 + 交互状态，已忽略，不入库）
- 测试素材与一键验证脚本：`scripts/`
