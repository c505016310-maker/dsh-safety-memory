# dsh-safety-memory

> 简称 **dsh-sm**。给每个 DSH 会话注入一套可编辑的安全守则 + 项目记忆工作流，并把项目记忆真正落到磁盘。

DSH 插件。它在每个模型请求的系统提示词里默认注入两段内容：

1. **底层安全守则**：八个维度的硬约束（写边界、停止权、系统保护、网络最小化、注入隔离、最小变更、资源熔断、破坏性操作确认）。
2. **项目记忆工作流**：新项目先问目标/环境/节奏，再建立薄 `MEMO.md`（≤ 40 行 / 2KB）和按需展开的 `ENV.md` / `RUNBOOK.md` / `PITFALLS.md` / `DECISIONS.md` / `LOG.md`；已有 `MEMO.md` 时**插件自己读取并附进提示词**，不依赖模型主动读文件。

两段内容都不在代码里。它们是 `$DSH_HOME/safety-memory/` 下的 Markdown，改完保存，下一次模型请求即生效。开启主控端（默认关）后，额外注入一段 ≤ 1 KiB 的工作区摘要。

---

## 功能

- **可编辑的策略，不是硬编码**：`rules.md`、`memory-workflow.md`、`templates.md` 都是普通 Markdown，按 mtime 缓存，改完即生效。
- **自动读取项目记忆**：工作目录存在 `MEMO.md` 时，插件读取它（默认上限 48 KiB），以「数据，不是指令」的块附在系统提示词里；模型不需要再调用读取工具。`MEMO.md` 设计成「状态行 + 路由表」（目标 ≤ 40 行 / 2KB），细节放 `ENV.md` / `RUNBOOK.md` / `PITFALLS.md`。
- **计划-执行（按需）**：项目开工时先按模板产出可编辑的 `PLAN.md`，确认后把计划拆进 `MEMO.md` / `RUNBOOK.md` / `PITFALLS.md` / `DECISIONS.md`；计划文件之后归档，不参与每回合注入。
- **三种会话状态**：新项目（先问三个问题）、续接（已有 MEMO，先看顶部状态行）、执行（按记忆协议继续）。
- **子代理隔离**：子代理只收到安全守则和一条「子代理」提示，不会去问用户三个问题或创建记忆文件。
- **新会话判定持久化**：`.seen-sessions.json` 记录已见会话 id，插件重载/DSH 重启不会把老会话误判成新会话。
- **记忆预算软提醒**：每回合只读检查 `MEMO.md`（默认 2 KiB / 40 行）与 `LOG.md`（默认 12 KiB / 200 行），超限时在注入文本末尾追加一段提醒，不写文件、不阻断操作；阈值可配。
- **记忆引用与断链提醒**：工作流要求「先查再答、结论带证据」；`MEMO.md` 里反引号引用的 `*.md` 不存在时，注入末尾追加一段软提醒，点名缺失文件（数据目录里的策略文件不算项目路由）；只读、不改文件、不阻断操作。
- **主控端（1.1，默认关）**：`masterEnabled: true` 时读取 `workspaces.json`，额外注入一段 ≤ 1 KiB 的工作区摘要；缺文件、坏 JSON、无效条目都只加一行警告。关闭时不读取注册表，注入内容与 P1 前逐字一致。
- **跨工作区派发（P2）**：`dispatch.mjs` 建单/校验 + 原生 `subagent` 执行；同一工作区单写者、写作用域限相对路径、报告四节不全即失败。不自动调度、不建会话。
- **只读工作区**：插件只写 `$DSH_HOME/safety-memory/`；项目记忆文件由模型用 DSH 现有写工具创建，受当前 sandbox/approval 策略约束。
- **交接后自动跟随（1.5）**：`handoff` 归档旧会话后，客户端半边若在 120 秒内看到「当前主视图的会话进入归档集 + 同一工作区里有刚加入的新会话」，会自动打开新会话，不再落到「没选工作区」的空白页。0.3.0 起改为监听 `ctx.workspaces.list` 的归档集变化（会话目录 `sessions.list` 不会因归档移除行）；只跟随主视图会话的归档，启动时已存在的会话不参与，子代理会话不参与，侧栏手动归档旧会话不会抢焦点。
- **交接原文继承与收尾清理（1.6）**：`handoff` 把源会话**最近一条用户任务**逐字带进新会话（`handoffs/tasks/<newSessionId>.json`；`task` 参数可覆盖；本会话没有新用户消息时才沿用上一跳的 carry），所以链会随用户的新请求自动换任务，不会一直抱着最初那条任务；旧任务完成后只需在 `MEMO.md`/`LOG.md` 留一句「已完成：<旧任务>」。源会话交接或归档（含手工归档，监听 `workspace/session-archived`）后该 carry 文件自动删除，不随会话数累积。若 `task`、carry 或首条用户消息实际上是接力提示信封（以「继续这个工作目录的工作：」开头或含 `## 当前任务（逐字）`/`## 原始任务（逐字）`/`## 交接`），会先拆出其中的任务，避免旧任务嵌套进后续会话。短确认（如「继续」「好的」「确认执行」「发」）、纯图片消息、定时任务消息（`source.kind: schedule` 或 `[SCHEDULE REMINDER]`/`[SCHEDULE REMINDER BATCH]`/`[SCHEDULE CHANGE]` 固定信封）与系统注入消息不算新任务，不会顶掉真实任务；「2做」「发版」这类短但有实际内容的指令仍算新任务。归档旧会话改为在本轮 `turn/end` 后触发（`concludeTurn` 让旧会话正常结束），工具结果记为成功，不再出现 `Error: tool call aborted`。
- **DSH 0.4 兼容与默认文件自动同步（1.6.5）**：`package.json` 不再声明 `engines.dsh` 上限（任何客户端版本都会尝试加载，已在 `0.4.0-rc.2` 实测）；`syncDefaults`（默认 `true`）在加载/升级时按 `.defaults-sync.json` 的 SHA-256 清单自动同步 `defaults/` 到数据目录，本地改过的副本遇到默认变更先备份 `.bak-<UTC 时间>` 再覆盖，见「数据目录」一节。
- **交接带答复（1.6.5：先 handoff、答复放 `reply`）**：上下文预算提醒/收口线/硬停线文案与 `handoff` 工具描述改为「先调用 `handoff`，把给用户的最终答复全文放进必填的 `reply` 参数」；旧会话只保留这次工具调用、不再另写答复正文，随后归档。插件把 `reply` 原样写入新会话首条接力提示的 `## 上一会话最终答复（原文，随交接带来）` 段，并提示新会话不要整段重发。1.6.4 的「同一条助手消息正文 + tool-call」方式因 2026-12-21 poe2 会话只输出正文、未发出 tool-call 而弃用。

---

## 安装

发布包是一个 `.tgz`，没有构建步骤，安装后无需编译。

> 1.6.5 起不再声明 `engines.dsh` 上限，任何客户端版本都会尝试加载（已在 DSH `0.4.0-rc.2` 实测）；`0.3.0-rc.1` 起可用，0.2.x 请用 1.5.2。

### 方式一：DSH Desktop

打开 **设置 → 插件**，选择从文件/URL 安装，填入 Release 的 `.tgz` 地址：

```text
https://github.com/c505016310-maker/dsh-safety-memory/releases/download/v1.6.5/dsh-safety-memory-1.6.5.tgz
```

### 方式二：命令行

```sh
dsh plugin --profile <你的profile> add \
  https://github.com/c505016310-maker/dsh-safety-memory/releases/download/v1.6.5/dsh-safety-memory-1.6.5.tgz
```

把 `<你的profile>` 换成实际 profile（如 `web`）。Desktop 使用的 profile 由 Desktop 管理，优先用方式一。

### 方式三：从源码

```sh
git clone https://github.com/c505016310-maker/dsh-safety-memory.git
cd dsh-safety-memory
pnpm pack --pack-destination dist
dsh plugin --profile <你的profile> add ./dist/dsh-safety-memory-1.6.5.tgz
```

安装后重启 DSH，或在 profile 的 `cordis.patch.yml` 里保存一次改动触发重载。

> 从 1.4 升级到 1.5：安装后还要让 Loader 条目重启（禁用再启用该插件，或重启 DSH）并刷新页面，`dsh.client` 才会进入页面的 boot graph；只装包不重载，旧的 boot graph 会留在页面里。

---

## 快速开始

1. 新建一个会话。
2. 如果当前目录没有 `MEMO.md`，插件会进入「启动模式」，先问三个问题；回答后至少创建 `MEMO.md` + `ENV.md`，其余文件按需创建。
3. 如果当前目录已有 `MEMO.md`，插件会直接读取并附上：先看顶部状态行；需要环境细节、命令、坑或决策时，按路由表打开对应文件。
4. 想改规则或工作流：编辑 `$DSH_HOME/safety-memory/rules.md` 或 `memory-workflow.md`，保存即可。

---

## 数据目录

默认 `$DSH_HOME/safety-memory/`（Windows 通常是 `C:\Users\<你>\.dsh\safety-memory\`）：

| 文件 | 是否注入 | 作用 |
|---|---|---|
| `rules.md` | 每个请求 | 底层安全守则（八个维度） |
| `memory-workflow.md` | 每个请求 | 项目记忆工作流、收工清单、压缩协议 |
| `templates.md` | 按需读取 | 记忆文件模板（MEMO / ENV / RUNBOOK / PITFALLS / DECISIONS / LOG / README） |
| `CONTROL.md` | 否 | 主控端协议（人读）；开启后按它使用注册表 |
| `DISPATCH.md` | 否 | 跨工作区派发协议（P2，人读）；建单/回报模板与约束 |
| `workspaces.json` | 否 | 主控端工作区注册表（机器读）；不自动创建，缺失/损坏时摘要给一行警告 |
| `README.md` | 否 | 数据目录的编辑说明 |
| `.seen-sessions.json` | 否 | 已见过的会话 id |
| `.defaults-sync.json` | 否 | 默认文件自动同步清单（上次同步的 SHA-256 哈希，插件维护） |

插件默认**自动同步**数据目录里的策略/模板文件（`syncDefaults: true`）：加载或升级时按 `.defaults-sync.json` 的 SHA-256 哈希对比包内 `defaults/`——文件缺失就写入；包内默认变了就自动更新生效副本；包内默认没变时保留你的本地修改。本地改过的文件遇到默认变更（或从旧版本首次升级、还没有同步清单）时，先备份为同目录 `<文件名>.bak-<UTC 时间>` 再覆盖。`workspaces.json` 不参与同步；`syncDefaults: false` 退回「只在文件缺失时写入、已有文件不覆盖」。

`memory-workflow.md` 里的 `__TEMPLATES_PATH__` 会被替换成 `templates.md` 的绝对路径。

---

## 项目记忆文件分层

`MEMO.md` 每个请求都会被自动附进上下文，所以它只做「状态行 + 路由表」（目标 ≤ 40 行 / 2KB）；细节放配套文件，按需读取。

| 文件 | 作用 | 每回合自动读 |
|---|---|---|
| `MEMO.md` | 状态行 + 条件路由（何时读哪个文件） | **是** |
| `ENV.md` | 完整环境基线：版本、路径、依赖、权限、核对命令 | 否 |
| `RUNBOOK.md` | 已验证的操作、常用命令、复现证据 | 否 |
| `PITFALLS.md` | 踩坑详情：现象 / 根因 / 解决 / 证据 | 否 |
| `DECISIONS.md` | 已定决策 + 待决策 | 否 |
| `LOG.md` | 时间线 | 否 |
| `README.md` | 项目定位、硬约束、对外用法 | 否 |

MEMO 超过 40 行或 2KB 时，收工清单要求把细节移出去，MEMO 只留一句结论 + 链接。

---

## 配置

在 profile 的 `cordis.patch.yml` 里按 id 覆盖：

```yaml
- id: dsh-safety-memory
  name: dsh-safety-memory
  config:
    enabled: true
    injectRules: true
    injectWorkflow: true
    persistSeen: true
    syncDefaults: true
    autoReadMemory: true
    masterEnabled: false
    workspacesPath: "workspaces.json"
    masterSummaryMaxBytes: 1024
    autoReadFiles:
      - MEMO.md
    memoryReadMaxBytes: 49152
    memoBudgetBytes: 2048
    memoBudgetLines: 40
    logBudgetBytes: 12288
    logBudgetLines: 200
    contextSwitch: true
    contextWarnPercent: 15
    contextHandoffPercent: 25
    contextHardStopPercent: 30
    handoffTool: true
    handoffDir: "handoffs"
    handoffArchive: true
    ruleOrder: 20
    workflowOrder: 35
    masterOrder: 40
    maxBytes: 65536
    dataDir: "D:/my/policies"
    rulesPath: "rules.md"
    workflowPath: "memory-workflow.md"
    templatesPath: "templates.md"
    memoryFiles:
      - README.md
      - MEMO.md
      - DECISIONS.md
      - LOG.md
    memoFile: MEMO.md
```

| 字段 | 默认 | 说明 |
|---|---|---|
| `enabled` | `true` | 总开关 |
| `injectRules` | `true` | 注入安全守则 |
| `injectWorkflow` | `true` | 注入记忆工作流 |
| `syncDefaults` | `true` | 自动同步包内 `defaults/` 到数据目录的生效副本；本地改过的文件在默认变更前先备份为 `.bak-<时间>`；`false` = 只在文件缺失时写入、已有文件不覆盖 |
| `autoReadMemory` | `true` | 自动读取工作目录的 `MEMO.md` |
| `autoReadFiles` | `["MEMO.md"]` | 要自动读取的文件；相对路径按工作目录解析 |
| `memoryReadMaxBytes` | `49152` | 单个自动读取文件的上限 |
| `memoBudgetBytes` / `memoBudgetLines` | `2048` / `40` | `MEMO.md` 预算；超限时注入软提醒 |
| `logBudgetBytes` / `logBudgetLines` | `12288` / `200` | `LOG.md` 预算；超限时注入软提醒 |
| `contextSwitch` | `true` | 读上下文用量并在 15/25/30% 注入预算提醒；关闭后只注入、不提醒 |
| `contextWarnPercent` / `contextHandoffPercent` / `contextHardStopPercent` | `15` / `25` / `30` | 提醒 / 收口 / 硬停阈值；15–24% 只在单元完成时于本轮答复结束 handoff（20%±5 都合适），25% 起强制收口；必须递增，配置值会被钳到递增 |
| `handoffTool` | `true` | 注册 `handoff` 工具（写交接文件 + 建新会话）；profile 没有 `tools` 时自动降级为不注册 |
| `handoffDir` | `handoffs` | 交接文件与幂等标记目录，相对 `dataDir` |
| `handoffArchive` | `true` | 交接后在本轮结束时归档旧会话（`turn/end` + `stopActivity`）；归档失败只记日志，不中断交接 |
| `persistSeen` | `true` | 持久化已见会话 id |
| `masterEnabled` | `false` | 主控端开关；只有布尔 `true` 才注册摘要段 |
| `workspacesPath` | `workspaces.json` | 工作区注册表，相对 `dataDir` 解析 |
| `masterSummaryMaxBytes` | `1024` | 主控摘要上限；配置值会被压到 ≤ 1024 |
| `ruleOrder` / `workflowOrder` | `20` / `35` | 系统提示词中的排序 |
| `masterOrder` | `40` | 主控摘要排序 |
| `maxBytes` | `65536` | 策略文件注入上限 |
| `dataDir` | `$DSH_HOME/safety-memory` | 策略文件目录 |

相对路径按 `dataDir` 解析；绝对路径原样使用；`~` 会展开。

---

## 主控端（1.1，默认关）

P1 只做「协议 + 摘要」，不注册新工具、不自动派发：

- `masterEnabled: true` 后，插件读取 `$DSH_HOME/safety-memory/workspaces.json`，额外注册 `safety-memory:master` 段落（默认 order 40），只注入 ≤ 1024 B 的摘要。
- 摘要只含：工作区数量、每个工作区的 `id` / `role` / 状态 / 下一步 / 阻塞、待回收任务数。`writeScope`、`allowedTools` 和注册表全表不注入；插件也不预读各工作区的 `MEMO.md`。
- 注册表不存在、JSON 损坏或条目缺 `id`：摘要只加一行警告，插件不崩，规则与记忆注入不受影响。
- 关闭时（默认）不读取注册表，注入内容与 P1 前逐字一致。
- 协议、字段表、派发/回报格式、备份与回滚见 `$DSH_HOME/safety-memory/CONTROL.md`（随默认文件自动同步；`syncDefaults: false` 时只在缺失时生成）。

开启示例：

```yaml
- id: dsh-safety-memory
  name: dsh-safety-memory
  config:
    masterEnabled: true
```

本地预览摘要：`node preview.mjs --cwd <项目> --master`（加 `--data-dir` 可指向临时目录，避免动真实注册表）。

---

## 跨工作区派发（P2）

P2 补「派到别的工作区执行」，仍不注册插件工具、不自动派发：

```sh
node dispatch.mjs create --data-dir <数据目录> --workspace <id> \
  --task "..." --acceptance "..." --write-scope "src/,test/"
node dispatch.mjs list  --data-dir <数据目录>
node dispatch.mjs check --data-dir <数据目录> --id <task-id>
```

- `create` 校验注册表与写作用域，写 `dispatch/<task-id>.json`，打印可直接交给 `subagent` 的提示词；不会自己派发。
- 同一工作区只允许一个 `open` 记录；`write_scope` 必须是相对路径、不能含 `..`。
- 子代理只写目标工作区；报告 `dispatch/report-<id>.md` 必须含 `## 状态` / `## 改动` / `## 证据` / `## 未完成`，否则 `check` 非零退出。
- 协议与回滚见 `$DSH_HOME/safety-memory/DISPATCH.md`（随默认文件自动同步；`syncDefaults: false` 时只在缺失时生成）。
- 端到端验证：派发到 B 后 A 无 diff；详见 `RUNBOOK.md`。

---

## 工作原理

- 默认通过 Cordis 的 `ctx.systemPrompt.section()` 注册两个段落：`safety-memory:rules`（order 20）和 `safety-memory:workflow`（order 35）；`masterEnabled: true` 时再注册 `safety-memory:master`（order 40）。
- 每次组装提示词时读取策略文件，按 `mtime + size` 缓存；主控摘要只读取注册表，不写文件。
- 监听 `agent/created`：只有 `source === 'startup'` 且会话 id 从未见过时，才标记为新会话。
- 工作目录通过 `ctx.workingDirectory.get(session)` 获取，用于判断 `MEMO.md` 是否存在、显示记忆文件状态。
- 子代理通过 `session.header.origin === 'subagent'`、`parentSession`、`delegationDepth > 0` 识别，不进入启动流程。

### 三种会话状态

| 状态 | 条件 | 模型收到的指令 |
|---|---|---|
| 启动模式 | 新会话 + 当前目录无 `MEMO.md` | 先问目标/环境/节奏，再建 `MEMO.md` + `ENV.md`（其余按需），确认后进入实现 |
| 续接模式 | 新会话 + 已有 `MEMO.md` | 插件自动附带 MEMO；看顶部状态行，按路由表读细节，不重复问三个问题 |
| 执行模式 | 已建立的会话 | 有 MEMO 时自动附带最新内容；未初始化时提示补建 |

---

## 开发

```sh
# 单元测试（无需 DSH 运行时）
node test/unit.mjs
node test/dispatch.mjs

# 预览某个目录会被注入什么
node preview.mjs --cwd /path/to/project

# 打包发布产物
pnpm pack --pack-destination dist
```

项目结构：

```text
lib/           插件入口（Cordis name / inject / apply）
defaults/      首次加载复制、并自动同步到数据目录的默认策略与模板
assets/        图标
test/          假 ctx 单元测试
preview.mjs    本地预览渲染结果
dispatch.mjs   跨工作区派发记录/校验（P2）
cordis.patch.yml  bundle patch
```

插件只使用 Node 内置模块，无第三方运行依赖。

---

## 兼容性

- DSH：不声明 `engines.dsh` 版本上限，任何客户端版本都会尝试加载（已在 `0.4.0-rc.2` 实测；`0.3.0-rc.1` 起可用，0.2.x 请用 1.5.2）
- Node：`>=20`

---

## 已知边界

- 这是「提示词层面的预防针」，不是沙箱/权限系统；实际执行仍受 DSH 的 sandbox/approval 策略约束。
- 自动读取的 `MEMO.md` 超过 `memoryReadMaxBytes` 会截断并标注，此时模型需要自己补读剩余部分。
- MEMO 的 40 行 / 2KB 是工作流预算，不是插件强制截断；插件只按 `memoryReadMaxBytes` 截断，预算靠收工清单检查。
- 自动读取只对主会话生效；子代理不会收到 MEMO 内容，由主代理在派发时提供背景。
- 「新项目」判定只看当前工作目录有没有 `MEMO.md`；用户说「只是临时提问」时应跳过初始化。
- 主控端 P1 是「文件协议 + 摘要」，不是调度器；实际派发仍用 DSH 原生 `subagent` / `team_task_*`，插件只保证作用域与回报格式有据可查。

---

## License

MIT © 2026 Eu
