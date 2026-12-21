'use strict';
// Run: node --test skills/purpose-work/tests/work.test.cjs
// work.cjs intake: validates the three cells and the pre-mortem, then appends one record to
// purpose-tree.work.yaml.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'work.cjs');
const { parseYaml } = require(path.join(__dirname, '..', '..', 'purpose-tree', 'scripts', 'validate.cjs'));

const TREE = `version: "3.0"
root:
  id: root
  purpose: Work is done well.
  realized_by:
    - id: login_works
      purpose: Users can log in.
    - id: errors_visible
      purpose: Errors are seen.
`;

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-work-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), TREE);
  const run = (args, input) => {
    try { return { code: 0, out: execFileSync('node', [SCRIPT, ...args], { cwd: dir, input: JSON.stringify(input || {}), stdio: 'pipe' }).toString() }; }
    catch (e) { return { code: e.status, out: String(e.stdout), err: String(e.stderr) }; }
  };
  return { dir, run, file: path.join(dir, 'purpose-tree.work.yaml') };
}

const good = () => ({
  id: 'grow-2026-12-18-retry',
  idea: '登入失敗自動重試: 只重試網路錯誤',
  purpose: '登入偶發失敗時使用者不必手動重來',
  candidates: ['root/login_works', 'root/errors_visible'],
  chose: 'login_works',
  realized_by: { who: 'login client', when: '每次登入失敗', trigger: 'script' },
  verify: { metric: 'login_success_rate', healthy: '>=0.99', check: 'node check-login.js', negative_control: '關掉重試後 check 要失敗' },
  premortem: ['重試蓋掉真正的錯誤 → 第 2 步只重試網路錯誤'],
});

test('writes one intake record that reads back', () => {
  const r = repo();
  const a = r.run(['intake'], good());
  assert.strictEqual(a.code, 0, a.err);
  const doc = parseYaml(fs.readFileSync(r.file, 'utf8'));
  assert.strictEqual(doc.intake.length, 1);
  const rec = doc.intake[0];
  assert.strictEqual(rec.id, 'grow-2026-12-18-retry');
  assert.strictEqual(rec.idea, '登入失敗自動重試: 只重試網路錯誤');
  assert.deepStrictEqual(rec.candidates, ['root/login_works', 'root/errors_visible']);
  assert.strictEqual(rec.chose, 'login_works');
  assert.deepStrictEqual(rec.premortem, ['重試蓋掉真正的錯誤 → 第 2 步只重試網路錯誤']);
  assert.strictEqual(rec.realized_by.trigger, 'script');
  assert.strictEqual(rec.verify.negative_control, '關掉重試後 check 要失敗');
});

test('a second record is appended; other sections of the file are kept', () => {
  const r = repo();
  fs.writeFileSync(r.file, 'done:\n  - task: T-1\n    node: login_works\n    on: 2026-12-18\n');
  r.run(['intake'], good());
  const second = { ...good(), id: 'grow-2' };
  assert.strictEqual(r.run(['intake'], second).code, 0);
  const doc = parseYaml(fs.readFileSync(r.file, 'utf8'));
  assert.deepStrictEqual(doc.intake.map((i) => i.id), ['grow-2026-12-18-retry', 'grow-2']);
  assert.strictEqual(doc.done[0].task, 'T-1');
});

test('trigger "memory" is a gap: needs a proposed mechanism and the record flags it', () => {
  const r = repo();
  const input = { ...good(), realized_by: { who: '主管', when: '上線後 1h／4h', trigger: 'memory' } };
  const bad = r.run(['intake'], input);
  assert.strictEqual(bad.code, 1);
  assert.match(bad.err, /gap/);
  input.realized_by.gap = '排程在 1h／4h 叫醒主管';
  const ok = r.run(['intake'], input);
  assert.strictEqual(ok.code, 0, ok.err);
  assert.match(ok.out, /GAP/);
  const rec = parseYaml(fs.readFileSync(r.file, 'utf8')).intake[0];
  assert.strictEqual(rec.realized_by.trigger, 'memory');
  assert.strictEqual(rec.realized_by.gap, '排程在 1h／4h 叫醒主管');
});

test('a mechanism-triggered idea reports no gap (negative control)', () => {
  const r = repo();
  const input = { ...good(), realized_by: { who: 'cron', when: '1h／4h 後', trigger: 'schedule' } };
  const a = r.run(['intake'], input);
  assert.strictEqual(a.code, 0, a.err);
  assert.doesNotMatch(a.out, /GAP/);
  assert.strictEqual(parseYaml(fs.readFileSync(r.file, 'utf8')).intake[0].realized_by.gap, undefined);
});

test('rejects: unknown node, >3 candidates, empty pre-mortem, missing negative control; writes nothing', () => {
  const r = repo();
  const cases = [
    [{ chose: 'no_such_node' }, /chose/],
    [{ candidates: ['a/b', 'a/c', 'a/d', 'a/e'] }, /candidates/],
    [{ premortem: [] }, /premortem/],
    [{ verify: { metric: 'm', healthy: '>=1', check: 'x' } }, /negative_control/],
    [{ idea: '  ' }, /idea/],
  ];
  for (const [patch, re] of cases) {
    const a = r.run(['intake'], { ...good(), ...patch });
    assert.strictEqual(a.code, 1, JSON.stringify(patch));
    assert.match(a.err, re);
  }
  assert.strictEqual(fs.existsSync(r.file), false);
});

test('chose draft:<slug> needs that slug in the pending file', () => {
  const r = repo();
  const input = { ...good(), chose: 'draft:retry_safely', candidates: [] };
  assert.strictEqual(r.run(['intake'], input).code, 1);
  fs.writeFileSync(path.join(r.dir, 'purpose-tree.pending.yaml'),
    'version: 1\nitems:\n  - n: 1\n    source: work\n    kind: draft\n    slug: retry_safely\n    parent: root\n    text: "x"\n');
  const ok = r.run(['intake'], input);
  assert.strictEqual(ok.code, 0, ok.err);
  assert.strictEqual(parseYaml(fs.readFileSync(r.file, 'utf8')).intake[0].chose, 'draft:retry_safely');
});

test('no tree: exit 2; unparseable tree: exit 4; nothing written', () => {
  const r = repo();
  fs.unlinkSync(path.join(r.dir, 'purpose-tree.yaml'));
  assert.strictEqual(r.run(['intake'], good()).code, 2);
  fs.writeFileSync(path.join(r.dir, 'purpose-tree.yaml'), 'root:\n\t- x\n');
  assert.strictEqual(r.run(['intake'], good()).code, 4);
  assert.strictEqual(fs.existsSync(r.file), false);
});

test('intake: [] is replaced; tasks, who and when survive a read-back; duplicate id is rejected', () => {
  const r = repo();
  fs.writeFileSync(r.file, 'intake: []\ndone: []\n');
  const input = { ...good(), tasks: ['T-12', 'T-13'] };
  assert.strictEqual(r.run(['intake'], input).code, 0);
  const doc = parseYaml(fs.readFileSync(r.file, 'utf8'));
  assert.deepStrictEqual(doc.done, []);
  assert.deepStrictEqual(doc.intake[0].tasks, ['T-12', 'T-13']);
  assert.deepStrictEqual([doc.intake[0].realized_by.who, doc.intake[0].realized_by.when], ['login client', '每次登入失敗']);
  const dup = r.run(['intake'], input);
  assert.strictEqual(dup.code, 1);
  assert.match(dup.err, /already/);
  assert.strictEqual(parseYaml(fs.readFileSync(r.file, 'utf8')).intake.length, 1);
});

test('gap with a non-memory trigger is rejected; unusual file shapes give a message, not a stack trace', () => {
  const r = repo();
  const g = r.run(['intake'], { ...good(), realized_by: { ...good().realized_by, gap: 'x' } });
  assert.strictEqual(g.code, 1);
  assert.match(g.err, /gap/);
  for (const shape of ['intake:\n- id: x\n', 'intake: [] # c\n', 'intake:\n  a: 1\n', 'intake: [x]\n']) {
    fs.writeFileSync(r.file, shape);
    const a = r.run(['intake'], good());
    assert.strictEqual(a.code, 1, shape);
    assert.doesNotMatch(a.err, /\n\s+at /, shape);
    assert.strictEqual(fs.readFileSync(r.file, 'utf8'), shape);
  }
});

test('a node choice does not need a readable pending file', () => {
  const r = repo();
  fs.writeFileSync(path.join(r.dir, 'purpose-tree.pending.yaml'), 'version: 1\nitems:\n<<<<<<< HEAD\n');
  assert.strictEqual(r.run(['intake'], good()).code, 0);
});

test('chose with surrounding spaces still finds its pending draft', () => {
  const r = repo();
  fs.writeFileSync(path.join(r.dir, 'purpose-tree.pending.yaml'),
    'version: 1\nitems:\n  - n: 1\n    source: work\n    kind: draft\n    slug: retry_safely\n    parent: root\n    text: "x"\n');
  assert.strictEqual(r.run(['intake'], { ...good(), chose: ' draft:retry_safely', candidates: [] }).code, 0);
});
