'use strict';
// A churn question answered "keep". Run: node --test skills/purpose-reconcile/tests/kept.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const CHANGES = path.join(__dirname, '..', 'scripts', 'changes.cjs');
const KEPT = path.join(__dirname, '..', 'scripts', 'kept.cjs');

const TREE = `version: "3.0"
root:
  purpose: Root.
  realized_by:
    - id: brief
      purpose: Know what matters each morning.
      realized_by:
        - scripts/brief.js
`;

const day = (daysAgo) => {
  const d = new Date(Date.now() - daysAgo * 86400000);
  const two = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

// A repo where `brief` changed its realized_by `n` times; `change()` does it once more.
function churned(n = 3) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-kept-'));
  const sh = (args, env = {}) => execFileSync('git', args, { cwd: dir, stdio: 'pipe', env: { ...process.env, ...env } });
  const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  const read = () => fs.readFileSync(path.join(dir, 'purpose-tree.yaml'), 'utf8');
  const commit = (msg, daysAgo = 0) => {
    const at = new Date(Date.now() - daysAgo * 86400000).toISOString();
    sh(['add', '.']);
    sh(['commit', '-qm', msg], { GIT_COMMITTER_DATE: at, GIT_AUTHOR_DATE: at });
  };
  let k = 0;
  const addImpl = (name) => write('purpose-tree.yaml', read().replace('- scripts/brief.js', `- scripts/brief.js\n        - ${name}`));
  const change = (daysAgo = 0) => { k += 1; addImpl(`extra-${k}`); commit(`tweak ${k}`, daysAgo); };
  // HOME is a folder of the test's own, so the machine's setting never counts.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-home-'));
  const autoApply = () => {
    fs.mkdirSync(path.join(home, '.config', 'purpose-tree'), { recursive: true });
    fs.writeFileSync(path.join(home, '.config', 'purpose-tree', 'reconcile.json'), '{"auto_apply": true}');
  };
  const keep = (...a) => execFileSync('node', [KEPT, 'brief', ...a], { cwd: dir, stdio: 'pipe', env: { ...process.env, HOME: home } }).toString();
  const churn = () => {
    write('scripts/brief.js', String(Math.random()));
    const out = JSON.parse(execFileSync('node', [CHANGES], { cwd: dir, stdio: 'pipe' }).toString());
    return out.churn.map((c) => [c.id, c.changes_in_window]);
  };
  sh(['init', '-q']); sh(['config', 'user.email', 't@example.com']); sh(['config', 'user.name', 't']);
  write('purpose-tree.yaml', TREE); write('scripts/brief.js', '1');
  commit('init', 20);
  for (let i = 0; i < n; i++) change(10);
  return { dir, read, commit, change, addImpl, keep, churn, autoApply };
}

test('a node just answered "keep" is not in churn, committed or not', () => {
  const r = churned();
  assert.deepStrictEqual(r.churn(), [['brief', 3]]);
  r.keep();
  assert.deepStrictEqual(r.churn(), [], 'uncommitted answer');
  r.commit('answer');
  assert.deepStrictEqual(r.churn(), [], 'committed answer');
});

test('it comes back after realized_by changed 3 more times', () => {
  const r = churned();
  r.keep(); r.commit('answer');
  r.change(); r.change();
  assert.deepStrictEqual(r.churn(), []);
  r.change();
  assert.deepStrictEqual(r.churn(), [['brief', 3]]);
});

test('an edit committed together with the answer is not counted', () => {
  const r = churned();
  r.addImpl('with-answer'); r.keep(); r.commit('answer and edit');
  r.change(); r.change();
  assert.deepStrictEqual(r.churn(), []);
});

test('an answer written down later counts the changes made since its date', () => {
  const r = churned();
  r.change(2); r.change(2); r.change(2);
  r.keep('--on', day(5)); r.commit('backfill');
  assert.deepStrictEqual(r.churn(), [['brief', 3]], 'three changes after the answer date');
  r.keep('--on', day(1)); r.commit('backfill again');
  assert.deepStrictEqual(r.churn(), []);
});

test('a rebase, which rewrites commit dates, does not bring the question back', () => {
  const r = churned();
  r.keep('--on', day(3)); r.commit('answer', 3);
  const now = new Date().toISOString();
  execFileSync('git', ['rebase', '-q', '--root', '--force-rebase'], { cwd: r.dir, stdio: 'pipe', env: { ...process.env, GIT_COMMITTER_DATE: now } });
  assert.deepStrictEqual(r.churn(), []);
});

test('answering again updates the one entry and starts over', () => {
  const r = churned();
  r.keep(); r.commit('answer');
  r.change(); r.change(); r.change();
  assert.throws(() => r.keep('--by', 'agent'), /auto_apply is off/, 'the agent may not answer for itself');
  r.autoApply();
  r.keep('--by', 'agent'); r.commit('answer again');
  assert.deepStrictEqual(r.churn(), []);
  assert.strictEqual(r.read().match(/kind: churn/g).length, 1);
  assert.match(r.read(), /agent recommendation, not asked/);
});

test('an unknown node changes nothing', () => {
  const r = churned();
  const before = r.read();
  assert.throws(() => execFileSync('node', [KEPT, 'brief', 'nope'], { cwd: r.dir, stdio: 'pipe' }));
  assert.strictEqual(r.read(), before);
});
