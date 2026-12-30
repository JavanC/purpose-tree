'use strict';
// Run: node --test skills/purpose-plant/tests/setup-labels.test.cjs
// The setup keeps the tracker's labels in line with the tree: it shows what it would make, rename and remove,
// does it only for the plan the human agreed to, and says plainly what is left when the tracker says no.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawnSync } = require('child_process');
const { machine, files, KEY, TREE } = require('./fakes.cjs');

const SKILLS = path.join(__dirname, '..', '..');

const ASANA = ['--tracker', 'asana', '--project', '123'];
const LINEAR = ['--tracker', 'linear', '--project', 'Bookshelf'];
const CONFIG = 'purpose-tree.tracker.json';
const change = (r, step) => r.json.changes.find((c) => c.step === step);
const row = (r, step) => r.json.report.find((x) => x.step === step);
const RENAMED = TREE.replace('id: reading_list', 'id: lists');
const REMOVED = TREE.slice(0, TREE.indexOf('    - id: reading_list'));

test('asana: nothing is written before the human agrees; then the field, its options and the config are, and the token is nowhere', () => {
  const m = machine({ asana: {} });
  const snap = () => { const f = files(m.top); delete f['launchctl.json']; return f; }; // without the stand-in's own call log
  const before = snap();
  const p = m.run(['plan', ...ASANA, '--gate']);
  assert.deepStrictEqual(change(p, 'labels').create, ['Purpose (single-select field, in this project only)', 'root', 'search_works', 'reading_list']);
  assert.strictEqual(m.run(['apply', ...ASANA, '--gate']).code, 1, 'no plan named');
  assert.strictEqual(m.run(['apply', ...ASANA, '--gate', '--plan', 'other']).code, 1, 'another plan');
  assert.deepStrictEqual(snap(), before);
  const r = m.run(['apply', ...ASANA, '--gate', '--plan', p.json.id]);
  assert.strictEqual(r.code, 0, r.out + r.err);
  assert.deepStrictEqual(r.json.report.map((x) => [x.step, x.state]), [['tree', 'already'], ['labels', 'set_up'], ['tracker', 'set_up'], ['gate', 'set_up'], ['reminder', 'not_set_up'], ['panel', 'not_set_up']]);
  assert.deepStrictEqual(m.json(CONFIG).asana.options, { o1: 'root', o2: 'search_works', o3: 'reading_list' });
  assert.deepStrictEqual(m.run(['plan', ...ASANA, '--gate']).json.changes, [], 'again: nothing to do');
  for (const o of m.outputs) assert.ok(!o.includes(KEY));
  for (const [f, t] of Object.entries(files(m.top))) if (!/^(preload\.cjs|home\/\.profile)$/.test(f)) assert.ok(!t.includes(KEY), f);
});

test('asana: when it says no, the rest is set up and the report says what is left by hand and why', () => {
  for (const [refuse, why] of [[402, /plan of this Asana workspace/], [403, /not allowed/]]) {
    const m = machine({ asana: { refuse } });
    const { apply } = m.both([...ASANA, '--gate']);
    assert.strictEqual(apply.code, 0, apply.out);
    assert.strictEqual(row(apply, 'labels').state, 'yours_to_do');
    assert.match(row(apply, 'labels').detail, why);
    assert.match(row(apply, 'labels').detail, /root, search_works, reading_list/);
    assert.strictEqual(row(apply, 'tracker').state, 'set_up');
    assert.strictEqual(m.json(CONFIG).asana.project, '123');
    assert.strictEqual(m.asana().writes.length, 1);
  }
});

test('asana: a field made for the whole workspace: failed, and neither the config nor the gate that reads it is written', () => {
  const m = machine({ asana: { global: true } });
  const { apply } = m.both([...ASANA, '--gate']);
  assert.strictEqual(apply.code, 1);
  for (const step of ['labels', 'tracker', 'gate']) assert.strictEqual(row(apply, step).state, 'failed', step);
  assert.match(row(apply, 'labels').detail, /whole workspace/);
  assert.deepStrictEqual([m.json(CONFIG), m.json('.claude/settings.json')], [null, null]);
});

test('asana: when nothing can be read any more after the writing, the report still says what happened to the labels', () => {
  for (const global of [true, false]) {
    const m = machine({ asana: { global, breaks: true } });
    const { apply } = m.both([...ASANA, '--gate']);
    assert.strictEqual(apply.code, 1);
    assert.strictEqual(apply.json.report.filter((x) => x.step === 'labels').length, 1);
    assert.strictEqual(row(apply, 'labels').state, 'failed');
    assert.match(row(apply, 'labels').detail, global ? /for the whole workspace[\s\S]*Look in Asana/ : /4 of 4 done, then: Asana: HTTP 500/);
    // Asana said "this project alone" in the answer to the write: that is enough for the config, and the ids are in it.
    assert.deepStrictEqual(m.json(CONFIG) && m.json(CONFIG).asana.options, global ? null : { o1: 'root', o2: 'search_works', o3: 'reading_list' });
    assert.strictEqual(m.json('.claude/settings.json') === null, global);
  }
});

const issue = { identifier: 'BK-7', title: 'Sort the list', label: 'l4', project: { id: 'p1', name: 'Bookshelf' } };

test('a purpose renamed in the tree: first a question that names its tasks, then the label is renamed', () => {
  const m = machine({ linear: { issues: [issue] } });
  m.both(LINEAR);
  m.write('purpose-tree.yaml', RENAMED);
  const ask = m.run(['plan']).json;
  const old = ask.yours_to_do.find((x) => x.step === 'old_labels').detail;
  assert.match(old, /"reading_list"[\s\S]*1 task[\s\S]*BK-7[\s\S]*--rename reading_list=[\s\S]*--remove reading_list/);
  const { plan, apply } = m.both(['--rename', 'reading_list=lists']);
  assert.deepStrictEqual(change(plan, 'labels').rename, [{ from: 'reading_list', to: 'lists', tasks: ['BK-7 Sort the list'] }]);
  assert.strictEqual(change(plan, 'labels').create, undefined);
  assert.strictEqual(apply.code, 0, apply.out);
  assert.strictEqual(row(apply, 'labels').state, 'set_up');
  assert.strictEqual(row(apply, 'old_labels'), undefined);
  assert.deepStrictEqual(m.linear().labels.map((l) => l.name), ['Purpose', 'root', 'search_works', 'lists']);
  assert.strictEqual(m.json(CONFIG).linear.labels.l4, 'lists');
});

test('a purpose that left the tree: its label goes when no task has it, and is kept with the reason when one does', () => {
  for (const [issues, gone] of [[[], true], [[issue], false]]) {
    const m = machine({ linear: { issues } });
    m.both(LINEAR);
    m.write('purpose-tree.yaml', REMOVED);
    const { plan, apply } = m.both(['--remove', 'reading_list']);
    if (gone) {
      assert.deepStrictEqual(change(plan, 'labels').remove, ['reading_list']);
      assert.strictEqual(apply.code, 0, apply.out);
    } else assert.match(plan.json.blocked.find((b) => b.step === 'tracker').why, /1 task has it \(BK-7/);
    assert.strictEqual(Boolean(m.linear().labels.find((l) => l.name === 'reading_list').retiredAt), gone);
    assert.strictEqual('l4' in m.json(CONFIG).linear.labels, !gone);
    if (!gone) continue;
    m.write('purpose-tree.yaml', TREE); // the purpose is back
    const back = m.both([]);
    assert.deepStrictEqual(change(back.plan, 'labels').create, ['reading_list (restored; it has no project name on it, so other projects may use it too)']);
    assert.strictEqual(back.apply.code, 0, back.apply.out);
    assert.strictEqual(m.json(CONFIG).linear.labels.l4, 'reading_list');
    assert.strictEqual(m.linear().labels.length, 4, 'restored, not made again');
  }
});

test('two projects in one group: after this one renamed or removed its label, the plain one of the other is not taken for it', () => {
  const inGroup = (id, name) => ({ id, name, isGroup: false, parent: { id: 'g' }, team: { id: 't1' } });
  for (const [args, tree, name] of [[['--rename', 'reading_list=lists'], RENAMED, 'lists·bookshelf'], [['--remove', 'reading_list'], REMOVED, 'reading_list·bookshelf']]) {
    for (const issues of [[], [{ identifier: 'SH-1', title: 'Stock', label: 'x', project: { id: 'p2', name: 'Shop' } }]]) {
      const labels = [{ ...inGroup('g', 'Purpose'), isGroup: true, parent: null }, inGroup('r', 'root'), inGroup('s', 'search_works'), inGroup('b', 'reading_list·bookshelf'), inGroup('x', 'reading_list')];
      const m = machine({ linear: { labels, issues } });
      m.both(LINEAR);
      m.write('purpose-tree.yaml', tree);
      const { apply } = m.both(args);
      assert.strictEqual(apply.code, 0, apply.out);
      assert.deepStrictEqual([row(apply, 'labels').state, row(apply, 'tracker').state], ['set_up', 'set_up']);
      assert.match(row(apply, 'unlisted_labels').detail, /does not list "reading_list"[\s\S]*left as it is[\s\S]*change it in the tracker/);
      const after = Object.fromEntries(m.linear().labels.map((l) => [l.id, l]));
      assert.deepStrictEqual(after.x, labels[4], 'the other project\'s');
      assert.strictEqual(after.b.name, name);
      assert.strictEqual(Boolean(after.b.retiredAt), args[0] === '--remove');
      // The same again, by hand: still nothing to do with the other one's.
      const again = m.both(args);
      assert.strictEqual(again.plan.json.changes.length, 0);
      assert.strictEqual(again.apply.code, 0, again.apply.out);
      assert.deepStrictEqual(m.linear().labels.find((l) => l.id === 'x'), labels[4]);
    }
  }
});

test('github: from nothing to a task in the view: the setup makes the labels and the gate, the hook blocks an issue with no purpose, and the snapshot has the one with a purpose', () => {
  const issue = (number, name) => ({ number, title: `i ${number}`, state: 'open', labels: [{ name }], html_url: `https://github.com/acme/shelf/issues/${number}` });
  const m = machine({ github: { issues: [issue(1, 'search_works'), issue(2, 'bug'), { ...issue(3, 'search_works'), pull_request: {} }] } });
  const { plan, apply } = m.both(['--tracker', 'github', '--project', 'acme/shelf', '--gate']);
  assert.match(change(plan, 'gate').what, /^add 2 hooks to /, 'the preview counts the hook for gh');
  assert.deepStrictEqual(change(plan, 'labels').create, ['root', 'search_works', 'reading_list']);
  assert.strictEqual(apply.code, 0, apply.out + apply.err);
  assert.deepStrictEqual(['labels', 'tracker', 'gate'].map((s) => row(apply, s).state), ['set_up', 'set_up', 'set_up']);
  assert.match(row(apply, 'gate').check.result, /no purpose was blocked, one with a purpose was let through/);
  assert.deepStrictEqual(m.json(CONFIG).github, { project: 'acme/shelf', labels: { 1: 'root', 2: 'search_works', 3: 'reading_list' } });
  assert.deepStrictEqual(m.run(['plan', '--gate']).json.changes, [], 'again: nothing to do');
  const node = (...args) => spawnSync(process.execPath, args, { cwd: m.dir, env: m.env, encoding: 'utf8' });
  const snap = node(path.join(SKILLS, 'purpose-work', 'scripts', 'snapshot.cjs'), '--out', 'tasks.json');
  assert.strictEqual(snap.status, 0, snap.stderr);
  const view = JSON.parse(node(path.join(SKILLS, 'purpose-tree', 'adapters', 'views', 'cli', 'view.cjs'), '--tasks', 'tasks.json', '--json', '--all').stdout);
  assert.deepStrictEqual(view.nodes.find((n) => n.id === 'search_works').tasks.map((t) => t.id), ['GH-1']);
  assert.deepStrictEqual(view.unbound.map((t) => t.id), ['GH-2']);
  for (const t of [...m.outputs, snap.stdout + snap.stderr, ...['tasks.json', CONFIG, '.claude/settings.json'].map(m.read)]) assert.ok(!t.includes(KEY));
});

test('--rename and --remove: a wrong form is refused; without a key or a tracker they are not silently dropped', () => {
  const m = machine({ key: false });
  assert.match(m.run(['plan', '--rename', 'a']).err, /old=new/);
  assert.match(JSON.stringify(m.run(['plan', ...LINEAR, '--remove', 'x']).json.yours_to_do), /nothing was renamed or removed/i);
  assert.match(JSON.stringify(m.run(['plan', '--remove', 'x']).json.blocked), /--remove/);
});
