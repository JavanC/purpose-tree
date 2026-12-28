'use strict';
// Run: node --test skills/purpose-work/tests/setup-adapters.test.cjs
// The set-up half of the adapters: Linear labels, the Asana field, the Claude Code hook.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const A= path.join(__dirname, '..', 'adapters');
const linear = require(path.join(A, 'trackers', 'linear', 'setup.cjs'));
const asana = require(path.join(A, 'trackers', 'asana', 'setup.cjs'));
const github = require(path.join(A, 'trackers', 'github', 'setup.cjs'));
const gate = require(path.join(A, 'gates', 'claude-code', 'install.cjs'));

const env = { LINEAR_API_KEY: 'k', ASANA_TOKEN: 'k' };
const T1 = { id: 't1', key: 'BK' }, T2 = { id: 't2', key: 'WEB' };
const label = (id, name, o = {}) => ({ id, name, isGroup: false, parent: null, team: { id: 't1' }, ...o });
function api({ teams = [T1], labels = [], projects } = {}) {
  return async (url, o) => {
    const { query } = JSON.parse(o.body);
    const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false } });
    const data = /projects\(/.test(query) ? { projects: page(projects || [{ id: 'p1', name: 'Shelf', teams: { nodes: teams } }]) } : { issueLabels: page(labels) };
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
}
const plan = (o = {}, opts = {}) => linear.plan({ config: null, opts: { project: 'Shelf', ...opts }, nodes: ['root', 'search'], env, fetch: api(o) });

test('linear: a group that is there is used, whatever scope it is in; labels with a suffix count', async () => {
  const g = label('g', 'Purpose', { isGroup: true, team: null });
  const p = await plan({ labels: [g, label('a', 'search·shelf', { parent: { id: 'g' }, team: null })] });
  assert.deepStrictEqual(p.create.map((c) => [c.name, c.teamId]), [['root', null]]);
  assert.strictEqual(p.config.linear.labels.a, 'search');
});

test('linear: a name another label has gets a suffix (names are unique per team)', async () => {
  const p = await plan({ labels: [label('x', 'Search')] });
  assert.deepStrictEqual(p.create.map((c) => c.name), ['Purpose', 'root', 'search·shelf']);
});

test('linear: a plain label named like the group stops; so does a project in several teams until one is chosen', async () => {
  await assert.rejects(plan({ labels: [label('x', 'Purpose')] }), /not a group[\s\S]*--label-group/);
  await assert.rejects(plan({ teams: [T1, T2] }), /BK, WEB[\s\S]*--team/);
  assert.strictEqual((await plan({ teams: [T1, T2] }, { team: 'web' })).create[0].teamId, 't2');
  assert.strictEqual((await plan({ teams: [T1, T2] }, { team: 'workspace' })).create[0].teamId, null);
  await assert.rejects(plan({}, { team: 'nope' }), /nope/);
});

test('linear: two projects with one name stop; the id in the config tells them apart', async () => {
  const projects = [{ id: 'p1', name: 'Shelf', teams: { nodes: [T1] } }, { id: 'p2', name: 'Shelf', teams: { nodes: [T1] } }];
  await assert.rejects(plan({ projects }), /2 projects/);
  const config = { tracker: 'linear', linear: { project: 'Shelf', project_id: 'p2' } };
  const p = await linear.plan({ config, opts: {}, nodes: ['root'], env, fetch: api({ projects }) });
  assert.strictEqual(p.config.linear.project_id, 'p2');
});

test('asana: a project link is read as its gid; the field and options come from the project', async () => {
  for (const u of ['https://app.asana.com/0/123/456', 'https://app.asana.com/1/9/project/123/list/7', '123']) assert.strictEqual(asana.projectGid(u), '123', u);
  assert.throws(() => asana.projectGid('My project'), /link/);
  const fetch = async () => ({ ok: true, status: 200, json: async () => ({ data: [{ custom_field: { gid: 'f1', name: 'Purpose', resource_subtype: 'enum', is_global_to_workspace: true, enum_options: [{ gid: 'o1', name: 'root', enabled: true }] } }] }) });
  const p = await asana.plan({ config: null, opts: { project: '123' }, nodes: ['root', 'search'], env, fetch });
  assert.deepStrictEqual(p.config, { tracker: 'asana', asana: { project: '123', field: 'Purpose', field_gid: 'f1', options: { o1: 'root' } } });
  assert.match(p.yours, /search/);
  assert.ok(!/root/.test(p.yours));
});

// GitHub, as far as the setup uses it. names: what a repository was called before → what it is called now.
function hub({ labels = [], issues = [], names = {}, refuse = null } = {}) {
  const writes = [];
  const now = (r) => names[r.toLowerCase()] || (r.toLowerCase() === 'acme/shelf' ? 'acme/shelf' : null);
  const fetch = async (url, o = {}) => {
    const u = new URL(url), method = o.method || 'GET', body = o.body && JSON.parse(o.body);
    const say = (status, json) => ({ ok: status < 400, status, json: async () => json });
    const [, name, rest] = /^\/repos\/([^/]+\/[^/]+)(.*)$/.exec(u.pathname);
    if (!now(name)) return say(404, {});
    if (method === 'GET' && !rest) return say(200, { full_name: now(name), has_issues: true });
    if (method === 'GET') {
      if (u.searchParams.get('page') !== '1') return say(200, []);
      return say(200, rest === '/labels' ? labels : issues.filter((i) => i.label === u.searchParams.get('labels')));
    }
    writes.push([method, decodeURIComponent(rest), body]);
    if (refuse) return say(refuse, { message: 'secret_k' });
    if (method === 'POST') { const l = { id: 100 + labels.length, archived_at: null, ...body }; labels.push(l); return say(201, l); }
    const l = labels.find((x) => `/labels/${x.name}` === decodeURIComponent(rest));
    if (body.new_name) l.name = body.new_name;
    if ('archived' in body) l.archived_at = body.archived ? '2026-01-01T00:00:00Z' : null;
    return say(200, l);
  };
  return { fetch, writes, labels };
}
const ghEnv = { PURPOSE_TREE_GITHUB_TOKEN: 'secret_k' };
const gl = (id, name, archived) => ({ id, name, archived_at: archived ? '2026-01-01T00:00:00Z' : null });
const ghConfig = (more) => ({ tracker: 'github', github: { project: 'acme/shelf', ...more } });
const ghPlan = (h, { config = ghConfig(), nodes = ['root', 'search'], env: e = ghEnv, ...opts } = {}) => github.plan({ config, opts, nodes, env: e, fetch: h.fetch });

test('github: the repository is read from its name or a link', () => {
  for (const u of ['acme/shelf', 'https://github.com/acme/shelf', 'https://github.com/acme/shelf/issues?q=x', 'git@github.com:acme/shelf.git', 'ssh://git@github.com/acme/shelf.git']) assert.strictEqual(github.projectName(u), 'acme/shelf', u);
  for (const u of ['shelf', 'https://example.com/acme/shelf', 'https://github.com/acme']) assert.throws(() => github.projectName(u), /<owner>\/<repo>/, u);
});

test('github: the missing labels are made, one that is there is taken in and said so; a second run has nothing to do', async () => {
  const h = hub({ labels: [gl(7, 'bug'), gl(8, 'search')] });
  const p = await ghPlan(h, { config: {}, project: 'https://github.com/acme/shelf' });
  assert.deepStrictEqual(p.create.map(github.describe), ['root', 'search (a label that is there already: issues that have it count for this purpose)']);
  assert.strictEqual(h.writes.length, 0, 'plan writes nothing');
  const r = await github.apply({ plan: p, env: ghEnv, fetch: h.fetch });
  assert.deepStrictEqual([r.created, r.error, r.yours], [['root', 'search'], undefined, undefined]);
  assert.deepStrictEqual(h.writes.map(([m, at, b]) => [m, at, b.name]), [['POST', '/labels', 'root']]);
  assert.deepStrictEqual(r.config, ghConfig({ labels: { 8: 'search', 102: 'root' } }));
  const again = await ghPlan(h, { config: r.config });
  assert.deepStrictEqual([again.create, again.edit, again.leftover, again.config], [[], [], [], r.config]);
});

test('github: a label is renamed in place; one that no issue has goes to the archive, and comes back with its purpose', async () => {
  const h = hub({ labels: [gl(1, 'root'), gl(2, 'find'), gl(3, 'old')], issues: [{ number: 4, title: 'typos', label: 'find' }] });
  const config = ghConfig({ labels: { 1: 'root', 2: 'find', 3: 'old' } });
  const p = await ghPlan(h, { config, rename: [['find', 'search']], remove: ['old'] });
  assert.deepStrictEqual(p.edit.map((e) => [e.op, e.name, e.to, e.tasks]), [['rename', 'find', 'search', ['#4 typos']], ['remove', 'old', undefined, []]]);
  const r = await github.apply({ plan: p, env: ghEnv, fetch: h.fetch });
  assert.deepStrictEqual(h.writes, [['PATCH', '/labels/find', { new_name: 'search' }], ['PATCH', '/labels/old', { archived: true }]]);
  assert.deepStrictEqual(r.config.github.labels, { 1: 'root', 2: 'search' });
  const back = await ghPlan(h, { config: r.config, nodes: ['root', 'search', 'old'] });
  assert.deepStrictEqual(back.create.map(github.describe), ['old (taken out of the archive)']);
  assert.strictEqual((await github.apply({ plan: back, env: ghEnv, fetch: h.fetch })).config.github.labels[3], 'old');
  assert.strictEqual(h.labels[2].archived_at, null);
});

test('github: a label that an issue or a pull request has is not removed; one of a purpose that is gone is reported', async () => {
  const h = hub({ labels: [gl(1, 'root'), gl(2, 'search'), gl(3, 'old')], issues: [{ number: 5, title: 'done', label: 'old', pull_request: {} }] });
  const config = ghConfig({ labels: { 1: 'root', 2: 'search', 3: 'old' } });
  await assert.rejects(ghPlan(h, { config, remove: ['old'] }), /"old" stays: 1 task has it \(pull request #5 done\)/);
  assert.deepStrictEqual((await ghPlan(h, { config })).leftover, [{ name: 'old', node: 'old', tasks: ['pull request #5 done'] }]);
  const unlisted = await ghPlan(h, { config: ghConfig({ labels: { 1: 'root', 2: 'search' } }), remove: ['old'] });
  assert.deepStrictEqual([unlisted.edit, unlisted.unlisted], [[], ['old']], 'not in the config: maybe not ours');
});

test('github: a label that differs from a node only by case stops the setup: GitHub cannot have both', async () => {
  await assert.rejects(ghPlan(hub({ labels: [gl(1, 'Search')] })), /"Search"[\s\S]*"search"/);
});

test('github: a repository that was renamed keeps its labels and its old name; another repository starts anew', async () => {
  const labels = [gl(1, 'root'), gl(2, 'search')], names = { 'acme/old': 'acme/shelf' };
  const config = { tracker: 'github', github: { project: 'acme/old', labels: { 1: 'root', 2: 'search' } } };
  for (const opts of [{}, { project: 'acme/shelf' }]) {
    const p = await ghPlan(hub({ labels, names }), { config, ...opts });
    assert.deepStrictEqual([p.config.github.project, p.config.github.aliases, p.create], ['acme/shelf', ['acme/old'], []]);
  }
  const other = await ghPlan(hub({ labels, names: { 'acme/old': 'acme/old' } }), { config, project: 'acme/shelf' });
  assert.deepStrictEqual([other.config.github.aliases, other.config.github.labels], [undefined, {}]);
});

test('github: a key that may not write leaves the labels to the human; another failure is one, and says what was done; no key shown', async () => {
  for (const status of [403, 404]) {
    const h = hub({ refuse: status });
    const r = await github.apply({ plan: await ghPlan(h), env: ghEnv, fetch: h.fetch });
    assert.strictEqual(r.error, undefined);
    assert.match(r.yours, /Issues: read and write[\s\S]*create "root"; create "search"/);
    assert.doesNotMatch(r.yours, /secret_k/);
  }
  const h = hub({ refuse: 422 });
  const r = await github.apply({ plan: await ghPlan(h), env: ghEnv, fetch: h.fetch });
  assert.match(r.error, /HTTP 422[\s\S]*create "root"/);
  assert.doesNotMatch(r.error, /secret_k/);
  assert.deepStrictEqual([r.created, r.config.github.labels], [[], {}]);
});

test('github: with no key the config is planned and the labels are named; with no project the setup asks for one', async () => {
  const none = { fetch: async () => { throw new Error('no request without a key'); } };
  const p = await ghPlan(none, { env: {} });
  assert.deepStrictEqual([p.config, p.create], [ghConfig(), []]);
  assert.match(p.yours, /acme\/shelf for: root, search/);
  await assert.rejects(ghPlan(none, { config: {} }), /which GitHub repository/);
  // A new name or another repository? Only GitHub knows; a wrong guess loses the old name, which the gate needs.
  await assert.rejects(ghPlan(none, { env: {}, project: 'acme/new' }), /acme\/shelf[\s\S]*acme\/new[\s\S]*PURPOSE_TREE_GITHUB_TOKEN/);
  assert.deepStrictEqual((await ghPlan(none, { env: {}, project: 'Acme/Shelf' })).create, [], 'the same one in other capitals');
});

// ---- the hook ----------------------------------------------------------------------------------
function repo(settings, { local, user } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-hook-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-home-'));
  for (const [d, f, s] of [[root, 'settings.json', settings], [root, 'settings.local.json', local], [home, 'settings.json', user]]) {
    if (s === undefined) continue;
    fs.mkdirSync(path.join(d, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(d, '.claude', f), JSON.stringify(s));
  }
  return { root, home, plan: (tracker = 'linear') => gate.plan({ root, home, tracker }) };
}
const GATE = path.join(A, 'gates', 'claude-code', 'gate.cjs');
const hook = (command, matcher = gate.MATCHER) => ({ hooks: { PreToolUse: [{ matcher, hooks: [{ type: 'command', command }] }] } });

test('gate: install.cjs prints the hook to add by hand, the one the setup writes', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pt-print-')));
  const r = spawnSync('node', [path.join(A, 'gates', 'claude-code', 'install.cjs')], { encoding: 'utf8', cwd: dir, env: { ...process.env, HOME: dir } });
  const [group] = JSON.parse(r.stdout).hooks.PreToolUse;
  const { KINDS, createTools } = require(path.join(A, 'trackers', 'common.cjs'));
  assert.strictEqual(group.matcher, `mcp__.*__(${[...new Set(KINDS.flatMap(createTools))].join('|')})`);
  for (const t of ['create_tasks', 'create_task', 'save_issue', 'create_issue', 'CreateIssue']) assert.match(`mcp__x__${t}`, new RegExp(`^(?:${group.matcher})$`));
  assert.deepStrictEqual(repo(JSON.parse(r.stdout)).plan().state, 'already');
  assert.deepStrictEqual(fs.readdirSync(dir), [], 'writes nothing');
});

test('gate: a hook that is there and works, in any of the three files, is already set up', () => {
  const h = hook(`node ${GATE} --config ~/x.json`);
  for (const r of [repo(h), repo(undefined, { local: h }), repo(undefined, { user: h })]) assert.strictEqual(r.plan().state, 'already');
});

test('gate: an old matcher or a moved script is replaced, other hooks in the same group stay, --config is kept', () => {
  const old = hook(`node ${GATE} --config ~/x.json`, 'mcp__.*__(save_issue|create_issue)');
  old.hooks.PreToolUse[0].hooks.push({ type: 'command', command: 'mine' });
  let p = repo(old).plan();
  assert.strictEqual(p.state, 'change');
  let groups = JSON.parse(p.text).hooks.PreToolUse;
  assert.deepStrictEqual(groups[0].hooks, [{ type: 'command', command: 'mine' }]);
  assert.strictEqual(groups[0].matcher, 'mcp__.*__(save_issue|create_issue)');
  assert.match(groups[1].hooks[0].command, /--config ~\/x\.json$/);
  p = repo(hook('node /gone/purpose-work/adapters/gates/claude-code/gate.cjs')).plan();
  assert.strictEqual(p.state, 'change');
  groups = JSON.parse(p.text).hooks.PreToolUse;
  assert.strictEqual(groups.length, 1);
  assert.ok(!groups[0].hooks[0].command.includes('/gone/'));
});

test('gate: an old hook in the settings of all projects is the human\'s to change', () => {
  const p = repo(undefined, { user: hook(`node ${GATE}`, 'mcp__.*__save_issue') }).plan();
  assert.strictEqual(p.state, 'yours');
  assert.match(p.why, /matcher/);
});

test('gate: the command names the skill from the project or the home folder, never a user name', () => {
  assert.strictEqual(gate.commandFor('/h/x/proj/.claude/skills/g.cjs', { root: '/h/x/proj', home: '/h/x' }), 'node "$CLAUDE_PROJECT_DIR/.claude/skills/g.cjs"');
  assert.strictEqual(gate.commandFor('/h/x/.claude/skills/g.cjs', { root: '/h/x/proj', home: '/h/x' }), 'node "$HOME/.claude/skills/g.cjs"');
  assert.strictEqual(gate.commandFor('/opt/s k/g.cjs', { root: '/h/x/proj', home: '/h/x' }), 'node "/opt/s k/g.cjs"');
});

test('gate: a path with characters the shell reads is taken as it is, by the shell and by the next look', () => {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pt-odd-')));
  const root = path.join(top, 'a "b" $(printf X) `c` \\d');
  const script = path.join(root, 'skills/purpose-work/adapters/gates/claude-code/gate.cjs');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(script, 'process.stdout.write(__filename)');
  for (const at of [{ root, home: '/h' }, { root: '/r', home: root }, { root: '/r', home: '/h' }]) {
    const command = gate.commandFor(script, at);
    const r = spawnSync('sh', ['-c', command], { encoding: 'utf8', env: { PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: at.home, CLAUDE_PROJECT_DIR: at.root } });
    assert.strictEqual(r.stdout, script, command);
  }
  fs.mkdirSync(path.join(root, '.claude'));
  fs.writeFileSync(path.join(root, '.claude', 'settings.json'), JSON.stringify(hook(gate.commandFor(script, { root, home: '/h' }))));
  assert.strictEqual(gate.plan({ root, home: top, tracker: 'linear' }).state, 'already');
});

test('gate: a working hook is known in any quoting; a gate.cjs of the human\'s own is not ours', () => {
  const at = 'skills/purpose-work/adapters/gates/claude-code/gate.cjs';
  for (const command of [`node "$HOME"/${at}`, `node \${HOME}/${at}`, `node ~/${at}`, `node '${at}'`, `node "$CLAUDE_PROJECT_DIR"/${at} --config x.json`]) {
    const r = repo(hook(command));
    for (const d of [r.root, r.home]) { fs.mkdirSync(path.dirname(path.join(d, at)), { recursive: true }); fs.writeFileSync(path.join(d, at), ''); }
    assert.strictEqual(r.plan().state, 'already', command);
  }
  const mine = hook('node tools/claude-code/gate.cjs', 'Bash');
  const groups = JSON.parse(repo(mine).plan().text).hooks.PreToolUse;
  assert.strictEqual(groups.length, 2);
  assert.deepStrictEqual(groups[0], mine.hooks.PreToolUse[0]);
});

test('gate: what is wrong with an old hook is all that changes; for the human\'s own file the advice keeps --config', () => {
  const old = hook(`/opt/node ${GATE} --config ~/x.json`, 'mcp__.*__save_issue');
  old.hooks.PreToolUse[0].hooks[0].timeout = 5;
  const add = repo(old).plan().add;
  assert.deepStrictEqual(add.hooks, old.hooks.PreToolUse[0].hooks);
  assert.match(repo(undefined, { user: old }).plan().why, /--config ~\/x\.json/);
});

test('asana: with no key, options the config knows are not asked for again', async () => {
  const config = { tracker: 'asana', asana: { project: '123', field: 'Purpose', field_gid: 'f1', options: { o1: 'root', o2: 'search' } } };
  const look = (nodes) => asana.plan({ config, nodes, env: {}, fetch: null });
  assert.match((await look(['root', 'search'])).yours, /not checked/);
  const more = (await look(['root', 'search', 'covers'])).yours;
  assert.match(more, /covers/);
  assert.doesNotMatch(more, /add a single-select field|search/);
});

// ---- the second hook, for a tracker whose tasks a command creates (github: gh)
const GH_HOOK = { matcher: 'Bash', if: 'Bash(gh *)' };
const shape = (text) => JSON.parse(text).hooks.PreToolUse.map((g) => ({ matcher: g.matcher, ...(g.hooks[0].if ? { if: g.hooks[0].if } : {}) }));

test('gate: Linear and Asana get the one hook they had; only github gets one for its command, run for gh alone', () => {
  for (const kind of ['linear', 'asana']) {
    const p = repo().plan(kind);
    assert.deepStrictEqual(shape(p.text), [{ matcher: gate.MATCHER }], kind);
    assert.deepStrictEqual(p.add, JSON.parse(p.text).hooks.PreToolUse[0], kind);
  }
  const p = repo().plan('github');
  assert.deepStrictEqual(shape(p.text), [{ matcher: gate.MATCHER }, GH_HOOK]);
  assert.deepStrictEqual(p.add, JSON.parse(p.text).hooks.PreToolUse, 'both are shown');
  assert.strictEqual(p.why, null, 'nothing was there: /pt-plant asks first');
  const r = repo(JSON.parse(p.text));
  for (const kind of ['github', 'linear', 'asana']) assert.strictEqual(r.plan(kind).state, 'already', `${kind}: the hook for gh is not an old one to replace`);
});

test('gate: a project that moves to github gets the hook for its command, and keeps the other one', () => {
  const was = hook(`node ${GATE} --config ~/x.json`);
  for (const r of [repo(was), repo(undefined, { user: was })]) {
    const p = r.plan('github');
    assert.strictEqual(p.state, 'change');
    assert.match(p.why, /gh/);
    assert.deepStrictEqual(shape(p.text).at(-1), GH_HOOK);
    assert.match(p.add.hooks[0].command, /--config ~\/x\.json$/, 'the same command as the hook that is there');
  }
  assert.deepStrictEqual(shape(repo(was).plan('github').text), [{ matcher: gate.MATCHER }, GH_HOOK]);
  const gone = { hooks: { PreToolUse: [...was.hooks.PreToolUse, { matcher: 'Bash', hooks: [{ type: 'command', if: 'Bash(gh *)', command: 'node /gone/purpose-work/adapters/gates/claude-code/gate.cjs', timeout: 5 }] }] } };
  const p = repo(gone).plan('github');
  assert.deepStrictEqual(shape(p.text), [{ matcher: gate.MATCHER }, GH_HOOK], 'a moved script: replaced, not added again');
  assert.strictEqual(p.add.hooks[0].timeout, 5);
  assert.ok(!p.text.includes('/gone/'));
});

test('gate: a hook of the human\'s that covers every Bash command, or every tool, does for gh as well', () => {
  const all = hook(`node ${GATE}`, '*');
  const every = hook(`node ${GATE}`);
  every.hooks.PreToolUse.push(hook(`node ${GATE}`, 'Bash').hooks.PreToolUse[0]);
  for (const h of [all, every]) assert.strictEqual(repo(h).plan('github').state, 'already');
});

test('gate: the setup tries the hook for gh as well: one that does not run is not reported as working', () => {
  const { sample } = require(path.join(A, 'trackers', 'github', 'setup.cjs'));
  const config = { tracker: 'github', github: { project: 'acme/shelf' } };
  const look = (ghCommand) => {
    const h = hook(`node ${GATE}`);
    h.hooks.PreToolUse.push({ matcher: 'Bash', hooks: [{ type: 'command', if: 'Bash(gh *)', command: ghCommand }] });
    const { root, home } = repo(h);
    fs.writeFileSync(path.join(root, 'purpose-tree.yaml'), 'version: "3.0"\nroot:\n  id: root\n  purpose: Readers find books.\n');
    fs.writeFileSync(path.join(root, 'purpose-tree.tracker.json'), JSON.stringify(config));
    return gate.check({ root, home, file: path.join(root, '.claude', 'settings.json'), env: process.env, blocked: sample(config, null), allowed: sample(config, 'root') });
  };
  assert.strictEqual(look(`node ${GATE}`).ok, true, 'control');
  assert.strictEqual(look(`no-such-node ${GATE}`).ok, false);
});

test('gate: install.cjs prints the hook for gh too in a project on github, or when github is named', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-print-'));
  const print = (...a) => shape(spawnSync('node', [path.join(A, 'gates', 'claude-code', 'install.cjs'), ...a], { encoding: 'utf8', cwd: dir, env: { ...process.env, HOME: dir } }).stdout);
  assert.deepStrictEqual(print('github'), [{ matcher: gate.MATCHER }, GH_HOOK]);
  fs.writeFileSync(path.join(dir, 'purpose-tree.tracker.json'), '{"tracker":"github"}');
  assert.deepStrictEqual(print(), [{ matcher: gate.MATCHER }, GH_HOOK]);
  fs.writeFileSync(path.join(dir, 'purpose-tree.tracker.json'), '{"tracker":"linear"}');
  assert.deepStrictEqual(print(), [{ matcher: gate.MATCHER }]);
});

test('gate: hooks turned off in the settings are said, not reported as working', () => {
  const p = repo({ ...hook(`node ${GATE}`), disableAllHooks: true }).plan();
  assert.strictEqual(p.state, 'yours');
  assert.match(p.why, /disableAllHooks/);
});
