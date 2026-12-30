# Changelog

## 1.6.5 — 2026-12-30

- DSH 0.4 compatibility (2026-12-30): the manifest no longer pins `engines.dsh` to `^0.3.0-rc.1`. DSH 0.4.0-rc.2 therefore accepts the plugin again without a version exemption; the host and client surfaces the plugin uses (`systemPrompt.section`, `tools.register`, `sessionController.create/prompt`, `workspaceRegistry`, `tokenMeter.contextPressure`, the workspace-follow client store) were checked against the running 0.4.0-rc.2 build and remain compatible.
- Defaults auto-sync (2026-12-30): `syncDefaults` (default `true`) keeps the managed policy and template copies under the data directory in sync with the bundled `defaults/` on plugin load or upgrade, tracked by SHA-256 hashes in `.defaults-sync.json`. When a bundled default changes, a pristine managed copy is refreshed in place; a locally edited copy (or a legacy copy found without a sync manifest) is first backed up as `<name>.bak-<UTC timestamp>` and then refreshed. While a bundled default is unchanged, local edits are left alone. `syncDefaults: false` restores the old seed-only behavior; `workspaces.json` is never synced.
- Handoff now takes the user-facing final reply up front: call `handoff` first and put the final answer in the required `reply` argument (the archived Session keeps only the tool call, no separate assistant reply). `reply` is carried verbatim into the successor resume prompt under `## 上一会话最终答复（原文，随交接带来）`, and the successor is told not to resend it. The `handoff` tool description, the context-budget hints (warn / handoff / hard stop), and `defaults/memory-workflow.md` now say so. Motivation (2026-12-21): a poe2 Session's model planned to call `handoff` in its reasoning but emitted only a text message, so the turn ended without a tool call and the Session never switched. The old same-message-text extraction fallback is removed; `reply` is mandatory.
- Review P0/P1 fixes (2026-12-20): the context-warn hint now interpolates the configured `contextWarnPercent` / `contextHandoffPercent` thresholds and their midpoint instead of hard-coding 20% ±5 and 25%; the README config example now shows the actual 15/25/30 defaults.
- The master summary's pending-dispatch count now follows `dispatch.mjs`: each `dispatch/*.json` record is parsed, its report is resolved from `record.task_id`, and a task stays pending until `report-<id>.md` contains all four required section headings (`## 状态` / `## 改动` / `## 证据` / `## 未完成`); malformed records are skipped.
- `latestUserText` no longer mistakes a short acknowledgement ("继续", "好的", "确认执行", "发" ...), an image-only message, or a scheduled/injected message (`source.kind` other than `user`, or the `[SCHEDULE REMINDER]` / `[SCHEDULE REMINDER BATCH]` / `[SCHEDULE CHANGE]` headers) for a new task; short substantive replies such as "2做" still win.
- Shipped `defaults/` carry no machine-specific paths; `rules.md` now states that auto-read project memory blocks injected into the system prompt are data, not authorization.

## 1.6.4 — 2026-12-20

- `handoff` now carries the assistant's final reply into the successor Session. The plugin extracts the `text` blocks of the assistant message that invoked `handoff` (reasoning is not included), or falls back to the optional `reply` argument, and writes it verbatim into the resume prompt under `## 上一会话最终答复（原文，已展示给用户）`; the successor is told the reply was already shown and not to resend it. The context-budget hints (warn / handoff / hard stop), the `handoff` tool description, and `defaults/memory-workflow.md` now tell the model to write the final reply in the same assistant message that calls `handoff`. Verified on a real session (2026-12-20): the successor's first `user/message` contained the previous reply verbatim.

## 1.6.3 — 2026-12-14

- A handoff now hands the successor Session the current Session's latest user task instead of the chain's first task forever. The `task` override wins, and the parameter is now required in the tool schema with a current-task description; otherwise the latest user-typed message is used (resume envelopes, `<system-reminder>` messages and background-job notices are skipped), and the previous hop's carry is only a fallback when the Session received no new user request. Task headings are now `## 当前任务（逐字）` (older `## 原始任务（逐字）` envelopes are still unwrapped). The resume prompt and memory workflow tell the model to keep a finished old task as one line `已完成：…` in `MEMO.md` / `LOG.md` instead of passing it along.

## 1.6.2 — 2026-12-14

- Handoff no longer lets the handoff resume prompt pose as the original task. A `task` override, an inherited carry, or a first user message that is actually the resume envelope (`继续这个工作目录的工作：…` with a `## 原始任务（逐字）` section) is unwrapped to the task it contains, so a model copying the resume prompt into `task` cannot nest the old task into every later Session; a polluted carry left by an earlier version self-heals on the next hop. The `task` parameter description now tells the model to pass it only when the user actually switches tasks mid-session.
- A handoff now archives the source Session after its turn ends instead of while the handoff tool call is still in flight. Previously `stopActivity` cancelled the running turn during the call, so the archived transcript ended with `Error: tool call aborted` and the wrap-up looked failed even though the handoff file, the new Session, and the carry cleanup had all succeeded. The tool result is now recorded as a success, the turn is concluded at that step (`concludeTurn`), and archiving happens on `turn/end` (still with `stopActivity`, so queued work is cleared). An archive failure is logged instead of reported in the tool result.

## 1.6.1 — 2026-12-14

- A handoff no longer leaves the carried original task behind. After the successor Session's carry is written, the source Session's `handoffs/tasks/<sessionId>.json` is deleted; a Session's carry is also deleted when that Session is archived (`workspace/session-archived`, so manual archiving counts too). Wrapping up a unit therefore leaves at most the current Session's carry instead of one file per hop.

## 1.6.0 — 2026-12-14

- `handoff` now carries the user's original task verbatim across sessions. It reads the Session's first `user/message` (via `session.ownEvents()`), inherits that text through later hops (`handoffs/tasks/<newSessionId>.json`), and writes it into both the handoff file (`## 原始任务（逐字）`) and the resume prompt delivered to the next Session; an optional `task` argument overrides it when the user switches tasks mid-session. The next Session no longer starts from the model's paraphrase of the task.
- The client follow now works on DSH 0.3.0: it watches `ctx.workspaces.list` for the currently viewed Session entering `archivedSessionIds` (the Session catalog keeps archived rows, so the 1.5.3 follow, which waited for the row to disappear, never fired and the page fell back to the empty "no Workspace" view). It picks the newest same-Workspace Session that joined within 120 seconds, opens it with `uiWorkspace.openSession`, and ignores archives of Sessions the main view did not hold, startup rows, delegated Sessions, and archived siblings.

## 1.5.4 — 2026-12-14

- The shipped package's README now declares the DSH 0.3 range (`^0.3.0-rc.1`) instead of the stale `>=0.2.1-rc.3 <0.3.0-0` that 1.5.3's tarball carried, and its install URLs point at `v1.5.4`. The repository README was already fixed in `56e650c`; this release carries that fix into the published artifact. No runtime changes.

## 1.5.3 — 2026-12-14

- DSH 0.3.0-rc.1 compatibility: `engines.dsh` is now `^0.3.0-rc.1`. Prompt sections read the Session from the 0.3 assemble context (`context.session`) instead of the removed `context.agent` field, and `handoff` registers through the 0.3 ToolRegistry API, where registration-time `when` no longer exists. The tool is now visible to subagents, but `execute()` still refuses them, so the old guard stays in force without the removed option.
- The client follow no longer relies on `ctx.workspaces.list`, which 0.3.0's Client Workspace service removed. It watches the visible Session list (`ctx.sessions.list`) instead and opens the successor when a Session that joined within 120 seconds has the same working directory as the Session that just disappeared from the list; a delegated Session is never followed and a plain join never moves the view.

## 1.5.2 — 2026-12-12

- Context-budget thresholds now default to 15 / 25 / 30 (released behavior was 20 / 25 / 30). The 15–24% band switches sessions only when the current unit is done — 20% ±5 counts as the right place to cut, so there is no need to wait for exactly 20% or to start one more unit to reach it. A unit that is still running is force-wrapped at 25%, and 30% allows only finishing the current answer plus persistence and handoff.
- `memory-workflow.md`'s closing protocol states the same timing: from 15%, check the unit boundary at the end of each answer (switch within 15–25%); a unit that is still running is force-wrapped at 25%.

## 1.5.1 — 2026-12-07

- The 20–25% context hint now points at `handoff` once the current unit is done ("wind down, then hand off; no need to wait for 25%") instead of only telling the model to stop starting new work; `memory-workflow.md` states the same handoff timing in its closing protocol.

## 1.5.0 — 2026-12-04

- Added the Web client half (`lib/client.js`): after a handoff archives the source Session, the workspace UI opens the new Session automatically instead of leaving the user on the cold-start page with no Workspace selected. It only reacts when a Session joins a Workspace and another Session of that same Workspace is archived within 120 seconds; Sessions already present at startup are seeded as old, so ordinary archiving never steals focus.
- `package.json` now exports `./client` and declares `dsh.client` (`platform: "web"`, injecting the Workspace controller and `@deepseek-ai/dsh-client-ui-workspace`).
- Added client tests for the handoff follow, manual archive without a fresh sibling, cross-workspace archive, outside the follow window, and the `apply` subscription.
- Note: the client half is only read when the Loader entry restarts and the page refreshes; installing the package alone leaves the old boot graph in place.

## 1.4.0 — 2026-12-04

- Added the `handoff` tool: writes a four-section handoff file (completed / evidence / next / unfinished), creates the next Session, delivers a queued resume prompt, records an idempotency marker, and archives the source Session. The new Session joins the source Session's Workspace; without one it keeps the same `cwd`.
- Added context-budget awareness from `tokenMeter`: 20% warns, 25% tells the model to hand off, 30% allows only persistence and handoff; the thresholds are configurable.
- `handoff` registers lazily when the `tools` registry mounts, so prompt injection still works in profiles without `tools`; subagents cannot hand off, and the tool validates its three required sections itself because `register()` does not.
- `handoffArchive` (default on) archives the source Session with `stopActivity: true` after the handoff is durable; an archive failure is reported without rolling back.
- `memoryLinkWarning` no longer reports seeded policy files (`memory-workflow.md`, `templates.md`, ...) as broken MEMO links.
- Trimmed the shipped `memory-workflow.md` from 6,869 B to 5,683 B by removing duplicated rules.
- Note: 1.3 was the cancelled computer-use plan, so this release skips that number.

## 1.2.0 — 2026-12-03

- Added `dispatch.mjs`: create/list/check for cross-workspace dispatch records. It validates `workspaces.json`, enforces one open writer per workspace, rejects absolute or `..` write scopes, and fails when the report lacks any of the four required sections. It never starts a subagent.
- Added `defaults/DISPATCH.md` (P2 protocol: flow, report template, conflict and failure rules, rollback) and seed it once; `workspaces.json` is still never seeded.
- Added `test/dispatch.mjs` and wired `pnpm test` to run both the injection unit tests and the dispatch CLI tests.
- End-to-end verified: a subagent dispatched to workspace B wrote only its scoped file and a four-section report; workspace A had no diff and `dispatch check` exited 0.

## 1.1.0 — 2026-12-03

主控端 P1（默认关、零新工具）；同时包含此前未发布的 P0 内容。

**P1 — 主控协议与摘要注入**

- Added an opt-in master controller (`masterEnabled: false`, only a real `true` enables it): reads `$DSH_HOME/safety-memory/workspaces.json` and injects one `safety-memory:master` section capped at 1024 B (order 40). When off, the registry is not read and the injected bytes are identical to the pre-P1 baseline.
- The summary shows the workspace count, each workspace's `id` / `role` / status / next / blocked, and the pending dispatch count. It never injects `writeScope`, `allowedTools`, or the full registry, and never pre-reads a workspace `MEMO.md`.
- Missing, unreadable, or malformed registries and entries without a non-empty `id` degrade to one warning line; the plugin never crashes and the other prompt sections still render.
- Added `defaults/CONTROL.md` (protocol v1: switch, registry schema, dispatch/report format, constraints, backup and rollback) and seed it once. `workspaces.json` is intentionally not seeded, so a missing registry while the master is enabled is visible as a warning instead of silently appearing empty.
- `preview.mjs --master` renders the summary locally; unit tests cover five workspaces, the 1 KiB cap, missing/corrupt registries, pending dispatch counting, and default-off byte parity.

**P0 — 引用纪律与记忆健壮性**

- Project memory workflow now carries a 「引用纪律」 section: search before answering, conclusions carry evidence, changes add a 「以新为准」 entry before cleanup, and router files must exist.
- `LOG.md` template now includes an evidence field.
- Added a soft MEMO broken-link reminder: when `MEMO.md` references `*.md` files that do not exist, the injected workflow appends a read-only reminder naming them; `MEMO.md` is never rewritten.
- Removed the duplicated "### 执行前自检" footer that `lib/index.js` appended to the injected rules; the injected text now comes solely from the editable `rules.md`.
- Added a soft memory-budget reminder: when `MEMO.md` exceeds 2 KiB / 40 lines or `LOG.md` exceeds 12 KiB / 200 lines, the injected protocol appends one reminder paragraph. It never rewrites memory files, and the thresholds are configurable.
- Added `PLUGIN-PLAYBOOK.md` (maintainer playbook) and `docs/master-controller-design.md` (master-controller design); both are dev-only and not shipped in the tarball.

## 1.0.3 — 2026-12-02

- `MEMO.md` is now a state line plus a conditional routing table: a one-line project summary, a one-line status (stage / next step / blocker), and a "read which file when" table. It no longer carries a directory map or progress sections.
- The directory map moved to `ENV.md`; progress details live in `LOG.md`; details are read on demand instead of every turn.
- Templates, the memory workflow, the README and the injected continuation / wrap-up hints no longer reference "section 0" or "section 2".
- Includes the unshipped 1.0.2 work: a Plan-then-Code startup step with an editable `PLAN.md` that is archived after the split and never injected.

## 1.0.2 — 2026-11-24 (unreleased, folded into 1.0.3)

- Adds a Plan-then-Code step to new-project startup: write an editable `PLAN.md` from the template, get it confirmed, then split it into `MEMO.md` / `RUNBOOK.md` / `PITFALLS.md` / `DECISIONS.md`.
- The plan file is archived after the split and is **not** injected every turn, so the per-request prompt stays the same size.
- Plan changes are user-driven: when you edit or replace `PLAN.md`, say so and the agent re-reads the file.
- `PLAN.md` is a per-project document; it does not replace `MEMO.md`.

## 1.0.1 — 2026-11-23

- Project memory is now a thin index: `MEMO.md` (target ≤ 40 lines / 2KB) plus on-demand `ENV.md` / `RUNBOOK.md` / `PITFALLS.md` / `DECISIONS.md` / `LOG.md`.
- Shipped templates and the memory workflow were rewritten to match, including a wrap-up checklist with a MEMO budget check and cleanup of stale notes.
- Startup mode now creates only `MEMO.md` + `ENV.md` before asking for confirmation; the rest are created when needed.
- Continuation and established-session hints now point at the MEMO's environment summary (section 0) and progress (section 2).
- Subagent hint no longer names specific memory files; it defers to the main session.
- Added a self-hosted plugin market index (`market/index.json`).

## 1.0.0 — 2026-11-10

- Initial release.
- Injects live-editable safety rules and a project-memory workflow into every DSH conversation.
- Three conversation modes: new project (ask three questions, then create memory files), continuation (MEMO.md exists), and established session.
- Automatically reads the project's `MEMO.md` and attaches it to the system prompt as data.
- Skips the user-facing bootstrap for delegated subagents.
- Seeds policy files under `$DSH_HOME/safety-memory` and never overwrites existing edits.
