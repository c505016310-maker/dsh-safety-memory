# PLAN — 会话上下文 25% 自动切换（全自动，只发一次版本）

- 目标：会话上下文到阈值时自动收口 → 建新会话 → 投递接力提示 → 聚焦新会话；单任务超阈值靠单元/检查点续接，不中途打断。
- 前提（已验证，见 LOG 2026-12-04）：
  - 用量：`ctx.tokenMeter.contextPressure(session)` → `pressureTokens` / `projectedTokens` / `contextWindow`（dsh-base 挂载 token-meter）。
  - 建会话：`ctx.sessionController.create({cwd|workspaceId, sessionId?, agentPreset?})`；投递：`prompt({requestId, sessionId, mode:'queue'|'steer', content})`（dsh-web-app 挂载 session-controller）。
  - 列表刷新：`session/created` → `api-session/added`。
  - Host 无「聚焦标签页」API；auto-focus 需 client 插件（下一步验证导航接口）。
- 阈值：20% 提醒 / 25% 收口（完成当前步骤、写交接）/ 30% 硬停（只允许落盘与汇报）/ 窗口未知时不触发。30% 之后不接自动压缩，只手动 `/compact` 兜底（见 `DECISIONS.md` 2026-12-04）。
- 步骤：
  1. server：读用量，注入「上下文预算」状态行（本文件已开始）。
  2. server：`handoff` 工具：写交接文件 + 记录锁，供模型在收口时调用。
  3. server：create + prompt 新会话；锁去重、失败回退、单写者检查；新会话首条提示词指向交接文件；落记录后归档旧会话（`stopActivity`）。
  4. client：自动导航到新会话（验证 ui-session 的 route/navigate 能力后再定实现）。
  5. 验证：单测覆盖阈值与锁；真机走一次 25% 场景；损坏路径回退为仅提醒。
- 风险与回退：
  - 自动建会话与「单工作区单写者」冲突 → 切换前检查旧会话已收口；锁文件 + 幂等。
  - 新会话首轮可能立即触发 → 新会话第一条之后才计量。
  - 与 DSH /compact 冲突 → 只在未压缩、非运行中触发。
  - 回退：删锁文件、关闭 `contextSwitch` 配置项即回到纯提醒。
- 状态：步骤 1–3 完成（2026-12-04，服务端可跑、单测绿）；步骤 4 待定——70 个 `dsh-client-*` 包都没有消费 `api-session/added` 的跳转钩子，自动聚焦要另写 client 插件；步骤 5 单测完成，真机 25% 场景未跑。
