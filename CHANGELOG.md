# Changelog

## 未发布 / Unreleased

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
