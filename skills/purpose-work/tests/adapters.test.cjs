'use strict';
// Run: node --test skills/purpose-work/tests/adapters.test.cjs
// Trackers (local, linear, asana) write one task snapshot shape (purpose-tree/references/contract.md);
// the cli view reads it; the claude-code gate blocks a new task without a purpose label.
// Linear and Asana are faked at fetch(): no network, no token leaves the test.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const SK = path.join(__dirname, '..', '..');
const TRACKERS = path.join(SK, 'purpose-work', 'adapters', 'trackers');
const GATE = path.join(SK, 'purpose-work', 'adapters', 'gates', 'claude-code', 'gate.cjs');
const SNAPSHOT = path.join(SK, 'purpose-work', 'scripts', 'snapshot.cjs');
const { validateSnapshot } = require(path.join(SK, 'purpose-tree', 'scripts', 'contract.cjs'));
const { buildView } = require(path.join(SK, 'purpose-tree', 'adapters', 'views', 'cli', 'view.cjs'));
const tracker = (kind) => require(path.join(TRACKERS, kind, 'tracker.cjs'));

const NOW = new Date('2026-12-18T12:00:00Z');
const TREE = `version: "3.0"
root:
  id: root
  purpose: Readers find books.
  realized_by:
    - id: search_works
      purpose: Search finds the book.
    - id: reading_list
      purpose: The list is the same everywhere.
`;
function repo({ config, work } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-adapters-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), TREE);
  if (config !== undefined) fs.writeFileSync(path.join(dir, 'purpose-tree.tracker.json'), typeof config === 'string' ? config : JSON.stringify(config));
  if (work !== undefined) fs.writeFileSync(path.join(dir, 'purpose-tree.work.yaml'), work);
  return dir;
}
// fetch fake: answers in order; records each request.
function fakeFetch(answers) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    const a = answers[Math.min(calls.length - 1, answers.length - 1)];
    return { ok: (a.status || 200) < 400, status: a.status || 200, json: async () => a.body, text: async () => JSON.stringify(a.body) };
  };
  fn.calls = calls;
  return fn;
}
const viewWith = (dir, doc) => {
  const f = path.join(dir, 'tasks.json');
  fs.writeFileSync(f, JSON.stringify(doc));
  return buildView({ root: dir, now: NOW, tasksFile: f, all: true });
};
const tasksOf = (v, id) => v.nodes.find((n) => n.id === id).tasks.map((t) => [t.id, t.state]);

// ---- linear ----------------------------------------------------------------------------------
const LINEAR = { tracker: 'linear', linear: { project: 'Bookshelf', label_group: 'Purpose', waiting_label: 'needs-decision' } };
const issue = (id, type, labels = [], extra = {}) => ({ identifier: id, title: `t ${id}`, url: `https://linear.app/x/issue/${id}`, dueDate: null,
  state: { type }, labels: { nodes: labels.map(([name, parent]) => ({ name, parent: parent ? { name: parent } : null })) }, ...extra });
const linearPage = (nodes, next = null) => ({ body: { data: { issues: { nodes, pageInfo: { hasNextPage: !!next, endCursor: next } } } } });

test('linear: purpose label in the group binds the task; started is active, the waiting label is waiting, other groups are ignored', async () => {
  const fetch = fakeFetch([
    linearPage([issue('B-1', 'started', [['search_works', 'Purpose']]), issue('B-2', 'unstarted', [['reading_list·bookshelf', 'Purpose'], ['needs-decision', null]])], 'c1'),
    linearPage([issue('B-3', 'backlog', [['search_works', 'Area']], { dueDate: '2026-12-20' })]),
  ]);
  const doc = await tracker('linear').snapshot({ config: LINEAR, fetch, env: { LINEAR_API_KEY: 'lin_test_token' }, now: NOW });
  assert.deepStrictEqual(validateSnapshot(doc).map((t) => [t.id, t.node, t.state]), [['B-1', 'search_works', 'active'], ['B-2', 'reading_list', 'waiting'], ['B-3', null, 'idle']]);
  assert.strictEqual(fetch.calls.length, 2, 'follows the page cursor');
  assert.match(fetch.calls[0].opts.body, /Bookshelf/);
  assert.strictEqual(fetch.calls[0].opts.headers.Authorization, 'lin_test_token');
  const v = viewWith(repo(), doc);
  assert.deepStrictEqual(tasksOf(v, 'search_works'), [['B-1', 'active']]);
  assert.strictEqual(v.sources.tasks.state, 'ok');
});

test('linear: no token names the env var; an API error never shows the token', async () => {
  await assert.rejects(tracker('linear').snapshot({ config: LINEAR, fetch: fakeFetch([linearPage([])]), env: {}, now: NOW }), /LINEAR_API_KEY/);
  const err = await tracker('linear').snapshot({ config: LINEAR, fetch: fakeFetch([{ status: 401, body: { errors: [{ message: 'bad lin_secret_9' }] } }]), env: { LINEAR_API_KEY: 'lin_secret_9' }, now: NOW }).catch((e) => e);
  assert.ok(err instanceof Error);
  assert.doesNotMatch(err.message, /lin_secret_9/);
});

// ---- asana -----------------------------------------------------------------------------------
const ASANA = { tracker: 'asana', asana: { project: '111', field: 'Purpose', started_sections: ['Doing'], waiting_tag: 'needs-decision' } };
const atask = (gid, { completed = false, section = 'To do', node, tags = [], due } = {}) => ({ gid, name: `a ${gid}`, completed, due_on: due || null, permalink_url: `https://app.asana.com/0/111/${gid}`,
  memberships: [{ project: { gid: '111' }, section: { name: section } }], tags: tags.map((name) => ({ name })),
  custom_fields: node ? [{ name: 'Purpose', enum_value: { name: node } }] : [{ name: 'Other', enum_value: { name: 'search_works' } }] });

test('asana: open tasks only; the purpose field binds the task; started sections are active, the waiting tag is waiting', async () => {
  const fetch = fakeFetch([
    { body: { data: [atask('1', { section: 'Doing', node: 'search_works' }), atask('2', { node: 'reading_list', tags: ['needs-decision'] })], next_page: { offset: 'o1' } } },
    { body: { data: [atask('4', { due: '2026-12-21' })], next_page: null } },
  ]);
  const doc = await tracker('asana').snapshot({ config: ASANA, fetch, env: { ASANA_TOKEN: 'asana_test' }, now: NOW });
  assert.deepStrictEqual(validateSnapshot(doc).map((t) => [t.id, t.node, t.state]), [['1', 'search_works', 'active'], ['2', 'reading_list', 'waiting'], ['4', null, 'idle']]);
  assert.match(fetch.calls[0].url, /completed_since=now/, 'asks for open tasks only, like the Linear filter');
  assert.match(fetch.calls[0].url, /project=111/);
  assert.match(fetch.calls[1].url, /offset=o1/);
  assert.strictEqual(fetch.calls[0].opts.headers.Authorization, 'Bearer asana_test');
  assert.deepStrictEqual(tasksOf(viewWith(repo(), doc), 'reading_list'), [['2', 'waiting']]);
});

test('asana: no token names the env var; an API error never shows the token', async () => {
  await assert.rejects(tracker('asana').snapshot({ config: ASANA, fetch: fakeFetch([{ body: { data: [] } }]), env: {}, now: NOW }), /ASANA_TOKEN/);
  const err = await tracker('asana').snapshot({ config: ASANA, fetch: fakeFetch([{ status: 401, body: { errors: [{ message: 'bad asana_secret_7' }] } }]), env: { ASANA_TOKEN: 'asana_secret_7' }, now: NOW }).catch((e) => e);
  assert.ok(err instanceof Error);
  assert.doesNotMatch(err.message, /asana_secret_7/);
});

// ---- local -----------------------------------------------------------------------------------
test('local: tasks bound in the work file are the snapshot; a draft binding has no node; done is done', async () => {
  const dir = repo({ work: 'intake:\n  - id: "g1"\n    chose: "search_works"\n    tasks:\n      - "T-1"\n      - "T-2"\n  - id: "g2"\n    chose: "draft:offline"\n    tasks:\n      - "T-3"\ndone:\n  - task: "T-2"\n    node: "search_works"\n    on: 2026-12-18\n' });
  const doc = await tracker('local').snapshot({ root: dir, config: { tracker: 'local' }, now: NOW });
  assert.deepStrictEqual(validateSnapshot(doc).map((t) => [t.id, t.node, t.state]), [['T-1', 'search_works', 'idle'], ['T-2', 'search_works', 'done'], ['T-3', null, 'idle']]);
});

// ---- the contract, for every tracker --------------------------------------------------------
test('contract: every tracker folder has a tracker.cjs with snapshot(); the herdr view has a README and its panel', () => {
  const kinds = fs.readdirSync(TRACKERS).filter((d) => fs.statSync(path.join(TRACKERS, d)).isDirectory()).sort();
  assert.deepStrictEqual(kinds, ['asana', 'linear', 'local']);
  for (const k of kinds) assert.strictEqual(typeof tracker(k).snapshot, 'function', k);
  for (const f of ['README.md', 'main.js', 'mod.json']) assert.ok(fs.existsSync(path.join(SK, 'purpose-tree', 'adapters', 'views', 'herdr', f)), f);
  assert.ok(fs.existsSync(path.join(SK, 'purpose-tree', 'references', 'contract.md')));
});

// ---- snapshot.cjs ------------------------------------------------------------------------------
const run = (script, args, opts) => spawnSync('node', [script, ...args], { encoding: 'utf8', ...opts });

test('snapshot.cjs: writes the configured tracker\'s snapshot; no config exits 3; a missing token exits 1 naming the variable', () => {
  const dir = repo({ config: { tracker: 'local' }, work: 'intake:\n  - id: "g1"\n    chose: "search_works"\n    tasks:\n      - "T-1"\n' });
  const r = run(SNAPSHOT, ['--out', 'tasks.json'], { cwd: dir });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(validateSnapshot(JSON.parse(fs.readFileSync(path.join(dir, 'tasks.json'), 'utf8'))).map((t) => t.id), ['T-1']);
  assert.strictEqual(run(SNAPSHOT, [], { cwd: repo() }).status, 3);
  const noTok = run(SNAPSHOT, [], { cwd: repo({ config: LINEAR }), env: { PATH: process.env.PATH } });
  assert.strictEqual(noTok.status, 1);
  assert.match(noTok.stderr, /LINEAR_API_KEY/);
});

// ---- gate ----------------------------------------------------------------------------------------
const gate = (dir, payload) => run(GATE, [], { input: JSON.stringify({ cwd: dir, ...payload }) });
const linCreate = (input) => ({ tool_name: 'mcp__linear__save_issue', tool_input: { title: 'x', project: 'Bookshelf', ...input } });

test('gate (linear): a new issue in the tree\'s project needs a purpose label of a node in the tree; a 目的： line does not count', () => {
  const dir = repo({ config: LINEAR });
  const none = gate(dir, linCreate({ description: '目的：search_works' }));
  assert.strictEqual(none.status, 2);
  assert.match(none.stderr, /search_works/, 'the message lists the labels to choose from');
  assert.strictEqual(gate(dir, linCreate({ labels: ['search_works'] })).status, 0);
  assert.strictEqual(gate(dir, linCreate({ labels: ['reading_list·bookshelf'] })).status, 0);
  assert.strictEqual(gate(dir, linCreate({ labels: ['gone_node'] })).status, 2, 'a label for a node not in the tree');
});

test('gate (linear): updates, other projects, other tools, no tracker config and an unreadable payload pass', () => {
  const dir = repo({ config: LINEAR });
  assert.strictEqual(gate(dir, linCreate({ id: 'B-1' })).status, 0);
  assert.strictEqual(gate(dir, linCreate({ project: 'Elsewhere' })).status, 0);
  assert.strictEqual(gate(dir, { tool_name: 'Bash', tool_input: { command: 'ls' } }).status, 0);
  assert.strictEqual(gate(repo(), linCreate({})).status, 0);
  assert.strictEqual(gate(repo({ config: { tracker: 'local' } }), linCreate({})).status, 0, 'the gate guards only the configured tracker');
  assert.strictEqual(run(GATE, [], { input: 'not json' }).status, 0);
});

test('gate: a create call in a repo whose tracker config is broken or incomplete is blocked with the reason; other tools still pass', () => {
  for (const config of ['{not json', { tracker: 'linear' }, { tracker: 'asana', asana: {} }, { tracker: 'nope' }]) {
    const dir = repo({ config });
    const r = gate(dir, linCreate({ labels: ['search_works'] }));
    assert.strictEqual(r.status, 2, JSON.stringify(config));
    assert.match(r.stderr, /purpose-tree\.tracker\.json/);
    assert.strictEqual(gate(dir, { tool_name: 'Bash', tool_input: { command: 'ls' } }).status, 0);
  }
});

test('gate: root is a purpose too; a tree that does not parse blocks create calls with its name, other tools pass', () => {
  const dir = repo({ config: LINEAR });
  assert.strictEqual(gate(dir, linCreate({ labels: ['root'] })).status, 0);
  fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), 'root: [unclosed\n  : :\n');
  const r = gate(dir, linCreate({ labels: ['search_works'] }));
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /purpose-tree\.yaml/);
  assert.strictEqual(gate(dir, { tool_name: 'Bash', tool_input: { command: 'ls' } }).status, 0);
});

test('gate (asana): with field_gid set, a call that keys the field by its name still counts', () => {
  const dir = repo({ config: { tracker: 'asana', asana: { project: '111', field: 'Purpose', field_gid: 'F1', options: { O1: 'search_works' } } } });
  const call = (custom_fields) => gate(dir, { tool_name: 'mcp__asana__create_tasks', tool_input: { default_project: '111', tasks: [{ name: 'a', custom_fields }] } });
  assert.strictEqual(call({ Purpose: 'O1' }).status, 0);
  assert.strictEqual(call({ Purpose: 'search_works' }).status, 0);
  assert.strictEqual(call({ Other: 'O1' }).status, 2, 'control: another field does not count');
});

test('gate: a create call the gate fails to check is blocked with the reason, not let through', () => {
  const r = gate(repo({ config: LINEAR }), linCreate({ labels: ['search_works'], addLabels: 5 }));
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /could not check/);
});

test('gate (linear): a project URL counts only by its project segment, not by the workspace in it', () => {
  const dir = repo({ config: LINEAR });
  assert.strictEqual(gate(dir, linCreate({ project: 'https://linear.app/bookshelf/project/other-1a2b' })).status, 0, 'workspace slug equals the project name');
  assert.strictEqual(gate(dir, linCreate({ project: 'https://linear.app/acme/project/bookshelf' })).status, 2);
});

test('gate (linear): the project can be named by its id (linear.project_id)', () => {
  const dir = repo({ config: { tracker: 'linear', linear: { ...LINEAR.linear, project_id: 'p-uuid-1' } } });
  assert.strictEqual(gate(dir, linCreate({ project: 'p-uuid-1' })).status, 2);
  assert.strictEqual(gate(dir, linCreate({ project: 'p-uuid-1', labels: ['search_works'] })).status, 0);
});

test('gate (asana): each created task in the project needs the purpose field set to a node; other projects pass', () => {
  const dir = repo({ config: { tracker: 'asana', asana: { project: '111', field: 'Purpose', field_gid: 'F1', options: { O1: 'search_works' } } } });
  const call = (tasks, extra = {}) => gate(dir, { tool_name: 'mcp__asana__create_tasks', tool_input: { default_project: '111', tasks, ...extra } });
  assert.strictEqual(call([{ name: 'a', notes: '目的：search_works' }]).status, 2);
  assert.strictEqual(call([{ name: 'a', custom_fields: { F1: 'O1' } }]).status, 0);
  assert.strictEqual(call([{ name: 'a', custom_fields: { F1: 'reading_list' } }]).status, 0, 'the option name works too');
  assert.strictEqual(call([{ name: 'a', custom_fields: { F1: 'O1' } }, { name: 'b' }]).status, 2, 'every task');
  assert.strictEqual(call([{ name: 'a', project_id: '999' }]).status, 0);
});
