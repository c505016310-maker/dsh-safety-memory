import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const script = path.resolve(import.meta.dirname, '..', 'dispatch.mjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-dispatch-test-'));
const dataDir = path.join(root, 'data');
const workspaceA = path.join(root, 'A');
const workspaceB = path.join(root, 'B');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(workspaceA, { recursive: true });
fs.mkdirSync(workspaceB, { recursive: true });

fs.writeFileSync(path.join(dataDir, 'workspaces.json'), JSON.stringify({
  version: 1,
  workspaces: [
    { id: 'A', root: workspaceA, enabled: true, preset: 'execute', writeScope: ['out.txt'] },
    { id: 'B', root: workspaceB, enabled: true, writeScope: ['note.txt'] },
    { id: 'disabled', root: workspaceB, enabled: false },
    { id: 'noroot', root: '', enabled: true },
  ],
}, null, 2));

function run(args) {
  try {
    const stdout = execFileSync(process.execPath, [script, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, stdout, stderr: '' };
  } catch (error) {
    return {
      code: typeof error.status === 'number' ? error.status : 1,
      stdout: typeof error.stdout === 'string' ? error.stdout : '',
      stderr: typeof error.stderr === 'string' ? error.stderr : '',
    };
  }
}

// create + record shape
let result = run(['create', '--data-dir', dataDir, '--workspace', 'A', '--task', 'write out.txt', '--acceptance', 'out.txt exists', '--id', 'task-a-1']);
assert.equal(result.code, 0, result.stderr);
const recordA = JSON.parse(fs.readFileSync(path.join(dataDir, 'dispatch', 'task-a-1.json'), 'utf8'));
assert.equal(recordA.task_id, 'task-a-1');
assert.equal(recordA.workspace, 'A');
assert.equal(recordA.preset, 'execute');
assert.deepEqual(recordA.write_scope, ['out.txt']);
assert.equal(recordA.cwd, workspaceA);
assert.match(result.stdout, /subagent prompt/);

// one open writer per workspace
result = run(['create', '--data-dir', dataDir, '--workspace', 'A', '--task', 'second', '--acceptance', 'x', '--id', 'task-a-2']);
assert.equal(result.code, 1);
assert.match(result.stderr, /already has an open dispatch/);

// missing task/acceptance are usage errors
assert.equal(run(['create', '--data-dir', dataDir, '--workspace', 'A', '--acceptance', 'x']).code, 2);
assert.equal(run(['create', '--data-dir', dataDir, '--workspace', 'A', '--task', 'x']).code, 2);
assert.equal(run(['create', '--data-dir', dataDir, '--workspace', 'B', '--task', 'x', '--acceptance', 'y', '--write-scope']).code, 2);

// scope escapes are rejected
result = run(['create', '--data-dir', dataDir, '--workspace', 'B', '--task', 'escape', '--acceptance', 'x', '--write-scope', '../escape', '--id', 'task-b-escape']);
assert.equal(result.code, 1);
assert.match(result.stderr, /must not contain/);

// unknown, disabled and root-less workspaces are rejected
assert.match(run(['create', '--data-dir', dataDir, '--workspace', 'nope', '--task', 'x', '--acceptance', 'y']).stderr, /not found/);
assert.match(run(['create', '--data-dir', dataDir, '--workspace', 'disabled', '--task', 'x', '--acceptance', 'y']).stderr, /disabled/);
assert.match(run(['create', '--data-dir', dataDir, '--workspace', 'noroot', '--task', 'x', '--acceptance', 'y']).stderr, /not a directory/);

// check fails until the report has all four sections
result = run(['check', '--data-dir', dataDir, '--id', 'task-a-1']);
assert.equal(result.code, 1);
assert.match(result.stdout, /missing/);

fs.writeFileSync(path.join(dataDir, 'dispatch', 'report-task-a-1.md'), [
  '## 状态', 'done',
  '## 改动', 'out.txt',
  '## 证据', 'ls',
  '## 未完成', 'none',
  '',
].join('\n'));
result = run(['check', '--data-dir', dataDir, '--id', 'task-a-1']);
assert.equal(result.code, 0, result.stdout);

// list --json reports the completed record
result = run(['list', '--data-dir', dataDir, '--json']);
assert.equal(result.code, 0);
const rows = JSON.parse(result.stdout);
assert.equal(rows.length, 1);
assert.equal(rows[0].status, 'complete');

// a completed report frees the workspace for the next dispatch
result = run(['create', '--data-dir', dataDir, '--workspace', 'A', '--task', 'again', '--acceptance', 'x', '--id', 'task-a-3']);
assert.equal(result.code, 0, result.stderr);

fs.rmSync(root, { recursive: true, force: true });
console.log('dsh-dispatch test: ok');
