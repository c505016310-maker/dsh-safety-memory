# evolution-computer-use MCP 接入样例（P3，默认不安）

> 这是 **配置样例**，不是可用安装包。`command/args/cwd/url` 是占位符，必须先读 evolution-computer-use 的 README 填写。
> 本机没有该 server 的副本，未验证其 MCP 入口与工具名；安装前先确认它确实提供 MCP（stdio 或 streamable-http）。

## 使用

1. 准备 `evolution-computer-use`，确认启动命令（stdio）或监听地址（HTTP）。
2. 复制本目录到独立位置（不要直接改 `D:\DSH\dsm\examples`），编辑 `cordis.patch.yml`：
   - stdio：改 `command` / `args` / `cwd`；
   - HTTP：把 `transport` 改成 `streamable-http`，用 `url`（可选 `headers`）。
3. 通过 DSH 插件管理安装这个 bundle（或在 profile 的 `package.json`/`cordis.patch.yml` 中按 id 注册）。
4. 启动后确认工具表出现 `mcp__computer__*`，先跑只读 procedure。
5. 关闭：卸载/禁用 bundle，重载 DSH，确认工具与进程都消失。

## 边界

- 默认关：不安装本 bundle 时，dsm 不启动任何 MCP，也不内置鼠标/键盘。
- `serverName: computer` 决定工具前缀 `mcp__computer__`；改名会改变所有工具名。
- `failOnStartupError: true`：启动失败就拒绝加载，避免假启用。
- 凭据不要写进仓库；用环境变量或 `!!js` 引用。
- procedure 与停止规则见 `$DSH_HOME/safety-memory/COMPUTER-USE.md`。
