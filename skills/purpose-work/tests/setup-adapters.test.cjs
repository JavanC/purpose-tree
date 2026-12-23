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

// ---- the hook ----------------------------------------------------------------------------------
function repo(settings, { local, user } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-hook-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-home-'));
  for (const [d, f, s] of [[root, 'settings.json', settings], [root, 'settings.local.json', local], [home, 'settings.json', user]]) {
    if (s === undefined) continue;
    fs.mkdirSync(path.join(d, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(d, '.claude', f), JSON.stringify(s));
  }
  return { root, home, plan: () => gate.plan({ root, home, tracker: 'linear' }) };
}
const GATE = path.join(A, 'gates', 'claude-code', 'gate.cjs');
const hook = (command, matcher = gate.MATCHER) => ({ hooks: { PreToolUse: [{ matcher, hooks: [{ type: 'command', command }] }] } });

test('gate: install.cjs prints the hook to add by hand, the one the setup writes', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pt-print-')));
  const r = spawnSync('node', [path.join(A, 'gates', 'claude-code', 'install.cjs')], { encoding: 'utf8', cwd: dir, env: { ...process.env, HOME: dir } });
  const [group] = JSON.parse(r.stdout).hooks.PreToolUse;
  const { KINDS, createTools } = require(path.join(A, 'trackers', 'common.cjs'));
  assert.strictEqual(group.matcher, `mcp__.*__(${KINDS.flatMap(createTools).join('|')})`);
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

test('gate: hooks turned off in the settings are said, not reported as working', () => {
  const p = repo({ ...hook(`node ${GATE}`), disableAllHooks: true }).plan();
  assert.strictEqual(p.state, 'yours');
  assert.match(p.why, /disableAllHooks/);
});
