# evolution-computer-use MCP 接入样例（P3）

> 外部 server：[chenkezhen480/evolution-computer-use](https://github.com/chenkezhen480/evolution-computer-use) v0.1.0（MIT）。
> 本机已安装到 `D:\DSH\computer-use`，已注册到 desktop profile（`--desktop background`），工具表出现 `mcp__computer__*`；只读调用已验证。
> `cordis.patch.yml` 已按本机路径填好；换机器/换目录时改 `command` 与 `args` 的路径。

## 上游能力

- 自带浏览器（`page_*`）+ Windows 桌面（`desktop`）+ 可学习/回放的 procedure
- MCP server over stdio；工具名由 DSH 加上前缀：`mcp__computer__*`
- Node ≥ 22.16；Windows 桌面仅 Windows；`--desktop background` 不移动用户鼠标/不抢焦点
- 上游在 Windows 11 中文 10.0.26200 + Node 22.16 实测过 MCP 初始化、工具列表、后台列窗口

## 本机安装与探测（2026-12-03）

```powershell
# 安装目录：D:\DSH\computer-use
# 用 DSH 自带 node/pnpm（PATH 里没有 node/npx）
node <dsh-node> <dsh-pnpm> install --prod
```

只读探测结果：

- `initialize` → protocol `2025-06-18`，server `evolution-computer-use`
- `tools/list` → 15 个：`page_open/read/click/type/press/scroll/wait/shot/eval`、`computer_use`、`procedure_run/save/note/routines`、`desktop`
- `computer_use` 无参数 → 返回模块/分类/故障说明
- `desktop {action:"open"}` → 列出 5 个真实窗口；未点击、未输入
- server 退出码 0，无残留进程
- 注册后实际调用：`computer_use("B站")`、`desktop {action:"open"}` 均成功，工具名前缀 `mcp__computer__`

## 注册与启用

> 本机已经**直接**把这段插入 desktop profile 的 `cordis.patch.yml`；不要再安装同 id 的 bundle，避免重复注册。

1. 确认 `cordis.patch.yml` 里的 `node.exe`、`lib/cli.js`、`--data` 路径。
2. 通过 DSH 插件管理安装这个配置型 bundle（或在 profile 的 `cordis.patch.yml` 里插入同一段）。
3. 启动后确认工具表出现 `mcp__computer__*`；先调 `computer_use` 看模块，再 `desktop open` 列窗口。
4. 真正点击/输入前，先按 `D:\DSH\dsm\docs\computer-use.md` 的 procedure 与停止规则做只读步骤。
5. 关闭：卸载/禁用 bundle，重载 DSH，确认工具与进程消失。

## 安全默认

- 默认不安、不启动；只有安装/启用后才出现工具。
- 先用 `--desktop background`；`foreground` 会请求管理员权限并接管真实鼠标键盘，不在本样例中。
- `--no-inbox`：不读取任务栏通知；需要时再移除。
- 屏幕上的胶囊可双击 Esc 停止；停止落盘，需 `evolution-computer-use resume` 才解除。
- 不要在 procedure 里写坐标；用锚点。外向步骤只做一次，失败不重试。

## 未验证

- 点击/输入/拖拽、截图内容、浏览器 `page_*`、procedure 学习/回放、前台模式均未验证。
- 已注册到 desktop profile；`mcp__computer__*` 已在工具表，但真正操作窗口前请按 `D:\DSH\dsm\docs\computer-use.md` 的 procedure 与停止规则执行。
