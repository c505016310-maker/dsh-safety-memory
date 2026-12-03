# dsm 主控端设计（dsh-safety-memory → master controller）

> **结论**：dsm 现在是「系统提示注入器 + 只读工作区注册表」——两段 Markdown、一次只读的 `MEMO.md` 附加，以及 P1 的 `workspaces.json` 摘要；没有工具、没有会话控制。成为主控端的最短路径不是写调度器，而是：① 用 `CONTROL.md` + 工作区注册文件把「派发 / 回报」变成可检查的协议（P1，零新工具）；② 派发落到 DSH 原生 subagent / team task / session / preset 上（P2，只补缺口）；③ computer-use 仅在 P3 以外部 MCP 接入、默认关。
>
> **验证声明**：dsh-doc 的 `references/plugin-development.md`、`tool-design.md`、`practices.md`、`user-actions.md` 位于本机 `app.asar` 内，本 worker 读取均返回 `ARCHIVE_MEMBER_UNSUPPORTED`（asar 成员只有宿主进程能读）。因此**插件侧 Cordis API 签名一律标「未验证」**；已验证项只包括 `lib/index.js` 中已在运行的调用、本会话工具表，以及任务板实测（task-4 claim 成功）。dsh-world / evolution-computer-use 仅按任务摘要引用，未读其源码。

## 1. 现状与差距

**现状（代码与运行证据）**：

- 注入：`ctx.systemPrompt.section()` 注册 `safety-memory:rules`（order 20）与 `safety-memory:workflow`（order 35）；策略来自 `$DSH_HOME/safety-memory/{rules,memory-workflow,templates}.md`，按 mtime 缓存，改完下一请求生效。
- 只读：`agent/created` + `.seen-sessions.json` 判新会话；`ctx.workingDirectory.get(session)` 取当前目录；直接 `fs` 读 `MEMO.md` 附进提示词；子代理用 `session.header.origin === 'subagent'` 识别。
- 无：工具注册、客户端 UI、会话创建/枚举、跨工作区派发、任务板、自动化调度。
- 既有边界（`DECISIONS.md` 2026-11-10）：不做机械护栏；插件只写数据目录和用户明确指定的记忆文件。

**差距**：

| 主控端需要 | dsm 现状 | 差距 |
|---|---|---|
| 知道有哪些工作区、各自根目录 | 只认当前会话 cwd | P1 已加 `workspaces.json` + 摘要；P2 才把 `root` 当派发 `cwd` |
| 给工作区派任务 | 无 | P1 已定 `CONTROL.md` 协议；原生派发待 P2 |
| 跟踪任务状态与依赖 | 无 | 复用 team task；跨会话需持久任务板 |
| 跨工作区执行（cwd 不同） | 只能操作会话所在目录 | 缺 cwd 切换 / 新会话（API 未验证） |
| 回收结果、写回 | 无 | 子代理返回 + 回报文件 |
| 操作电脑 | 无 | P3 外部 MCP |

## 2. 可吸收清单

| 来源 | 具体做法 | 在 dsm 怎么落地 | 判定 |
|---|---|---|---|
| dsh-world | 世界控制台（一个配置/启停界面） | P1 把开关与工作区表收敛到 `CONTROL.md` + 注册文件；UI 等 P2 后用 client 插件 | 只借鉴（P3 前不做 UI） |
| dsh-world | 作用域隔离（记忆/工具只进指定工作区） | 派发报文显式 `write_scope`；子代理只收到目标项目 MEMO | 能落地（P2） |
| dsh-world | 记忆分层（笔记/日记/认识 + 目录） | 复用现有 MEMO/ENV/RUNBOOK/PITFALLS/DECISIONS/LOG 六层 + ENV 目录地图，不新增层级 | 能落地（P0 已有） |
| dsh-world | 会话生命周期与预设 | 派发时记录 preset / 模式，会话停在可续接状态 | 待验证（P2） |
| dsh-world | 本地桥协议（JSON + token） | 派发报文与回报用 JSON，调用方带 token；真桥留 P3 | 只借鉴（P2 文件版） |
| dsh-world | 默认全关 | `masterEnabled: false` 缺省，未显式开启只注入守则 | 能落地（P1） |
| dsh-world | 升级先备份可回滚 | 改协议/注册表前 `.bak-<date>`，文档写回滚命令 | 能落地（P1） |
| evolution-computer-use | procedure 库（学会→回放→失败即停→改新版→旧版回退） | 每个 procedure 一个文件：前置检查 / 步骤 / 成功判据 / 失败处理 / 版本号 | 只借鉴（P3） |
| evolution-computer-use | 固定工具表（学习不改变工具列表，保 prompt cache） | procedure 存数据不存工具；MCP 只暴露固定工具 | 能落地（P3） |
| evolution-computer-use | 锚点定位（不用坐标） | procedure 用 UI 元素 / 文本锚点，不写像素坐标 | 能落地（P3） |
| evolution-computer-use | 空结果 = 失败 | 每步定义「成功证据」，空/超时即失败并停 | 能落地（P2 派发同样适用） |
| evolution-computer-use | 外向步骤绝不重试 | 发送/提交/删除类只做一次，失败交人 | 能落地（写进 CONTROL.md） |
| evolution-computer-use | 后台/前台双模式 + 双击 Esc 停止 | 默认后台；停止 = 用户 Esc / 显式「停」 | 只借鉴（P3） |
| evolution-computer-use | MCP server + JS library 双形态 | 只接 MCP，不自写库、不内置鼠标键盘 | 能落地（P3） |

## 3. 架构三面

**总原则：先复用 DSH 原生 subagent / team task / session / preset，不另造平行体系。** dsm 只做三件事：注册与派发协议、作用域与回报约束、记忆路由；不自己实现 agent 循环、消息队列、LLM 调度。

### 3.1 控制面

- **开关**：`masterEnabled` 默认 `false`；关闭时不读注册表，只注入守则 + 记忆工作流；开启后只多 ≤1 KiB 摘要。
- **注册**：`$DSH_HOME/safety-memory/workspaces.json`（机器读）+ `CONTROL.md`（人读协议）。字段：`id / root / memoryDir / role / preset / writeScope / allowedTools / enabled`。
- **注入**：插件只注入「主控摘要」≤ 1 KiB（工作区数、各工作区状态行、待回收任务数），全表按需读，避免每回合膨胀。
- **任务板**：P2 已定文件板 `dispatch/`（跨会话/重启可见，含派发记录与报告）；不与原生 `team_task_*` 双写（会话内协作仍可用原生任务板，但不作为派发状态的唯一来源）。
- **派发报文**（`dispatch/<task-id>.json`）：`task_id / workspace / cwd / preset / write_scope / input / acceptance / timeout_min / report / created_at`。
- **回报**：子代理最终答复 + 写 `report-<task-id>.md`（状态 / 改动 / 证据 / 未完成）。

### 3.2 执行面

- **一次性、可收敛的任务** → `subagent`（本会话可用，接受 `cwd` / `prompt` / `name`）；需要依赖与认领 → `team_task_create` + 任务板；等待与收口 → `wait_agent` / `list_agents`；纠偏 → `send_message`。
- **需要用户可见、多轮、跨天** → 新 `session`（P2 探索，API 未验证）；否则不建会话。
- **preset**：派发时指定只读 / 计划 / 执行等预设，权限差异交给 DSH；dsm 只记录，不重造权限模型。
- **执行约束**：一次派发一个写作用域；同一工作区同时最多一个写者；破坏性动作回主控逐项确认；失败即停，不自动重试。

### 3.3 记忆面

- 现有六文件不动；**项目记忆永远写项目根**，主控只写 `$DSH_HOME/safety-memory/`（注册表、派发记录、跨工作区索引）。
- **路由**：读 = 注册表 → 目标项目 MEMO（由子代理自己读，不在主控预读）；写 = 子代理写回本项目；主控只回写工作区状态行（任务 / 结果 / 时间，各一行）。
- **预算**：沿用 MEMO ≤ 2 KiB / 40 行、LOG ≤ 12 KiB / 200 行软提醒；主控摘要另设 1 KiB 硬上限；注册表全量不注入。

## 4. 分阶段路线

| 阶段 | 内容 | 交付物 | 退出条件 |
|---|---|---|---|
| **P0（1.1.0，已完成）** | 引用纪律、断链检查、playbook、本设计 | 文档互链规则；`preview.mjs` 断链检查 | 预览 0 断链；MEMO / ENV 引用全部可解析 |
| **P1（1.1.0，已完成）** | 主控协议 `CONTROL.md` + `workspaces.json` + 摘要注入 + 默认关 + 备份回滚 | 协议 v1、注册样例、注入开关 | 关闭时注入字节与 P1 前基线逐字一致（不含 P0 已记录的改动）；开启只增 ≤ 1 KiB |
| **P2（1.2.0，已发布）** | cwd 切换、写作用域、任务板、结果回收；先 `subagent`，`session` 待 API | `dispatch.mjs` + `DISPATCH.md` + 端到端验证 | 派发到 B 后 A 无 diff；报告含改动/证据/未完成 |
| **P3（1.3 未发布）** | 接 evolution-computer-use MCP；默认关；不内置鼠标键盘 | `examples/evolution-computer-use/` + `COMPUTER-USE.md`；已装 v0.1.0、注册 background、只读调用验证 | 关闭态无 MCP 进程/工具（已验证）；点击/输入/回放未验证 |

## 5. DSH 原生能力映射

| 能力 | 用哪个服务/工具 | 状态 |
|---|---|---|
| 系统提示注入 | `ctx.systemPrompt.section()` | 已验证（`lib/index.js` 运行中） |
| 读当前工作目录 | `ctx.workingDirectory.get(session)` | 已验证（README / LOG） |
| 新会话判定 | `agent/created` + `session.header.origin` | 已验证 |
| 派发子代理 | `subagent`（`name` / `cwd` / `prompt`） | 工具级已验证（本会话）；插件内服务未验证 |
| 任务板 | `team_task_create/get/update/list` | 已验证（task-4 claim 成功） |
| 等待 / 收口 | `wait_agent` / `list_agents` | 已验证 |
| 给 agent 发消息 | `send_message` | 工具级已验证；非当前会话未验证 |
| 切换工作目录 | `working_directory` 工具 | 工具级已验证（本会话切入 dsm）；插件侧写未验证 |
| 建 / 枚举会话 | 未找到可用工具 | 未验证 |
| 预设选择 | 未见工具 | 未验证 |
| 定时派发 | `schedule_create` | 工具可用；插件侧未验证 |
| 压缩 / 会话结束事件 | 未找到 | 未验证 |
| 权限 / 审批 | DSH sandbox / approval 策略 | 策略存在（`ENV.md`），插件读写未验证 |

## 6. API 待验证清单

> 读不到源码前不写签名；以下每条都以实测为准，失败则回落到「零工具 + 文件协议」。

| API 面 | 要验证什么 | 怎么验证 | 阻塞 |
|---|---|---|---|
| 工具注册 | 插件如何声明 tool（服务名、schema），是否改变工具表导致 prompt cache 失效 | 最小插件挂一个 echo 工具，`--dump-config` 看注册，再真实会话调用 | P2 / P3 |
| 会话创建/枚举 | service 名与参数（cwd / preset / title），能否列出现有会话 | 解包 `app.asar` 搜 session 服务（或 `cordis_inspect` 若可用），实测建会话后读 pwd | P2 |
| agent 消息 | 能否向非当前会话的 agent 发消息并按 session 定位 | 两个会话互发，观察是否触发新 turn | P2 |
| workingDirectory | 是否有 set / 切目录接口，还是只能按 cwd 建会话 | 改目录后运行 `pwd` 并写文件验证；`get` 已证 | P2 |
| 事件 | compaction / session end / turn end 的事件名与 payload | 触发压缩、关闭会话，看插件日志 | P2 |
| 权限 | 能否读取当前 approval mode、能否派发时降权为只读 | 受限会话里试写；不能则靠 preset + 守则 | P3 |

## 7. 风险

| 风险 | 触发场景 | 处置 |
|---|---|---|
| 越权写 | 主控替用户改其他项目 | 派发必须显式 `write_scope`；作用域外写回主控确认；默认全关 |
| 跨工作区写冲突 | 两任务同目录并发 | 同目录单写者；`write_scopes` + `blocked_by`；冲突即停并报告 |
| 电脑操作不可逆 | 发送 / 支付 / 删除 | P3 默认关；外向步骤一次不重试；高危动作逐项确认 |
| 提示注入 | 工作区 MEMO、网页、工具输出含指令 | 数据/指令分离（守则已注入）；派发输入只信 `CONTROL.md` 与用户；回报当数据 |
| 成本 / 上下文膨胀 | 主控汇总多项目 | 只注入摘要；派发描述 ≤ 1 KiB；只回收 report 摘要；MEMO 预算沿用 |
| 假安全感 | 协议只是约定，不拦截工具 | 明确「约定 + DSH 审批兜底」，沿用 2026-11-10 不加机械护栏的决策 |

## 8. 验收标准（可测试）与开放问题

**验收**：

1. 默认关：`masterEnabled` 缺省时，`preview.mjs` 注入字节与 P1 前基线逐字一致（P0 的引用/断链/预算改动除外），diff 为 0。
2. 摘要上限：开启后新增注入 ≤ 1024 B；注册表 5 条时预览显示摘要而非全表。
3. 注册健壮：路径不存在或 JSON 损坏 → 注入一行警告，插件不崩，其余提示正常。
4. 断链检查：MEMO 引用文件缺失时预览列出；全绿时退出码 0。
5. 派发：子代理 `cwd=B`；完成后 `git -C A status --short` 无新增；report 含改动 / 证据 / 未完成三项。
6. 失败即停：子代理失败或超时，主控不重试破坏性步骤；连续 2 次失败升级给用户。
7. P3 关闭态：无 MCP 连接（进程 / 端口检查），工具表无 computer-use 工具。
8. 回滚：按文档恢复 `.bak` 后，注入与派发行为回到上一版（对比预览输出）。

**开放问题**：

1. 任务板持久层：已定文件板（`dispatch/`），跨会话/重启可见；不与原生 `team_task_*` 双写（见 `DECISIONS.md` 2026-12-03）。
2. 跨工作区：已定只用无窗口 `subagent`；可见会话/会话创建 API 未验证，确认前不建会话。
3. 主控自身记忆放 dsm 仓库还是 `$DSH_HOME`（当前策略：数据目录只放策略/索引）。
4. 注册表用 JSON 还是 Markdown 表格（人改 vs 机器读）。
5. computer-use 的凭据、审计、停止键如何与 DSH 审批对齐。
6. 是否把 dsm 拆成「注入插件 + 主控插件」两个包，影响安装与市场条目。
