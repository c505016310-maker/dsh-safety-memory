#!/usr/bin/env node
/**
 * dispatch.mjs — record keeper for cross-workspace dispatch (P2).
 *
 * It validates `workspaces.json`, creates `dispatch/<task-id>.json`, enforces
 * one open writer per workspace, and checks that the subagent wrote a report
 * with the four required sections. It never starts a subagent itself and has
 * no DSH runtime dependency.
 *
 *   node dispatch.mjs create --data-dir <dir> --workspace <id> \
 *     --task "..." --acceptance "..." [--write-scope a,b] [--id task-...]
 *   node dispatch.mjs list  --data-dir <dir> [--json]
 *   node dispatch.mjs check --data-dir <dir> [--id task-...] [--json]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPORT_SECTIONS = ['## 状态', '## 改动', '## 证据', '## 未完成'];
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

function fail(message, code = 1) {
  console.error(`dispatch: ${message}`);
  process.exit(code);
}

function usage() {
  console.log([
    'usage:',
    '  node dispatch.mjs create --data-dir <dir> --workspace <id> --task <text> --acceptance <text> [--write-scope a,b] [--timeout-min 30] [--id task-...]',
    '  node dispatch.mjs list  --data-dir <dir> [--json]',
    '  node dispatch.mjs check --data-dir <dir> [--id task-...] [--json]',
    '',
    'The data dir is the plugin data dir (contains workspaces.json); defaults to $DSH_HOME/safety-memory.',
  ].join('\n'));
}

function parseArgs(argv) {
  const command = argv[0];
  const options = {};
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') return { command: 'help', options };
    if (!token.startsWith('--')) fail(`unexpected argument: ${token}`, 2);
    const raw = token.slice(2);
    const eq = raw.indexOf('=');
    if (eq >= 0) {
      options[raw.slice(0, eq)] = raw.slice(eq + 1);
      continue;
    }
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) {
      options[raw] = true;
    } else {
      options[raw] = next;
      index += 1;
    }
  }
  return { command, options };
}

function expandHome(value) {
  if (typeof value !== 'string') return value;
  if (value === '~') return os.homedir();
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(os.homedir(), value.slice(2));
  return value;
}

function defaultDataDir() {
  const home = process.env.DSH_HOME && process.env.DSH_HOME.trim()
    ? process.env.DSH_HOME.trim()
    : path.join(os.homedir(), '.dsh');
  return path.join(home, 'safety-memory');
}

function dataDirOf(options) {
  return path.resolve(expandHome(String(options['data-dir'] ?? '').trim() || defaultDataDir()));
}

function loadRegistry(dataDir) {
  const file = path.join(dataDir, 'workspaces.json');
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    fail(`cannot read registry ${file}: ${error.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    fail(`invalid registry JSON ${file}: ${error.message}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.workspaces)) {
    fail(`registry must be { "workspaces": [...] }: ${file}`);
  }
  const workspaces = [];
  let invalid = 0;
  for (const item of parsed.workspaces) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)
      || typeof item.id !== 'string' || item.id.trim().length === 0) {
      invalid += 1;
      continue;
    }
    workspaces.push({ ...item, id: item.id.trim() });
  }
  if (invalid > 0) console.error(`dispatch: warning: skipped ${invalid} registry entries without an id`);
  return workspaces;
}

function findWorkspace(registry, id) {
  return registry.find((item) => item.id === id);
}

function dispatchDir(dataDir) {
  return path.join(dataDir, 'dispatch');
}

function reportFile(dataDir, taskId) {
  return path.join(dispatchDir(dataDir), `report-${taskId}.md`);
}

function readReportProblems(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return ['missing'];
    return [`unreadable: ${error.message}`];
  }
  return REPORT_SECTIONS.filter((section) => !text.split('\n').some((line) => line.trim() === section));
}

function recordStatus(dataDir, record) {
  const file = reportFile(dataDir, record.task_id);
  const problems = readReportProblems(file);
  return { file, problems, complete: problems.length === 0 };
}

function loadRecords(dataDir) {
  const directory = dispatchDir(dataDir);
  let names;
  try {
    names = fs.readdirSync(directory);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    fail(`cannot read ${directory}: ${error.message}`);
  }
  const records = [];
  for (const name of names.sort()) {
    if (!name.endsWith('.json')) continue;
    const file = path.join(directory, name);
    try {
      const record = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (record === null || typeof record !== 'object' || typeof record.task_id !== 'string') {
        console.error(`dispatch: warning: skipping malformed record ${name}`);
        continue;
      }
      records.push(record);
    } catch (error) {
      console.error(`dispatch: warning: cannot parse ${name}: ${error.message}`);
    }
  }
  return records;
}

function normalizeScopes(value) {
  const raw = Array.isArray(value) ? value : String(value ?? '').split(',');
  const scopes = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const scope = item.trim().replace(/\\/g, '/').replace(/\/+$/, '');
    if (scope.length === 0) continue;
    if (path.isAbsolute(scope) || /^[a-zA-Z]:/.test(scope)) {
      fail(`write scope must be relative to the workspace root: ${scope}`);
    }
    if (scope.split('/').includes('..')) {
      fail(`write scope must not contain "..": ${scope}`);
    }
    scopes.push(scope);
  }
  return [...new Set(scopes)];
}

function makeTaskId() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const suffix = Math.random().toString(36).slice(2, 6);
  return `task-${stamp}-${suffix}`;
}

function dispatchPrompt(record) {
  const scopes = record.write_scope.length > 0 ? record.write_scope.join(', ') : '(none)';
  return [
    `你是被派发的子代理，任务 ID：${record.task_id}`,
    '',
    `工作区：${record.workspace}`,
    `工作目录（cwd）：${record.cwd}`,
    `只允许写入（相对 cwd）：${scopes}`,
    `回报文件：${record.report}`,
    `输入：${record.input}`,
    `验收：${record.acceptance}`,
    '',
    '约束：',
    '- 只改 write_scope 内的文件；不要改其他目录、不要改项目记忆文件。',
    '- 破坏性操作不自动重试；失败即停，并在报告里写清。',
    `- 完成后把报告写到 \`${record.report}\`，必须含四节：${REPORT_SECTIONS.join(' / ')}。`,
    '- 最后返回一段摘要：状态 / 改动 / 证据 / 未完成。',
  ].join('\n');
}

function create(options) {
  const dataDir = dataDirOf(options);
  const workspaceId = typeof options.workspace === 'string' ? options.workspace : '';
  if (workspaceId.length === 0) fail('create requires --workspace', 2);
  const task = typeof options.task === 'string' ? options.task.trim() : '';
  if (task.length === 0) fail('create requires --task', 2);
  const acceptance = typeof options.acceptance === 'string' ? options.acceptance.trim() : '';
  if (acceptance.length === 0) fail('create requires --acceptance', 2);

  const registry = loadRegistry(dataDir);
  const workspace = findWorkspace(registry, workspaceId);
  if (workspace === undefined) fail(`workspace not found: ${workspaceId}`);
  if (workspace.enabled === false) fail(`workspace is disabled: ${workspaceId}`);
  const rootText = typeof workspace.root === 'string' ? workspace.root.trim() : '';
  const root = rootText.length > 0 ? path.resolve(expandHome(rootText)) : '';
  if (root.length === 0 || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    fail(`workspace root is not a directory: ${workspace.root ?? '(missing)'}`);
  }

  const scopeOption = options['write-scope'];
  if (scopeOption === true) fail('--write-scope requires a value', 2);
  const scopes = normalizeScopes(scopeOption ?? workspace.writeScope ?? []);
  if (scopes.length === 0) fail('write scope is empty; pass --write-scope or set writeScope in the registry');

  const taskId = typeof options.id === 'string' && options.id.trim().length > 0 ? options.id.trim() : makeTaskId();
  if (!ID_PATTERN.test(taskId)) fail(`invalid task id (use [a-z0-9-]): ${taskId}`);

  for (const record of loadRecords(dataDir)) {
    if (record.workspace !== workspaceId) continue;
    const status = recordStatus(dataDir, record);
    if (!status.complete) {
      fail(`workspace ${workspaceId} already has an open dispatch: ${record.task_id} (missing report sections: ${status.problems.join(', ')})`);
    }
  }

  const timeoutOption = options['timeout-min'];
  if (timeoutOption === true) fail('--timeout-min requires a value', 2);
  const timeoutMin = Number(timeoutOption ?? 30);
  if (!Number.isFinite(timeoutMin) || timeoutMin <= 0) fail('--timeout-min must be a positive number', 2);

  const record = {
    task_id: taskId,
    workspace: workspaceId,
    cwd: root,
    preset: typeof workspace.preset === 'string' ? workspace.preset.trim() : '',
    write_scope: scopes,
    input: task,
    acceptance,
    timeout_min: Math.max(1, Math.floor(timeoutMin)),
    report: reportFile(dataDir, taskId),
    created_at: new Date().toISOString(),
  };

  const directory = dispatchDir(dataDir);
  fs.mkdirSync(directory, { recursive: true });
  const target = path.join(directory, `${taskId}.json`);
  const temp = `${target}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  fs.renameSync(temp, target);

  console.log(JSON.stringify(record, null, 2));
  console.log('');
  console.log('--- subagent prompt ---');
  console.log(dispatchPrompt(record));
}

function list(options) {
  const dataDir = dataDirOf(options);
  const records = loadRecords(dataDir);
  const rows = records.map((record) => {
    const status = recordStatus(dataDir, record);
    return {
      task_id: record.task_id,
      workspace: record.workspace,
      status: status.complete ? 'complete' : 'open',
      created_at: record.created_at ?? '',
      report: record.report ?? status.file,
    };
  });
  if (options.json) {
    console.log(JSON.stringify(rows, null, 2));
    return;
  }
  if (rows.length === 0) {
    console.log('no dispatch records');
    return;
  }
  for (const row of rows) {
    console.log(`${row.status.padEnd(8)} ${row.task_id}  ${row.workspace}  ${row.created_at}`);
  }
}

function check(options) {
  const dataDir = dataDirOf(options);
  const wanted = typeof options.id === 'string' ? options.id : '';
  const records = loadRecords(dataDir).filter((record) => wanted.length === 0 || record.task_id === wanted);
  if (records.length === 0) {
    console.log(wanted ? `no dispatch record: ${wanted}` : 'no dispatch records');
    process.exit(wanted ? 1 : 0);
  }
  const results = [];
  let open = 0;
  for (const record of records) {
    const status = recordStatus(dataDir, record);
    if (!status.complete) open += 1;
    results.push({
      task_id: record.task_id,
      workspace: record.workspace,
      status: status.complete ? 'complete' : 'open',
      report: status.file,
      missing: status.problems,
    });
  }
  if (options.json) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    for (const result of results) {
      console.log(`${result.status.padEnd(8)} ${result.task_id}  ${result.workspace}`);
      if (result.status !== 'complete') console.log(`  report: ${result.report}\n  missing: ${result.missing.join(', ')}`);
    }
  }
  process.exit(open > 0 ? 1 : 0);
}

const { command, options } = parseArgs(process.argv.slice(2));
if (command === 'help' || command === '--help' || command === '-h') {
  usage();
  process.exit(0);
}
if (command === undefined) {
  usage();
  process.exit(2);
}
if (command === 'create') create(options);
else if (command === 'list') list(options);
else if (command === 'check') check(options);
else fail(`unknown command: ${command}`, 2);
