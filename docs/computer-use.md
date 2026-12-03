# computer-use（P3 · 外部工具 · 不进插件）

> 本文件是 dev 文档，**不随 dsm 包发布、不 seed 到数据目录**；实际 server 安装在 `D:\DSH\computer-use`，通过 profile 的 MCP 注册调用。
> dsm 不内置鼠标/键盘，也不自动安装或启动任何 MCP。这里只记录「接外部 evolution-computer-use MCP」的协议、配置样例与 procedure 骨架。
> 默认无 MCP：profile 不配置 `@deepseek-ai/dsh-mcp-client` 时，工具表里没有 `mcp__*` 工具。
> 当前状态：上游 `evolution-computer-use@0.1.0` 已安装到 `D:\DSH\computer-use`，并已注册到 desktop profile（`--desktop background --no-messages`）；工具表出现 `mcp__computer__*`，只读调用已验证。

## 原则

- **外部 MCP，不是内置能力**：鼠标/键盘/截图都由外部 server 提供；本协议只记录 procedure 与停止规则。
- **默认关**：注册 MCP 才会启动；关闭 = 移除/禁用 profile 里的 MCP 段，确认工具表无 `mcp__computer__*`。
- **锚点，不存坐标**：procedure 用 role/name/text/css/nth 定位；坐标只允许作为临时调试，不写进可复用步骤。
- **空即失败**：截图/读窗口/查询返回空或超时 = 该步失败，不当作「没有内容」。
- **外向不重试**：发送、提交、支付、删除类步骤只做一次；失败报告「可能已经执行」，交人确认。
- **UAC 逐次确认**：提权操作每次由用户确认，不把凭据写进仓库或注入文本。

## 启用步骤

1. 上游已安装：`D:\DSH\computer-use`（`evolution-computer-use@0.1.0`，MIT）。它提供 stdio MCP，Node 由 DSH 自带（24.21，满足 ≥22.16）。
2. 复制 `examples/evolution-computer-use/` 到独立 bundle 目录（或直接用它）；确认 `cordis.patch.yml` 里的 `node.exe` / `lib/cli.js` / `--data` 路径。
3. 通过 DSH 插件管理安装该 bundle；`serverName: computer`，工具名形如 `mcp__computer__<tool>`。
4. 先只跑只读 procedure（截图 / 读窗口 / 获取焦点），确认工具名与返回格式；再逐步放开写操作。
5. 关闭：卸载或禁用 bundle，重载 DSH；确认工具表里没有 `mcp__computer__*`，也没有残留 server 进程。

## 本机注册状态（2026-12-03）

- profile：`C:\Users\Admin\.dsh\profiles\desktop\cordis.patch.yml`，插入 `mcp-computer-use` 段；备份 `cordis.patch.yml.bak-20261203`、`cordis.patch.yml.bak-computeruse-20261203`。本机已直接用 patch 插入，**不要再安装同 id 的 bundle**，避免重复。
- serverName `computer`；命令为 DSH 自带 `node.exe` + `D:\DSH\computer-use\node_modules\evolution-computer-use\lib\cli.js`，`--desktop background --no-inbox --no-messages --data C:/Users/Admin/.evolution-computer-use`。2026-12-03 加固：数据目录从 D:/DSH/computer-use/data 移到该用户目录（`icacls /inheritance:r` 后仅 Admin/SYSTEM/Administrators 完全控制；旧空目录保留未删）；`--no-messages` 使读到的消息不写 `messages.jsonl`。
- 重载后工具表出现 `mcp__computer__*`；已实际调用 `computer_use`（B站）与 `desktop {action:"open"}`（列出窗口）。
- 回滚：把 `cordis.patch.yml.bak-20261203` 复制回 `cordis.patch.yml`，保存触发重载；工具与 server 应消失。

## 配置样例

```yaml
- insert:
    - id: mcp-computer-use
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: computer
        transport: stdio
        command: C:/Users/Admin/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node.exe
        args:
          - D:/DSH/computer-use/node_modules/evolution-computer-use/lib/cli.js
          - --desktop
          - background
          - --no-inbox
          - --no-messages
          - --name
          - DSH
          - --data
          - C:/Users/Admin/.evolution-computer-use
        cwd: D:/DSH/computer-use
        failOnStartupError: true
        toolCallTimeoutMs: 180000
```

- 本机 `node/npx` 不在 PATH，所以用 DSH 自带 `node.exe` + 安装后的 `lib/cli.js`，不走 `npx`。
- `--desktop background`：输入投到目标窗口，不移动用户鼠标/不抢焦点；`off` 是更保守的浏览器模式，`foreground` 会请求管理员权限并接管真实键鼠。
- `--no-inbox`：不读取任务栏通知；需要时移除。
- `--no-messages`：操作读到的消息不记进 `<数据目录>/messages.jsonl`；桌面内容不外落。
- `--data`：数据目录（含 `procedures/`、`browser/` 登录态、`messages.jsonl`）；放用户目录并收紧 ACL。
- `failOnStartupError: true`：启动失败就拒绝加载，避免「看起来启用、实际没有工具」。
- 工具命名由 DSH 固定为 `mcp__<serverName>__<rawName>`；server 改工具名会改变公开名。

## procedure 骨架

每个 procedure 一个文件，字段固定（见 `examples/evolution-computer-use/procedures/example.procedure.md`）：

```md
# <名称> v1

## 目标
一句话，可判定。

## 前置检查
- 窗口/程序/登录态/权限
- 失败即停：<检查项> 不满足就不开始

## 锚点
- role=button name="发送" / text="搜索" / css=...（不写像素坐标）

## 步骤
1. <动作> → 成功证据：<截图/文本/状态>
2. ...

## 成功判据
- 至少一条可观察证据；空/超时 = 失败

## 失败处理
- 不自动重试；报告失败步骤、已执行动作、可能副作用
- 连续 2 次失败升级给用户

## 版本 / 回退
- v1；失败率高时改新版，旧版保留可回退
```

## 验证清单

- **关闭态（已验证）**：profile 无 `dsh-mcp-client` 配置；工具表无 `mcp__computer__*`；无残留 server 进程。
- **只读探测（已验证，2026-12-03）**：`initialize` → `2025-06-18`；`tools/list` → 15 个工具；`computer_use` 无参数返回模块说明；`desktop {action:"open"}` 列出 5 个真实窗口；未点击、未输入；server 退出码 0。
- **开启态（已验证，2026-12-03）**：profile 注册后工具表出现 `mcp__computer__*`；`computer_use` 与 `desktop {action:"open"}` 实际调用成功；截图返回格式仍待实际截图验证。
- **加固（已验证，2026-12-03 22:42）**：server 命令行含 `--no-messages`，`--data` 指向 `C:/Users/Admin/.evolution-computer-use`（进程 PID 1520）；该目录 ACL 仅 Admin/SYSTEM/Administrators；重载后 `computer_use` 正常返回。
- **失败即停**：故意制造空结果/超时，确认 procedure 停止并报告，不自动重试破坏性步骤。
- **回滚**：卸载/禁用 bundle 后工具消失；重启后仍无工具。

## 未验证

- **已注册（已验证）**：desktop profile 已插入 `mcp-computer-use`；工具表出现 `mcp__computer__*`；`computer_use` 与 `desktop {action:"open"}` 实际调用成功。
- **点击/输入（未验证）**：`desktop click/type/press/drag`、浏览器 `page_*`、procedure 学习/回放、前台模式均未验证。
- 上游 README 的 Windows 11 26200 实测是上游自述；本次只验证了初始化、工具列表、`desktop open` 列窗口。
