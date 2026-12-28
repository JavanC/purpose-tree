'use strict';
// Run: node --test skills/purpose-work/tests/adapters.test.cjs
// Trackers (each folder under adapters/trackers) write one task snapshot shape (purpose-tree/references/contract.md);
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

// ---- github ----------------------------------------------------------------------------------
const GITHUB = { tracker: 'github', github: { project: 'acme/bookshelf', waiting_label: 'needs-decision', started_labels: ['in progress'] } };
const GH_ENV = { PURPOSE_TREE_GITHUB_TOKEN: 'gh_test' };
const ghIssue = (number, { labels = [], status, due, ...extra } = {}) => ({ number, title: `g ${number}`, state: 'open', html_url: `https://github.com/acme/bookshelf/issues/${number}`,
  labels: labels.map((name) => ({ name })), status: status ? { id: 1, name: status[0], category: status[1] } : null, milestone: due ? { number: 1, due_on: due } : null, ...extra });
const ghSnapshot = (answers, { config = GITHUB, env = GH_ENV } = {}) => {
  const fetch = fakeFetch(answers);
  return tracker('github').snapshot({ config, nodes: ['root', 'search_works', 'reading_list'], fetch, env, now: NOW }).then((doc) => ({ doc, fetch }));
};

test('github: open issues of every page, until a page is empty; a pull request is not a task; an issue seen twice is one task', async () => {
  const { doc, fetch } = await ghSnapshot([
    { body: [ghIssue(1), ghIssue(2, { pull_request: { url: 'https://api.github.com/repos/acme/bookshelf/pulls/2' } })] },
    { body: [ghIssue(1), ghIssue(3, { due: '2026-12-31T08:00:00Z' })] },
    { body: [] },
  ]);
  const warnings = [];
  assert.deepStrictEqual(validateSnapshot(doc, warnings).map((t) => [t.id, t.due]), [['GH-1', null], ['GH-3', '2026-12-31']], 'the name of the repository is not in the id: it can change, and cards and bindings keep the id');
  assert.deepStrictEqual(warnings, []);
  assert.strictEqual(doc.source, 'github');
  assert.strictEqual(fetch.calls.length, 3, 'a short page is not the last one: only an empty page is');
  assert.deepStrictEqual(fetch.calls.map((c) => new URL(c.url).searchParams.get('page')), ['1', '2', '3']);
  const first = new URL(fetch.calls[0].url);
  assert.strictEqual(first.origin + first.pathname, 'https://api.github.com/repos/acme/bookshelf/issues');
  assert.strictEqual(first.searchParams.get('state'), 'open');
  assert.strictEqual(fetch.calls[0].opts.headers.Authorization, 'Bearer gh_test');
});

test('github: the waiting label wins; then the status, or a started label where the repo has no statuses', async () => {
  const { doc } = await ghSnapshot([{ body: [
    ghIssue(1, { status: ['In progress', 'started'] }), ghIssue(2, { status: ['Todo', 'planned'] }), ghIssue(3, { status: ['Backlog', 'backlog'] }),
    ghIssue(4, { status: ['In review', 'started'], labels: ['needs-decision'] }), ghIssue(5, { labels: ['In Progress'] }), ghIssue(6),
  ] }, { body: [] }]);
  assert.deepStrictEqual(doc.tasks.map((t) => t.state), ['active', 'idle', 'idle', 'waiting', 'active', 'idle']);
});

test('github: a label named after a node of the tree binds the issue, with a suffix too; other labels, and nodes that are gone, do not', async () => {
  const { doc } = await ghSnapshot([{ body: [ghIssue(1, { labels: ['bug', 'search_works'] }), ghIssue(2, { labels: ['reading_list·bookshelf'] }), ghIssue(3, { labels: ['bug', 'gone_node'] })] }, { body: [] }]);
  assert.deepStrictEqual(doc.tasks.map((t) => t.node), ['search_works', 'reading_list', null]);
  const v = viewWith(repo(), doc);
  assert.deepStrictEqual(tasksOf(v, 'search_works'), [['GH-1', 'idle']]);
  assert.deepStrictEqual(v.unbound.map((t) => t.id), ['GH-3']);
});

test('github: part of the issues is never returned: a page that fails, one that is not a list, or too many pages throw', async () => {
  await assert.rejects(ghSnapshot([{ body: [ghIssue(1)] }, { status: 502, body: {} }]), /GitHub: HTTP 502/);
  await assert.rejects(ghSnapshot([{ body: { message: 'hello' } }]), /GitHub: the answer is not a list of issues/);
  await assert.rejects(ghSnapshot([{ body: [ghIssue(1)] }]), /GitHub: more than 50 pages/);
});

test('github: an error says what to do and never shows the token or the answer', async () => {
  await assert.rejects(ghSnapshot([{ body: [] }], { env: {} }), /PURPOSE_TREE_GITHUB_TOKEN/);
  for (const [status, says] of [[401, /not accepted/], [403, /rate limit/], [404, /acme\/bookshelf.*cannot see/], [410, /issues are turned off/], [429, /rate limit/], [500, /GitHub: HTTP 500$/]]) {
    const err = await ghSnapshot([{ status, body: { message: 'bad gh_secret_5' } }], { env: { PURPOSE_TREE_GITHUB_TOKEN: 'gh_secret_5' } }).catch((e) => e);
    assert.ok(err instanceof Error, `${status}`);
    assert.match(err.message, says, `${status}`);
    assert.doesNotMatch(err.message, /gh_secret_5|bad/, `${status}`);
  }
});

test('github: the project is owner/repo; anything else is an error in the config, before a request is made', async () => {
  const { ConfigError } = require(path.join(TRACKERS, 'common.cjs'));
  for (const project of [undefined, 'bookshelf', 'acme/book/shelf', 'acme/..', 'acme/book?x=1', 7]) {
    const fetch = fakeFetch([{ body: [] }]);
    await assert.rejects(tracker('github').snapshot({ config: { tracker: 'github', github: { project } }, nodes: [], fetch, env: GH_ENV, now: NOW }), (e) => e instanceof ConfigError && /github\.project/.test(e.message), String(project));
    assert.strictEqual(fetch.calls.length, 0);
  }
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
  assert.ok(kinds.length > 1, 'control: the folders are found');
  for (const k of kinds) assert.strictEqual(typeof tracker(k).snapshot, 'function', k);
  for (const f of ['README.md', 'mods/purpose-tree/main.js', 'mods/purpose-tree/mod.json']) assert.ok(fs.existsSync(path.join(SK, 'purpose-tree', 'adapters', 'views', 'herdr', f)), f);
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
const gate = (dir, payload, opts) => run(GATE, [], { input: JSON.stringify({ cwd: dir, ...payload }), ...opts });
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

const ID = (c) => `${String(c).repeat(8)}-1111-4111-8111-111111111111`;
test('gate (linear): a project given by an id, with no id of ours in the config, cannot be told apart: blocked, naming the setting; with our id listed, other ids pass', () => {
  const unlisted = repo({ config: LINEAR });
  for (const project of [{ id: ID(1) }, { id: 'any-form' }, ID(1), `https://linear.app/acme/project/${ID(1)}`]) {
    const r = gate(unlisted, linCreate({ project }));
    assert.strictEqual(r.status, 2, JSON.stringify(project));
    assert.match(r.stderr, /linear\.project_id/);
  }
  assert.strictEqual(gate(unlisted, linCreate({ project: 'Other' })).status, 0, 'a name is enough to tell');
  assert.strictEqual(gate(unlisted, linCreate({ id: 'B-1', project: ID(1) })).status, 0, 'an update');
  for (const ids of [{ project_id: ID(2) }, { aliases: [ID(2)] }]) {
    const listed = repo({ config: { tracker: 'linear', linear: { ...LINEAR.linear, ...ids } } });
    assert.strictEqual(gate(listed, linCreate({ project: { id: ID(1) } })).status, 0, 'another project');
    assert.strictEqual(gate(listed, linCreate({ project: { id: ID(2) } })).status, 2, 'ours');
  }
});

test('gate (linear): servers that call the fields projectId and labelIds are read too', () => {
  const dir = repo({ config: { tracker: 'linear', linear: { ...LINEAR.linear, project_id: ID(1), labels: { [ID(3)]: 'search_works' } } } });
  const call = (input) => gate(dir, { tool_name: 'mcp__linear__create_issue', tool_input: { title: 'x', ...input } });
  assert.strictEqual(call({ projectId: ID(1) }).status, 2);
  assert.strictEqual(call({ projectId: ID(1), labelIds: [ID(3)] }).status, 0);
  assert.strictEqual(call({ projectId: ID(2) }).status, 0);
});

test('gate (linear): project and labels given as objects ({name} or {id}) are read; ids go through aliases and labels in the config', () => {
  const dir = repo({ config: { tracker: 'linear', linear: { ...LINEAR.linear, aliases: [ID('a'), 'Old Shelf'], labels: { 'L-uuid-1': 'search_works', 'L-uuid-2': 'gone_node' } } } });
  const call = (input) => gate(dir, { tool_name: 'mcp__linear__CreateIssue', tool_input: { title: 'x', ...input } });
  for (const project of [{ id: ID('a') }, { id: ID('a').toUpperCase() }, { name: 'bookshelf' }, { name: 'Old Shelf' }, 'old shelf']) {
    const none = call({ project });
    assert.strictEqual(none.status, 2, JSON.stringify(project));
    assert.match(none.stderr, /serves no purpose/);
    for (const label of [{ id: 'L-uuid-1' }, { name: 'search_works' }, { name: 'Purpose › search_works' }, 'L-uuid-1']) {
      assert.strictEqual(call({ project, labels: [{ id: 'other' }, label] }).status, 0, JSON.stringify(label));
    }
  }
  assert.strictEqual(call({ project: { id: ID('a') }, labels: [{ id: 'L-uuid-2' }] }).status, 2, 'an id mapped to a node not in the tree');
  const unknown = call({ project: { id: ID('a') }, labels: [{ id: 'L-uuid-9' }] });
  assert.strictEqual(unknown.status, 2);
  assert.match(unknown.stderr, /linear\.labels/, 'says where to map a label id');
  assert.strictEqual(call({ project: { id: ID('b') } }).status, 0, 'another project');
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
    const r = gate(dir, config.tracker === 'asana' ? { tool_name: 'mcp__asana__create_task', tool_input: {} } : linCreate({ labels: ['search_works'] }));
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

const ghCreate = (input, tool = 'issue_write') => ({ tool_name: `mcp__github__${tool}`, tool_input: { ...(tool === 'issue_write' ? { method: 'create' } : {}), owner: 'acme', repo: 'bookshelf', title: 'x', ...input } });
test('gate (github): a new issue in the repository needs a label that names a node of the tree, by either name of the create tool', () => {
  const dir = repo({ config: GITHUB });
  for (const tool of ['issue_write', 'create_issue']) {
    const none = gate(dir, ghCreate({ labels: ['bug'], body: 'purpose: search_works' }, tool));
    assert.strictEqual(none.status, 2, tool);
    assert.match(none.stderr, /GitHub repository acme\/bookshelf.*"labels" naming one node.*search_works/s);
    assert.doesNotMatch(none.stderr, /issues_granular/);
    for (const labels of [['bug', 'search_works'], ['reading_list·bookshelf'], [{ name: 'search_works' }], 'bug, search_works']) assert.strictEqual(gate(dir, ghCreate({ labels }, tool)).status, 0, `${tool} ${JSON.stringify(labels)}`);
  }
  assert.strictEqual(gate(dir, ghCreate({ owner: 'Acme', repo: 'BookShelf' })).status, 2, 'GitHub does not tell names apart by case');
});

test('gate (github): the create tool that takes no labels is blocked with the way out', () => {
  const r = gate(repo({ config: GITHUB }), ghCreate({}, 'create_issue'));
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /issues_granular/);
});

test('gate (github): an update, another repository and another tool pass; an earlier name of the repository does not', () => {
  const dir = repo({ config: { tracker: 'github', github: { ...GITHUB.github, aliases: ['acme/shelf'] } } });
  assert.strictEqual(gate(dir, ghCreate({ method: 'update', issue_number: 3 })).status, 0);
  assert.strictEqual(gate(dir, ghCreate({ repo: 'other' })).status, 0);
  assert.strictEqual(gate(dir, { tool_name: 'mcp__github__issue_read', tool_input: { owner: 'acme', repo: 'bookshelf' } }).status, 0);
  assert.strictEqual(gate(dir, { tool_name: 'mcp__linear__create_issue', tool_input: { title: 'x', project: 'Bookshelf' } }).status, 0, 'the tool of another tracker names no repository');
  assert.strictEqual(gate(dir, ghCreate({ repo: 'shelf' })).status, 2);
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

test('gate --config: an entry that lists no id blocks an id only when no other entry has it', () => {
  const [shop, blog] = [repo(), repo()];
  const file = shared([entry(shop, 'Shop'), { tree: blog, tracker: 'linear', linear: { project: 'Blog', project_id: ID(1) } }]);
  const call = (id) => gateWith(file, os.tmpdir(), linCreate({ project: { id }, labels: ['search_works'] }));
  assert.strictEqual(call(ID(1)).status, 0, 'the second entry has it');
  const r = call(ID(2));
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /projects\[0\].*linear\.project_id/);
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

test('gate (asana): custom_fields as a JSON string counts like the object; anything that is not a JSON object is no field', () => {
  const dir = repo({ config: { tracker: 'asana', asana: { project: '111', field: 'Purpose', field_gid: 'F1', options: { O1: 'search_works' } } } });
  const call = (custom_fields) => gate(dir, { tool_name: 'mcp__asana__create_tasks', tool_input: { default_project: '111', tasks: [{ name: 'a', custom_fields }] } }).status;
  for (const ok of [{ F1: 'O1' }, { F1: 'search_works' }, { Purpose: 'O1' }]) assert.strictEqual(call(JSON.stringify(ok)), 0, JSON.stringify(ok));
  for (const no of [{}, { Other: 'O1' }, { F1: null }, { F1: 'O9' }, { F1: 'no_such_node' }]) assert.strictEqual(call(JSON.stringify(no)), 2, JSON.stringify(no));
  for (const no of ['', '{"F1":"O1"', 'search_works', 'null', '[]', '["O1"]', '1', '"O1"', JSON.stringify(JSON.stringify({ F1: 'O1' }))]) assert.strictEqual(call(no), 2, no);
  // The setup tries the gate with a call of the same shape as a real one.
  const { sample } = require(path.join(__dirname, '..', 'adapters', 'trackers', 'asana', 'setup.cjs'));
  const config = { asana: { project: '111', field_gid: 'F1' } };
  assert.strictEqual(typeof sample(config, 'search_works').tool_input.tasks[0].custom_fields, 'string');
  assert.strictEqual(gate(dir, sample(config, 'search_works')).status, 0);
  assert.strictEqual(gate(dir, sample(config, null)).status, 2);
});

// ---- a tracker someone else adds: one new folder, no change to the code around it ----------------
const FAKE = `'use strict';
const path = require('path');
const { ConfigError } = require(path.join(__dirname, '..', 'common.cjs'));
const settings = (config) => { const c = config['my-tool2'] || {}; if (!c.board) throw new ConfigError('my-tool2.board is required'); return c; };
module.exports = {
  createTools: ['makeTicket'],
  // its labels are one flat list, so the tree's node ids say which one is the purpose
  async snapshot({ config, nodes }) { settings(config); return { updated: new Date().toISOString(), source: 'my-tool2', tasks: [{ id: 'M-1', node: ['urgent', 'search_works'].find((l) => nodes.includes(l)), state: 'blocked' }] }; },
  createCall(tool, input, config) {
    const c = settings(config);
    return input.board === c.board ? [{ task: 0, name: input.title, labels: input.tags || [], where: 'my-tool2 board ' + c.board, how: 'add a tag' }] : null;
  },
};
`;

// A copy of the skills with one more tracker folder in it.
function withTracker(t, source) {
  const skills = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-skills-'));
  t.after(() => fs.rmSync(skills, { recursive: true, force: true }));
  fs.cpSync(SK, skills, { recursive: true });
  const folder = path.join(skills, 'purpose-work', 'adapters', 'trackers', 'my-tool2');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'tracker.cjs'), source);
  return { skills, folder };
}

test('snapshot.cjs gives a tracker everything the contract lists, so one with no defaults of its own works', (t) => {
  const { skills } = withTracker(t, `module.exports = { async snapshot({ root, config, nodes, env, fetch, now }) {
    const seen = [typeof root, typeof config, Array.isArray(nodes), typeof env, typeof fetch, now instanceof Date].join();
    return { updated: now.toISOString(), source: 'my-tool2', tasks: [{ id: seen, state: 'idle' }] };
  } };`);
  const r = run(path.join(skills, 'purpose-work', 'scripts', 'snapshot.cjs'), [], { cwd: repo({ config: { tracker: 'my-tool2' } }) });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(JSON.parse(r.stdout).tasks[0].id, 'string,object,true,object,function,true');
});

test('schema_version: snapshot.cjs writes it; missing is 1; a later one is read, with a warning; one that is no version is refused', () => {
  const r = run(SNAPSHOT, [], { cwd: repo({ config: { tracker: 'local' } }) });
  assert.strictEqual(JSON.parse(r.stdout).schema_version, 1, r.stderr);
  const doc = (v) => ({ ...(v === undefined ? {} : { schema_version: v }), updated: NOW.toISOString(), tasks: [{ id: 'T-1', state: 'active', later_field: 1 }] });
  const said = (v) => { const w = []; assert.strictEqual(validateSnapshot(doc(v), w).length, 1); return w; };
  assert.deepStrictEqual([said(undefined), said(1)], [[], []]);
  assert.match(said(2).join('\n'), /schema_version 2 .*update the skills/);
  for (const bad of ['1', 0, 1.5, null]) assert.throws(() => validateSnapshot(doc(bad), []), /schema_version/, String(bad));
});

test('a new tracker whose setup creates something: /pt-plant shows it, and makes it', (t) => {
  const { skills, folder } = withTracker(t, FAKE);
  const made = path.join(folder, 'made');
  fs.writeFileSync(path.join(folder, 'setup.cjs'), `const fs = require('fs');
module.exports = { keyEnv: () => 'MY_TOOL2_KEY', describe: (c) => c.node,
  plan: async ({ config, nodes }) => ({ config: { ...config, tracker: 'my-tool2', 'my-tool2': { board: 'B1' } }, where: 'My tool', create: fs.existsSync(${JSON.stringify(made)}) ? [] : nodes.map((node) => ({ node })) }),
  apply: async ({ plan }) => { fs.writeFileSync(${JSON.stringify(made)}, plan.create.map((c) => c.node).join()); return { config: plan.config, created: plan.create }; } };`);
  const env = { ...process.env, MY_TOOL2_KEY: 'k', HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-home-')) };
  const dir = repo();
  const setup = (...a) => {
    const r = run(path.join(skills, 'purpose-plant', 'scripts', 'setup.cjs'), [...a, '--tracker', 'my-tool2', '--no-gate', '--no-panel'], { cwd: dir, env });
    assert.strictEqual(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const plan = setup('plan');
  assert.deepStrictEqual(plan.changes.find((c) => c.create).create, ['root', 'search_works', 'reading_list'], 'control: shown');
  const { report } = setup('apply', '--plan', plan.id);
  assert.strictEqual(fs.existsSync(made) && fs.readFileSync(made, 'utf8'), 'root,search_works,reading_list', JSON.stringify(report));
  assert.strictEqual(report.find((s) => s.step === 'labels').state, 'set_up');
});

// ---- a Linear sub-issue takes its parent's project -------------------------------------------------
const PARENTS = [{ parent: { id: ID(7) } }, { parent: 'B-7' }, { parentId: 'B-7' }];
const sub = (input) => ({ tool_name: 'mcp__linear__save_issue', tool_input: { title: 'x', ...input } });

test('gate (linear): a sub-issue that names no project needs a purpose, or the name of its project', () => {
  const dir = repo({ config: LINEAR });
  for (const p of PARENTS) {
    const no = gate(dir, sub(p));
    assert.strictEqual(no.status, 2, JSON.stringify(p));
    assert.match(no.stderr, /Bookshelf.*parent.*name that project/s);
    assert.strictEqual(gate(dir, sub({ ...p, labels: ['search_works'] })).status, 0, 'with a purpose');
    assert.strictEqual(gate(dir, sub({ ...p, project: 'Other' })).status, 0, 'in another project, and it says so');
    assert.strictEqual(gate(dir, sub({ ...p, project: 'Bookshelf' })).status, 2, 'in this project');
    assert.strictEqual(gate(dir, sub({ ...p, id: 'B-9' })).status, 0, 'an update');
  }
  assert.strictEqual(gate(dir, sub({})).status, 0, 'no parent and no project: in no project');
});

test('gate --config: a sub-issue that names no project passes with a purpose of any listed project, and is refused with one message', () => {
  const [shop, blog] = [repo(), repo()];
  fs.writeFileSync(path.join(blog, 'purpose-tree.yaml'), TREE.replace(/search_works/g, 'posts_found'));
  const file = shared([entry(shop, 'Shop'), entry(blog, 'Blog')]);
  const call = (labels, cwd = os.tmpdir()) => gateWith(file, cwd, sub({ parentId: 'B-7', labels }));
  assert.strictEqual(call(['search_works']).status, 0, 'the first project');
  assert.strictEqual(call(['posts_found']).status, 0, 'the second project');
  const own = repo({ config: LINEAR });
  fs.writeFileSync(path.join(own, 'purpose-tree.yaml'), TREE.replace(/search_works/g, 'own_node'));
  assert.strictEqual(call(['own_node'], own).status, 0, 'the project of the repo the agent works in');
  for (const cwd of [os.tmpdir(), own]) {
    const no = call([], cwd);
    assert.strictEqual(no.status, 2);
    assert.strictEqual(no.stderr.match(/serves no purpose/g).length, 1, no.stderr);
  }
  fs.writeFileSync(path.join(own, 'purpose-tree.tracker.json'), '{');
  const no = call([], own);
  assert.strictEqual(no.status, 2);
  assert.match(no.stderr, /does not parse/);
  assert.doesNotMatch(no.stderr, /serves no purpose/, 'the broken config is the one thing to fix first');
});

test('gate --config: one call that creates several tasks is judged task by task, whatever the tool calls its list', (t) => {
  const { skills } = withTracker(t, `const { ConfigError } = require('../common.cjs');
module.exports = { snapshot() {}, createTools: ['makeTickets'],
  createCall(tool, input, config) {
    const { board } = config['my-tool2'] || {};
    if (!board) throw new ConfigError('my-tool2.board is required');
    return input.items.map((x, task) => ({ task, name: x.title, labels: x.tags || [], unsure: !x.board, where: 'board ' + board, how: 'add a tag', board: x.board })).filter((x) => x.unsure || x.board === board);
  } };`);
  const on = (tree, board) => ({ tree, tracker: 'my-tool2', 'my-tool2': { board } });
  const [shop, own] = [repo(), repo({ config: on(undefined, 'B2') })];
  const file = shared([on(shop, 'B1')]);
  const call = (cwd, ...items) => run(path.join(skills, 'purpose-work', 'adapters', 'gates', 'claude-code', 'gate.cjs'), ['--config', file],
    { input: JSON.stringify({ cwd, tool_name: 'mcp__x__makeTickets', tool_input: { items } }) });
  const good = { title: 'good', board: 'B1', tags: ['search_works'] };
  assert.strictEqual(call(os.tmpdir(), good, { ...good, board: undefined }).status, 0, 'control: both have a purpose');
  const no = call(os.tmpdir(), good, { title: 'maybe ours' });
  assert.strictEqual(no.status, 2, 'the second names neither a purpose nor a board');
  assert.strictEqual(no.stderr.match(/serves no purpose/g).length, 1, no.stderr);
  assert.strictEqual(call(own, good, { title: 'in the own board', board: 'B2' }).status, 2, "the rest goes by the repo's own config");
  assert.strictEqual(call(own, good, { title: 'in the own board', board: 'B2', tags: ['search_works'] }).status, 0);
  fs.writeFileSync(path.join(own, 'purpose-tree.tracker.json'), '{');
  assert.strictEqual(call(own, good).status, 0, 'a broken config of the repo says nothing about a call the shared file decided');
});

test('contract: every tracker declares the tools it guards, under a name the config can use, and reports a config error as one', () => {
  const { KINDS, ConfigError } = require(path.join(TRACKERS, 'common.cjs'));
  const folders = fs.readdirSync(TRACKERS).filter((d) => fs.statSync(path.join(TRACKERS, d)).isDirectory()).sort();
  assert.deepStrictEqual(KINDS, folders, 'a folder name of a-z, 0-9 and -, with a tracker.cjs in it');
  for (const k of KINDS) {
    const { createCall, createTools, createCommands } = tracker(k);
    for (const read of Object.values(createCommands || {})) assert.ok(createCall && read([], { cwd: os.tmpdir(), env: {} }) === null, `${k}: a command with no arguments creates nothing`);
    assert.strictEqual(typeof createCall === 'function', Array.isArray(createTools) && createTools.length > 0, `${k}: createCall and createTools come together`);
    for (const name of createTools || []) assert.match(name, /^[\w-]+$/, k);
    if (createCall) assert.throws(() => createCall(`mcp__x__${createTools[0]}`, {}, { tracker: k }), ConfigError, k);
  }
});

test('a new tracker folder is set up by setup.cjs, guarded by the hook and read by snapshot.cjs, with no other file changed', (t) => {
  const skills = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-skills-'));
  t.after(() => fs.rmSync(skills, { recursive: true, force: true }));
  fs.cpSync(SK, skills, { recursive: true });
  const folder = path.join(skills, 'purpose-work', 'adapters', 'trackers', 'my-tool2');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'tracker.cjs'), FAKE);

  const env = { ...process.env, HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-home-')) };
  const dir = repo({ config: { tracker: 'my-tool2', 'my-tool2': { board: 'B1' } } });
  const setup = (...a) => {
    const r = run(path.join(skills, 'purpose-plant', 'scripts', 'setup.cjs'), a, { cwd: dir, env });
    assert.strictEqual(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const { id } = setup('plan', '--gate', '--no-panel');
  const row = setup('apply', '--gate', '--no-panel', '--plan', id).report.find((s) => s.step === 'gate');
  assert.strictEqual(row.state, 'set_up', JSON.stringify(row));
  assert.match(row.check.result, /not tried/, 'no sample call to try it with: say so');

  const [group] = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'settings.json'), 'utf8')).hooks.PreToolUse;
  const tool = 'mcp__board__makeTicket';
  assert.match(tool, new RegExp(`^(?:${group.matcher})$`));
  const call = (input) => spawnSync('sh', ['-c', group.hooks[0].command], { encoding: 'utf8', env: { ...env, CLAUDE_PROJECT_DIR: dir }, input: JSON.stringify({ cwd: dir, tool_name: tool, tool_input: input }) });
  const no = call({ board: 'B1', title: 'a' });
  assert.strictEqual(no.status, 2, no.stderr);
  assert.match(no.stderr, /my-tool2 board B1/);
  assert.strictEqual(call({ board: 'B1', title: 'a', tags: ['search_works'] }).status, 0);
  assert.strictEqual(call({ board: 'B2', title: 'a' }).status, 0);

  const snap = () => run(path.join(skills, 'purpose-work', 'scripts', 'snapshot.cjs'), [], { cwd: dir, env });
  assert.strictEqual(snap().status, 0, snap().stderr);
  assert.strictEqual(JSON.parse(snap().stdout).tasks[0].node, 'search_works');
  assert.match(snap().stderr, /M-1.*"blocked".*idle/);

  fs.writeFileSync(path.join(dir, 'purpose-tree.tracker.json'), '{"tracker":"my-tool2"}');
  const bad = call({ title: 'a' });
  assert.strictEqual(bad.status, 2);
  assert.match(bad.stderr, /purpose-tree\.tracker\.json: my-tool2\.board is required\. Fix it/);
  assert.match(snap().stderr, /^purpose-tree\.tracker\.json: my-tool2\.board is required$/m);
});

test('the setup of a new tracker gets a config object in a project that has none, and prints no "undefined" when it leaves nothing to do', (t) => {
  const skills = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-skills-'));
  t.after(() => fs.rmSync(skills, { recursive: true, force: true }));
  fs.cpSync(SK, skills, { recursive: true });
  const folder = path.join(skills, 'purpose-work', 'adapters', 'trackers', 'my-tool2');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'tracker.cjs'), FAKE);
  fs.writeFileSync(path.join(folder, 'setup.cjs'), `const mine = (config) => config['my-tool2'] || {};
module.exports = { keyEnv: (config) => mine(config).token_env || 'MY_TOOL2_KEY', plan: async ({ config }) => ({ config: { ...config, tracker: 'my-tool2', 'my-tool2': mine(config) }, create: [] }) };`);
  const env = { ...process.env, HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-home-')) };
  delete env.MY_TOOL2_KEY;
  const r = run(path.join(skills, 'purpose-plant', 'scripts', 'setup.cjs'), ['plan', '--tracker', 'my-tool2', '--no-panel'], { cwd: repo(), env });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /set MY_TOOL2_KEY yourself/, 'control: the step is there');
  assert.doesNotMatch(r.stdout, /undefined/);
});

test('gate: a create tool of another tracker passes before the config is judged', () => {
  const dir = repo({ config: { tracker: 'linear' } });
  assert.strictEqual(gate(dir, { tool_name: 'mcp__asana__create_tasks', tool_input: {} }).status, 0);
  assert.strictEqual(gate(dir, linCreate({})).status, 2, 'control: its own tool, with the config incomplete');
});

test('gate: when the project\'s own tracker does not load, its create calls are blocked, not let through; projects on another tracker are not affected', (t) => {
  const skills = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-skills-'));
  t.after(() => fs.rmSync(skills, { recursive: true, force: true }));
  fs.cpSync(SK, skills, { recursive: true });
  fs.writeFileSync(path.join(skills, 'purpose-work', 'adapters', 'trackers', 'linear', 'tracker.cjs'), 'throw new Error("half written");');
  const script = path.join(skills, path.relative(SK, GATE));
  const call = (config, payload) => run(script, [], { input: JSON.stringify({ cwd: repo({ config }), ...payload }) });
  const r = call(LINEAR, linCreate({}));
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /half written/);
  assert.strictEqual(call(LINEAR, { tool_name: 'Bash', tool_input: {} }).status, 0);
  assert.strictEqual(call(ASANA, linCreate({})).status, 0);
});

test('linear: createCall gives the task\'s name; a state type Linear adds later is read as idle with a warning, not refused', async () => {
  const [made] = tracker('linear').createCall('mcp__linear__create_issue', { title: 'T', project: 'Bookshelf' }, LINEAR);
  assert.strictEqual(made.name, 'T');
  const doc = await tracker('linear').snapshot({ config: LINEAR, fetch: fakeFetch([linearPage([issue('B-1', 'someday')])]), env: { LINEAR_API_KEY: 'k' }, now: NOW });
  const warnings = [];
  assert.deepStrictEqual(validateSnapshot(doc, warnings).map((x) => x.state), ['idle']);
  assert.match(warnings.join('\n'), /B-1.*"someday"/);
});

// ---- a task created by a command: gh issue create ------------------------------------------------
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
const ghRepo = (remotes = { origin: 'https://github.com/acme/bookshelf.git' }, config = GITHUB) => {
  const dir = repo({ config });
  for (const [name, url] of Object.entries(remotes)) execFileSync('git', ['remote', 'add', name, url], { cwd: dir });
  return dir;
};
const NO_REPO = { ...process.env, GH_REPO: '' };
const ghGate = (dir, command, env = {}) => gate(dir, bash(command), { env: { ...NO_REPO, ...env } });

test('gate (github): gh issue create needs --label with a node of the tree', () => {
  const dir = ghRepo();
  const none = ghGate(dir, 'gh issue create --title "Fix it" --body "purpose: search_works"');
  assert.strictEqual(none.status, 2);
  assert.match(none.stderr, /GitHub repository acme\/bookshelf.*--label naming one node.*search_works/s);
  const blocked = ['gh issue new -t x -b y', 'gh issue create -t x -l bug', 'gh issue -R acme/bookshelf create -t x', 'cd . && gh issue create -t x', 'GH_DEBUG=1 gh issue create -t x',
    'url=$(gh issue create -t x -b y)', 'echo "`gh issue create -t x`"', 'if true; then gh issue create -t x; fi', '(gh issue create -t x)', 'gh issue create \\\n  --title x \\\n  --body y',
    'gh issue create -t x -b "--label search_works"', 'gh issue create -t x # --label search_works', 'gh issue list | cat; gh issue create -t x 2>&1 | tail -1',
    'gh issue create -t x --body "$(cat <<\'EOF\'\nit\'s --label search_works\nEOF\n)"', 'gh issue create -t x -F - <<EOF\n--label search_works\nEOF'];
  for (const c of blocked) assert.strictEqual(ghGate(dir, c).status, 2, c);
  const passed = ['gh issue create -t x --label search_works', 'gh issue create -t x --label=search_works', 'gh issue create -t x -lsearch_works', 'gh issue create -t x -l bug,search_works',
    'gh issue create -t x -l bug -l "reading_list·bookshelf"', 'gh issue create --label \'search_works\' -t "a; b"', 'L=search_works; gh issue create -t x -l "$L"', 'gh issue create -t x \\\n -l search_works',
    'gh issue create -t x --body "$(cat <<\'EOF\'\nit\'s here; gh issue create\nEOF\n)" --label search_works'];
  for (const c of passed) { const r = ghGate(dir, c); assert.strictEqual(r.status, 0, `${c}\n${r.stderr}`); }
});

test('gate (github): a command that creates no issue passes, whatever it says, and also when the config is broken', () => {
  const calls = ['gh issue list', 'gh issue edit 3 --title x', 'gh pr create -t x', 'gh issue create --help', 'gh issue create --web -t x', 'echo gh issue create', 'git commit -m "gh issue create"',
    'cat > notes.md <<\'EOF\'\ngh issue create -t x\nEOF', '# gh issue create', 'ls', '', 'gh "', 'gh $(', 'gh `', 'gh <<', 'gh ${', "gh $'", 'gh a\\', 'gh )'];
  const [good, broken] = [ghRepo(), ghRepo(undefined, '{')];
  for (const c of calls) for (const dir of [good, broken]) { const r = ghGate(dir, c); assert.strictEqual(r.status, 0, `${c}\n${r.stderr}`); }
  assert.strictEqual(gate(good, { tool_name: 'Bash', tool_input: {} }).status, 0);
  assert.strictEqual(gate(good, { ...bash('gh issue create -t x'), tool_name: 'BashOutput' }).status, 0);
  assert.match(ghGate(broken, 'gh issue create -t x').stderr, /does not parse/);
});

test('gate (github): the repository is the one gh takes: --repo, GH_REPO, then the remotes of the folder it runs in', () => {
  const ours = ghRepo();
  const other = ghRepo({ origin: 'git@github.com:acme/other.git' });
  const c = 'gh issue create -t x';
  for (const to of ['-R acme/other', '--repo https://github.com/acme/other', '-R ghe.example/acme/bookshelf']) assert.strictEqual(ghGate(ours, `${c} ${to}`).status, 0, to);
  for (const to of ['-R Acme/BookShelf', '--repo=github.com/acme/bookshelf', '--repo https://github.com/acme/bookshelf']) assert.strictEqual(ghGate(other, `${c} ${to}`).status, 2, to);
  assert.strictEqual(ghGate(ours, c, { GH_REPO: 'acme/other' }).status, 0);
  assert.strictEqual(ghGate(other, `GH_REPO=acme/bookshelf ${c}`).status, 2);
  assert.strictEqual(ghGate(other, `export GH_REPO=acme/bookshelf; ${c}`).status, 2);
  assert.strictEqual(ghGate(other, c).status, 0);
  assert.strictEqual(ghGate(ours, `cd ${other} && ${c}`).status, 0);
  assert.strictEqual(ghGate(ours, `(cd ${other}; ls); ${c}`).status, 2, 'a subshell keeps its folder to itself');
  assert.strictEqual(ghGate(ghRepo({}), c).status, 0, 'no remote: gh creates nothing');
  const two = { origin: 'git@github.com:me/bookshelf.git', upstream: 'ssh://git@github.com/acme/bookshelf.git' };
  assert.strictEqual(ghGate(ghRepo(two), c).status, 2, 'gh takes upstream before origin');
  assert.strictEqual(ghGate(ghRepo({ origin: two.upstream, upstream: two.origin }), c).status, 0, 'so this one goes to the other repository');
  const chosen = ghRepo(two);
  execFileSync('git', ['config', 'remote.origin.gh-resolved', 'base'], { cwd: chosen });
  assert.strictEqual(ghGate(chosen, c).status, 0, 'gh repo set-default');
});

test('gate (github): what a command does not show is not guessed: the refusal says how to write it', () => {
  const dir = ghRepo();
  const label = ghGate(dir, 'gh issue create -t x -l "$(pick)"');
  assert.strictEqual(label.status, 2);
  assert.match(label.stderr, /Write the label out/);
  for (const c of ['gh issue create -t x -R "$(pick)"', 'cd "$(pick)" && gh issue create -t x', 'cd not-there-yet && gh issue create -t x']) {
    const r = ghGate(dir, c);
    assert.strictEqual(r.status, 2, c);
    assert.match(r.stderr, /another repository.*--repo/s, c);
    assert.strictEqual(ghGate(dir, `${c} -l search_works`).status, 0, c);
  }
});

test('gate (github): each issue a command creates is judged, also with --config', () => {
  const dir = ghRepo();
  const [good, bad] = ['gh issue create -t one -l search_works', 'gh issue create -t two'];
  assert.strictEqual(ghGate(dir, `${good}; ${good}`).status, 0);
  const no = ghGate(dir, `${good} && ${bad}`);
  assert.strictEqual(no.status, 2);
  assert.match(no.stderr, /"two"/);
  assert.doesNotMatch(no.stderr, /"one"/);
  const file = shared([{ tree: repo(), tracker: 'github', github: { project: 'acme/shop' } }]);
  const call = (command) => gateWith(file, dir, bash(command), { env: NO_REPO });
  assert.strictEqual(call(`${good} -R acme/shop; ${good}`).status, 0);
  assert.strictEqual(call(`${bad} -R acme/shop; ${good}`).status, 2, 'the shared file guards the first');
  assert.strictEqual(call(`${good} -R acme/shop; ${bad}`).status, 2, "the repo's own config guards the second");
});

test('gate: a project on another tracker is not concerned by commands', () => {
  for (const config of [LINEAR, { tracker: 'asana', asana: { project: '111', field: 'Purpose' } }, { tracker: 'local' }]) {
    const dir = ghRepo(undefined, config);
    for (const c of ['gh issue create -t x', 'gh issue create -t x -R acme/bookshelf', 'ls']) assert.strictEqual(ghGate(dir, c).status, 0, `${config.tracker}: ${c}`);
  }
  assert.strictEqual(gate(repo({ config: LINEAR }), linCreate({})).status, 2, 'control: its own tool still is');
});
