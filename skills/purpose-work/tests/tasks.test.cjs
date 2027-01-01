'use strict';
// Run: node --test skills/purpose-work/tests/tasks.test.cjs
// tasks.cjs: bind a task to an intake's node, rebind a draft to its new node, mark a task done
// (writes `done` + `awaiting_check`). The end-to-end test feeds the result to review.cjs and done.cjs.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SK = path.join(__dirname, '..', '..');
const TASKS = path.join(SK, 'purpose-work', 'scripts', 'tasks.cjs');
const WORK = path.join(SK, 'purpose-work', 'scripts', 'work.cjs');
const REVIEW = path.join(SK, 'purpose-review', 'scripts', 'review.cjs');
const DONE = path.join(SK, 'purpose-reconcile', 'scripts', 'done.cjs');
const PENDING = path.join(SK, 'purpose-tree', 'scripts', 'pending.cjs');
const { parseYaml } = require(path.join(SK, 'purpose-tree', 'scripts', 'validate.cjs'));

const TREE = `version: "3.0"
root:
  id: root
  purpose: Work is done well.
  realized_by:
    - id: login_works
      purpose: Users can log in.
      realized_by:
        - login.js
      health_check:
        command: "true"
        fails_when: "FAIL=1"
    - id: errors_visible
      purpose: Errors are seen.
`;

function repo(work) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-tasks-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString().trim();
  git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), TREE);
  const file = path.join(dir, 'purpose-tree.work.yaml');
  if (work !== undefined) fs.writeFileSync(file, work);
  const exec = (script, args, input) => {
    try { return { code: 0, out: execFileSync('node', [script, ...args], { cwd: dir, input: input === undefined ? '' : JSON.stringify(input), stdio: 'pipe' }).toString() }; }
    catch (e) { return { code: e.status, out: String(e.stdout), err: String(e.stderr) }; }
  };
  return { dir, file, git, run: (...a) => exec(TASKS, a), exec, read: () => parseYaml(fs.readFileSync(file, 'utf8')) };
}

const INTAKE = `intake:
  - id: grow-1
    idea: "retry"
    chose: "login_works"
    premortem:
      - "x"
  - id: grow-2
    idea: "draftish"
    chose: "draft:retry_safely"
    premortem:
      - "y"
    tasks:
      - "T-9"
`;

test('bind appends the task to the intake and keeps the rest of the file', () => {
  const r = repo(INTAKE);
  r.exec(PENDING, ['--source', 'work'], { items: [{ kind: 'draft', slug: 'retry_safely', parent: 'root', text: 'Retry safely' }] });
  const a = r.run('bind', '--intake', 'grow-1', '--task', 'T-1');
  assert.strictEqual(a.code, 0, a.err);
  const b = r.run('bind', '--intake', 'grow-2', '--task', 'T-2');
  assert.strictEqual(b.code, 0, b.err);
  const doc = r.read();
  assert.deepStrictEqual(doc.intake[0].tasks, ['T-1']);
  assert.deepStrictEqual(doc.intake[1].tasks, ['T-9', 'T-2']);
  assert.strictEqual(doc.intake[1].chose, 'draft:retry_safely');
});

test('bind rejects: unknown intake, task already bound, node gone from tree, no work file', () => {
  const r = repo(INTAKE);
  assert.strictEqual(r.run('bind', '--intake', 'nope', '--task', 'T-1').code, 1);
  assert.strictEqual(r.run('bind', '--intake', 'grow-1', '--task', 'T-9').code, 1);
  fs.writeFileSync(r.file, INTAKE.replace('"login_works"', '"ghost"'));
  const ghost = r.run('bind', '--intake', 'grow-1', '--task', 'T-3');
  assert.strictEqual(ghost.code, 1);
  assert.match(ghost.err, /ghost/);
  const none = repo();
  assert.strictEqual(none.run('bind', '--intake', 'grow-1', '--task', 'T-1').code, 1);
  assert.ok(!fs.existsSync(none.file));
});

test('bind to a draft needs the slug in the pending file', () => {
  const r = repo(INTAKE);
  const miss = r.run('bind', '--intake', 'grow-2', '--task', 'T-5');
  assert.strictEqual(miss.code, 1);
  assert.match(miss.err, /retry_safely/);
  r.exec(PENDING, ['--source', 'work'], { items: [{ kind: 'draft', slug: 'retry_safely', parent: 'root', text: 'Retry safely' }] });
  assert.strictEqual(r.run('bind', '--intake', 'grow-2', '--task', 'T-5').code, 0);
});

test('done writes done + awaiting_check; a second done of the same task is rejected', () => {
  const r = repo(INTAKE.replace('grow-1\n    idea: "retry"', 'grow-1\n    idea: "retry"'));
  r.run('bind', '--intake', 'grow-1', '--task', 'T-1');
  const a = r.run('done', '--task', 'T-1', '--on', '2026-12-18');
  assert.strictEqual(a.code, 0, a.err);
  const doc = r.read();
  assert.deepStrictEqual(doc.done, [{ task: 'T-1', node: 'login_works', on: '2026-12-18' }]);
  assert.deepStrictEqual(doc.awaiting_check, [{ node: 'login_works', since: '2026-12-18' }]);
  assert.strictEqual(doc.intake.length, 2);
  const again = r.run('done', '--task', 'T-1');
  assert.strictEqual(again.code, 1);
  assert.strictEqual(r.read().done.length, 1);
});

test('two tasks on one node leave one awaiting_check entry', () => {
  const r = repo(INTAKE);
  r.run('bind', '--intake', 'grow-1', '--task', 'T-1');
  r.run('bind', '--intake', 'grow-1', '--task', 'T-2');
  r.run('done', '--task', 'T-1', '--on', '2026-12-18');
  r.run('done', '--task', 'T-2', '--on', '2026-12-19');
  const doc = r.read();
  assert.strictEqual(doc.done.length, 2);
  assert.deepStrictEqual(doc.awaiting_check, [{ node: 'login_works', since: '2026-12-19' }]);
});

test('done rejects: unbound task, task on a draft, bad date, no work file', () => {
  const r = repo(INTAKE);
  assert.strictEqual(r.run('done', '--task', 'T-404').code, 1);
  const draft = r.run('done', '--task', 'T-9');
  assert.strictEqual(draft.code, 1);
  assert.match(draft.err, /rebind/);
  r.run('bind', '--intake', 'grow-1', '--task', 'T-1');
  assert.strictEqual(r.run('done', '--task', 'T-1', '--on', 'yesterday').code, 1);
  assert.strictEqual(repo().run('done', '--task', 'T-1').code, 1);
  assert.strictEqual(r.read().done, undefined);
});

test('rebind moves chose from a draft to the new node; other intakes stay', () => {
  const r = repo(INTAKE);
  const a = r.run('rebind', '--from', 'draft:retry_safely', '--to', 'errors_visible');
  assert.strictEqual(a.code, 0, a.err);
  assert.match(a.out, /grow-2/);
  const doc = r.read();
  assert.strictEqual(doc.intake[1].chose, 'errors_visible');
  assert.strictEqual(doc.intake[0].chose, 'login_works');
  assert.deepStrictEqual(doc.intake[1].tasks, ['T-9']);
  // after rebinding, the task can be completed
  assert.strictEqual(r.run('done', '--task', 'T-9', '--on', '2026-12-18').code, 0);
  assert.strictEqual(r.read().done[0].node, 'errors_visible');
});

test('rebind rejects: target not in tree, target a draft, nothing bound to --from', () => {
  const r = repo(INTAKE);
  const before = fs.readFileSync(r.file, 'utf8');
  const gone = r.run('rebind', '--from', 'draft:retry_safely', '--to', 'no_such_node');
  assert.strictEqual(gone.code, 1);
  assert.match(gone.err, /no_such_node/);
  assert.strictEqual(r.run('rebind', '--from', 'draft:retry_safely', '--to', 'draft:other').code, 1);
  assert.strictEqual(r.run('rebind', '--from', 'draft:unknown', '--to', 'errors_visible').code, 1);
  assert.strictEqual(r.run('rebind', '--from', 'errors_visible', '--to', 'login_works').code, 1);
  assert.strictEqual(fs.readFileSync(r.file, 'utf8'), before);
  assert.strictEqual(repo().run('rebind', '--from', 'draft:x', '--to', 'login_works').code, 1);
});

test('no tree → exit 2; unparseable tree → exit 4', () => {
  const r = repo(INTAKE);
  fs.writeFileSync(path.join(r.dir, 'purpose-tree.yaml'), 'root: [');
  assert.strictEqual(r.run('done', '--task', 'T-1').code, 4);
  fs.unlinkSync(path.join(r.dir, 'purpose-tree.yaml'));
  assert.strictEqual(r.run('done', '--task', 'T-1').code, 2);
});

test('end to end: intake → bind → done → review clears awaiting_check → done.cjs finds the trailer commit', () => {
  const r = repo();
  const intake = {
    id: 'grow-1', idea: 'retry', purpose: 'p', candidates: ['root/login_works'], chose: 'login_works',
    realized_by: { who: 'w', when: 'x', trigger: 'script' },
    verify: { metric: 'm', healthy: '>=1', check: 'c', negative_control: 'n' }, premortem: ['a → b'],
  };
  assert.strictEqual(r.exec(WORK, ['intake'], intake).code, 0);
  assert.strictEqual(r.run('bind', '--intake', 'grow-1', '--task', 'T-12').code, 0);
  fs.writeFileSync(path.join(r.dir, 'login.js'), 'x');
  r.git('add', '-A'); r.git('commit', '-qm', 'Retry login\n\nPurpose-Task: T-12');
  assert.strictEqual(r.run('done', '--task', 'T-12', '--on', '2026-12-18').code, 0);

  require('../../purpose-review/tests/agreed.cjs')(r.dir);
  const rev = r.exec(REVIEW, ['--run-checks']);
  assert.strictEqual(rev.code, 0, rev.err);
  const out = JSON.parse(rev.out);
  assert.deepStrictEqual(out.awaiting.cleared, ['login_works']);
  assert.strictEqual(r.read().awaiting_check, undefined);

  const d = JSON.parse(r.exec(DONE, []).out);
  assert.strictEqual(d.done[0].task, 'T-12');
  assert.strictEqual(d.done[0].node, 'login_works');
  assert.strictEqual(d.done[0].commits.length, 1);
  assert.deepStrictEqual(d.unmatched, []);
});

test('end to end negative control: without the trailer, done.cjs reports the task unmatched', () => {
  const r = repo(INTAKE);
  r.run('bind', '--intake', 'grow-1', '--task', 'T-1');
  r.run('done', '--task', 'T-1', '--on', '2026-12-18');
  fs.writeFileSync(path.join(r.dir, 'a.txt'), 'x');
  r.git('add', '-A'); r.git('commit', '-qm', 'no trailer');
  const d = JSON.parse(r.exec(DONE, []).out);
  assert.deepStrictEqual(d.unmatched, ['T-1']);
});

// review round 1
test('CRLF work file: bind with a blank line and rebind with a trailing comment keep working, EOL stays CRLF', () => {
  const crlf = (s) => s.replace(/\n/g, '\r\n');
  const r = repo(crlf(INTAKE.replace('    tasks:\n      - "T-9"\n', '    tasks:\n      - "T-9"\n').replace('  - id: grow-2', '\n  - id: grow-2').replace('chose: "login_works"', 'chose: "login_works"  # picked')));
  const x = r.run('bind', '--intake', 'grow-1', '--task', 'T-1');
  assert.strictEqual(x.code, 0, x.err);
  assert.strictEqual(r.run('done', '--task', 'T-1', '--on', '2026-12-18').code, 0);
  const raw = fs.readFileSync(r.file, 'utf8');
  assert.ok(!/[^\r]\n/.test(raw), 'every newline is CRLF');
  assert.strictEqual(r.read().done[0].task, 'T-1');
  fs.writeFileSync(r.file, crlf(INTAKE.replace('chose: "draft:retry_safely"', 'chose: "draft:retry_safely"  # d')));
  assert.strictEqual(r.run('rebind', '--from', 'draft:retry_safely', '--to', 'errors_visible').code, 0);
});

test('done: older --on never reports a since the file does not hold; an entry without since is replaced', () => {
  const r = repo(INTAKE + 'awaiting_check:\n  - node: login_works\n    since: 2026-12-20\n');
  r.run('bind', '--intake', 'grow-1', '--task', 'T-1');
  const a = r.run('done', '--task', 'T-1', '--on', '2026-12-10');
  assert.match(a.out, /2026-12-20/);
  assert.deepStrictEqual(r.read().awaiting_check, [{ node: 'login_works', since: '2026-12-20' }]);
  const r2 = repo(INTAKE + 'awaiting_check:\n  - node: login_works\n');
  r2.run('bind', '--intake', 'grow-1', '--task', 'T-1');
  assert.strictEqual(r2.run('done', '--task', 'T-1', '--on', '2026-12-18').code, 0);
  assert.deepStrictEqual(r2.read().awaiting_check, [{ node: 'login_works', since: '2026-12-18' }]);
});

test('trailing comments on tasks: and awaiting_check: survive', () => {
  const r = repo(INTAKE.replace('chose: "login_works"', 'chose: "login_works"\n    tasks: []  # ids') + 'awaiting_check: []  # cleared by review\n');
  r.run('bind', '--intake', 'grow-1', '--task', 'T-1');
  r.run('done', '--task', 'T-1', '--on', '2026-12-18');
  const raw = fs.readFileSync(r.file, 'utf8');
  assert.match(raw, /tasks:\s+# ids/);
  assert.match(raw, /awaiting_check:\s+# cleared by review/);
});

test('bad dates, unknown flags, missing flag values and from == to are rejected with a clear message', () => {
  const r = repo(INTAKE);
  r.run('bind', '--intake', 'grow-1', '--task', 'T-1');
  assert.strictEqual(r.run('done', '--task', 'T-1', '--on', '2026-02-30').code, 1);
  const typo = r.run('done', '--task', 'T-1', '--date', '2025-01-01');
  assert.strictEqual(typo.code, 1);
  assert.match(typo.err, /--date/);
  assert.strictEqual(r.run('done', '--task', 'T-1', '--on').code, 1);
  const same = r.run('rebind', '--from', 'login_works', '--to', 'login_works');
  assert.strictEqual(same.code, 1);
  assert.match(same.err, /same/);
  assert.strictEqual(r.read().done, undefined);
});

test('an unsupported layout fails as a layout problem, before anything is written', () => {
  const odd = INTAKE.replace('    tasks:\n      - "T-9"', '    tasks:\n    - "T-9"');
  const r = repo(odd);
  r.exec(PENDING, ['--source', 'work'], { items: [{ kind: 'draft', slug: 'retry_safely', parent: 'root', text: 'Retry safely' }] });
  const a = r.run('bind', '--intake', 'grow-2', '--task', 'T-2');
  assert.strictEqual(a.code, 1);
  assert.match(a.err, /layout|plain block list/);
  assert.strictEqual(fs.readFileSync(r.file, 'utf8'), odd);
});

// review round 2
test('rebind keeps a trailing comment on an unquoted chose line', () => {
  const r = repo(INTAKE.replace('chose: "login_works"', 'chose: login_works  # picked by Ada'));
  assert.strictEqual(r.run('rebind', '--from', 'login_works', '--to', 'errors_visible').code, 0);
  const raw = fs.readFileSync(r.file, 'utf8');
  assert.match(raw, /chose: "errors_visible"\s+# picked by Ada/);
});

test('a repeated flag is rejected instead of silently dropping the first value', () => {
  const r = repo(INTAKE);
  const a = r.run('bind', '--intake', 'grow-1', '--task', 'T1', '--task', 'T2');
  assert.strictEqual(a.code, 1);
  assert.match(a.err, /twice/);
  assert.strictEqual(r.read().intake[0].tasks, undefined);
});

test('an awaiting_check entry whose since is not a date is replaced, not trusted', () => {
  const r = repo(INTAKE + 'awaiting_check:\n  - node: login_works\n    since: soon\n');
  r.run('bind', '--intake', 'grow-1', '--task', 'T-1');
  const a = r.run('done', '--task', 'T-1', '--on', '2026-12-18');
  assert.strictEqual(a.code, 0, a.err);
  assert.deepStrictEqual(r.read().awaiting_check, [{ node: 'login_works', since: '2026-12-18' }]);
});
