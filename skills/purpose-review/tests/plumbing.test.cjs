'use strict';
// Run: node --test skills/purpose-review/tests/plumbing.test.cjs
// awaiting_check from purpose-tree.work.yaml, `--node <id>`, and the `delete` reviewed kind.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const agreed = require('./agreed.cjs');
const SCRIPT= path.join(__dirname, '..', 'scripts', 'review.cjs');

const TREE = `version: "3.0"
root:
  purpose: Root.
  realized_by:
    - id: checked
      purpose: Has a health check.
      realized_by:
        - scripts/a.js
      health_check:
        command: "test -z \\"$HEALTH_EMPTY\\""
        fails_when: HEALTH_EMPTY=1
    - id: unchecked
      purpose: Has none.
      realized_by:
        - scripts/b.js
`;

const WORK = `intake:
  - id: "i1"
    idea: "x"
done:
  - task: T-1
    node: checked
    on: 2026-12-18
awaiting_check:
  - node: checked
    since: 2026-12-18
  - node: unchecked
    since: 2026-12-18
  - node: ghost
    since: 2026-12-18
`;

function repo({ work } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-plumb-'));
  const sh = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString().trim();
  sh('init', '-q'); sh('config', 'user.email', 't@e.com'); sh('config', 'user.name', 't');
  const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  write('purpose-tree.yaml', TREE); write('scripts/a.js', 'a'); write('scripts/b.js', 'b');
  if (work !== undefined) write('purpose-tree.work.yaml', work);
  sh('add', '-A'); sh('commit', '-qm', 'init');
  const run = (...args) => {
    agreed(dir);
    const r = spawnSync('node', [SCRIPT, ...args], { cwd: dir, encoding: 'utf8' });
    let json = null; try { json = JSON.parse(r.stdout); } catch {}
    return { code: r.status, json, stderr: r.stderr };
  };
  const workText = () => fs.readFileSync(path.join(dir, 'purpose-tree.work.yaml'), 'utf8');
  return { dir, write, run, workText };
}

test('--run-checks: an awaiting node with a check is run and cleared; one without is a no_check gap and stays until the human answered', () => {
  const r = repo({ work: WORK });
  const { code, json } = r.run('--run-checks');
  assert.strictEqual(code, 0);
  assert.deepStrictEqual(json.awaiting.checked.map((x) => [x.node, x.status]), [['checked', 'ok']]);
  assert.deepStrictEqual(json.awaiting.no_check.map((x) => x.node), ['unchecked']);
  assert.deepStrictEqual(json.awaiting.cleared, ['checked']);
  const after = r.workText();
  assert.ok(!/node: checked\n\s+since/.test(after) && /node: unchecked/.test(after), after);
  assert.match(after, /node: ghost/);          // not clearable: nothing to verify against
  assert.match(after, /task: T-1/);            // done is reconcile's, left alone
  assert.match(after, /idea: "x"/);            // intake is left alone
});

test('negative control: an awaiting_check on a node that is not in the tree is reported, kept, and does not crash', () => {
  const r = repo({ work: WORK });
  const { json } = r.run('--run-checks');
  assert.deepStrictEqual(json.awaiting.unknown_node.map((x) => x.node), ['ghost']);
  assert.ok(!json.awaiting.cleared.includes('ghost'));
});

test('without --run-checks nothing is cleared: the check never ran', () => {
  const r = repo({ work: WORK });
  const before = r.workText();
  const { json } = r.run();
  assert.deepStrictEqual(json.awaiting.cleared, []);
  assert.strictEqual(r.workText(), before);
  assert.deepStrictEqual(json.awaiting.no_check.map((x) => x.node), ['unchecked']);
});

test('a failing check on an awaiting node is still reported and the entry is cleared (it was run once)', () => {
  const r = repo({ work: 'awaiting_check:\n  - node: checked\n    since: 2026-12-18\n' });
  r.write('purpose-tree.yaml', TREE.replace('test -z', 'test -n'));
  const { json } = r.run('--run-checks');
  assert.strictEqual(json.awaiting.checked[0].status, 'failing');
  assert.deepStrictEqual(json.awaiting.cleared, ['checked']);
  assert.ok(!fs.existsSync(path.join(r.dir, 'purpose-tree.work.yaml')));   // nothing left → file removed
});

test('no work file: awaiting is null and no file is created', () => {
  const r = repo();
  const { code, json } = r.run('--run-checks');
  assert.strictEqual(code, 0);
  assert.strictEqual(json.awaiting, null);
  assert.ok(!fs.existsSync(path.join(r.dir, 'purpose-tree.work.yaml')));
});

test('a work file that does not parse is reported and left untouched', () => {
  const r = repo({ work: 'awaiting_check: [unclosed\n  - : :\n' });
  const before = r.workText();
  const { code, json } = r.run('--run-checks');
  assert.strictEqual(code, 0);
  assert.ok(json.awaiting.error);
  assert.strictEqual(r.workText(), before);
});

test('--node <id>: only that node, checks not run, awaiting not cleared', () => {
  const r = repo({ work: WORK });
  r.write('purpose-tree.yaml', TREE.replace('test -z \\"$HEALTH_EMPTY\\"', 'touch ran.marker'));
  const before = r.workText();
  const { code, json } = r.run('--node', 'checked', '--run-checks');
  assert.strictEqual(code, 0);
  assert.strictEqual(json.mode, 'node');
  assert.strictEqual(json.node, 'checked');
  assert.match(json.purpose, /health check/);
  assert.deepStrictEqual(json.awaiting.map((x) => x.node), ['checked']);
  assert.ok(!fs.existsSync(path.join(r.dir, 'ran.marker')), 'run-checks must be skipped');
  assert.strictEqual(r.workText(), before);
  assert.strictEqual(json.unchecked, undefined);
});

test('--node with an id that is not in the tree: exit 1, nothing printed to stdout', () => {
  const r = repo({ work: WORK });
  const { code, json, stderr } = r.run('--node', 'nope');
  assert.strictEqual(code, 1);
  assert.strictEqual(json, null);
  assert.match(stderr, /nope/);
});

test('--node without a value: exit 1', () => {
  const r = repo();
  assert.strictEqual(r.run('--node').code, 1);
});

test('--record accepts kind delete, recorded on the parent node', () => {
  const r = repo();
  const ans = { answers: [{ node: 'checked', kind: 'delete', said: 'Delete old_node (no implementation left)', answer: 'accepted' }] };
  r.write('ans.json', JSON.stringify(ans));
  const { code } = r.run('--record', 'ans.json');
  assert.strictEqual(code, 0);
  assert.match(fs.readFileSync(path.join(r.dir, 'purpose-tree.yaml'), 'utf8'), /kind: delete/);
  assert.strictEqual(r.run().json.problems.length, 0);
});

const MANUAL = TREE.replace(/      health_check:\n        command[^\n]*\n        fails_when[^\n]*\n/, '      health_check:\n        kind: manual\n        owner: j\n        last_run: 2026-12-10\n');

test('manual check last run before the work (since) is not cleared', () => {
  const r = repo({ work: 'awaiting_check:\n  - node: checked\n    since: 2026-12-18\n' });
  r.write('purpose-tree.yaml', MANUAL);
  const { json } = r.run('--run-checks');
  assert.strictEqual(json.awaiting.checked[0].status, 'manual_before_work');
  assert.deepStrictEqual(json.awaiting.cleared, []);
  assert.match(r.workText(), /node: checked/);
});

test('manual check never run, or with a last_run that is no date: the work is not cleared, whatever since says', () => {
  for (const [last, since, status] of [['never', '2026-12-18', 'manual_never_run'], ['never', null, 'manual_never_run'], ['soon', '2026-12-18', 'manual_before_work'], ['soon', null, 'manual_before_work']]) {
    const r = repo({ work: `awaiting_check:\n  - node: checked\n${since ? `    since: ${since}\n` : ''}` });
    r.write('purpose-tree.yaml', MANUAL.replace('last_run: 2026-12-10', `last_run: ${last}`));
    const { json } = r.run('--run-checks');
    assert.strictEqual(json.awaiting.checked[0].status, status, `${last}, since ${since}`);
    assert.deepStrictEqual(json.awaiting.cleared, [], `${last}, since ${since}`);
    assert.match(r.workText(), /node: checked/);
  }
});

test('CRLF work file with a commented header is still cleared', () => {
  const r = repo({ work: 'awaiting_check:  # verify\r\n  - node: checked\r\n    since: 2026-12-18\r\n' });
  const { json } = r.run('--run-checks');
  assert.deepStrictEqual(json.awaiting.cleared, ['checked']);
});

test('a health_check without fails_when is no check: --run-checks keeps the entry', () => {
  const r = repo({ work: WORK });
  r.write('purpose-tree.yaml', TREE.replace(/        fails_when[^\n]*\n/, ''));
  const { json } = r.run('--run-checks');
  assert.deepStrictEqual(json.awaiting.cleared, []);
  assert.match(r.workText(), /node: checked\n\s+since/);
});

test('--record settled: the human answered for a node with no check, so its entry goes; the others stay', () => {
  const r = repo({ work: WORK });
  r.write('a.json', JSON.stringify({ settled: ['unchecked'] }));
  const { code, json, stderr } = r.run('--record', 'a.json');
  assert.strictEqual(code, 0, stderr);
  assert.strictEqual(json.settled, 1);
  assert.doesNotMatch(r.workText(), /node: unchecked/);
  assert.match(r.workText(), /node: checked\n\s+since/);
  assert.match(r.workText(), /node: ghost/);
});

test('--record settled: a node that waits for nothing, or a bad list, exits 1 and writes nothing, the other answers included', () => {
  for (const settled of [['checked', 'root'], 'unchecked', [null]]) {
    const r = repo({ work: WORK });
    const tree = fs.readFileSync(path.join(r.dir, 'purpose-tree.yaml'), 'utf8');
    r.write('a.json', JSON.stringify({ settled, confirm: [{ node: 'checked', by: 'Ann' }] }));
    const { code, stderr } = r.run('--record', 'a.json');
    assert.strictEqual(code, 1, JSON.stringify(settled));
    assert.match(stderr, /settled/);
    assert.strictEqual(r.workText(), WORK);
    assert.strictEqual(fs.readFileSync(path.join(r.dir, 'purpose-tree.yaml'), 'utf8'), tree);
  }
});

test('--record settled: the tree cannot be written → the work file is as it was, so the same answers can be recorded again', () => {
  const r = repo({ work: WORK });
  const tree = path.join(r.dir, 'purpose-tree.yaml');
  r.write('a.json', JSON.stringify({ settled: ['unchecked'], confirm: [{ node: 'checked', by: 'Ann' }] }));
  fs.chmodSync(tree, 0o444);
  assert.strictEqual(r.run('--record', 'a.json').code, 1);
  assert.strictEqual(r.workText(), WORK);
  fs.chmodSync(tree, 0o644);
  assert.strictEqual(r.run('--record', 'a.json').code, 0);
  assert.doesNotMatch(r.workText(), /node: unchecked/);
});

test('an awaiting entry without a node key is unknown_node, not "undefined"', () => {
  const r = repo({ work: 'awaiting_check:\n  - since: 2026-12-18\n' });
  assert.deepStrictEqual(r.run('--run-checks').json.awaiting.unknown_node, [{ node: null, since: '2026-12-18' }]);
});

test('--node with a work file that does not parse reports awaiting_error', () => {
  const r = repo({ work: 'awaiting_check: nope\n' });
  const { code, json } = r.run('--node', 'checked');
  assert.strictEqual(code, 0);
  assert.ok(json.awaiting_error);
});
