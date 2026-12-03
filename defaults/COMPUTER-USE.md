# computer-use（P3 · 可选 · 默认关）

> dsm 不内置鼠标/键盘，也不自动安装或启动任何 MCP。这里只定义「接外部 evolution-computer-use MCP」的协议、配置样例与 procedure 骨架。
> 默认无 MCP：profile 不配置 `@deepseek-ai/dsh-mcp-client` 时，工具表里没有 `mcp__*` 工具。

## 原则

- **外部 MCP，不是内置能力**：鼠标/键盘/截图都由外部 server 提供；dsm 只负责记录 procedure 与停止规则。
- **默认关**：安装 bundle 才会启动；关闭 = 卸载/禁用 bundle，确认工具表无 `mcp__computer__*`。
- **锚点，不存坐标**：procedure 用 role/name/text/css/nth 定位；坐标只允许作为临时调试，不写进可复用步骤。
- **空即失败**：截图/读窗口/查询返回空或超时 = 该步失败，不当作「没有内容」。
- **外向不重试**：发送、提交、支付、删除类步骤只做一次；失败报告「可能已经执行」，交人确认。
- **UAC 逐次确认**：提权操作每次由用户确认，不把凭据写进仓库或注入文本。

## 启用步骤

1. 准备 `evolution-computer-use`，读它自己的 README，确认 MCP 启动方式：
   - stdio：可执行文件 + args（可选 env/cwd）；
   - streamable-http：URL（可选 headers）。
   本仓库没有它的副本，**命令/URL 未在本机验证**；不要照抄占位符直接启用。
2. 复制 `examples/evolution-computer-use/` 到独立 bundle 目录，按样例填写 `cordis.patch.yml`。
3. 通过 DSH 插件管理安装该 bundle；`serverName: computer`，工具名形如 `mcp__computer__<tool>`。
4. 先只跑只读 procedure（截图 / 读窗口 / 获取焦点），确认工具名与返回格式；再逐步放开写操作。
5. 关闭：卸载或禁用 bundle，重载 DSH；确认工具表里没有 `mcp__computer__*`，也没有残留 server 进程。

## 配置样例

```yaml
- insert:
    - id: mcp-computer-use
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: computer
        transport: stdio
        # UNVERIFIED：换成 evolution-computer-use README 给出的入口
        command: node
        args: ['<path-to>/evolution-computer-use/mcp-server.mjs']
        cwd: '<path-to>/evolution-computer-use'
        failOnStartupError: true
        toolCallTimeoutMs: 120000
```

Streamable HTTP 版本：

```yaml
- insert:
    - id: mcp-computer-use
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: computer
        transport: streamable-http
        # UNVERIFIED：换成它实际监听的地址
        url: http://127.0.0.1:3131/mcp
        failOnStartupError: true
        toolCallTimeoutMs: 120000
```

- `failOnStartupError: true`：启动失败就拒绝加载，避免「看起来启用、实际没有工具」。
- 凭据用 `env` + 环境变量或 `!!js` 引用，不要把 token 写进 yaml。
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

- **关闭态**：profile 无 `dsh-mcp-client` 配置；工具表无 `mcp__computer__*`；无残留 server 进程。
- **开启态**：启动后能看到 `mcp__computer__*` 工具；先跑只读 procedure，记录工具名与返回。
- **失败即停**：故意制造空结果/超时，确认 procedure 停止并报告，不自动重试破坏性步骤。
- **回滚**：卸载/禁用 bundle 后工具消失；重启后仍无工具。

## 未验证

- 本机没有 `evolution-computer-use` 副本；其 MCP 入口、工具名、返回格式、截图能力均未验证。
- 未安装任何 MCP bundle，未跑过真实 computer-use 回放；上述配置是模板，不是「已验证可用」。
