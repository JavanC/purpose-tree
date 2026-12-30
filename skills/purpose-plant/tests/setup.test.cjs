'use strict';
// Run: node --test skills/purpose-plant/tests/setup.test.cjs
// What /pt-plant sets up after the tree: the task tracker, the gate, the panel and its refresh job.
// `plan` shows every change and writes nothing; `apply` writes the plan that was shown, then checks each part.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { machine, files, KEY, TREE } = require('./fakes.cjs');

const MAC = process.platform === 'darwin'; // the refresh job is a LaunchAgent; elsewhere the cron line is the human's to add
const ALL = ['--tracker', 'linear', '--project', 'Bookshelf', '--gate', '--remind', '--panel'];
const row = (r, step) => r.json.report.find((x) => x.step === step);
const states = (r) => Object.fromEntries(r.json.report.map((x) => [x.step, x.state]));
const noKey = (m) => {
  for (const o of m.outputs) assert.ok(!o.includes(KEY), 'the key is not printed');
  for (const [f, t] of Object.entries(files(m.top))) if (!/^(preload\.cjs|home\/\.profile)$/.test(f)) assert.ok(!t.includes(KEY), `the key is not in ${f}`);
};
// Without the fake launchctl's own call log.
const snap = (m) => { const f = files(m.top); delete f['launchctl.json']; return f; };

test('status: which trackers there are, what is set up, the version; reads only', () => {
  const m = machine();
  const before = snap(m);
  const r = m.run(['status']);
  assert.strictEqual(r.code, 0, r.err);
  const folders = path.join(__dirname, '..', '..', 'purpose-work', 'adapters', 'trackers');
  assert.deepStrictEqual(r.json.trackers, fs.readdirSync(folders).filter((d) => fs.statSync(path.join(folders, d)).isDirectory()).sort());
  assert.strictEqual(r.json.tree.nodes, 3);
  assert.match(r.json.version, /^\d+\.\d+\.\d+/);
  assert.deepStrictEqual([r.json.tracker.state, r.json.gate.state, r.json.reminder.state, r.json.panel.state], ['not_set_up', 'not_set_up', 'not_set_up', 'not_set_up']);
  assert.deepStrictEqual(snap(m), before);
  assert.strictEqual(machine({ herdr: false }).run(['status']).json.panel.state, 'no_herdr');
});

test('no tree: nothing to set up (exit 2); a tree that does not parse: exit 4', () => {
  assert.strictEqual(machine({ tree: null }).run(['status']).code, 2);
  assert.strictEqual(machine({ tree: 'root:\n  realized_by:\n    - {id: x}\n' }).run(['plan']).code, 4);
});

test('1. a new project, yes to all three: plan writes nothing, apply sets it up, each part is checked', () => {
  const m = machine();
  const before = snap(m);
  const p = m.run(['plan', ...ALL]);
  assert.strictEqual(p.code, 0, p.err);
  assert.deepStrictEqual(snap(m), before, 'plan writes nothing, and creates nothing in Linear');
  const labels = p.json.changes.find((c) => c.step === 'labels');
  assert.deepStrictEqual(labels.create, ['Purpose (label group)', 'root', 'search_works', 'reading_list']);
  assert.match(labels.what, /team BK/);
  assert.ok(p.json.changes.find((c) => c.step === 'gate').add.hooks[0].command.includes('gate.cjs'), 'the hook is shown');

  const r = m.run(['apply', ...ALL, '--plan', p.json.id]);
  assert.strictEqual(r.code, 0, r.err + r.out);
  assert.deepStrictEqual(states(r), { tree: 'already', labels: 'set_up', tracker: 'set_up', gate: 'set_up', reminder: 'set_up', panel: 'set_up', refresh: MAC ? 'set_up' : 'yours_to_do', notify: 'set_up' });
  for (const x of r.json.report) assert.ok(x.check && x.check.ran && x.check.result, `${x.step} carries its check`);
  assert.deepStrictEqual(m.linear().labels.map((l) => [l.name, l.isGroup, l.parent && l.parent.name, l.team.id]),
    [['Purpose', true, null, 't1'], ['root', false, 'Purpose', 't1'], ['search_works', false, 'Purpose', 't1'], ['reading_list', false, 'Purpose', 't1']]);
  // Ids too: newer Linear servers name the project and the labels by id, and the gate cannot match those without them.
  assert.deepStrictEqual(m.json('purpose-tree.tracker.json'), { tracker: 'linear', linear: { project: 'Bookshelf', label_group: 'Purpose', project_id: 'p1', labels: { l2: 'root', l3: 'search_works', l4: 'reading_list' } } });
  assert.strictEqual(m.json('.claude/settings.json').hooks.PreToolUse.length, 1);
  assert.match(row(r, 'gate').check.result, /blocked.*let through/);
  assert.ok(fs.existsSync(path.join(m.app, 'mods', 'purpose-tree', 'main.js')));
  const data = JSON.parse(fs.readFileSync(path.join(m.app, 'purpose-tree', 'bookshelf.json'), 'utf8'));
  assert.strictEqual(data.nodes.length, 3);
  assert.strictEqual(data.sources.tasks.state, 'ok');
  if (MAC) assert.deepStrictEqual(m.launchctl().loaded, ['purpose-tree.bookshelf']);
  noKey(m);
});

test('2. no to all three: nothing is written, and the report says each was not set up', () => {
  const m = machine();
  const before = snap(m);
  const { plan, apply } = m.both(['--tracker', 'none']);
  assert.deepStrictEqual(plan.json.changes, []);
  assert.strictEqual(apply.code, 0, apply.err);
  assert.deepStrictEqual(states(apply), { tree: 'already', tracker: 'not_set_up', gate: 'not_set_up', reminder: 'not_set_up', panel: 'not_set_up' });
  assert.deepStrictEqual(snap(m), before);
});

test('3. again on a project that is set up: nothing is written twice, the tree is untouched, all say already', () => {
  const m = machine();
  m.both(ALL);
  const before = files(m.dir);
  const labels = m.linear().labels.length;
  for (const args of [ALL, []]) { // the same answers, or no question asked
    const { plan, apply } = m.both(args);
    assert.deepStrictEqual(plan.json.changes, []);
    for (const [k, v] of Object.entries(states(apply))) if (MAC || k !== 'refresh') assert.strictEqual(v, 'already', k);
  }
  assert.deepStrictEqual(files(m.dir), before);
  assert.strictEqual(m.linear().labels.length, labels);
  assert.strictEqual(m.read('purpose-tree.yaml'), TREE);
  if (MAC) assert.strictEqual(m.launchctl().calls.filter((c) => c === 'bootstrap').length, 1);
});

test('3b. a new purpose in the tree: only its label is added', () => {
  const m = machine();
  m.both(ALL);
  m.write('purpose-tree.yaml', `${TREE}    - id: covers\n      purpose: Covers look right.\n`);
  const { plan, apply } = m.both([]);
  assert.deepStrictEqual(plan.json.changes.find((c) => c.step === 'labels').create, ['covers']);
  assert.strictEqual(states(apply).labels, 'set_up');
  assert.strictEqual(m.json('purpose-tree.tracker.json').linear.labels.l5, 'covers');
});

test('4. settings.json with other hooks: they stay as they were, ours is added once, the style of the file is kept', () => {
  const m = machine();
  const mine = { model: 'opus', hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'my-guard' }] }], Stop: [{ hooks: [{ type: 'command', command: 'bye' }] }] }, permissions: { allow: ['Read'] } };
  m.write('.claude/settings.json', JSON.stringify(mine, null, 4));
  m.both(ALL);
  const now = m.json('.claude/settings.json');
  assert.strictEqual(now.hooks.PreToolUse.length, 2);
  now.hooks.PreToolUse.pop();
  assert.strictEqual(now.hooks.SessionStart.length, 1);
  delete now.hooks.SessionStart;
  assert.deepStrictEqual(now, mine);
  assert.deepStrictEqual(Object.keys(now), Object.keys(mine), 'same order');
  assert.match(m.read('.claude/settings.json'), /^\{\n {4}"model"/);
  assert.ok(!m.read('.claude/settings.json').endsWith('\n'), 'no newline added at the end');
});

test('5. settings.json that does not parse or has the wrong shape: not touched, said why, the rest goes on', () => {
  for (const bad of ['{ "hooks": { // mine\n', '', '[]', '{"hooks": []}', '{"hooks": {"PreToolUse": {}}}', '{"hooks": {"PreToolUse": ["x"]}}']) {
    const m = machine();
    m.write('.claude/settings.json', bad);
    const { plan, apply } = m.both(ALL);
    assert.match(plan.json.blocked.find((b) => b.step === 'gate').why, /settings\.json/);
    assert.strictEqual(apply.code, 1, 'not everything asked for is set up');
    assert.strictEqual(states(apply).gate, 'blocked');
    assert.strictEqual(states(apply).tracker, 'set_up');
    assert.strictEqual(m.read('.claude/settings.json'), bad);
  }
});

test('6. no API key: says where to set it, creates nothing, never asks for the key; a later run finishes', () => {
  const m = machine({ key: false });
  const { plan, apply } = m.both(ALL);
  assert.strictEqual(states(apply).labels, 'yours_to_do');
  const said = row(apply, 'labels').detail;
  assert.match(said, /LINEAR_API_KEY/);
  assert.match(said, /\.profile/, 'the file a background job reads too');
  assert.match(said, /not in this chat/i);
  assert.strictEqual(plan.json.changes.find((c) => c.step === 'labels'), undefined);
  assert.strictEqual(m.linear().labels.length, 0);
  assert.strictEqual(m.json('purpose-tree.tracker.json').linear.project, 'Bookshelf');
  assert.strictEqual(states(apply).gate, 'set_up', 'the gate needs no key');
  if (MAC) assert.match(row(apply, 'refresh').check.result, /LINEAR_API_KEY/, 'the panel says its tasks are missing');
  const later = m.run(['plan'], { extra: { LINEAR_API_KEY: KEY } });
  assert.strictEqual(later.json.changes.find((c) => c.step === 'labels').create.length, 4);
  noKey(m);
});

test('a rerun in a shell with no key: labels the config knows are not asked for again, and are said to be unchecked', () => {
  const m = machine();
  m.both(ALL);
  const p = m.run(['plan'], { extra: { LINEAR_API_KEY: '' } });
  const labels = p.json.yours_to_do.find((x) => x.step === 'labels').detail;
  assert.match(labels, /not checked/);
  assert.doesNotMatch(labels, /search_works/);
  assert.deepStrictEqual(p.json.changes, []);
});

test('a key only this shell has: the refresh job cannot see it, and the report says so', { skip: !MAC }, () => {
  const m = machine({ jobKey: false });
  const { apply } = m.both(ALL);
  assert.strictEqual(row(apply, 'refresh').state, 'yours_to_do');
  assert.match(row(apply, 'refresh').detail, /background job[\s\S]*LINEAR_API_KEY|LINEAR_API_KEY[\s\S]*background job/);
});

test('apply writes only the plan that was shown', () => {
  const m = machine();
  const p = m.run(['plan', ...ALL]);
  m.write('.claude/settings.json', '{"model":"opus"}'); // changed after the human said yes
  const r = m.run(['apply', ...ALL, '--plan', p.json.id]);
  assert.strictEqual(r.code, 1);
  assert.match(r.err, /changed[\s\S]*show/i);
  assert.strictEqual(m.read('.claude/settings.json'), '{"model":"opus"}');
  assert.strictEqual(m.linear().labels.length, 0);
  assert.match(m.run(['apply', ...ALL]).err, /--plan/);
});

test('a tracker config that does not parse is not touched, and blocks the tracker and the gate', () => {
  const m = machine();
  m.write('purpose-tree.tracker.json', '{oops');
  const { apply } = m.both(ALL);
  assert.deepStrictEqual([states(apply).tracker, states(apply).gate], ['blocked', 'blocked']);
  assert.strictEqual(m.read('purpose-tree.tracker.json'), '{oops');
  assert.strictEqual(m.linear().labels.length, 0);
});

test('an existing tracker config keeps the settings the human made', () => {
  const m = machine();
  m.write('purpose-tree.tracker.json', JSON.stringify({ tracker: 'linear', linear: { project: 'Bookshelf', waiting_label: 'ask', labels: { old: 'root' } } }));
  m.both(['--gate']);
  const c = m.json('purpose-tree.tracker.json').linear;
  assert.strictEqual(c.waiting_label, 'ask');
  assert.strictEqual(c.labels.old, 'root');
  assert.strictEqual(Object.keys(c.labels).length, 4);
});

test('tasks in the repo: the gate has nothing to guard, and says so', () => {
  const m = machine();
  const { apply } = m.both(['--tracker', 'local', '--gate']);
  assert.strictEqual(states(apply).tracker, 'set_up');
  assert.strictEqual(states(apply).gate, 'not_set_up');
  assert.deepStrictEqual(m.json('purpose-tree.tracker.json'), { tracker: 'local' });
  assert.ok(!fs.existsSync(m.file('.claude')));
});

test('no Herdr: the panel is not set up, and the terminal view is named', () => {
  const m = machine({ herdr: false });
  const { apply } = m.both(['--tracker', 'none', '--panel']);
  assert.strictEqual(states(apply).panel, 'yours_to_do');
  assert.match(row(apply, 'panel').detail, /view\.cjs/);
  assert.ok(!fs.existsSync(path.join(m.home, 'Library')) && !fs.existsSync(path.join(m.home, '.config')));
});

test('panel: a data file or a panel something else made is left alone', () => {
  const m = machine();
  const data = path.join(m.app, 'purpose-tree');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'bookshelf.json'), '{"mine":1}');
  let { apply } = m.both(['--tracker', 'none', '--panel']);
  assert.strictEqual(states(apply).refresh, 'blocked');
  assert.match(row(apply, 'refresh').detail, /--name/);
  assert.strictEqual(fs.readFileSync(path.join(data, 'bookshelf.json'), 'utf8'), '{"mine":1}');
  ({ apply } = m.both(['--tracker', 'none', '--panel', '--name', 'shelf']));
  assert.ok(fs.existsSync(path.join(data, 'shelf.json')));

  const n = machine();
  fs.mkdirSync(path.join(n.app, 'mods', 'purpose-tree'), { recursive: true });
  ({ apply } = n.both(['--tracker', 'none', '--panel']));
  assert.strictEqual(states(apply).panel, 'blocked');
  assert.deepStrictEqual(fs.readdirSync(path.join(n.app, 'mods', 'purpose-tree')), []);
  assert.ok(!fs.existsSync(path.join(n.home, 'Library')), 'and no job for a panel that is not ours');
});

const PANEL = ['--tracker', 'none', '--panel'];
const plistOf = (m) => path.join(m.home, 'Library', 'LaunchAgents', 'purpose-tree.bookshelf.plist');
const layout = (m, name, tree) => fs.writeFileSync(path.join(m.app, 'layouts', `${name}.json`), JSON.stringify(tree));
const show = (m, name) => fs.writeFileSync(path.join(m.app, 'current-layout'), name);
const oldPanel = (m) => fs.appendFileSync(path.join(m.app, 'mods', 'purpose-tree', 'main.js'), '// old');
const OWN = { id: 'r', children: [{ id: 'panel-body', children: [] }] };

test('refresh: a job that cannot be loaded is reported and leaves no job file and no record behind', { skip: !MAC }, () => {
  const m = machine();
  const { apply } = m.both(PANEL, { extra: { FAKE_LAUNCHCTL_FAIL: 'plist' } });
  assert.strictEqual(states(apply).refresh, 'failed');
  assert.strictEqual(apply.code, 1);
  assert.deepStrictEqual(fs.readdirSync(path.join(m.home, 'Library', 'LaunchAgents')), []);
  assert.notStrictEqual(m.run(['status']).json.panel.state, 'set_up');
  assert.strictEqual(states(m.both(PANEL).apply).refresh, 'set_up', 'a later run can finish');
});

test('refresh: when a new version of a running job cannot be loaded, the old one runs again', { skip: !MAC }, () => {
  const m = machine();
  m.both(PANEL);
  const before = fs.readFileSync(plistOf(m), 'utf8');
  const { apply } = m.both([], { extra: { SHELL: '/bin/bash', FAKE_LAUNCHCTL_FAIL: '/bin/bash' } });
  assert.strictEqual(states(apply).refresh, 'failed');
  assert.strictEqual(fs.readFileSync(plistOf(m), 'utf8'), before);
  assert.deepStrictEqual(m.launchctl().loaded, ['purpose-tree.bookshelf']);
});

test('refresh: a job file the human made or changed is not replaced', { skip: !MAC }, () => {
  const m = machine();
  fs.mkdirSync(path.dirname(plistOf(m)), { recursive: true });
  fs.writeFileSync(plistOf(m), 'mine');
  assert.strictEqual(states(m.both(PANEL).apply).refresh, 'blocked');
  assert.strictEqual(fs.readFileSync(plistOf(m), 'utf8'), 'mine');

  const n = machine();
  n.both(PANEL);
  const edited = fs.readFileSync(plistOf(n), 'utf8').replace('<integer>900', '<integer>60');
  fs.writeFileSync(plistOf(n), edited);
  assert.strictEqual(states(n.both([]).apply).refresh, 'blocked');
  assert.strictEqual(fs.readFileSync(plistOf(n), 'utf8'), edited);
});

test('refresh: another shell with node somewhere else changes nothing; a version manager\'s per-shell folder is never written', { skip: !MAC }, () => {
  const m = machine();
  const shell = (d) => { const p = path.join(m.top, d); fs.mkdirSync(p, { recursive: true }); fs.symlinkSync(process.execPath, path.join(p, 'node')); return { extra: { PATH: [path.join(m.top, 'bin'), p, '/usr/bin', '/bin'].join(':') } }; };
  m.both(PANEL, shell('a'));
  assert.deepStrictEqual(m.run(['plan'], shell('b')).json.changes, []);
  const n = machine();
  n.both(PANEL, { extra: { PATH: [path.join(n.top, 'bin'), (() => { const p = path.join(n.top, 'fnm_multishells', '1_2', 'bin'); fs.mkdirSync(p, { recursive: true }); fs.symlinkSync(process.execPath, path.join(p, 'node')); return p; })(), '/usr/bin', '/bin'].join(':') } });
  assert.doesNotMatch(fs.readFileSync(plistOf(n), 'utf8'), /fnm_multishells/);
});

test('refresh: a stopped job is out of date, not set up; it is offered again, and --no-panel leaves it', { skip: !MAC }, () => {
  const m = machine();
  m.both(ALL);
  fs.rmSync(plistOf(m));
  fs.writeFileSync(path.join(m.top, 'launchctl.json'), JSON.stringify({ loaded: [], calls: [] }));
  assert.strictEqual(m.run(['status']).json.panel.state, 'out_of_date');
  assert.deepStrictEqual(m.run(['plan']).json.changes.map((c) => c.step), ['refresh']);
  assert.deepStrictEqual(m.run(['plan', '--no-panel']).json.changes, []);
});

test('--no-gate leaves an outdated hook as it is', () => {
  const m = machine();
  m.both(ALL);
  m.write('.claude/settings.json', m.read('.claude/settings.json').replace('|CreateIssue', ''));
  assert.deepStrictEqual(m.run(['plan']).json.changes.map((c) => c.step), ['gate']);
  assert.deepStrictEqual(m.run(['plan', '--no-gate']).json.changes, []);
});

test('refresh: a data file of this project that something else writes is used, not doubled', () => {
  const m = machine();
  m.both(PANEL);
  const n = machine();
  const data = path.join(n.app, 'purpose-tree');
  fs.mkdirSync(data);
  fs.copyFileSync(path.join(m.app, 'purpose-tree', 'bookshelf.json'), path.join(data, 'shop.json'));
  const { apply } = n.both(PANEL);
  assert.strictEqual(apply.code, 0, apply.out);
  assert.strictEqual(row(apply, 'refresh').state, 'already');
  assert.match(row(apply, 'refresh').detail, /shop\.json/);
  assert.deepStrictEqual(fs.readdirSync(data), ['shop.json']);
  assert.ok(!fs.existsSync(path.join(n.home, 'Library')));
  assert.strictEqual(n.run(['status']).json.panel.state, 'set_up');
  fs.utimesSync(path.join(data, 'shop.json'), 1e9, 1e9);
  assert.strictEqual(n.run(['plan', ...PANEL]).json.yours_to_do.find((x) => x.step === 'refresh').step, 'refresh', 'nothing writes it any more');
  assert.strictEqual(n.run(['status']).json.panel.state, 'out_of_date');
});

test('panel: the plan names the layout it changes; another layout or language is another plan', () => {
  const m = machine();
  const p = m.run(['plan', ...PANEL]).json;
  assert.match(p.changes[0].what, /main-purpose-tree[\s\S]*main/);
  assert.notStrictEqual(m.run(['plan', ...PANEL, '--lang', 'zh-TW']).json.id, p.id);
  layout(m, 'own', OWN);
  show(m, 'own');
  const r = m.run(['apply', ...PANEL, '--plan', p.id]);
  assert.strictEqual(r.code, 1);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(m.app, 'layouts', 'own.json'), 'utf8')), OWN);
  assert.match(m.run(['plan', ...PANEL]).json.changes[0].what, /add[\s\S]*your layout own/);
});

test('panel: an update replaces the panel\'s files only, whatever layout is shown, also with a block put in by hand', () => {
  const m = machine();
  m.both(PANEL);
  layout(m, 'own', OWN);
  show(m, 'own');
  oldPanel(m);
  const { plan, apply } = m.both([]);
  assert.deepStrictEqual(plan.json.changes.map((c) => c.step), ['panel']);
  assert.strictEqual(states(apply).panel, 'set_up');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(m.app, 'layouts', 'own.json'), 'utf8')), OWN);
  assert.match(row(apply, 'panel').detail, /main-purpose-tree[\s\S]*own/, 'says where the panel is and what is shown now');

  for (const f of fs.readdirSync(path.join(m.app, 'layouts'))) fs.rmSync(path.join(m.app, 'layouts', f));
  layout(m, 'own', { id: 'r', children: [{ id: 'purpose-tree', type: 'block', content: { mod: 'purpose-tree' } }] });
  oldPanel(m);
  assert.strictEqual(states(m.both([]).apply).panel, 'set_up');
  assert.strictEqual(states(m.both(['--panel', '--lang', 'zh-TW']).apply).panel, 'set_up', 'the language of a block put in by hand');
});

test('panel: Herdr does not answer: blocked, nothing written', () => {
  const m = machine();
  fs.writeFileSync(path.join(m.top, 'bin', 'herdr-app'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const before = snap(m);
  const { apply } = m.both(PANEL);
  assert.strictEqual(states(apply).panel, 'blocked');
  assert.match(row(apply, 'panel').detail, /start Herdr/i);
  assert.deepStrictEqual(snap(m), before);
});

const notifyFile = (m) => path.join(m.home, '.config', 'purpose-tree', 'notify.json');
const recordOf = (m) => path.join(m.home, '.config', 'purpose-tree', 'panel', 'bookshelf.json');
const asJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

test('reminder: one hook next to the gate\'s, in the same file; the plan shows it; the hook runs as the settings have it', () => {
  const m = machine();
  const { plan, apply } = m.both(['--tracker', 'linear', '--project', 'Bookshelf', '--gate', '--remind']);
  const shown = plan.json.changes.find((c) => c.step === 'reminder').add;
  assert.strictEqual(states(apply).reminder, 'set_up');
  const { hooks } = m.json('.claude/settings.json');
  assert.deepStrictEqual([hooks.PreToolUse.length, hooks.SessionStart], [1, [shown]]);
  const { execFileSync } = require('child_process');
  const start = () => execFileSync('/bin/sh', ['-c', shown.hooks[0].command], { cwd: m.dir, encoding: 'utf8', env: { ...process.env, HOME: m.home, CLAUDE_PROJECT_DIR: m.dir } });
  assert.strictEqual(start(), '', 'nothing answered: it says nothing');
  m.write('purpose-tree.work.yaml', 'decisions:\n  - id: "D-1"\n    node: "root"\n    question: "SECRETQ"\n    options:\n      - label: "SECRETA"\n        cost: "SECRETC"\n    answer: "SECRETA"\n    choice: "A"\n    to_take: true\n');
  assert.match(start(), /^[^\n]*D-1[^\n]*\n$/);
  assert.doesNotMatch(start(), /SECRET/, 'the words of a card may come from someone else');
});

test('reminder: its script is gone: repaired by a plain run, left with --no-remind; settings that do not parse are not touched', () => {
  const m = machine();
  m.both(['--tracker', 'none', '--remind']);
  const good = m.read('.claude/settings.json');
  m.write('.claude/settings.json', good.replace(/[^" \\]*(\/purpose-decide\/scripts\/remind\.cjs)/, '/gone$1'));
  assert.notStrictEqual(m.read('.claude/settings.json'), good, 'control');
  assert.strictEqual(m.run(['status']).json.reminder.state, 'out_of_date');
  assert.deepStrictEqual(m.run(['plan', '--no-remind']).json.changes, []);
  assert.strictEqual(states(m.both([]).apply).reminder, 'set_up');
  assert.strictEqual(m.read('.claude/settings.json'), good);
  m.write('.claude/settings.json', '{oops');
  assert.strictEqual(states(m.both(['--remind']).apply).reminder, 'blocked');
  assert.strictEqual(m.read('.claude/settings.json'), '{oops');
});

test('notify: written with the panel; a program of the human\'s own stays; one that is gone is replaced; a broken file is left', () => {
  const m = machine();
  m.both(PANEL);
  const { run } = asJson(notifyFile(m));
  assert.ok(run.length === 2 && run.every((x) => path.isAbsolute(x) && fs.existsSync(x)), run.join(' '));
  const set = (text) => fs.writeFileSync(notifyFile(m), text);
  const own = '{"run":["say","done"]}';
  set(own);
  assert.strictEqual(states(m.both([]).apply).notify, 'already');
  assert.strictEqual(fs.readFileSync(notifyFile(m), 'utf8'), own);
  set(JSON.stringify({ run: [run[0], '/gone/purpose-decide/scripts/notify-herdr.cjs'] }));
  assert.strictEqual(states(m.both([]).apply).notify, 'set_up');
  assert.deepStrictEqual(asJson(notifyFile(m)).run, run);
  set('{oops');
  assert.strictEqual(states(m.both([]).apply).notify, 'blocked');
  assert.strictEqual(fs.readFileSync(notifyFile(m), 'utf8'), '{oops');
});

test('a panel an earlier version set up: a plain run notes where the skills are, and touches the job no more than that', () => {
  const m = machine();
  m.both(PANEL);
  const full = fs.readFileSync(recordOf(m), 'utf8');
  const { skills, ...before } = JSON.parse(full);
  assert.ok(fs.existsSync(path.join(skills, 'purpose-decide', 'scripts', 'decide.cjs')));
  fs.writeFileSync(recordOf(m), JSON.stringify(before) + '\n');
  const calls = MAC ? m.launchctl().calls.filter((c) => c !== 'print').length : 0;
  const { plan, apply } = m.both([]);
  assert.deepStrictEqual(plan.json.changes.map((c) => c.step), ['refresh']);
  assert.strictEqual(states(apply).refresh, MAC ? 'set_up' : 'yours_to_do');
  assert.strictEqual(fs.readFileSync(recordOf(m), 'utf8'), full);
  if (MAC) assert.strictEqual(m.launchctl().calls.filter((c) => c !== 'print').length, calls, 'the job was not loaded again');
});

test('refresh --no-fetch: the data file is written with the last tasks, and no tracker is asked', () => {
  const m = machine();
  m.both(ALL);
  const out = path.join(m.app, 'purpose-tree', 'bookshelf.json');
  const tasks = recordOf(m).replace(/\.json$/, '.tasks.json');
  const last = fs.readFileSync(tasks, 'utf8');
  fs.rmSync(out);
  const refresh = path.join(__dirname, '..', '..', 'purpose-tree', 'adapters', 'views', 'herdr', 'refresh.cjs');
  const r = require('child_process').spawnSync(process.execPath, [refresh, '--no-fetch', '--repo', m.dir, '--out', out, '--tasks', tasks], { cwd: m.top, encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: m.home } });
  assert.deepStrictEqual([r.status, r.stderr], [0, ''], 'without a key: it did not ask');
  assert.strictEqual(asJson(out).sources.tasks.state, 'ok');
  assert.strictEqual(fs.readFileSync(tasks, 'utf8'), last);
});

test('Linear refuses the write (a read-only key): the report says failed and what is left', () => {
  const m = machine({ linear: { readonly: true } });
  const { apply } = m.both(ALL);
  assert.strictEqual(apply.code, 1);
  assert.strictEqual(states(apply).labels, 'failed');
  assert.match(row(apply, 'labels').detail, /write/i);
  noKey(m);
});

test('the wrong project name is told before anything is written; `projects` lists the names there are', () => {
  const m = machine();
  const p = m.run(['plan', '--tracker', 'linear', '--project', 'Bokshelf', '--gate']);
  assert.match(p.json.blocked.find((b) => b.step === 'tracker').why, /Bokshelf/);
  assert.deepStrictEqual(p.json.changes, []);
  assert.deepStrictEqual(m.run(['projects', '--tracker', 'linear']).json.projects, ['Bookshelf']);
  assert.match(m.run(['plan', '--tracker', 'linear']).json.blocked[0].why, /--project/);
});

test('bad arguments are refused', () => {
  const m = machine();
  for (const a of [['plan', '--bogus'], ['plan', '--tracker', 'jira'], ['plan', '--project'], ['plan', '--name', '../x'], ['plan', '--name', 'projects'], ['nope'], []]) assert.strictEqual(m.run(a).code, 1, a.join(' '));
});
