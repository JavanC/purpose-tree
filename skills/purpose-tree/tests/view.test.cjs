'use strict';
// Run: node --test skills/purpose-tree/tests/view.test.cjs
// view.cjs: the tree and the work under each purpose at a glance. One block per tree_visible child.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const VIEW = path.join(__dirname, '..', 'adapters', 'views', 'cli', 'view.cjs');
const { buildView, render } = require(VIEW);

const NOW = new Date('2026-12-18T12:00:00Z');
const TREE = `version: "3.0"
root:
  id: root
  purpose: Work is done well.
  realized_by:
    - id: login_works
      purpose: Users can log in.
      realized_by:
        - id: retry_ok
          purpose: A failed login is retried safely.
        - id: errors_visible
          purpose: Errors are seen.
    - id: billing
      purpose: Users are billed right.
`;

function repo({ tree = TREE, work, decisions, tasks, checks } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-view-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  if (tree !== null) fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), tree);
  if (work !== undefined) fs.writeFileSync(path.join(dir, 'purpose-tree.work.yaml'), work);
  if (decisions !== undefined) fs.writeFileSync(path.join(dir, 'purpose-tree.work.yaml'), `${work === undefined ? '' : work}${decisions}`);
  const put = (name, v) => { if (v === undefined) return null; const f = path.join(dir, name); fs.writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v)); return f; };
  const tasksFile = put('tasks.json', tasks);
  const checksFile = put('checks.json', checks);
  const view = (opts = {}) => buildView({ root: dir, now: NOW, tasksFile, checksFile, ...opts });
  const cli = (args = []) => {
    try { return { code: 0, out: execFileSync('node', [VIEW, ...args], { cwd: dir, stdio: 'pipe' }).toString() }; }
    catch (e) { return { code: e.status, out: String(e.stdout), err: String(e.stderr) }; }
  };
  return { dir, tasksFile, checksFile, view, cli };
}
const fresh = (tasks) => ({ updated: '2026-12-18T11:50:00Z', tasks });
const node = (v, id) => v.nodes.find((n) => n.id === id);
const lineOf = (text, re) => text.split('\n').find((l) => re.test(l));

// ---- tree lines ----------------------------------------------------------------------------
// Each line up to its node or task id: the branch drawing, without counts, states or ages.
const shape = (text) => text.split('\n').slice(1).filter((l) => l && !/^(not in the tree|\d+ unscheduled)/.test(l))
  .map((l) => l.match(/^[│├└─ ]*(?:- )?\S+/)[0]);

test('render draws the tree with branch lines; tasks hang under their purpose and keep the line to later siblings', () => {
  const r = repo({ tasks: fresh([
    { id: 'T-9', title: 'nine', node: 'login_works', state: 'active' },
    { id: 'T-1', title: 'one', node: 'retry_ok', state: 'active' },
    { id: 'T-2', title: 'two', node: 'billing', state: 'active' },
  ]) });
  assert.deepStrictEqual(shape(render(r.view())), [
    'root',
    '├── login_works',
    '│   │   - T-9',
    '│   ├── retry_ok',
    '│   │       - T-1',
    '│   └── errors_visible',
    '└── billing',
    '        - T-2',
  ]);
});

test('render: --depth collapses a branch to one line (…), its tasks only counted; later siblings keep their branch', () => {
  const r = repo({ tasks: fresh([
    { id: 'T-1', title: 'one', node: 'retry_ok', state: 'active' },
    { id: 'T-2', title: 'two', node: 'billing', state: 'active' },
  ]) });
  const text = render(r.view({ depth: 1 }));
  assert.deepStrictEqual(shape(text), ['root', '├── login_works', '└── billing', '        - T-2']);
  assert.match(lineOf(text, /login_works/), /\[1\].*…$/);
});

test('render: a subtree from --node starts without a branch line', () => {
  const r = repo();
  assert.deepStrictEqual(shape(render(r.view({ node: 'login_works' }))), ['login_works', '├── retry_ok', '└── errors_visible']);
});

// ---- work_state_glance ---------------------------------------------------------------------
test('work_state_glance: active, waiting and idle tasks under one purpose are each distinguishable', () => {
  const r = repo({ tasks: fresh([
    { id: 'T-1', title: 'one', node: 'retry_ok', state: 'active' },
    { id: 'T-2', title: 'two', node: 'retry_ok', state: 'waiting' },
    { id: 'T-3', title: 'three', node: 'retry_ok', state: 'idle', due: '2026-12-20' },
  ]) });
  const v = r.view();
  assert.deepStrictEqual(node(v, 'retry_ok').tasks.map((t) => [t.id, t.state]), [['T-1', 'active'], ['T-2', 'waiting'], ['T-3', 'idle']]);
  const text = render(v);
  const states = ['T-1', 'T-2', 'T-3'].map((id) => lineOf(text, new RegExp(`\\b${id}\\b`)).match(/\b(active|waiting|idle)\b/)[1]);
  assert.deepStrictEqual(states, ['active', 'waiting', 'idle']);
});

test('work_state_glance: an open decision card on a task marks it waiting; an answered one does not', () => {
  const r = repo({
    tasks: fresh([{ id: 'T-1', node: 'retry_ok', state: 'active' }, { id: 'T-2', node: 'retry_ok', state: 'active' }]),
    decisions: 'decisions:\n  - id: "D-1"\n    node: "retry_ok"\n    task: "T-1"\n    asked: "2026-12-18"\n    question: "q"\n    options:\n      - label: "a"\n        cost: "x"\n      - label: "b"\n        cost: "y"\n'
      + '  - id: "D-2"\n    node: "retry_ok"\n    task: "T-2"\n    asked: "2026-12-18"\n    question: "q"\n    options:\n      - label: "a"\n        cost: "x"\n      - label: "b"\n        cost: "y"\n    answer: "a"\n    choice: "A"\n    answered: "2026-12-18"\n',
  });
  assert.deepStrictEqual(node(r.view(), 'retry_ok').tasks.map((t) => [t.id, t.state]), [['T-1', 'waiting'], ['T-2', 'active']]);
  // The open card is in the json for views that draw cards (herdr); the answered one is not.
  const { rev, ...card } = r.view().decisions[0];
  assert.match(rev, /^[0-9a-f]{8}$/);
  assert.deepStrictEqual([card], [{ id: 'D-1', node: 'retry_ok', task: 'T-1', asked: '2026-12-18', question: 'q', options: [{ label: 'a', cost: 'x' }, { label: 'b', cost: 'y' }] }]);
  assert.deepStrictEqual(r.view({ node: 'billing' }).decisions, [], '--node keeps only cards under the shown nodes');
  assert.deepStrictEqual(repo().view().decisions, [], 'no cards: an empty list');
});

test('work_state_glance: an open card with no id still marks its task waiting; it is left out of decisions[] (nothing to answer it by)', () => {
  const r = repo({
    tasks: fresh([{ id: 'T-1', node: 'retry_ok', state: 'active' }, { id: 'T-2', node: 'retry_ok', state: 'active' }]),
    decisions: 'decisions:\n  - node: "retry_ok"\n    task: "T-1"\n    question: "q"\n',
  });
  assert.deepStrictEqual(node(r.view(), 'retry_ok').tasks.map((t) => [t.id, t.state]), [['T-1', 'waiting'], ['T-2', 'active']]);
  assert.deepStrictEqual(r.view().decisions, []);
});

// ---- purpose_workload_glance ---------------------------------------------------------------
const LOAD = fresh([
  { id: 'T-1', node: 'retry_ok', state: 'active' },
  { id: 'T-2', node: 'retry_ok', state: 'waiting' },
  { id: 'T-3', node: 'errors_visible', state: 'active' },
  { id: 'T-4', node: 'login_works', state: 'waiting' },
  { id: 'T-5', node: 'billing', state: 'active' },
]);

test('purpose_workload_glance: a parent counts its whole subtree (non-zero fixture)', () => {
  const v = repo({ tasks: LOAD }).view();
  const counts = Object.fromEntries(v.nodes.map((n) => [n.id, [n.own, n.total]]));
  assert.deepStrictEqual(counts, { root: [0, 5], login_works: [1, 4], retry_ok: [2, 2], errors_visible: [1, 1], billing: [1, 1] });
});

test('purpose_workload_glance: a collapsed parent (--depth) still shows its subtree total', () => {
  const r = repo({ tasks: LOAD });
  const v = r.view({ depth: 1 });
  assert.deepStrictEqual(v.nodes.map((n) => n.id), ['root', 'login_works', 'billing']);
  assert.strictEqual(node(v, 'login_works').total, 4);
  assert.strictEqual(node(v, 'login_works').collapsed, true);
  assert.match(lineOf(render(v), /login_works/), /\b4\b/);
});

// ---- purpose_health_visible ----------------------------------------------------------------
const hc = (fields) => `      health_check:\n${Object.entries(fields).map(([k, v]) => `        ${k}: ${v}`).join('\n')}\n`;
const cmd = (c, fw) => hc(fw ? { command: JSON.stringify(c), fails_when: JSON.stringify(fw) } : { command: JSON.stringify(c) });
const manual = (last) => hc({ kind: 'manual', owner: 'Ann', every_days: 30, last_run: last });
const HEALTH_TREE = `version: "3.0"
root:
  id: root
  purpose: r.
  realized_by:
    - id: n_ok
      purpose: a.
${cmd('true', 'X=1')}    - id: n_failing
      purpose: a.
${cmd('false', 'X=1')}    - id: n_false_green
      purpose: a.
${cmd('true', 'X=1')}    - id: n_no_check
      purpose: a.
${cmd('true')}    - id: n_negative_error
      purpose: a.
${cmd('true', 'touch x')}    - id: n_manual_ok
      purpose: a.
${manual('2026-12-10')}    - id: n_manual_overdue
      purpose: a.
${manual('2026-10-01')}    - id: n_paused
      purpose: a.
      status: paused
      paused_reason: waiting.
    - id: n_planned
      purpose: a.
      status: planned
      paused_reason: later.
    - id: n_awaiting
      purpose: a.
`;
const CHECKS = { generated_at: '2026-12-18T11:00:00Z', health_checks: [
  { id: 'n_ok', kind: 'command', status: 'ok' },
  { id: 'n_failing', kind: 'command', status: 'failing' },
  { id: 'n_false_green', kind: 'command', status: 'false_green' },
  { id: 'n_no_check', kind: 'command', status: 'no_check' },
  { id: 'n_negative_error', kind: 'command', status: 'negative_error' },
] };

test('purpose_health_visible: every check result, status and awaiting_check renders differently', () => {
  const r = repo({ tree: HEALTH_TREE, checks: CHECKS, work: 'awaiting_check:\n  - node: n_awaiting\n    since: 2026-12-17\n' });
  const v = r.view();
  const want = { n_ok: 'ok', n_failing: 'failing', n_false_green: 'false_green', n_no_check: 'no_check', n_negative_error: 'negative_error',
    n_manual_ok: 'manual_ok', n_manual_overdue: 'manual_overdue', n_paused: 'paused', n_planned: 'planned' };
  for (const [id, s] of Object.entries(want)) assert.strictEqual(node(v, id).health, s, id);
  assert.strictEqual(node(v, 'n_awaiting').awaiting_since, '2026-12-17');
  const text = render(v);
  const marks = Object.keys(want).concat('n_awaiting').map((id) => lineOf(text, new RegExp(`\\b${id}\\b`)).replace(new RegExp(`.*\\b${id}\\b`), '').trim());
  assert.strictEqual(new Set(marks).size, marks.length, `each node renders differently: ${JSON.stringify(marks)}`);
  for (const m of marks) assert.ok(m, 'no empty mark');
});

test('purpose_health_visible: a command check missing from the checks file is not_run, never ok', () => {
  const r = repo({ tree: HEALTH_TREE, checks: { generated_at: '2026-12-18T11:00:00Z', health_checks: [] } });
  assert.strictEqual(node(r.view(), 'n_ok').health, 'not_run');
  assert.strictEqual(node(repo({ tree: HEALTH_TREE }).view(), 'n_ok').health, 'not_run');
});

// A CI or a monitor writes this file from the contract alone: its example and its list of words are what the view reads.
test('contract: "The check results" example shows in the view, and its status words are the ones the view knows', () => {
  const md = fs.readFileSync(path.join(__dirname, '..', 'references', 'contract.md'), 'utf8');
  const s = md.split(/^## /m).find((x) => x.startsWith('The check results\n'));
  const doc = JSON.parse(s.match(/```json\n([\s\S]*?)```/)[1]);
  const words = [...s.split('| `status` | Meaning |')[1].matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]);
  const ids = doc.health_checks.map((c) => c.id);
  assert.ok(ids.length >= 2 && words.length === 5, `control: ${ids} ${words}`);
  const tree = (list) => `version: "3.0"\nroot:\n  id: root\n  purpose: r.\n  realized_by:\n${list.map((id) => `    - id: ${id}\n      purpose: p.\n      health_check:\n        command: "true"\n`).join('')}`;
  const v = repo({ tree: tree(ids), checks: doc }).view({ now: new Date(doc.generated_at) });
  assert.strictEqual(v.sources.checks.state, 'ok');
  for (const c of doc.health_checks) assert.strictEqual(node(v, c.id).health, c.status);
  const all = repo({ tree: tree([...words, 'odd']), checks: { ...doc, health_checks: [...words, 'odd'].map((w) => ({ id: w, status: w })) } }).view();
  for (const w of words) assert.strictEqual(node(all, w).health, w);
  assert.strictEqual(node(all, 'odd').health, 'not_run');
});

// ---- stale_data_flagged --------------------------------------------------------------------
test('stale_data_flagged: an old tasks file flags work state and counts; an old checks file flags results', () => {
  const r = repo({ tree: HEALTH_TREE,
    tasks: { updated: '2026-12-18T09:00:00Z', tasks: [{ id: 'T-1', node: 'n_ok', state: 'active' }] },
    checks: { ...CHECKS, generated_at: '2026-12-01T00:00:00Z' } });
  const v = r.view();
  assert.strictEqual(v.sources.tasks.state, 'stale');
  assert.strictEqual(v.sources.checks.state, 'stale');
  const n = node(v, 'n_ok');
  assert.strictEqual(n.stale_work, true);
  assert.strictEqual(n.stale_health, true);
  const text = render(v);
  assert.match(lineOf(text, /\bn_ok\b/), /stale/);
  assert.match(lineOf(text, /\bT-1\b/), /stale/);
  assert.match(text.split('\n')[0], /tasks: stale/);
});

test('stale_data_flagged: a broken tasks file and a broken checks file are flagged, never shown as fresh', () => {
  const r = repo({ tree: HEALTH_TREE, tasks: '{not json', checks: '{"health_checks": 3}' });
  const v = r.view();
  assert.strictEqual(v.sources.tasks.state, 'broken');
  assert.strictEqual(v.sources.checks.state, 'broken');
  assert.strictEqual(node(v, 'n_ok').stale_work, true);
  assert.strictEqual(node(v, 'n_ok').health, 'unknown');
  assert.strictEqual(node(v, 'n_ok').stale_health, true);
  const text = render(v);
  assert.match(text, /tasks: broken/);
  assert.match(text, /checks: broken/);
  assert.match(lineOf(text, /\broot\b/), /stale/);
});

test('stale_data_flagged: a tasks file without an updated time counts as stale; a bad task makes it broken', () => {
  assert.strictEqual(repo({ tasks: { tasks: [] } }).view().sources.tasks.state, 'stale');
  assert.strictEqual(repo({ tasks: fresh([{ id: 'T-1', node: 'retry_ok' }]) }).view().sources.tasks.state, 'broken');
  assert.strictEqual(repo({ tasks: fresh([{ id: 'T-1', node: 'retry_ok', state: 'idle', url: 'file:///etc/passwd' }]) }).view().sources.tasks.state, 'broken');
});

test('a task state this skill does not know is shown as idle with a warning; the other tasks are not lost', () => {
  const r = repo({ tasks: fresh([{ id: 'T-1', node: 'retry_ok', state: 'blocked' }, { id: 'T-2', node: 'retry_ok', state: 'active' }]) });
  const v = r.view({ all: true });
  assert.deepStrictEqual(node(v, 'retry_ok').tasks.map((t) => [t.id, t.state]), [['T-1', 'idle'], ['T-2', 'active']]);
  assert.strictEqual(v.sources.tasks.state, 'ok');
  assert.strictEqual(v.sources.tasks.warnings.length, 1);
  assert.match(render(r.view()), /^warning: task T-1: .*"blocked".*idle/m, 'also when the idle task itself is hidden');
  assert.strictEqual(repo({ tasks: MIXED }).view().sources.tasks.warnings, undefined);
});

test('schema_version: the view writes it; a checks file of a later version is read, with a warning; one that is no version is broken', () => {
  const v = (n) => repo({ tree: HEALTH_TREE, checks: { ...CHECKS, schema_version: n } }).view();
  assert.strictEqual(v(1).schema_version, 1);
  assert.strictEqual(v(1).sources.checks.warnings, undefined);
  const later = v(2);
  assert.strictEqual(node(later, 'n_ok').health, 'ok');
  assert.match(render(later), /^warning: checks: schema_version 2 .*update the skills/m);
  assert.strictEqual(v('x').sources.checks.state, 'broken');
});

test('stale_data_flagged: a file is stale as soon as it is older than the limit, not a whole day or minute later', () => {
  const at = (ms) => new Date(NOW.getTime() - ms).toISOString();
  const DAY = 86400000, MIN = 60000;
  const state = (checksAge, tasksAge) => {
    const { sources } = repo({ tree: HEALTH_TREE, tasks: { updated: at(tasksAge), tasks: [] }, checks: { ...CHECKS, generated_at: at(checksAge) } }).view();
    return [sources.checks.state, sources.tasks.state];
  };
  assert.deepStrictEqual(state(7 * DAY, 60 * MIN), ['ok', 'ok']);
  assert.deepStrictEqual(state(7 * DAY + 1, 60 * MIN + 1), ['stale', 'stale']);
});

test('stale_data_flagged: a checks file without generated_at is stale, even with a fresh mtime (review R1)', () => {
  const r = repo({ tree: HEALTH_TREE, checks: { health_checks: CHECKS.health_checks } });
  const v = r.view();
  assert.strictEqual(v.sources.checks.state, 'stale');
  assert.strictEqual(node(v, 'n_ok').health, 'ok');
  assert.strictEqual(node(v, 'n_ok').stale_health, true);
});

test('stale_data_flagged: a command check missing from a stale checks file is not_run and marked stale (review R3)', () => {
  const v = repo({ tree: HEALTH_TREE, checks: { generated_at: '2026-12-01T00:00:00Z', health_checks: [] } }).view();
  assert.strictEqual(node(v, 'n_ok').health, 'not_run');
  assert.strictEqual(node(v, 'n_ok').stale_health, true);
  assert.match(lineOf(render(v), /\bn_ok\b/), /not_run stale/);
});

test('stale_data_flagged (control): fresh files are not flagged', () => {
  const v = repo({ tree: HEALTH_TREE, tasks: fresh([{ id: 'T-1', node: 'n_ok', state: 'active' }]), checks: CHECKS }).view();
  assert.strictEqual(v.sources.tasks.state, 'ok');
  assert.strictEqual(v.sources.checks.state, 'ok');
  assert.doesNotMatch(render(v), /stale|broken/);
});

// ---- purpose_to_work_link ------------------------------------------------------------------
test('purpose_to_work_link: every node with tasks lists them with their link; --node shows one subtree', () => {
  const r = repo({ tasks: fresh([
    { id: 'T-1', title: 'retry', node: 'retry_ok', state: 'active', url: 'https://example.test/T-1' },
    { id: 'T-5', title: 'bill', node: 'billing', state: 'waiting', url: 'https://example.test/T-5' },
  ]) });
  const v = r.view();
  const withTasks = v.nodes.filter((n) => n.tasks.length);
  assert.deepStrictEqual(withTasks.map((n) => n.id), ['retry_ok', 'billing']);
  const text = render(v);
  for (const id of ['T-1', 'T-5']) assert.match(lineOf(text, new RegExp(`\\b${id}\\b`)), new RegExp(`https://example\\.test/${id}`));
  const one = r.view({ node: 'login_works' });
  assert.deepStrictEqual(one.nodes.map((n) => n.id), ['login_works', 'retry_ok', 'errors_visible']);
  assert.deepStrictEqual(node(one, 'retry_ok').tasks.map((t) => t.id), ['T-1']);
});

test('purpose_to_work_link: tasks bound through purpose-tree.work.yaml show under their node without a task source', () => {
  const r = repo({ work: 'intake:\n  - id: "g1"\n    chose: "retry_ok"\n    tasks:\n      - "T-7"\n      - "T-8"\ndone:\n  - task: "T-8"\n    node: "retry_ok"\n    on: 2026-12-18\n' });
  const v = r.view({ all: true });
  assert.deepStrictEqual(node(v, 'retry_ok').tasks.map((t) => [t.id, t.state]), [['T-7', 'idle']]);
});

test('a task done in purpose-tree.work.yaml is not open work, even while the task source still lists it active (review R2)', () => {
  const r = repo({
    tasks: fresh([{ id: 'T-7', node: 'retry_ok', state: 'active' }, { id: 'T-9', node: 'retry_ok', state: 'active' }]),
    work: 'intake:\n  - id: "g1"\n    chose: "retry_ok"\n    tasks:\n      - "T-7"\ndone:\n  - task: "T-7"\n    node: "retry_ok"\n    on: 2026-12-18\nawaiting_check:\n  - node: retry_ok\n    since: 2026-12-18\n',
  });
  const n = node(r.view({ all: true }), 'retry_ok');
  assert.deepStrictEqual(n.tasks.map((t) => t.id), ['T-9']);
  assert.strictEqual(n.total, 1);
  assert.strictEqual(n.awaiting_since, '2026-12-18');
});

// ---- view_fits_attention -------------------------------------------------------------------
const MIXED = fresh([
  { id: 'T-1', node: 'retry_ok', state: 'active' },
  { id: 'T-2', node: 'retry_ok', state: 'idle' },
  { id: 'T-3', node: 'retry_ok', state: 'idle', due: '2026-12-21' },
  { id: 'T-4', node: 'billing', state: 'idle' },
  { id: 'T-5', node: 'billing', state: 'done' },
]);

test('view_fits_attention: unscheduled idle tasks are not listed or counted by default', () => {
  const v = repo({ tasks: MIXED }).view();
  assert.deepStrictEqual(node(v, 'retry_ok').tasks.map((t) => t.id), ['T-1', 'T-3']);
  assert.strictEqual(node(v, 'root').total, 2);
  assert.strictEqual(v.hidden, 2);
  assert.match(render(v), /2 unscheduled hidden \(--all\)/);
});

test('tasks with no date are seen: the ones bound here always, and all of them when none has a date', () => {
  const work = 'intake:\n  - id: "g1"\n    chose: "billing"\n    tasks:\n      - "T-4"\n      - "T-8"\n';
  const bound = repo({ tasks: MIXED, work }).view();
  assert.deepStrictEqual(node(bound, 'billing').tasks.map((t) => t.id), ['T-4', 'T-8'], 'the work file has no dates: hiding those would hide them for good');
  assert.strictEqual(bound.hidden, 1, 'T-2 is only in the tracker');
  const undated = repo({ tasks: fresh([{ id: 'T-1', node: 'retry_ok', state: 'idle' }, { id: 'T-2', state: 'idle' }]) }).view();
  assert.deepStrictEqual([node(undated, 'retry_ok').tasks.length, undated.unbound.length, undated.hidden], [1, 1, 0]);
  assert.match(render(undated), /- T-1 {2}idle/);
  const alone = repo({ work }).cli();
  assert.match(alone.out, /- T-4 {2}idle\n.*- T-8 {2}idle/, 'without a task file too');
});

test('view_fits_attention: --all lists them, and every count equals the tasks listed', () => {
  const v = repo({ tasks: MIXED }).view({ all: true });
  assert.strictEqual(v.hidden, 0);
  const listed = (id) => { const n = node(v, id); return n.tasks.length + v.nodes.filter((c) => c.parent === id).reduce((s, c) => s + listed(c.id), 0); };
  for (const n of v.nodes) assert.strictEqual(n.total, listed(n.id), n.id);
  assert.strictEqual(node(v, 'root').total, 4, 'done tasks are not work to attend to');
});

// A task bound to a drafted purpose (draft:<slug>, waiting in the pending file for review) is bound:
// it is listed apart from unbound work, never as "not in the tree".
test('draft-bound tasks are listed as bound to a draft, not as not in the tree', () => {
  const v = repo({ tasks: fresh([
    { id: 'T-1', node: 'retry_ok', state: 'active' },
    { id: 'T-4', node: 'draft:retry_safely', state: 'active' },
    { id: 'T-3', state: 'waiting' },
  ]) }).view();
  assert.deepStrictEqual(v.unbound.map((t) => t.id), ['T-3']);
  assert.deepStrictEqual(v.draft_bound.map((t) => [t.id, t.node]), [['T-4', 'draft:retry_safely']]);
  assert.strictEqual(node(v, 'root').total, 1, 'a draft is not a purpose in the tree yet');
  const text = render(v);
  assert.match(text, /bound to a draft purpose: T-4 \(draft:retry_safely\)/);
  assert.match(text, /not in the tree: T-3 \(no purpose\)/);
  assert.doesNotMatch(text, /not in the tree:.*T-4/);
});

// ---- unbound tasks are surfaced, not dropped ----------------------------------------------
test('tasks whose node is missing or not in the tree are listed apart, not counted under any purpose', () => {
  const v = repo({ tasks: fresh([
    { id: 'T-1', node: 'retry_ok', state: 'active' },
    { id: 'T-2', node: 'gone', state: 'active' },
    { id: 'T-3', state: 'waiting' },
  ]) }).view();
  assert.deepStrictEqual(v.unbound.map((t) => [t.id, t.node || null]), [['T-2', 'gone'], ['T-3', null]]);
  assert.strictEqual(node(v, 'root').total, 1);
  assert.match(render(v), /not in the tree: T-2 \(gone\), T-3 \(no purpose\)/);
});

test('a task file in any shape but the snapshot is broken, not empty', () => {
  const v = repo({ tasks: { schema: 1, updated: '2026-12-18T11:55:00Z', nodes: [{ id: 'retry_ok', tickets: [] }] } }).view();
  assert.strictEqual(v.sources.tasks.state, 'broken');
  assert.match(v.sources.tasks.error, /tasks must be a list/);
});

// ---- CLI ------------------------------------------------------------------------------------
test('CLI: no tree → exit 2 and no output; unparseable → exit 4; --json prints the view', () => {
  const none = repo({ tree: null }).cli();
  assert.strictEqual(none.code, 2);
  assert.strictEqual(none.out, '');
  assert.strictEqual(repo({ tree: 'root: [\n' }).cli().code, 4);
  const ok = repo().cli(['--json']);
  assert.strictEqual(ok.code, 0, ok.err);
  assert.deepStrictEqual(JSON.parse(ok.out).nodes.map((n) => n.id), ['root', 'login_works', 'retry_ok', 'errors_visible', 'billing']);
  assert.strictEqual(repo().cli(['--node', 'nope']).code, 1);
  assert.strictEqual(repo().cli(['--bogus']).code, 1);
});

test('CLI: --tasks path is read relative to where the command runs, not the repo root', () => {
  const r = repo();
  const sub = path.join(r.dir, 'sub');
  fs.mkdirSync(sub);
  fs.writeFileSync(path.join(sub, 't.json'), JSON.stringify(fresh([{ id: 'T-1', node: 'billing', state: 'active', due: '2026-12-19' }])));
  const out = execFileSync('node', [VIEW, '--tasks', 't.json', '--json'], { cwd: sub }).toString();
  assert.deepStrictEqual(JSON.parse(out).nodes.find((n) => n.id === 'billing').tasks.map((t) => t.id), ['T-1']);
});
