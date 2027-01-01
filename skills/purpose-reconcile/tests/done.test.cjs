'use strict';
// Run: node --test skills/purpose-reconcile/tests/done.test.cjs
// done.cjs: tasks work wrote to `done`, matched to commits by the Purpose-Task trailer.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'done.cjs');

function repo(work) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-done-'));
  const sh = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString().trim();
  sh('init', '-q'); sh('config', 'user.email', 't@e.com'); sh('config', 'user.name', 't');
  const commit = (msg, file) => { fs.writeFileSync(path.join(dir, file), msg); sh('add', '-A'); sh('commit', '-qm', msg); return sh('rev-parse', 'HEAD'); };
  fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), 'version: "3.0"\nroot:\n  purpose: R.\n  realized_by:\n    - id: login\n      purpose: P.\n      realized_by:\n        - a.js\n');
  if (work !== undefined) fs.writeFileSync(path.join(dir, 'purpose-tree.work.yaml'), work);
  const run = (...args) => { const r = spawnSync('node', [SCRIPT, ...args], { cwd: dir, encoding: 'utf8' }); let json = null; try { json = JSON.parse(r.stdout); } catch {} return { code: r.status, json, stderr: r.stderr }; };
  return { dir, sh, commit, run };
}
const DONE = 'done:\n  - task: T-1\n    node: login\n    on: 2026-12-18\n  - task: T-2\n    node: login\n    on: 2026-12-18\n  - task: T-9\n    node: login\n    on: 2026-12-18\n';

test('a commit with a Purpose-Task trailer is found; a task with no such commit is unmatched', () => {
  const r = repo(DONE);
  const h1 = r.commit('Retry login\n\nPurpose-Task: T-1', 'a.js');
  r.commit('Mentions T-2 in the subject only', 'b.js');
  const { code, json } = r.run();
  assert.strictEqual(code, 0);
  const by = Object.fromEntries(json.done.map((d) => [d.task, d]));
  assert.deepStrictEqual(by['T-1'].commits.map((c) => c.hash), [h1]);
  assert.deepStrictEqual(by['T-2'].commits, []);      // subject text is not a trailer
  assert.deepStrictEqual(by['T-9'].commits, []);
  assert.deepStrictEqual(json.unmatched.sort(), ['T-2', 'T-9']);
});

test('T-1 does not match a trailer of T-12 (exact value, not prefix)', () => {
  const r = repo(DONE);
  r.commit('Other\n\nPurpose-Task: T-12', 'a.js');
  assert.deepStrictEqual(r.run().json.done.find((d) => d.task === 'T-1').commits, []);
});

test('one commit may carry several Purpose-Task trailers', () => {
  const r = repo(DONE);
  const h = r.commit('Both\n\nPurpose-Task: T-1\nPurpose-Task: T-2', 'a.js');
  const by = Object.fromEntries(r.run().json.done.map((d) => [d.task, d.commits.map((c) => c.hash)]));
  assert.deepStrictEqual([by['T-1'], by['T-2']], [[h], [h]]);
});

test('an unmerged branch named <task>-… is listed as a branch, never as a commit', () => {
  const r = repo(DONE);
  r.commit('base', 'a.js');
  r.sh('checkout', '-q', '-b', 'T-1-login-retry');
  r.commit('on branch', 'b.js');
  r.sh('checkout', '-q', '-');
  const d = r.run().json.done.find((x) => x.task === 'T-1');
  assert.deepStrictEqual(d.branches, ['T-1-login-retry']);
  assert.deepStrictEqual(d.commits, []);
  assert.deepStrictEqual(r.run().json.done.find((x) => x.task === 'T-12'), undefined);
});

test('a task that serves no purpose on purpose names no node, and nobody is asked for its commit', () => {
  const r = repo('done:\n  - task: T-1\n    node: none\n    on: 2026-12-18\n  - task: T-2\n    node: login\n    on: 2026-12-18\n');
  r.commit('base', 'a.js');
  const { json } = r.run();
  const t = json.done.find((d) => d.task === 'T-1');
  assert.deepStrictEqual([t.node, t.no_purpose], [null, true]);
  assert.deepStrictEqual(json.unmatched, ['T-2']);
  assert.deepStrictEqual(r.run('--clear', 'T-1').json.cleared, ['T-1']);
});

test('no work file: empty result, exit 0; no tree: exit 2', () => {
  const r = repo();
  r.commit('x', 'a.js');
  assert.deepStrictEqual(r.run().json, { done: [], unmatched: [] });
  fs.rmSync(path.join(r.dir, 'purpose-tree.yaml'));
  assert.strictEqual(r.run().code, 2);
});

test('--clear removes the named done entries and keeps the rest of the file', () => {
  const r = repo(DONE + 'awaiting_check:\n  - node: login\n    since: 2026-12-18\n');
  const { code } = r.run('--clear', 'T-1', 'T-9');
  assert.strictEqual(code, 0);
  const text = fs.readFileSync(path.join(r.dir, 'purpose-tree.work.yaml'), 'utf8');
  assert.ok(!/T-1\b|T-9/.test(text) && /T-2/.test(text) && /awaiting_check/.test(text), text);
});

test('--clear of a task that is not in done changes nothing (exit 0, reports not_found)', () => {
  const r = repo(DONE);
  const before = fs.readFileSync(path.join(r.dir, 'purpose-tree.work.yaml'), 'utf8');
  const { code, json } = r.run('--clear', 'T-404');
  assert.strictEqual(code, 0);
  assert.deepStrictEqual(json.not_found, ['T-404']);
  assert.strictEqual(fs.readFileSync(path.join(r.dir, 'purpose-tree.work.yaml'), 'utf8'), before);
});

test('a trailer commit only on an unmerged branch is not a commit of HEAD; the branch is listed', () => {
  const r = repo(DONE);
  r.commit('base', 'a.js');
  r.sh('checkout', '-q', '-b', 'T-1-x');
  r.commit('Work\n\nPurpose-Task: T-1', 'new.js');
  r.sh('checkout', '-q', '-');
  const d = r.run().json.done.find((x) => x.task === 'T-1');
  assert.deepStrictEqual(d.commits, []);
  assert.deepStrictEqual(d.branches, ['T-1-x']);
});

test('after the branch is merged it is no longer listed and the commit counts', () => {
  const r = repo(DONE);
  r.commit('base', 'a.js');
  r.sh('checkout', '-q', '-b', 'T-1-x');
  r.commit('Work\n\nPurpose-Task: T-1', 'new.js');
  r.sh('checkout', '-q', '-');
  r.sh('merge', '-q', '--ff-only', 'T-1-x');
  const d = r.run().json.done.find((x) => x.task === 'T-1');
  assert.strictEqual(d.commits.length, 1);
  assert.deepStrictEqual(d.branches, []);
});

test('a repo with no commits yet: every task unmatched, exit 0 (not a crash)', () => {
  const r = repo(DONE);
  const { code, json } = r.run();
  assert.strictEqual(code, 0);
  assert.deepStrictEqual(json.unmatched, ['T-1', 'T-2', 'T-9']);
});
