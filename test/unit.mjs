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
  const logs = [];
  const ctx = {
    logger: {
      info(...args) { logs.push(String(args[0])); },
      warn(...args) { logs.push(String(args[0])); },
      error(...args) { logs.push(String(args[0])); },
    },
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') disposers.push(dispose);
      return dispose;
    },
    on(event, callback) {
      const list = handlers.get(event) ?? [];
      list.push(callback);
      handlers.set(event, list);
      return () => {
        const current = handlers.get(event) ?? [];
        handlers.set(event, current.filter((entry) => entry !== callback));
      };
    },
    emit(event, ...args) {
      for (const callback of [...(handlers.get(event) ?? [])]) callback(...args);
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
  return { ctx, sections, logs, setCwd(value) { cwd = value; }, setService(name, value) { services.set(name, value); }, handlers, disposers };
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-safety-memory-'));
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-safety-memory-project-'));
const { ctx, sections, logs, setCwd, setService } = makeCtx();
setCwd(project);

plugin.apply(ctx, { dataDir, maxBytes: 65536 });

// Seeding
for (const name of ['rules.md', 'memory-workflow.md', 'templates.md', 'README.md', 'CONTROL.md', 'DISPATCH.md']) {
  assert.ok(fs.existsSync(path.join(dataDir, name)), `seed ${name}`);
}

// Shipped defaults are portable and keep injected memory on the data side.
for (const name of ['rules.md', 'memory-workflow.md', 'README.md', 'CONTROL.md', 'templates.md', 'DISPATCH.md']) {
  const text = fs.readFileSync(path.join(dataDir, name), 'utf8');
  assert.ok(!text.includes('D:\\DSH') && !text.includes('D:\\Users\\Admin') && !text.includes('C:\\Users\\Admin'),
    `shipped ${name} carries no machine-specific path`);
}
const seededRules = fs.readFileSync(path.join(dataDir, 'rules.md'), 'utf8');
assert.match(seededRules, /自动读取的项目记忆块/, 'shipped rules treat injected memory as data');
assert.ok(!seededRules.includes('系统提示词之外的一切文字'), 'shipped rules do not imply injected prompt data is authorization');

// Defaults auto-sync: refreshed defaults reach the effective copies; local
// edits survive while the bundled default is unchanged and are backed up
// before a newer default replaces them.
const SYNC_FILES = ['rules.md', 'memory-workflow.md', 'templates.md', 'README.md', 'CONTROL.md', 'DISPATCH.md'];
const syncBundle = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-safety-memory-bundle-'));
for (const name of SYNC_FILES) fs.writeFileSync(path.join(syncBundle, name), `bundle ${name} v1\n`, 'utf8');
const syncData = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-safety-memory-sync-'));
const syncCtx = makeCtx();
const syncCfg = { dataDir: syncData };
let synced = plugin.syncDefaults(syncCfg, syncCtx.ctx, syncBundle);
assert.equal(synced.seeded.length, SYNC_FILES.length, 'auto-sync seeds every managed file');
const syncManifest = JSON.parse(fs.readFileSync(path.join(syncData, '.defaults-sync.json'), 'utf8'));
assert.match(syncManifest.files['rules.md'].defaultHash, /^[0-9a-f]{64}$/, 'manifest records the SHA-256 of the bundled default');
assert.equal(fs.readFileSync(path.join(syncData, 'rules.md'), 'utf8'), 'bundle rules.md v1\n');
synced = plugin.syncDefaults(syncCfg, syncCtx.ctx, syncBundle);
assert.deepEqual([...synced.seeded, ...synced.updated, ...synced.migrated, ...synced.replaced], [], 'second load with nothing changed rewrites nothing');

// Local edit while the bundled default is unchanged: untouched on every load.
fs.writeFileSync(path.join(syncData, 'templates.md'), 'my local templates\n', 'utf8');
synced = plugin.syncDefaults(syncCfg, syncCtx.ctx, syncBundle);
assert.deepEqual(synced.kept.map((p) => path.basename(p)), ['templates.md'], 'local edit is reported as kept');
assert.equal(fs.readFileSync(path.join(syncData, 'templates.md'), 'utf8'), 'my local templates\n', 'local edit is not overwritten while the default is unchanged');

// A pristine managed copy is refreshed in place when its bundled default changes.
fs.writeFileSync(path.join(syncBundle, 'rules.md'), 'bundle rules.md v2\n', 'utf8');
synced = plugin.syncDefaults(syncCfg, syncCtx.ctx, syncBundle);
assert.deepEqual(synced.updated.map((p) => path.basename(p)), ['rules.md'], 'pristine copy is updated when bundled default changes');
assert.equal(synced.backups.length, 0, 'no backup is needed for a pristine copy');
assert.equal(fs.readFileSync(path.join(syncData, 'rules.md'), 'utf8'), 'bundle rules.md v2\n', 'new bundled default reaches the effective copy');
const updatedManifest = JSON.parse(fs.readFileSync(path.join(syncData, '.defaults-sync.json'), 'utf8'));
assert.notEqual(updatedManifest.files['rules.md'].defaultHash, syncManifest.files['rules.md'].defaultHash,
  'manifest records the new hash after the bundled default changes');

// Local edit plus a changed bundled default: back up the edit, then refresh.
fs.writeFileSync(path.join(syncData, 'memory-workflow.md'), 'my edited workflow\n', 'utf8');
fs.writeFileSync(path.join(syncBundle, 'memory-workflow.md'), 'bundle memory-workflow.md v2\n', 'utf8');
synced = plugin.syncDefaults(syncCfg, syncCtx.ctx, syncBundle);
assert.deepEqual(synced.replaced.map((p) => path.basename(p)), ['memory-workflow.md'], 'edited copy is replaced after backup');
assert.equal(synced.backups.length, 1, 'one backup written for the edited copy');
assert.ok(path.basename(synced.backups[0]).startsWith('memory-workflow.md.bak-'), 'backup uses the .bak-<timestamp> name');
assert.equal(fs.readFileSync(synced.backups[0], 'utf8'), 'my edited workflow\n', 'backup preserves the local edit verbatim');
assert.equal(fs.readFileSync(path.join(syncData, 'memory-workflow.md'), 'utf8'), 'bundle memory-workflow.md v2\n', 'new default installed after backup');

// Legacy data directory without a manifest: differing copies are backed up and migrated.
const legacyBundle = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-safety-memory-bundle-legacy-'));
for (const name of SYNC_FILES) fs.writeFileSync(path.join(legacyBundle, name), `legacy bundle ${name}\n`, 'utf8');
const legacyData = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-safety-memory-legacy-'));
fs.writeFileSync(path.join(legacyData, 'rules.md'), 'old shipped rules\n', 'utf8');
fs.writeFileSync(path.join(legacyData, 'README.md'), 'user edited readme\n', 'utf8');
const legacySync = plugin.syncDefaults({ dataDir: legacyData }, makeCtx().ctx, legacyBundle);
assert.equal(legacySync.seeded.length, 4, 'missing legacy files are seeded');
assert.deepEqual(legacySync.migrated.map((p) => path.basename(p)).sort(), ['README.md', 'rules.md'], 'differing legacy copies are migrated');
assert.equal(legacySync.backups.length, 2, 'legacy copies are backed up before migration');
assert.ok(legacySync.backups.some((p) => path.basename(p).startsWith('rules.md.bak-') && fs.readFileSync(p, 'utf8') === 'old shipped rules\n'), 'legacy old default is preserved in backup');
assert.ok(legacySync.backups.some((p) => path.basename(p).startsWith('README.md.bak-') && fs.readFileSync(p, 'utf8') === 'user edited readme\n'), 'legacy user edit is preserved in backup');
assert.equal(fs.readFileSync(path.join(legacyData, 'rules.md'), 'utf8'), 'legacy bundle rules.md\n', 'legacy rules refreshed to bundled default');
assert.equal(fs.readFileSync(path.join(legacyData, 'README.md'), 'utf8'), 'legacy bundle README.md\n', 'legacy README refreshed to bundled default');
assert.ok(fs.existsSync(path.join(legacyData, '.defaults-sync.json')), 'legacy migration writes the sync manifest');

// syncDefaults: false keeps the old seed-only behavior and writes no manifest.
const seedOnlyData = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-safety-memory-seedonly-'));
fs.writeFileSync(path.join(seedOnlyData, 'rules.md'), 'my rules only\n', 'utf8');
const seedOnly = makeCtx();
plugin.apply(seedOnly.ctx, { dataDir: seedOnlyData, syncDefaults: false });
assert.equal(fs.readFileSync(path.join(seedOnlyData, 'rules.md'), 'utf8'), 'my rules only\n', 'seed-only mode never overwrites an existing file');
assert.ok(fs.existsSync(path.join(seedOnlyData, 'memory-workflow.md')), 'seed-only mode still seeds missing files');
assert.ok(!fs.existsSync(path.join(seedOnlyData, '.defaults-sync.json')), 'seed-only mode writes no sync manifest');

assert.equal(sections.length, 2, 'two sections registered');
assert.equal(sections[0].name, 'safety-memory:rules');
assert.equal(sections[0].interpolate, false);
assert.equal(sections[1].name, 'safety-memory:workflow');

const context = { session: { id: 'session-test-1', header: {} } };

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

// Context budget: 32% hard stop, 26% handoff line, 17% warn band, 12% quiet.
setService('tokenMeter', {
  contextPressure: () => ({ pressureTokens: 160000, projectedTokens: 165000, contextWindow: 500000 }),
});
workflow = sections[1].text(context);
assert.match(workflow, /上下文预算：已用 32%/, 'context pressure at 32% is reported');
assert.match(workflow, /硬停线/, '32% crosses the hard-stop line');
assert.match(workflow, /只许收尾/, 'the hard stop narrows this turn to wrapping up');
assert.match(workflow, /`handoff`/, 'even the hard stop points at handoff');
assert.match(workflow, /把给用户的最终答复全文放进 `reply` 参数/, 'the hard stop asks for the final reply in the reply parameter');
assert.ok(!workflow.includes('同一条消息'), 'the hard stop no longer asks for the reply in the message body');
setService('tokenMeter', {
  contextPressure: () => ({ pressureTokens: 60000, contextWindow: 500000 }),
});
workflow = sections[1].text(context);
assert.ok(!workflow.includes('上下文预算'), '12% stays quiet');

// 26% is past the 25% handoff line: the unit ends here — persist and hand off
// at the end of this answer, without starting new work.
setService('tokenMeter', {
  contextPressure: () => ({ pressureTokens: 130000, contextWindow: 500000 }),
});
workflow = sections[1].text(context);
assert.match(workflow, /上下文预算：已用 26%/);
assert.match(workflow, /收口线/, '26% reports the handoff line');
assert.match(workflow, /不要等用户再发消息/, '26% binds handoff to the end of this answer');
assert.match(workflow, /调用 `handoff`，把给用户的最终答复全文放进 `reply` 参数/, '26% asks for the final reply in the reply parameter');
assert.ok(!workflow.includes('硬停线'), '26% is still below the hard-stop line');

// 17% is inside the 15–24% warn band: switch when the unit is done (20% ±5),
// but keep working — and force the wrap-up at 25% — when it is not.
setService('tokenMeter', {
  contextPressure: () => ({ pressureTokens: 85000, contextWindow: 500000 }),
});
workflow = sections[1].text(context);
assert.match(workflow, /上下文预算：已用 17%/);
assert.match(workflow, /提醒线/, '17% reports the warn band');
assert.match(workflow, /若当前单元已完成/, 'the warn band keys the switch on the unit boundary');
assert.match(workflow, /15%–25% 内切都算合适/, 'the warn band interpolates the configured thresholds');
assert.match(workflow, /不必硬等 20%/, 'the warn band names the midpoint target');
assert.match(workflow, /到 25% 会强制收口/, 'the warn band names the 25% forced wrap-up');
assert.match(workflow, /把给用户的最终答复全文放进 `reply` 参数/, 'the warn band asks for the final reply in the reply parameter');
assert.ok(!workflow.includes('已到收口线'), '17% is still below the handoff line');

// Custom thresholds must be what the generated hint actually says.
const customBudget = makeCtx();
customBudget.setCwd(project);
plugin.apply(customBudget.ctx, {
  dataDir,
  maxBytes: 65536,
  contextWarnPercent: 10,
  contextHandoffPercent: 20,
  contextHardStopPercent: 25,
});
customBudget.setService('tokenMeter', {
  contextPressure: () => ({ pressureTokens: 85000, contextWindow: 500000 }),
});
const customWarn = customBudget.sections[1].text(context);
assert.match(customWarn, /已过提醒线（10% 提醒 \/ 20% 收口）/);
assert.match(customWarn, /10%–20% 内切都算合适，不必硬等 15%/);
assert.match(customWarn, /到 20% 会强制收口/);
customBudget.setService('tokenMeter', {
  contextPressure: () => ({ pressureTokens: 130000, contextWindow: 500000 }),
});
assert.match(customBudget.sections[1].text(context), /已到硬停线（25%）/);

// Handoff tool: registered lazily, writes the file, creates one Session, and is idempotent.
const toolDefs = [];
const prompts = [];
setService('tools', { register(definition) { toolDefs.push(definition); return () => {}; } });
ctx.emit('agent/created', { agent: { session: { id: 'session-test-1' } }, source: 'resume' });
assert.equal(toolDefs.length, 1, 'handoff tool registers once the tools registry exists');
const handoff = toolDefs[0];
assert.equal(handoff.name, 'handoff');
assert.deepEqual(handoff.parameters.required, ['completed', 'evidence', 'next', 'task', 'reply']);
assert.equal(typeof handoff.parameters.properties.reply, 'object', 'handoff takes the final reply as an argument');
assert.match(handoff.parameters.properties.reply.description, /必填/, 'reply is documented as required');
assert.match(handoff.description, /放进 reply 参数（必填）/, 'the tool description asks for the final reply in the reply argument');
assert.ok(!handoff.description.includes('同一条助手消息'), 'the tool description no longer asks for a reply in the message body');

const newSessions = [];
const archived = [];
setService('workspaceRegistry', {
  async archiveSession(sessionId, options) { archived.push({ sessionId, options }); },
  list() { return [{ id: 'workspace-1', sessionIds: ['session-test-1'] }]; },
});
setService('sessionController', {
  async create(request) { newSessions.push(request); return { sessionId: 'session-new-1' }; },
  async prompt(request, signal) {
    assert.ok(signal instanceof AbortSignal, 'prompt receives a cancellation signal');
    prompts.push(request);
    return { accepted: true };
  },
});

const agent = {
  session: {
    id: 'session-test-1',
    ownEvents() {
      return [
        { type: 'turn/start', data: { turn: 1 } },
        {
          type: 'assistant/message',
          data: {
            turn: 1,
            step: 1,
            message: {
              role: 'assistant',
              content: [
                { type: 'reasoning', text: 'internal reasoning must not leak' },
                { type: 'text', text: '给用户的最终答复正文\n第二行' },
                { type: 'tool-call', id: 'call_handoff_1', name: 'handoff', arguments: '{}' },
              ],
            },
          },
        },
      ];
    },
  },
};
let concluded = false;
const handed = await handoff.execute(
  { completed: '加了 handoff 工具', evidence: 'lib/index.js 单测通过', next: '跑真机验证', unfinished: '客户端聚焦没做', reply: '本轮最终答复：交付 handoff 改造。\n第二行' },
  { agent, concludeTurn() { concluded = true; } },
);
assert.match(handed, /已交接：新会话 session-new-1/);
assert.equal(concluded, true, 'handoff concludes the source turn so the archived Session ends cleanly');
assert.equal(newSessions.length, 1, 'one new Session');
assert.equal(newSessions[0].workspaceId, 'workspace-1', 'new Session joins the source Session Workspace');
assert.equal(newSessions[0].cwd, undefined, 'workspaceId and cwd are exclusive');
assert.equal(prompts.length, 1, 'the resume prompt is delivered once');
assert.equal(prompts[0].mode, 'queue');
assert.equal(prompts[0].sessionId, 'session-new-1');
assert.match(prompts[0].content[0].text, /交接文件：/);
assert.match(prompts[0].content[0].text, /## 上一会话最终答复（原文，随交接带来）\n本轮最终答复：交付 handoff 改造。\n第二行/, 'the reply argument is carried verbatim into the successor prompt');
assert.ok(!prompts[0].content[0].text.includes('给用户的最终答复正文'), 'the reply argument wins over any same-message text');
assert.ok(!prompts[0].content[0].text.includes('internal reasoning'), 'reasoning is not carried as the final reply');
assert.ok(!prompts[0].content[0].text.includes('已展示给用户'), 'the successor prompt no longer claims the reply was shown in the old Session');
assert.match(prompts[0].content[0].text, /不要整段重发/, 'the successor is told not to repeat the delivered reply');
assert.match(handed, /最终答复已带入新会话首屏/);
assert.match(handed, /本轮结束后自动归档/);
assert.equal(archived.length, 0, 'archiving waits until the source turn has ended');
ctx.emit('session/event', { id: 'session-unrelated' }, { type: 'turn/end', data: { turn: 1 } });
assert.equal(archived.length, 0, 'another Session ending its turn does not archive the source');
ctx.emit('session/event', { id: 'session-test-1' }, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
await new Promise((resolve) => setImmediate(resolve));
assert.equal(archived.length, 1, 'the source session is archived once');
assert.equal(archived[0].sessionId, 'session-test-1');
assert.equal(archived[0].options.stopActivity, true, 'archiving stops the source session work');
ctx.emit('session/event', { id: 'session-test-1' }, { type: 'turn/end', data: { turn: 2 } });
await new Promise((resolve) => setImmediate(resolve));
assert.equal(archived.length, 1, 'a later turn/end does not archive the source twice');

const handoffDir = path.join(dataDir, 'handoffs');
const handoffFiles = fs.readdirSync(handoffDir).filter((name) => name.endsWith('.md'));
assert.equal(handoffFiles.length, 1, 'one handoff file');
const handoffText = fs.readFileSync(path.join(handoffDir, handoffFiles[0]), 'utf8');
assert.match(handoffText, /## 已完成/);
assert.match(handoffText, /加了 handoff 工具/);
assert.match(handoffText, /## 未完成 \/ 不要做/);
assert.ok(handoffText.includes(project), 'handoff records the working directory');

const retried = await handoff.execute({ completed: 'x', evidence: 'y', next: 'z', reply: '答复' }, { agent });
assert.match(retried, /不重复建会话/, 'a retried call reuses the marker');
assert.equal(newSessions.length, 1, 'a retried call creates no second Session');

// Missing controller and a throwing create both leave a usable handoff file.
setService('sessionController', { async create() { throw new Error('boom'); }, async prompt() { throw new Error('unexpected'); } });
const failed = await handoff.execute(
  { completed: 'a', evidence: 'b', next: 'c', reply: '答复' },
  { agent: { session: { id: 'session-test-2' } } },
);
assert.match(failed, /交接文件已写/);
assert.match(failed, /手动开新会话/, 'creation failure falls back to a manual handoff');

await assert.rejects(
  () => handoff.execute(
    { completed: 'a', evidence: 'b', next: 'c', reply: '答复' },
    { agent: { session: { id: 'session-sub-1', header: { origin: 'subagent' } } } },
  ),
  /子代理/,
  'subagents cannot hand off',
);

await assert.rejects(
  () => handoff.execute(
    { completed: 'a', evidence: 'b', next: '   ', reply: '答复' },
    { agent: { session: { id: 'session-test-3' } } },
  ),
  /四段非空文本/,
  'missing required sections are rejected before any Session is created',
);
await assert.rejects(
  () => handoff.execute(
    { completed: 'a', evidence: 'b', next: 'c' },
    { agent: { session: { id: 'session-test-3' } } },
  ),
  /四段非空文本/,
  'a missing reply is rejected before any Session is created',
);
await assert.rejects(
  () => handoff.execute(
    { completed: 'a', evidence: 'b', next: 'c', reply: '   ' },
    { agent: { session: { id: 'session-test-3' } } },
  ),
  /四段非空文本/,
  'a blank reply is rejected before any Session is created',
);
assert.equal(newSessions.length, 1, 'a rejected call creates no Session');

// An archive failure keeps the handoff result usable; without a Workspace the new Session keeps its directory.
const laterRequests = [];
setService('sessionController', {
  async create(request) { laterRequests.push(request); return { sessionId: 'session-new-4' }; },
  async prompt() { return { accepted: true }; },
});
setService('workspaceRegistry', { async archiveSession() { throw new Error('locked'); } });
const unarchived = await handoff.execute(
  { completed: 'a', evidence: 'b', next: 'c', reply: '答复' },
  { agent: { session: { id: 'session-test-4' } } },
);
assert.match(unarchived, /已交接：新会话 session-new-4/);
assert.match(unarchived, /本轮结束后自动归档/, 'the archive is deferred until the turn ends');
assert.equal(laterRequests[0].cwd, project, 'without a Workspace the new Session opens in the same directory');
ctx.emit('session/event', { id: 'session-test-4' }, { type: 'turn/end', data: { turn: 1 } });
await new Promise((resolve) => setImmediate(resolve));
assert.ok(logs.some((line) => line.includes('旧会话自动归档失败')), 'an archive failure is logged instead of thrown');

// Handoff carries the current task verbatim: this Session's latest user request
// by default, the carry when the Session got no new request, the first user
// message next, and an explicit override last.
assert.equal(typeof handoff.parameters.properties.task, 'object', 'handoff accepts an optional task override');
const taskPrompts = [];
setService('sessionController', {
  async create() { return { sessionId: 'session-new-task-1' }; },
  async prompt(request) { taskPrompts.push(request); return { accepted: true }; },
});
setService('workspaceRegistry', { async archiveSession() {} });
const taskSession = {
  id: 'session-task-1',
  ownEvents() {
    return [
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'user/message', data: { role: 'user', content: [{ type: 'text', text: '把 README 的兼容性行修正并发 1.5.4，不要改 lib/' }] } },
    ];
  },
};
await handoff.execute({ completed: 'a', evidence: 'b', next: 'c', reply: '补交的最终答复' }, { agent: { session: taskSession } });
assert.match(taskPrompts[0].content[0].text, /## 当前任务（逐字）\n把 README/);
assert.match(taskPrompts[0].content[0].text, /## 上一会话最终答复（原文，随交接带来）\n补交的最终答复/, 'the required reply is carried verbatim into the successor prompt');
const taskMd = fs.readdirSync(handoffDir).filter((name) => name.endsWith('.md'))
  .map((name) => fs.readFileSync(path.join(handoffDir, name), 'utf8'))
  .find((text) => text.includes('把 README'));
assert.match(taskMd ?? '', /## 当前任务（逐字）\n把 README/, 'the handoff file carries the verbatim task');

const resumeEnvelope = [
  '继续这个工作目录的工作：D:\\DSH\\poe2',
  '',
  '## 原始任务（逐字）',
  '用户 2026-12-14 规矩：先把伤害算法跑通',
  '',
  '## 交接',
  '上一个会话已到上下文收口线，交接文件：C:\\x.md',
].join('\n');

// A hop with no new user request inherits the carry, not its own resume prompt.
fs.mkdirSync(path.join(handoffDir, 'tasks'), { recursive: true });
fs.writeFileSync(path.join(handoffDir, 'tasks', 'session-task-2.json'), JSON.stringify({ task: '原始任务：发布 1.5.4', fromSessionId: 'session-task-1', createdAt: 'now' }));
setService('sessionController', {
  async create() { return { sessionId: 'session-new-task-2' }; },
  async prompt(request) { taskPrompts.push(request); return { accepted: true }; },
});
await handoff.execute({ completed: 'x', evidence: 'y', next: 'z', reply: '答复' }, {
  agent: { session: { id: 'session-task-2', ownEvents() { return [{ type: 'user/message', data: { role: 'user', content: [{ type: 'text', text: resumeEnvelope }] } }]; } } },
});
assert.ok(taskPrompts[1].content[0].text.includes('## 当前任务（逐字）\n原始任务：发布 1.5.4'), 'a hop with only the resume prompt inherits the carry');
assert.ok(!fs.existsSync(path.join(handoffDir, 'tasks', 'session-task-2.json')), 'the consumed carry is deleted when its Session wraps up');
assert.ok(fs.existsSync(path.join(handoffDir, 'tasks', 'session-new-task-2.json')), 'the successor Session keeps the inherited carry');

// An explicit override wins over both.
await handoff.execute({ completed: 'x', evidence: 'y', next: 'z', task: '新任务：修 A', reply: '答复' }, { agent: { session: { id: 'session-task-3' } } });
assert.ok(taskPrompts[2].content[0].text.includes('新任务：修 A'), 'the task override wins');

// A handoff resume prompt copied into `task` must not pose as the task.
const newResumeEnvelope = [
  '继续这个工作目录的工作：D:\\DSH\\poe2',
  '',
  '## 当前任务（逐字）',
  '用户 2026-12-14 规矩：先把伤害算法跑通',
  '',
  '## 交接',
  '上一个会话已到上下文收口线，交接文件：C:\\x.md',
].join('\n');
setService('sessionController', {
  async create() { return { sessionId: 'session-new-task-4' }; },
  async prompt(request) { taskPrompts.push(request); return { accepted: true }; },
});
await handoff.execute({ completed: 'x', evidence: 'y', next: 'z', task: newResumeEnvelope, reply: '答复' }, { agent: { session: { id: 'session-task-4' } } });
assert.ok(taskPrompts[3].content[0].text.includes('## 当前任务（逐字）\n用户 2026-12-14 规矩：先把伤害算法跑通\n\n## 交接'),
  'a resume prompt override is unwrapped to its task section');
assert.ok(!taskPrompts[3].content[0].text.includes('## 当前任务（逐字）\n继续这个工作目录的工作：'),
  'the resume envelope is not nested into the next resume prompt');
assert.equal(JSON.parse(fs.readFileSync(path.join(handoffDir, 'tasks', 'session-new-task-4.json'), 'utf8')).task,
  '用户 2026-12-14 规矩：先把伤害算法跑通', 'the successor carry holds the unwrapped task');

// A polluted carry left by an earlier version (old heading) is unwrapped on the next hop.
fs.writeFileSync(path.join(handoffDir, 'tasks', 'session-task-5.json'),
  JSON.stringify({ task: resumeEnvelope, fromSessionId: 'x', createdAt: 'now' }));
setService('sessionController', {
  async create() { return { sessionId: 'session-new-task-5' }; },
  async prompt(request) { taskPrompts.push(request); return { accepted: true }; },
});
await handoff.execute({ completed: 'x', evidence: 'y', next: 'z', reply: '答复' },
  { agent: { session: { id: 'session-task-5' } } });
assert.equal(JSON.parse(fs.readFileSync(path.join(handoffDir, 'tasks', 'session-new-task-5.json'), 'utf8')).task,
  '用户 2026-12-14 规矩：先把伤害算法跑通', 'an inherited polluted carry is unwrapped');

// A continuation Session with no carry falls back to unwrapping its first user message.
setService('sessionController', {
  async create() { return { sessionId: 'session-new-task-6' }; },
  async prompt(request) { taskPrompts.push(request); return { accepted: true }; },
});
await handoff.execute({ completed: 'x', evidence: 'y', next: 'z', reply: '答复' }, {
  agent: { session: { id: 'session-task-6', ownEvents() { return [{ type: 'user/message', data: { role: 'user', content: [{ type: 'text', text: resumeEnvelope }] } }]; } } },
});
assert.equal(JSON.parse(fs.readFileSync(path.join(handoffDir, 'tasks', 'session-new-task-6.json'), 'utf8')).task,
  '用户 2026-12-14 规矩：先把伤害算法跑通', 'a resume prompt as first user message is unwrapped');

// The chain moves to the newest task: the latest real user message outranks the
// carried old task, while system reminders and background notices are skipped.
fs.writeFileSync(path.join(handoffDir, 'tasks', 'session-task-7.json'),
  JSON.stringify({ task: '旧任务：伤害算法', fromSessionId: 'x', createdAt: 'now' }));
const rolloverPrompts = [];
setService('sessionController', {
  async create() { return { sessionId: 'session-new-task-7' }; },
  async prompt(request) { rolloverPrompts.push(request); return { accepted: true }; },
});
await handoff.execute({ completed: '旧任务已完成：伤害算法', evidence: 'y', next: 'z', reply: '答复' }, {
  agent: {
    session: {
      id: 'session-task-7',
      ownEvents() {
        const message = (text) => ({ type: 'user/message', data: { role: 'user', content: [{ type: 'text', text }] } });
        return [
          message(newResumeEnvelope),
          message('旧任务：伤害算法'),
          message('<system-reminder>Time sampled now.</system-reminder>'),
          message('background job pwsh-1 (pwsh: x) finished [status: completed, exit code: 0]. Output: ok'),
          message('新任务：计算五级辅助宝石的表格'),
        ];
      },
    },
  },
});
assert.match(rolloverPrompts[0].content[0].text, /## 当前任务（逐字）\n新任务：计算五级辅助宝石的表格/,
  'the latest user request becomes the next Session task');
assert.ok(!rolloverPrompts[0].content[0].text.includes('旧任务：伤害算法'),
  'the old carried task is not handed to the next Session');
assert.equal(JSON.parse(fs.readFileSync(path.join(handoffDir, 'tasks', 'session-new-task-7.json'), 'utf8')).task,
  '新任务：计算五级辅助宝石的表格', 'the successor carry holds the new task');

// Short acknowledgements, image-only messages and scheduled messages are not new tasks.
const filterPrompts = [];
setService('sessionController', {
  async create() { return { sessionId: 'session-new-task-8' }; },
  async prompt(request) { filterPrompts.push(request); return { accepted: true }; },
});
const userEvent = (content, source) => ({
  type: 'user/message',
  data: { role: 'user', content, ...(source === undefined ? {} : { source }) },
});
await handoff.execute({ completed: 'x', evidence: 'y', next: 'z', reply: '答复' }, {
  agent: {
    session: {
      id: 'session-task-8',
      ownEvents() {
        return [
          userEvent([{ type: 'text', text: '真实任务：修 README 的配置示例' }], { kind: 'user' }),
          userEvent([{ type: 'text', text: '继续' }], { kind: 'user' }),
          userEvent([{ type: 'text', text: '好的，确认执行' }], { kind: 'user' }),
          userEvent([{ type: 'image', data: 'x' }], { kind: 'user' }),
          userEvent([{ type: 'text', text: '定时任务原文' }], { kind: 'schedule' }),
          userEvent([{ type: 'text', text: '[SCHEDULE REMINDER]\nThis is a scheduled message from the user' }]),
          userEvent([{ type: 'text', text: '[SCHEDULE REMINDER BATCH]\nThis is a scheduled message from the user' }]),
          userEvent([{ type: 'text', text: '[SCHEDULE CHANGE]\nA scheduled task was changed.' }]),
        ];
      },
    },
  },
});
assert.match(filterPrompts[0].content[0].text, /## 当前任务（逐字）\n真实任务：修 README 的配置示例\n/,
  'short acknowledgements, image-only messages and scheduled messages do not replace the task');

// A short reply that is a real instruction still becomes the next task.
const shortReplyPrompts = [];
setService('sessionController', {
  async create() { return { sessionId: 'session-new-task-9' }; },
  async prompt(request) { shortReplyPrompts.push(request); return { accepted: true }; },
});
await handoff.execute({ completed: 'x', evidence: 'y', next: 'z', reply: '答复' }, {
  agent: {
    session: {
      id: 'session-task-9',
      ownEvents() {
        return [
          userEvent([{ type: 'text', text: '旧任务：审查优化项' }], { kind: 'user' }),
          userEvent([{ type: 'text', text: '2做' }], { kind: 'user' }),
        ];
      },
    },
  },
});
assert.match(shortReplyPrompts[0].content[0].text, /## 当前任务（逐字）\n2做\n/,
  'a short but substantive instruction is not mistaken for a confirmation');

// Wrapping up a Session (archive) deletes its carry; a live Session keeps its own.
const archivedCarry = path.join(handoffDir, 'tasks', 'session-archived-1.json');
fs.writeFileSync(archivedCarry, JSON.stringify({ task: '已收尾的任务', fromSessionId: 'x', createdAt: 'now' }));
const liveCarry = path.join(handoffDir, 'tasks', 'session-live-1.json');
fs.writeFileSync(liveCarry, JSON.stringify({ task: '还在跑的任务', fromSessionId: 'y', createdAt: 'now' }));
ctx.emit('workspace/session-archived', { sessionId: 'session-archived-1' });
assert.ok(!fs.existsSync(archivedCarry), 'archiving a Session deletes its carry');
assert.ok(fs.existsSync(liveCarry), 'a live Session keeps its carry');
ctx.emit('workspace/session-archived', { sessionId: 'session-archived-1' }); // repeated archive: no throw
ctx.emit('workspace/session-archived', {}); // malformed request: no throw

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

// Policy files named in MEMO live in dataDir, not the project: they are not broken routes.
fs.writeFileSync(
  path.join(project, 'MEMO.md'),
  '# MEMO\n\n- 策略：`memory-workflow.md`、`templates.md`；路由：`PITFALLS.md`\n',
);
workflow = sections[1].text(context);
const linkWarning = workflow.slice(workflow.indexOf('记忆断链提醒'));
assert.match(linkWarning, /`PITFALLS\.md`/, 'a truly missing route is still reported');
assert.ok(!linkWarning.includes('memory-workflow.md'), 'policy file in dataDir is not a broken link');
assert.ok(!linkWarning.includes('templates.md'), 'seeded templates file is not a broken link');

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

const masterContext = { session: { id: 'session-master-1', header: {} } };
let masterText = masterSection.text(masterContext);
assert.ok(Buffer.byteLength(masterText, 'utf8') <= 1024, 'master summary stays within 1 KiB');
for (const id of ['alpha', 'beta', 'gamma', 'delta', 'epsilon']) {
  assert.ok(masterText.includes(id), `summary lists ${id}`);
}
assert.ok(!masterText.includes('secret-scope'), 'summary does not dump the full registry');
assert.match(masterText, /工作区：5 个/);
assert.match(masterText, /待回收任务：0/);

// Pending dispatches follow dispatch.mjs: record.task_id locates the report and a
// report counts as complete only with all four required section headings.
const dispatchDir = path.join(masterDataDir, 'dispatch');
fs.mkdirSync(dispatchDir, { recursive: true });
const writeDispatch = (name, record) => fs.writeFileSync(path.join(dispatchDir, `${name}.json`), JSON.stringify(record));
writeDispatch('task-a', { task_id: 'task-a' }); // report exists but has no required sections
writeDispatch('task-b', { task_id: 'task-b' }); // report missing
writeDispatch('task-c', { task_id: 'task-c' }); // complete report
writeDispatch('task-d', { task_id: 'task-d' }); // report missing 证据
writeDispatch('task-e', { task_id: 'task-e2' }); // report is located by record.task_id
fs.writeFileSync(path.join(dispatchDir, 'broken.json'), '{');
const fullReport = ['## 状态', 'ok', '## 改动', 'x', '## 证据', 'y', '## 未完成', 'z'].join('\n');
fs.writeFileSync(path.join(dispatchDir, 'report-task-a.md'), '# report');
fs.writeFileSync(path.join(dispatchDir, 'report-task-c.md'), fullReport);
fs.writeFileSync(path.join(dispatchDir, 'report-task-d.md'), ['## 状态', 'ok', '## 改动', 'x', '## 未完成', 'z'].join('\n'));
fs.writeFileSync(path.join(dispatchDir, 'report-task-e2.md'), fullReport);
masterText = masterSection.text(masterContext);
assert.match(masterText, /待回收任务：3/, 'a missing report or a report lacking any of the four sections is still pending');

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
const reloadedWorkflow = third.sections[1].text({ session: { id: 'session-test-1', header: {} } });
assert.ok(!reloadedWorkflow.includes('### 本会话状态：新会话 / 启动模式'), 'reloaded plugin keeps established session out of startup mode');

// A genuinely new session id still gets startup mode.
third.ctx.emit('agent/created', { agent: { session: { id: 'session-test-2' } }, source: 'startup' });
const newWorkflow = third.sections[1].text({ session: { id: 'session-test-2', header: {} } });
assert.match(newWorkflow, /### 本会话状态：新会话 \/ 启动模式/, 'new session id gets startup mode');

// A delegated subagent never gets the user-facing startup protocol.
const subagent = { session: { id: 'subagent-test-1', header: { origin: 'subagent', parentSession: 'session-test-2' } } };
third.ctx.emit('agent/created', { agent: subagent, source: 'startup' });
const subagentWorkflow = third.sections[1].text({ session: subagent.session });
assert.match(subagentWorkflow, /子代理/);
assert.ok(!subagentWorkflow.includes('### 本会话状态：新会话 / 启动模式'));

fs.rmSync(project2, { recursive: true, force: true });
fs.rmSync(masterDataDir, { recursive: true, force: true });

// --- client half: follow a handoff to its successor Session ---
const clientPath = path.join(import.meta.dirname, '..', 'lib', 'client.js');
let registration;
globalThis.window = { __ModuleLoader__: { load(entry) { registration = entry; } } };
await import(pathToFileURL(clientPath).href);
assert.equal(registration.id, 'dsh-safety-memory', 'client bundle registers under the package name');
const clientModule = registration.factory(() => {
  throw new Error('the client bundle must not require any module');
});
assert.equal(typeof clientModule.apply, 'function');
assert.deepEqual(clientModule.inject, ['sessions', 'workspaces', 'uiWorkspace']);
assert.equal(typeof clientModule.pickFollowTarget, 'function');

const row = (sessionId, cwd, extra) => ({ sessionId, cwd, ...extra });
const rows = (items) => new Map(items.map((item) => [item.sessionId, item]));
const workspace = (sessionIds, archivedSessionIds = [], path = 'D:\\DSH\\dsm') => ({
  items: [{ workspaceId: 'w', path, title: 'dsm', sessionIds }],
  archivedSessionIds,
  pinnedSessionIds: [],
  state: 'idle',
  phase: 'ready',
  error: null,
});
const now = Date.now();

// handoff: the successor joins the same Workspace, then the source is archived.
let firstSeen = new Map([['old', { at: 0 }], ['new', { at: now - 1000 }]]);
assert.equal(
  clientModule.pickFollowTarget(
    workspace(['new', 'old'], ['old']),
    rows([row('new', 'D:\\DSH\\dsm'), row('old', 'D:\\DSH\\dsm')]),
    'old',
    firstSeen,
    now,
  ),
  'new',
  'archiving the reviewed Session follows its fresh same-Workspace sibling',
);

// A manual archive with no fresh sibling does not move the view.
firstSeen = new Map([['old', { at: 0 }], ['older', { at: 0 }]]);
assert.equal(
  clientModule.pickFollowTarget(
    workspace(['old', 'older'], ['old']),
    rows([row('old', 'D:\\DSH\\dsm'), row('older', 'D:\\DSH\\dsm')]),
    'old',
    firstSeen,
    now,
  ),
  undefined,
  'archiving an old Session without a fresh sibling is ignored',
);

// A Session in another directory, or outside the window, is not the successor.
firstSeen = new Map([['old', { at: 0 }], ['elsewhere', { at: now - 1000 }]]);
assert.equal(
  clientModule.pickFollowTarget(
    workspace(['old', 'elsewhere'], ['old']),
    rows([row('old', 'D:\\DSH\\dsm'), row('elsewhere', 'D:\\Work\\help')]),
    'old',
    firstSeen,
    now,
  ),
  undefined,
  'a Session in another directory is not the successor',
);
firstSeen = new Map([['old', { at: 0 }], ['stale', { at: now - 300000 }]]);
assert.equal(
  clientModule.pickFollowTarget(
    workspace(['old', 'stale'], ['old']),
    rows([row('old', 'D:\\DSH\\dsm'), row('stale', 'D:\\DSH\\dsm')]),
    'old',
    firstSeen,
    now,
  ),
  undefined,
  'a sibling that joined outside the follow window is not the successor',
);

// A delegated Session is never a handoff successor.
firstSeen = new Map([['old', { at: 0 }], ['sub', { at: now - 1000 }]]);
assert.equal(
  clientModule.pickFollowTarget(
    workspace(['old', 'sub'], ['old']),
    rows([row('old', 'D:\\DSH\\dsm'), row('sub', 'D:\\DSH\\dsm', { origin: 'subagent' })]),
    'old',
    firstSeen,
    now,
  ),
  undefined,
  'a delegated Session is not a handoff successor',
);

// An archived sibling is never a successor.
firstSeen = new Map([['old', { at: 0 }], ['new', { at: now - 1000 }]]);
assert.equal(
  clientModule.pickFollowTarget(
    workspace(['old', 'new'], ['old', 'new']),
    rows([row('old', 'D:\\DSH\\dsm'), row('new', 'D:\\DSH\\dsm')]),
    'old',
    firstSeen,
    now,
  ),
  undefined,
  'an archived sibling is not the successor',
);

// A Workspace-less source still follows by working directory.
assert.equal(
  clientModule.pickFollowTarget(
    { items: [], archivedSessionIds: ['old'], pinnedSessionIds: [] },
    rows([row('old', 'D:\\DSH\\dsm'), row('new', 'D:\\DSH\\dsm')]),
    'old',
    firstSeen,
    now,
  ),
  'new',
  'a Workspace-less source follows a same-directory successor',
);

// apply() reacts only to the archive of the Session the main view held.
const mainRow = (sessionId, cwd, mainView) => ({
  sessionId,
  cwd,
  retainedBy: mainView === undefined ? {} : { mainView },
});
let sessionState = { ids: ['cur'], byId: { cur: mainRow('cur', 'D:\\DSH\\dsm', 1) } };
let workspaceState = workspace(['cur']);
const opened = [];
const sessionListeners = [];
const workspaceListeners = [];
const fakeCtx = {
  get(name) {
    if (name === 'sessions') {
      return { list: { getSnapshot: () => sessionState, subscribe: (fn) => { sessionListeners.push(fn); return () => {}; } } };
    }
    if (name === 'workspaces') return { list: { getSnapshot: () => workspaceState, subscribe: (fn) => { workspaceListeners.push(fn); return () => {}; } } };
    if (name === 'uiWorkspace') return { openSession: (id) => { opened.push(id); } };
    return undefined;
  },
  effect(fn) { return fn(); },
};
clientModule.apply(fakeCtx);
assert.deepEqual(opened, [], 'the startup snapshot opens nothing');
sessionState = {
  ids: ['next', 'cur'],
  byId: { cur: mainRow('cur', 'D:\\DSH\\dsm', 1), next: mainRow('next', 'D:\\DSH\\dsm') },
};
workspaceState = workspace(['next', 'cur']);
for (const listener of sessionListeners) listener();
for (const listener of workspaceListeners) listener();
assert.deepEqual(opened, [], 'joining the Workspace alone opens nothing');
workspaceState = workspace(['next', 'cur'], ['cur']);
for (const listener of workspaceListeners) listener();
assert.deepEqual(opened, ['next'], 'archiving the reviewed Session opens its same-Workspace successor');

// A manual archive of a Session the main view did not hold is ignored.
const opened2 = [];
const sessionListeners2 = [];
const workspaceListeners2 = [];
let sessionState2 = {
  ids: ['cur2', 'old'],
  byId: { cur2: mainRow('cur2', 'D:\\DSH\\dsm', 1), old: mainRow('old', 'D:\\DSH\\dsm') },
};
let workspaceState2 = workspace(['cur2', 'old']);
clientModule.apply({
  get(name) {
    if (name === 'sessions') {
      return { list: { getSnapshot: () => sessionState2, subscribe: (fn) => { sessionListeners2.push(fn); return () => {}; } } };
    }
    if (name === 'workspaces') return { list: { getSnapshot: () => workspaceState2, subscribe: (fn) => { workspaceListeners2.push(fn); return () => {}; } } };
    if (name === 'uiWorkspace') return { openSession: (id) => { opened2.push(id); } };
    return undefined;
  },
  effect(fn) { return fn(); },
});
sessionState2 = {
  ids: ['next2', 'cur2', 'old'],
  byId: {
    cur2: mainRow('cur2', 'D:\\DSH\\dsm', 1),
    old: mainRow('old', 'D:\\DSH\\dsm'),
    next2: mainRow('next2', 'D:\\DSH\\dsm'),
  },
};
workspaceState2 = workspace(['next2', 'cur2', 'old']);
for (const listener of sessionListeners2) listener();
for (const listener of workspaceListeners2) listener();
workspaceState2 = workspace(['next2', 'cur2', 'old'], ['old']);
for (const listener of workspaceListeners2) listener();
assert.deepEqual(opened2, [], 'archiving a Session the main view did not hold never moves the view');
delete globalThis.window;

fs.rmSync(dataDir, { recursive: true, force: true });
fs.rmSync(project, { recursive: true, force: true });

console.log('dsh-safety-memory unit test: ok');
