'use strict';
// Run: node --test skills/purpose-work/tests/no-purpose.test.cjs
// `none`: a task that serves no purpose on purpose. The gate lets it in, and no list asks anybody to sort it out.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const SK = path.join(__dirname, '..', '..');
const T = path.join(SK, 'purpose-work', 'adapters', 'trackers');
const TASKS = path.join(SK, 'purpose-work', 'scripts', 'tasks.cjs');
const WORK = path.join(SK, 'purpose-work', 'scripts', 'work.cjs');
const DECIDE = path.join(SK, 'purpose-decide', 'scripts', 'decide.cjs');
const GATE = path.join(SK, 'purpose-work', 'adapters', 'gates', 'claude-code', 'gate.cjs');
const VALIDATE = path.join(SK, 'purpose-tree', 'scripts', 'validate.cjs');
const { parseYaml } = require(VALIDATE);
const { buildView, render } = require(path.join(SK, 'purpose-tree', 'adapters', 'views', 'cli', 'view.cjs'));
const local = require(path.join(T, 'local', 'tracker.cjs'));
const github = require(path.join(T, 'github', 'tracker.cjs'));

const TREE = `version: "3.0"
root:
  id: root
  purpose: Readers find books.
  realized_by:
    - id: search_works
      purpose: Search finds the book.
`;
function repo({ tree = TREE, config, work } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-none-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
  git('init', '-q');
  fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), tree);
  const file = path.join(dir, 'purpose-tree.work.yaml');
  if (work !== undefined) fs.writeFileSync(file, work);
  if (config) fs.writeFileSync(path.join(dir, 'purpose-tree.tracker.json'), JSON.stringify(config));
  const run = (script, args, input = '') => { const r = spawnSync('node', [script, ...args], { cwd: dir, input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };
  return { dir, run, tasks: (...a) => run(TASKS, a), gate: (call) => run(GATE, [], { cwd: dir, ...call }), read: () => parseYaml(fs.readFileSync(file, 'utf8')) };
}
const INTAKE = 'intake:\n  - id: "grow-1"\n    chose: "search_works"\n    tasks:\n      - "T-1"\n';

// ---- the gate ------------------------------------------------------------------------------------
const CALLS = {
  linear: [{ tracker: 'linear', linear: { project: 'Shelf', labels: { 'id-none': 'none' } } }, (l) => ({ tool_name: 'mcp__linear__save_issue', tool_input: { title: 'x', project: 'Shelf', labels: l ? [l] : [] } }), ['none', 'none·shelf', 'id-none']],
  github: [{ tracker: 'github', github: { project: 'mia/shelf' } }, (l) => ({ tool_name: 'mcp__github__issue_write', tool_input: { method: 'create', owner: 'mia', repo: 'shelf', title: 'x', labels: l ? [l] : [] } }), ['none', 'none·shelf']],
  asana: [{ tracker: 'asana', asana: { project: '123', field_gid: 'f1', options: { o9: 'none' } } }, (l) => ({ tool_name: 'mcp__asana__create_tasks', tool_input: { tasks: [{ name: 'x', project_id: '123', custom_fields: l ? { f1: l } : {} }] } }), ['none', 'o9']],
};
for (const [kind, [config, call, marks]] of Object.entries(CALLS)) {
  test(`gate (${kind}): a task marked none is let in; one with no mark or another word is not`, () => {
    const r = repo({ config });
    for (const m of marks) assert.strictEqual(r.gate(call(m)).code, 0, m);
    for (const m of [null, 'nothing', 'nonesuch']) assert.strictEqual(r.gate(call(m)).code, 2, String(m));
  });
}

test('gate: what it says when it blocks leaves none to the person', () => {
  const { err } = repo({ config: CALLS.linear[0] }).gate(CALLS.linear[1](null));
  assert.match(err, /new purpose first/);
  assert.match(err, /"none"[^.]*only[^.]*person/);
});

// ---- the local work file ---------------------------------------------------------------------------
test('tasks bind --intake none: no intake is needed first, more tasks join it, the rest of the file stays', () => {
  for (const work of [undefined, INTAKE]) {
    const r = repo({ work });
    assert.strictEqual(r.tasks('bind', '--intake', 'none', '--task', 'T-8').code, 0);
    assert.strictEqual(r.tasks('bind', '--intake', 'none', '--task', 'T-9').code, 0);
    const { intake } = r.read();
    assert.deepStrictEqual(intake.find((x) => x.id === 'none'), { id: 'none', chose: 'none', tasks: ['T-8', 'T-9'] });
    assert.strictEqual(intake.length, work ? 2 : 1);
    assert.strictEqual(r.tasks('bind', '--intake', 'none', '--task', 'T-9').code, 1, 'bound once');
  }
  assert.strictEqual(repo({ work: INTAKE }).tasks('bind', '--intake', 'nope', '--task', 'T-8').code, 1, 'control: another id still needs its intake');
});

test('tasks done: a task marked none has no purpose to check afterwards', () => {
  const r = repo({ work: INTAKE });
  r.tasks('bind', '--intake', 'none', '--task', 'T-9');
  const d = r.tasks('done', '--task', 'T-9', '--on', '2026-12-18');
  assert.strictEqual(d.code, 0, d.err);
  assert.deepStrictEqual(r.read().done, [{ task: 'T-9', node: 'none', on: '2026-12-18' }]);
  assert.strictEqual(r.read().awaiting_check, undefined);
  assert.strictEqual(r.tasks('done', '--task', 'T-1', '--on', '2026-12-18').code, 0);
  assert.deepStrictEqual(r.read().awaiting_check, [{ node: 'search_works', since: '2026-12-18' }], 'control');
});

test('an intake cannot take the name, and rebind does not move tasks out of it all at once', () => {
  const r = repo({ work: INTAKE });
  r.tasks('bind', '--intake', 'none', '--task', 'T-9');
  const out = r.tasks('rebind', '--from', 'none', '--to', 'search_works');
  assert.strictEqual(out.code, 1);
  assert.match(out.err, /none/);
  const rec = { id: 'none', idea: 'x', purpose: 'p', candidates: [], chose: 'search_works', realized_by: { who: 'w', when: 'x', trigger: 'script' }, verify: { metric: 'm', healthy: 'h', check: 'c', negative_control: 'n' }, premortem: ['a'] };
  assert.match(r.run(WORK, ['intake'], rec).err, /none/);
  assert.strictEqual(r.run(WORK, ['intake'], { ...rec, id: 'grow-2' }).code, 0, 'control');
});

test('a card for a task marked none says why there is no path to show', () => {
  const r = repo({ work: INTAKE });
  r.tasks('bind', '--intake', 'none', '--task', 'T-9');
  const d = r.run(DECIDE, ['card'], { task: 'T-9', question: 'Which?', options: [{ label: 'A', cost: '1' }, { label: 'B', cost: '2' }] });
  assert.strictEqual(d.code, 1);
  assert.match(d.err, /T-9 serves no purpose, on purpose/);
});

// ---- snapshots and the view --------------------------------------------------------------------------
test('github: the label none counts, unless the issue has a purpose too', async () => {
  const issue = (number, ...labels) => ({ number, title: 'x', state: 'open', html_url: `https://github.com/mia/shelf/issues/${number}`, labels: labels.map((name) => ({ name })) });
  const fetch = async (url) => ({ ok: true, status: 200, json: async () => (Number(new URL(url).searchParams.get('page')) > 1) ? [] : [issue(1, 'none'), issue(2, 'none·shelf', 'search_works'), issue(3, 'bug')] });
  const s = await github.snapshot({ config: CALLS.github[0], nodes: ['root', 'search_works'], fetch, env: { PURPOSE_TREE_GITHUB_TOKEN: 'x' } });
  assert.deepStrictEqual(s.tasks.map((t) => [t.id, t.node]), [['GH-1', 'none'], ['GH-2', 'search_works'], ['GH-3', null]]);
});

test('view: tasks marked none have a line of their own, and are not in the list to sort out', async () => {
  const r = repo({ work: INTAKE });
  r.tasks('bind', '--intake', 'none', '--task', 'T-9');
  const file = path.join(r.dir, 'tasks.json');
  for (const snap of [await local.snapshot({ root: r.dir }), { updated: new Date().toISOString(), tasks: [{ id: 'T-9', node: 'none', state: 'active' }, { id: 'T-5', state: 'active' }] }]) {
    fs.writeFileSync(file, JSON.stringify(snap));
    const v = buildView({ root: r.dir, tasksFile: file, all: true });
    assert.deepStrictEqual(v.no_purpose.map((t) => [t.id, t.node]), [['T-9', 'none']]);
    assert.deepStrictEqual(v.unbound.map((t) => t.id), snap.tasks.some((t) => t.id === 'T-5') ? ['T-5'] : []);
    assert.match(render(v), /^no purpose, on purpose: T-9$/m);
    assert.doesNotMatch(render(v), /not in the tree:.*T-9/);
  }
});

test('a tree with a node called none: the node wins, and validate says that the word is taken', () => {
  const r = repo({ tree: `${TREE}    - id: none\n      purpose: A purpose with that name.\n` });
  const file = path.join(r.dir, 'tasks.json');
  fs.writeFileSync(file, JSON.stringify({ updated: new Date().toISOString(), tasks: [{ id: 'T-9', node: 'none', state: 'active' }] }));
  const v = buildView({ root: r.dir, tasksFile: file });
  assert.deepStrictEqual([v.no_purpose, v.nodes.find((n) => n.id === 'none').total], [[], 1]);
  const said = r.run(VALIDATE, ['purpose-tree.yaml']);
  assert.strictEqual(said.code, 0);
  assert.match(said.out, /warn .*none.*on purpose/);
});
