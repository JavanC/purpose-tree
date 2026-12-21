'use strict';
// Run: node --test skills/purpose-reconcile/tests/sync-alias.test.cjs
// purpose-sync is an alias for one release. Its scripts were public in skills-2026-12-18
// (changes.cjs, pending.cjs), so hooks and SOPs call them by path: those paths must keep working
// and give exactly what the purpose-reconcile scripts give.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const SKILLS = path.join(__dirname, '..', '..');
const OLD = (n) => path.join(SKILLS, 'purpose-sync', 'scripts', n);
const NEW = (n) => path.join(SKILLS, 'purpose-reconcile', 'scripts', n);

const TREE = `version: "3.0"
root:
  purpose: Root.
  realized_by:
    - id: brief
      purpose: Know what matters each morning.
      realized_by:
        - scripts/brief.js
`;

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-sync-alias-'));
  const sh = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
  sh('init', '-q'); sh('config', 'user.email', 't@example.com'); sh('config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), TREE);
  sh('add', '.'); sh('commit', '-qm', 'tree');
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.writeFileSync(path.join(dir, 'scripts', 'brief.js'), 'x\n');
  sh('add', '.'); sh('commit', '-qm', 'brief');
  return dir;
}

const run = (script, cwd, args = [], input) => {
  const r = spawnSync(process.execPath, [script, ...args], { cwd, input, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

test('the old purpose-sync script paths exist', () => {
  for (const n of ['changes.cjs', 'pending.cjs']) assert.ok(fs.existsSync(OLD(n)), OLD(n));
});

test('purpose-sync/scripts/changes.cjs gives what purpose-reconcile gives (tree, no tree, bad flag)', () => {
  const dir = repo();
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-sync-alias-none-'));
  for (const [cwd, args] of [[dir, []], [empty, []], [dir, ['--session-base', 'nope']]]) {
    const a = run(OLD('changes.cjs'), cwd, args);
    const b = run(NEW('changes.cjs'), cwd, args);
    assert.strictEqual(a.code, b.code, `exit ${args.join(' ')}`);
    assert.strictEqual(a.out, b.out, `stdout ${args.join(' ')}`);
  }
  assert.strictEqual(run(OLD('changes.cjs'), dir).code, 0, 'control: the tree case succeeds');
});

test('purpose-sync/scripts/pending.cjs gives what purpose-reconcile gives, stdin included', () => {
  const input = JSON.stringify({ items: [{ kind: 'proposal', text: 'add scripts/brief.js to brief' }] });
  const dir = repo();
  const a = run(OLD('pending.cjs'), dir, [], input);
  fs.rmSync(path.join(dir, 'purpose-tree.pending.yaml')); // the same start for the second run
  const b = run(NEW('pending.cjs'), dir, [], input);
  assert.strictEqual(a.code, 0, a.err);
  assert.strictEqual(a.code, b.code);
  assert.strictEqual(a.out, b.out);
  assert.match(a.out, /purpose-sync: pending proposed=1/);
});

// The shims in a made-up skills folder, with a stand-in purpose-reconcile script.
function layout(reconcile) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-sync-layout-'));
  fs.mkdirSync(path.join(root, 'purpose-sync', 'scripts'), { recursive: true });
  for (const n of ['changes.cjs', 'pending.cjs']) fs.copyFileSync(OLD(n), path.join(root, 'purpose-sync', 'scripts', n));
  if (reconcile !== null) {
    fs.mkdirSync(path.join(root, 'purpose-reconcile', 'scripts'), { recursive: true });
    for (const n of ['changes.cjs', 'pending.cjs']) fs.writeFileSync(path.join(root, 'purpose-reconcile', 'scripts', n), reconcile);
  }
  return (n) => spawnSync(process.execPath, [path.join(root, 'purpose-sync', 'scripts', n)], { encoding: 'utf8' });
}

test('a purpose-reconcile script killed by a signal ends the shim with the same signal, not exit 1', () => {
  const run = layout("process.kill(process.pid, 'SIGTERM');\n");
  for (const n of ['changes.cjs', 'pending.cjs']) {
    const r = run(n);
    assert.strictEqual(r.signal, 'SIGTERM', n);
    assert.strictEqual(r.status, null, n);
  }
  const ok = layout('process.exit(4);\n');
  assert.strictEqual(ok('changes.cjs').status, 4, 'control: a plain exit code passes through');
});

test('without purpose-reconcile next to it the shim says so and exits 3', () => {
  const run = layout(null);
  for (const n of ['changes.cjs', 'pending.cjs']) {
    const r = run(n);
    assert.strictEqual(r.status, 3, n);
    assert.match(r.stderr, /purpose-reconcile skill not found next to purpose-sync/);
  }
});
