# 需求池（Backlog）

> 用途：记录尚未排期或明确"先不实现"的需求，避免遗忘，同时不污染当前 `deliver-mvp` 范围。
> 规则：需求池条目**不等于承诺交付**；进入实现前须按 `docs/00-process.md` §6 新建 OpenSpec change，先改 spec 再实现。
> 状态：`已记录（未实现）` / `评估中` / `已排期` / `实现中` / `已完成` / `暂不实现`

## 条目列表

| ID | 需求 | 提出日期 | 来源 | 状态 |
| --- | --- | --- | --- | --- |
| REQ-001 | SMB 共享自动枚举（只填地址与认证即可列出共享） | 2026-12-27 | 用户讨论 | 已记录（未实现） |

---

## REQ-001 SMB 共享自动枚举

- **提出日期**：2026-12-27
- **状态**：已记录（未实现）——用户明确要求"先记录进需求池不实现"
- **背景**：竞品 SMB 客户端只让用户填 IP、用户名、密码即可列出服务器上的共享目录；当前 XMediaViewer 要求先填写共享名（`smbj 0.14.0` 仅提供 `connectShare(shareName)`，未实现共享枚举，`smb-sources` 规范也将共享名定义为必填）。
- **用户期望**：填写主机（及端口）与认证信息后，能列出 Windows/Samba 服务器上的共享，选中共享后继续浏览；不必预先记住"共享名"。
- **现状**：
  - 连接表单字段：名称 / 服务器地址 / 端口 / 共享名 / 根路径 / 匿名 / 用户名 / 密码；共享名必填。
  - 原生层只连接指定共享；未连接 `IPC$`，未实现 DCE/RPC `srvsvc`。
- **实现方案草案（待评估）**：
  1. 原生层新增 `listShares(host, port, username, password, anonymous)`：认证后连接 `IPC$`，打开 `\srvsvc` 命名管道，通过 DCE/RPC 调用 `NetShareEnumAll`；
  2. 过滤非磁盘共享与 `$` 结尾的管理共享（如 `C$`、`ADMIN$`、`IPC$`），返回共享名（可带注释）；
  3. JS 表单：共享名改为可由"测试连接/获取共享"选择，或允许保存服务器后进入共享列表；保留手动输入共享名路径；
  4. 复用现有 SMB 连接池/错误映射，新增 `SMB_SHARE_ENUM_FAILED`（或复用 `SMB_ERROR`）与可读提示；
  5. 更新 `docs/01-prd.md`、`docs/02-architecture.md`、`docs/03-ui-design.md`、OpenSpec `smb-sources` spec 与测试。
- **备选方案**：
  - 引入 `jcifs-ng` 只做共享枚举（开发快，但增加第二套 SMB 依赖/许可/体积）；
  - 维持现状，提示用户在 Windows 用 `net share` 或 `Get-SmbShare` 查询共享名（当前可用工作流）。
- **验收要点（草案）**：
  - 对 Windows 10 共享三个目录的服务器，仅填 IP + 账号密码后可列出 `Movies` / `Anime` / `Comics`，且不显示 `C$` / `ADMIN$` / `IPC$` 等管理共享；
  - 错误认证/不可达/无权限有明确区分提示；
  - 原有手动填写共享名的连接方式保持兼容；
  - 不破坏现有本地/SMB 视频、漫画、字幕与连接池行为。
- **影响范围**：Kotlin 原生 `MediaGateway`/`SmbSource`、JS 原生桥类型、`SmbFormScreen`、相关 OpenSpec/specs/测试与截图。

---

## 已有迭代方向（来自 PRD 非目标，未逐条建需求池条目）

以下项目已在 `docs/01-prd.md` §4 与 `docs/02-architecture.md` §10 记录为后续迭代方向，尚未排期：WebDAV/SFTP/FTP/NFS 协议扩展、CBR/RAR 与 7z 漫画、加密压缩包、`CredentialVault`（Keystore/Keychain）、iOS 适配、字幕时间轴/在线字幕/图形字幕、双页漫画模式与书架分组等。需要推进时再按规则提升为独立需求/OpenSpec change。
