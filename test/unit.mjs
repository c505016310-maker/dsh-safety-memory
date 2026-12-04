import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const plugin = await import(pathToFileURL(path.resolve(import.meta.dirname, '..', 'lib', 'index.js')).href);

function makeCtx() {
  const handlers = new Map();
  const sections = [];
  const disposers = [];
  const services = new Map();
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') disposers.push(dispose);
      return dispose;
    },
    on(event, callback) {
      const list = handlers.get(event) ?? [];
      list.push(callback);
      handlers.set(event, list);
      return () => {};
    },
    emit(event, payload) {
      for (const callback of handlers.get(event) ?? []) callback(payload);
    },
    get(name) {
      if (name === 'workingDirectory') return { get: () => cwd };
      return services.get(name);
    },
    systemPrompt: {
      section(section) {
        sections.push(section);
        return () => {};
      },
    },
  };
  let cwd = null;
  return { ctx, sections, setCwd(value) { cwd = value; }, setService(name, value) { services.set(name, value); }, handlers, disposers };
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-safety-memory-'));
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-safety-memory-project-'));
const { ctx, sections, setCwd, setService } = makeCtx();
setCwd(project);

plugin.apply(ctx, { dataDir, maxBytes: 65536 });

// Seeding
for (const name of ['rules.md', 'memory-workflow.md', 'templates.md', 'README.md', 'CONTROL.md', 'DISPATCH.md']) {
  assert.ok(fs.existsSync(path.join(dataDir, name)), `seed ${name}`);
}

assert.equal(sections.length, 2, 'two sections registered');
assert.equal(sections[0].name, 'safety-memory:rules');
assert.equal(sections[0].interpolate, false);
assert.equal(sections[1].name, 'safety-memory:workflow');

const context = { agent: { session: { id: 'session-test-1' } } };

// Before any agent/created event: ongoing + no MEMO.
let rules = sections[0].text(context);
let workflow = sections[1].text(context);
assert.match(rules, /底层安全守则/);
assert.match(rules, /维度八/);
assert.match(workflow, /未初始化/);
assert.match(workflow, /templates\.md/);
assert.ok(!workflow.includes('__TEMPLATES_PATH__'), 'placeholder replaced');

// New startup conversation, no MEMO -> startup mode.
ctx.emit('agent/created', { agent: { session: { id: 'session-test-1' } }, source: 'startup' });
workflow = sections[1].text(context);
assert.match(workflow, /启动模式/);
assert.match(workflow, /三个问题/);
assert.match(workflow, /至少创建/);
assert.match(workflow, /ENV\.md/);

// Create MEMO.md -> continuation mode.
fs.writeFileSync(path.join(project, 'MEMO.md'), '# MEMO\n');
workflow = sections[1].text(context);
assert.match(workflow, /续接模式/);
assert.match(workflow, /已经自动读取 MEMO\.md/);
assert.match(workflow, /自动读取的项目记忆/);
assert.match(workflow, /# MEMO/);
assert.match(workflow, /MEMO\.md ✅/);

// Context budget: 26% pressure injects the handoff line; 10% stays quiet.
setService('tokenMeter', {
  contextPressure: () => ({ pressureTokens: 130000, projectedTokens: 140000, contextWindow: 500000 }),
});
workflow = sections[1].text(context);
assert.match(workflow, /上下文预算：已用 26%/, 'context pressure at 26% is reported');
assert.match(workflow, /收口线/, '26% crosses the handoff line');
setService('tokenMeter', {
  contextPressure: () => ({ pressureTokens: 10000, contextWindow: 500000 }),
});
workflow = sections[1].text(context);
assert.ok(!workflow.includes('上下文预算'), '10% stays quiet');

// Soft budget warning fires for an oversized MEMO and never rewrites it.
const bigMemo = ['# MEMO', ...Array.from({ length: 45 }, (_, i) => `- 第 ${i + 1} 行 ${'x'.repeat(60)}`)].join('\n');
fs.writeFileSync(path.join(project, 'MEMO.md'), bigMemo);
const memoBefore = fs.readFileSync(path.join(project, 'MEMO.md'), 'utf8');
workflow = sections[1].text(context);
assert.match(workflow, /记忆预算提醒/, 'oversized MEMO gets a soft budget reminder');
assert.match(workflow, /MEMO\.md：/, 'reminder names MEMO.md');
assert.equal(fs.readFileSync(path.join(project, 'MEMO.md'), 'utf8'), memoBefore, 'budget reminder leaves MEMO.md untouched');

// Broken MEMO links: referenced *.md files that do not exist are reported softly.
fs.writeFileSync(path.join(project, 'MEMO.md'), '# MEMO\n\n- 路由：`RUNBOOK.md`、`ENV.md`\n');
workflow = sections[1].text(context);
assert.match(workflow, /记忆断链提醒/, 'missing MEMO links get a soft reminder');
assert.match(workflow, /RUNBOOK\.md/, 'reminder names the missing file');
fs.writeFileSync(path.join(project, 'RUNBOOK.md'), '# RUNBOOK\n');
fs.writeFileSync(path.join(project, 'ENV.md'), '# ENV\n');
workflow = sections[1].text(context);
assert.ok(!workflow.includes('记忆断链提醒'), 'no reminder once the referenced files exist');

// --- Master controller (P1, default off) ---
assert.equal(sections.length, 2, 'master off registers no master section');
assert.ok(!workflow.includes('主控摘要'), 'master off injects no summary');

const masterDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-safety-memory-master-'));
const registry = {
  version: 1,
  workspaces: [
    { id: 'alpha', role: 'plugin', status: 'P1', next: '发布', enabled: true, writeScope: ['secret-scope'] },
    { id: 'beta', role: 'ops', status: '收口', enabled: false },
    { id: 'gamma' },
    { id: 'delta' },
    { id: 'epsilon', blocked: '等 API' },
  ],
};
fs.writeFileSync(path.join(masterDataDir, 'workspaces.json'), JSON.stringify(registry));

const masterCtx = makeCtx();
masterCtx.setCwd(project);
plugin.apply(masterCtx.ctx, { dataDir: masterDataDir, masterEnabled: true, maxBytes: 65536 });
assert.equal(masterCtx.sections.length, 3, 'master on registers a third section');
const masterSection = masterCtx.sections[2];
assert.equal(masterSection.name, 'safety-memory:master');
assert.equal(masterSection.order, 40);
assert.ok(fs.existsSync(path.join(masterDataDir, 'CONTROL.md')), 'CONTROL.md is seeded');

const masterContext = { agent: { session: { id: 'session-master-1' } } };
let masterText = masterSection.text(masterContext);
assert.ok(Buffer.byteLength(masterText, 'utf8') <= 1024, 'master summary stays within 1 KiB');
for (const id of ['alpha', 'beta', 'gamma', 'delta', 'epsilon']) {
  assert.ok(masterText.includes(id), `summary lists ${id}`);
}
assert.ok(!masterText.includes('secret-scope'), 'summary does not dump the full registry');
assert.match(masterText, /工作区：5 个/);
assert.match(masterText, /待回收任务：0/);

// Pending dispatches are counted from files.
const dispatchDir = path.join(masterDataDir, 'dispatch');
fs.mkdirSync(dispatchDir, { recursive: true });
fs.writeFileSync(path.join(dispatchDir, 'task-a.json'), '{}');
fs.writeFileSync(path.join(dispatchDir, 'task-b.json'), '{}');
fs.writeFileSync(path.join(dispatchDir, 'report-task-a.md'), '# report');
masterText = masterSection.text(masterContext);
assert.match(masterText, /待回收任务：1/);

// Missing and corrupt registries degrade to one warning, never crash.
fs.rmSync(path.join(masterDataDir, 'workspaces.json'));
masterText = masterSection.text(masterContext);
assert.match(masterText, /注册表不存在/);
assert.ok(Buffer.byteLength(masterText, 'utf8') <= 1024);
assert.match(masterCtx.sections[0].text(masterContext), /底层安全守则/, 'rules still render when the registry is missing');

fs.writeFileSync(path.join(masterDataDir, 'workspaces.json'), '{');
masterText = masterSection.text(masterContext);
assert.match(masterText, /JSON 解析失败/);
assert.ok(Buffer.byteLength(masterText, 'utf8') <= 1024);

// Invalid entries are skipped and counted.
fs.writeFileSync(path.join(masterDataDir, 'workspaces.json'), JSON.stringify({ workspaces: [{ id: 42 }, { id: 'ok' }] }));
masterText = masterSection.text(masterContext);
assert.match(masterText, /1 条无效条目/);
assert.ok(masterText.includes('ok'));

// An oversized configured budget is clamped to 1 KiB.
const clamped = makeCtx();
clamped.setCwd(project);
plugin.apply(clamped.ctx, { dataDir: masterDataDir, masterEnabled: true, masterSummaryMaxBytes: 99999, maxBytes: 65536 });
const clampedText = clamped.sections[2].text(masterContext);
assert.ok(Buffer.byteLength(clampedText, 'utf8') <= 1024, 'configured budget cannot exceed 1 KiB');

// Master off still registers exactly the two 1.0.3 sections.
const masterOff = makeCtx();
masterOff.setCwd(project);
plugin.apply(masterOff.ctx, { dataDir: masterDataDir, maxBytes: 65536 });
assert.equal(masterOff.sections.length, 2, 'master stays off without an explicit true');

// Editing the file is picked up on the next read (mtime cache invalidation).
const rulesPath = path.join(dataDir, 'rules.md');
const future = new Date(Date.now() + 5000);
fs.writeFileSync(rulesPath, '# 自定义守则\n\n- 测试规则\n');
fs.utimesSync(rulesPath, future, future);
rules = sections[0].text(context);
assert.match(rules, /测试规则/);

// Disabled config registers nothing.
const second = makeCtx();
plugin.apply(second.ctx, { dataDir, enabled: false });
assert.equal(second.sections.length, 0, 'disabled registers no sections');

// A plugin reload must not turn an established session back into a fresh one.
const project2 = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-safety-memory-project2-'));
const third = makeCtx();
third.setCwd(project2);
plugin.apply(third.ctx, { dataDir, maxBytes: 65536 });
third.ctx.emit('agent/created', { agent: { session: { id: 'session-test-1' } }, source: 'startup' });
const reloadedWorkflow = third.sections[1].text({ agent: { session: { id: 'session-test-1' } } });
assert.ok(!reloadedWorkflow.includes('### 本会话状态：新会话 / 启动模式'), 'reloaded plugin keeps established session out of startup mode');

// A genuinely new session id still gets startup mode.
third.ctx.emit('agent/created', { agent: { session: { id: 'session-test-2' } }, source: 'startup' });
const newWorkflow = third.sections[1].text({ agent: { session: { id: 'session-test-2' } } });
assert.match(newWorkflow, /### 本会话状态：新会话 \/ 启动模式/, 'new session id gets startup mode');

// A delegated subagent never gets the user-facing startup protocol.
const subagent = { session: { id: 'subagent-test-1', header: { origin: 'subagent', parentSession: 'session-test-2' } } };
third.ctx.emit('agent/created', { agent: subagent, source: 'startup' });
const subagentWorkflow = third.sections[1].text({ agent: subagent });
assert.match(subagentWorkflow, /子代理/);
assert.ok(!subagentWorkflow.includes('### 本会话状态：新会话 / 启动模式'));

fs.rmSync(project2, { recursive: true, force: true });
fs.rmSync(masterDataDir, { recursive: true, force: true });

fs.rmSync(dataDir, { recursive: true, force: true });
fs.rmSync(project, { recursive: true, force: true });

console.log('dsh-safety-memory unit test: ok');
