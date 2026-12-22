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

test('gate (linear): every name a Linear server gives its create tool is guarded; the update tool passes', () => {
  const dir = repo({ config: LINEAR });
  for (const tool of ['save_issue', 'create_issue', 'CreateIssue']) {
    const call = (input) => gate(dir, { tool_name: `mcp__linear__${tool}`, tool_input: { title: 'x', project: 'Bookshelf', ...input } });
    assert.strictEqual(call({}).status, 2, `${tool} with no purpose`);
    assert.strictEqual(call({ labels: ['search_works'] }).status, 0, `${tool} with a purpose`);
  }
  assert.strictEqual(gate(dir, { tool_name: 'mcp__linear__UpdateIssue', tool_input: { id: 'B-1', project: 'Bookshelf' } }).status, 0);
});

test('gate (linear): project and labels given as objects ({name} or {id}) are read; ids go through aliases and labels in the config', () => {
  const dir = repo({ config: { tracker: 'linear', linear: { ...LINEAR.linear, aliases: ['P-uuid-1', 'Old Shelf'], labels: { 'L-uuid-1': 'search_works', 'L-uuid-2': 'gone_node' } } } });
  const call = (input) => gate(dir, { tool_name: 'mcp__linear__CreateIssue', tool_input: { title: 'x', ...input } });
  for (const project of [{ id: 'P-uuid-1' }, { id: 'p-UUID-1' }, { name: 'bookshelf' }, { name: 'Old Shelf' }, 'old shelf']) {
    const none = call({ project });
    assert.strictEqual(none.status, 2, JSON.stringify(project));
    assert.match(none.stderr, /serves no purpose/);
    for (const label of [{ id: 'L-uuid-1' }, { name: 'search_works' }, { name: 'Purpose › search_works' }, 'L-uuid-1']) {
      assert.strictEqual(call({ project, labels: [{ id: 'other' }, label] }).status, 0, JSON.stringify(label));
    }
  }
  assert.strictEqual(call({ project: { id: 'P-uuid-1' }, labels: [{ id: 'L-uuid-2' }] }).status, 2, 'an id mapped to a node not in the tree');
  const unknown = call({ project: { id: 'P-uuid-1' }, labels: [{ id: 'L-uuid-9' }] });
  assert.strictEqual(unknown.status, 2);
  assert.match(unknown.stderr, /linear\.labels/, 'says where to map a label id');
  assert.strictEqual(call({ project: { id: 'P-uuid-2' } }).status, 0, 'another project');
  assert.strictEqual(call({}).status, 0, 'no project');
});

test('linear.milestones: only issues in those milestones belong to the tree, in the gate and in the snapshot', async () => {
  const config = { tracker: 'linear', linear: { ...LINEAR.linear, milestones: ['Launch', 'M-uuid-1'] } };
  const dir = repo({ config });
  const call = (input) => gate(dir, { tool_name: 'mcp__linear__CreateIssue', tool_input: { title: 'x', project: 'Bookshelf', ...input } });
  for (const milestone of ['launch', { name: 'Launch' }, { id: 'M-uuid-1' }]) {
    assert.strictEqual(call({ milestone }).status, 2, JSON.stringify(milestone));
    assert.strictEqual(call({ milestone, labels: ['search_works'] }).status, 0, JSON.stringify(milestone));
  }
  for (const milestone of [undefined, 'Later', { id: 'M-uuid-9' }, { type: 'next' }]) assert.strictEqual(call({ milestone }).status, 0, JSON.stringify(milestone));

  const at = (id, name, mid) => issue(id, 'backlog', [], { projectMilestone: name && { id: mid, name } });
  const fetch = fakeFetch([linearPage([at('B-1', 'Launch', 'M-uuid-0'), at('B-2', 'Renamed', 'M-uuid-1'), at('B-3', 'Later', 'M-uuid-9'), at('B-4', null)])]);
  const doc = await tracker('linear').snapshot({ config, fetch, env: { LINEAR_API_KEY: 'k' }, now: NOW });
  assert.deepStrictEqual(doc.tasks.map((t) => t.id), ['B-1', 'B-2']);
  assert.match(JSON.parse(fetch.calls[0].opts.body).query, /projectMilestone\s*\{\s*id name\s*\}/);
});

test('gate (linear): a project URL or slug that ends in the project\'s short id is the same project', () => {
  const dir = repo({ config: { tracker: 'linear', linear: { project: 'My Books 2' } } });
  for (const project of ['https://linear.app/acme/project/my-books-2-0a1b2c3d4e5f', 'https://linear.app/acme/project/my-books-2-0a1b2c3d4e5f/overview', 'my-books-2-0a1b2c3d4e5f']) {
    assert.strictEqual(gate(dir, linCreate({ project })).status, 2, project);
    assert.strictEqual(gate(dir, linCreate({ project, labels: ['search_works'] })).status, 0, project);
  }
  assert.strictEqual(gate(dir, linCreate({ project: 'https://linear.app/acme/project/my-books-0a1b2c3d4e5f' })).status, 0, 'another project');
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

// ---- one config file for several projects (--config) --------------------------------------------
const shared = (projects) => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-shared-')), 'trackers.json');
  fs.writeFileSync(f, typeof projects === 'string' ? projects : JSON.stringify({ projects }));
  return f;
};
const gateWith = (file, cwd, payload, opts) => run(GATE, ['--config', file], { input: JSON.stringify({ cwd, ...payload }), ...opts });
const entry = (tree, project) => ({ tree, tracker: 'linear', linear: { project } });

test('gate --config: a call is checked against the tree of the project it creates in, from any folder', () => {
  const shop = repo();
  const blog = repo();
  fs.writeFileSync(path.join(blog, 'purpose-tree.yaml'), TREE.replace(/search_works/g, 'posts_found'));
  const elsewhere = os.tmpdir();
  const file = shared([entry(shop, 'Shop'), entry(path.join(blog, 'purpose-tree.yaml'), 'Blog'),
    { tree: shop, tracker: 'asana', asana: { project: '111', field: 'Purpose' } }]);
  const call = (project, labels) => gateWith(file, elsewhere, linCreate({ project, labels }));
  assert.strictEqual(call('Shop', ['search_works']).status, 0);
  assert.strictEqual(call('Blog', ['posts_found']).status, 0, 'tree may name the file itself');
  const wrong = call('Blog', ['search_works']);
  assert.strictEqual(wrong.status, 2, 'a node of another project\'s tree');
  assert.match(wrong.stderr, /Blog.*posts_found/s);
  assert.strictEqual(call('Shop').status, 2);
  assert.strictEqual(call('Unlisted').status, 0);
  const tasks = (...list) => gateWith(file, elsewhere, { tool_name: 'mcp__asana__create_tasks', tool_input: { tasks: list } }).status;
  assert.strictEqual(tasks({ project_id: '111', name: 'a' }), 2);
  assert.strictEqual(tasks({ project_id: '111', name: 'a', custom_fields: { Purpose: 'search_works' } }, { project_id: '222', name: 'b' }), 0);
  assert.strictEqual(gateWith(file, elsewhere, { tool_name: 'Bash', tool_input: { command: 'ls' } }).status, 0);
});

test('gate --config: ~ in tree is the home folder; a relative tree starts at the config file', () => {
  const shop = repo();
  const home = path.dirname(shop);
  const f = shared([entry(`~/${path.basename(shop)}`, 'Shop'), entry('here', 'Here')]);
  fs.cpSync(shop, path.join(path.dirname(f), 'here'), { recursive: true });
  for (const project of ['Shop', 'Here']) {
    const call = (labels) => gateWith(f, os.tmpdir(), linCreate({ project, labels }), { env: { ...process.env, HOME: home } });
    assert.strictEqual(call(['search_works']).status, 0, project);
    assert.match(call([]).stderr, /serves no purpose/, project);
  }
});

test('gate --config: the shared file decides for the projects it lists; the repo\'s own config still guards the others', () => {
  const shop = repo();
  const own = repo({ config: { tracker: 'linear', linear: { project: 'Shop' } } });
  fs.writeFileSync(path.join(own, 'purpose-tree.yaml'), TREE.replace(/search_works/g, 'old_node'));
  const file = shared([entry(shop, 'Shop')]);
  assert.strictEqual(gateWith(file, own, linCreate({ project: 'Shop', labels: ['search_works'] })).status, 0, 'in both: the shared file\'s tree');
  assert.strictEqual(gateWith(file, own, linCreate({ project: 'Shop', labels: ['old_node'] })).status, 2, 'in both: not the repo\'s tree');
  const notes = repo({ config: LINEAR });
  assert.strictEqual(gateWith(file, notes, linCreate({})).status, 2, 'only in the repo\'s config');
  assert.strictEqual(gateWith(file, notes, linCreate({ labels: ['search_works'] })).status, 0);
  assert.strictEqual(gate(own, linCreate({ project: 'Shop', labels: ['old_node'] })).status, 0, 'without --config the shared file is not read');

  // One Asana call can create in several projects: each task is decided on its own.
  const asana = (project) => ({ tracker: 'asana', asana: { project, field: 'Purpose' } });
  const two = shared([{ tree: shop, ...asana('111') }]);
  const mixed = (b) => gateWith(two, repo({ config: asana('222') }), { tool_name: 'mcp__asana__create_tasks',
    tool_input: { tasks: [{ project_id: '111', name: 'a', custom_fields: { Purpose: 'search_works' } }, { project_id: '222', name: 'b', custom_fields: b }] } });
  assert.strictEqual(mixed({}).status, 2);
  assert.strictEqual(mixed({ Purpose: 'root' }).status, 0);

  // The rest of a mixed call is not let through because the shared file decided a part of it.
  const good = { project_id: '111', name: 'a', custom_fields: { Purpose: 'search_works' } };
  const send = (file, cwd, ...tasks) => gateWith(file, cwd, { tool_name: 'mcp__asana__create_tasks', tool_input: { tasks } });
  for (const config of ['{not json', { tracker: 'asana', asana: {} }]) {
    const cwd = repo({ config });
    const r = send(two, cwd, good, { project_id: '222', name: 'b' });
    assert.strictEqual(r.status, 2, JSON.stringify(config));
    assert.match(r.stderr, /purpose-tree\.tracker\.json/);
    assert.strictEqual(send(two, cwd, good).status, 0, 'a call the shared file decides in full does not need the repo\'s config');
  }
  const withUnreadable = shared([{ tree: shop, ...asana('111') }, { tree: shop, tracker: 'asana', asana: {} }]);
  assert.strictEqual(send(withUnreadable, os.tmpdir(), good, { project_id: '333', name: 'c' }).status, 2);
  assert.strictEqual(send(withUnreadable, os.tmpdir(), good).status, 0);
});

test('gate --config: a listed tree that is missing or does not parse blocks that project with the reason, and only that project', () => {
  const good = repo();
  const bad = repo();
  fs.writeFileSync(path.join(bad, 'purpose-tree.yaml'), 'root: [unclosed\n  : :\n');
  const gone = path.join(os.tmpdir(), 'purpose-no-such-folder');
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-empty-'));
  const file = shared([entry(gone, 'Gone'), entry(empty, 'Empty'), entry(bad, 'Bad'), { tracker: 'linear', linear: { project: 'Unset' } }, entry(good, 'Good')]);
  for (const [project, why] of [['Gone', gone], ['Empty', empty], ['Bad', bad], ['Unset', 'tree']]) {
    const r = gateWith(file, good, linCreate({ project, labels: ['search_works'] }));
    assert.strictEqual(r.status, 2, project);
    assert.ok(r.stderr.includes(project) && r.stderr.includes(why) && r.stderr.includes(file), r.stderr);
  }
  assert.strictEqual(gateWith(file, good, linCreate({ project: 'Good', labels: ['search_works'] })).status, 0);
  assert.strictEqual(gateWith(file, good, linCreate({ project: 'Unlisted' })).status, 0);
});

test('gate --config: a config file or entry that cannot say which project it is for blocks what no other entry decides', () => {
  const good = repo();
  for (const [text, why] of [[null, 'no such file'], ['{not json', 'JSON'], ['{}', 'projects'], ['{"projects":[]}', 'projects']]) {
    const f = text === null ? path.join(os.tmpdir(), 'purpose-no-such.json') : shared(text);
    const r = gateWith(f, good, linCreate({ labels: ['search_works'] }));
    assert.strictEqual(r.status, 2, String(text));
    assert.ok(r.stderr.includes(f) && r.stderr.includes(why), r.stderr);
    assert.strictEqual(gateWith(f, good, { tool_name: 'Bash', tool_input: {} }).status, 0);
  }
  for (const broken of [{ tree: good, tracker: 'nope' }, { tree: good, tracker: 'linear', linear: {} }, 'text']) {
    const f = shared([broken, entry(good, 'Good')]);
    assert.strictEqual(gateWith(f, good, linCreate({ project: 'Good', labels: ['search_works'] })).status, 0, 'a listed project is decided by its own entry');
    const r = gateWith(f, good, linCreate({ project: 'Other', labels: ['search_works'] }));
    assert.strictEqual(r.status, 2, JSON.stringify(broken));
    assert.match(r.stderr, /projects\[0\]/);
  }
  const noPath = run(GATE, ['--config'], { input: JSON.stringify({ cwd: good, ...linCreate({}) }) });
  assert.strictEqual(noPath.status, 2);
  assert.match(noPath.stderr, /--config/);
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
