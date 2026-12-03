# 跨工作区派发协议（P2 · 1.2.0）

> 配套 `dispatch.mjs` 与原生 `subagent`；插件不注册新工具、不自动派发、不建会话。
> 默认关：只有 `masterEnabled: true` 时才会读 `workspaces.json`；派发由用户/主控显式发起。

## 流程

1. 在 `workspaces.json` 里确认目标工作区：`id`、`root`、`writeScope`、`enabled`。
2. 建单（记录 + 生成子代理提示词）：

   ```sh
   node dispatch.mjs create --data-dir <数据目录> --workspace <id> \
     --task "要做什么" --acceptance "怎么算完成" \
     --write-scope "src/,test/" --timeout-min 30
   ```

   也可以用注册表里的 `writeScope`，省略 `--write-scope`。命令会打印 `dispatch/<task-id>.json` 与一段可直接粘贴给 `subagent` 的提示词；**它不会自己派发**。

3. 主控用 DSH 原生 `subagent` 执行：

   ```text
   subagent(cwd=<工作区 root>, prompt=<上一步打印的提示词>)
   ```

   子代理只允许写 `write_scope` 内的文件；其他目录、项目记忆、注册表都不动。

4. 子代理把报告写到 `dispatch/report-<task-id>.md`，必须含四节：

   ```md
   ## 状态
   完成 / 失败 / 部分完成

   ## 改动
   - 文件：<相对路径> — <改了什么>

   ## 证据
   - <命令 / 输出 / 文件摘要>

   ## 未完成
   - 无（或：<原因 + 下一步>）
   ```

5. 主控校验：

   ```sh
   node dispatch.mjs check --data-dir <数据目录> [--id <task-id>]
   node dispatch.mjs list  --data-dir <数据目录>
   ```

   `check` 在报告缺失或四节不全时以非零退出；`list` 显示 `open` / `complete`。

## 约束

- **单写者**：同一工作区同时只允许一个 `open` 派发；有未完成报告时再建单会被拒绝。
- **写作用域**：`write_scope` 必须是相对 root 的路径，不能是绝对路径、不能含 `..`；空作用域拒绝建单。
- **A 不动**：派发到 B 后，A 的 `git status` / 文件哈希应无变化；主控不代写 B，子代理写回 B。
- **空即失败**：报告缺失、四节不全、验收证据为空，都算失败，不当作「没有改动」。
- **失败即停**：破坏性/外向步骤只做一次，不自动重试；失败在报告和最终答复里写清。
- **超时**：`timeout_min` 是给主控的预算，不自动杀进程；超时按失败收口并报告。
- **会话**：P2 只用 `subagent`；新建/枚举会话的 API 未验证，确认前不自动建会话。

## 回滚

- 派发记录和报告都是文件。要撤销一次派发：先由用户确认，再把 `dispatch/<task-id>.json` 与 `dispatch/report-<task-id>.md` 移到 `dispatch/archive/`（或在数据目录外备份后删除），不要动工作区文件。
- 工作区文件回滚按项目自己的 git / 备份流程；协议不替项目做 `reset --hard`。
