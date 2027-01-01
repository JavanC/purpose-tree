'use strict';
// Run: node --test skills/purpose-tree/tests/herdr-talk.test.cjs
// "Talk": a task or a card that an agent is on gets a button that goes to that agent, and "Back" returns. The agent's
// address comes from the data (view json or a plugin card); the program that does more than focusing is named only in
// a file in the home folder.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { PANEL, panel, open, flat } = require('./panel.cjs');

const mod = (f) => import(path.join(PANEL, f));
const view = (over = {}, tasks = []) => JSON.stringify({
  sources: { tasks: { state: 'ok' } }, decisions: [], to_take: [], ...over,
  nodes: [{ id: 'root', parent: null, purpose: 'why', status: 'active', tasks }],
});

test('the data: a task and a card may name the agent, the view may name where Back goes; bad addresses are dropped', async () => {
  const V = await mod('view-data.js');
  const text = view({ back: 't9', decisions: [{ id: 'D-1', question: 'q', options: [{ label: 'A' }], agent: 't3' }, { id: 'D-2', question: 'q', options: [], agent: '--back' }] },
    [{ id: 'CB-1', title: 'a', state: 'active', agent: 't1a' }, { id: 'CB-2', title: 'b', agent: 'box/t2' }, { id: 'CB-3', title: 'c', agent: '-x; rm' }, { id: 'CB-4', title: 'd' }]);
  const items = V.todayFromViews({ cabin: text }).items;
  assert.deepStrictEqual(items.map((i) => i.agent), ['t1a', 'box/t2', '', '']);
  assert.deepStrictEqual(V.cardsFromView(text, 'cabin').map((c) => c.agent), ['t3', '']);
  assert.strictEqual(V.backFromViews({ a: view(), cabin: text }), 't9');
  assert.strictEqual(V.backFromViews({ a: view({ back: '--x' }) }), '');
});

test('a plugin card may name the agent', async () => {
  const { normalizeCard } = await mod('plugins.js');
  assert.strictEqual(normalizeCard('p', { uid: 'u', title: 't', agent: 't7' }).agent, 't7');
  assert.ok(!('agent' in normalizeCard('p', { uid: 'u', title: 't', agent: '--back' })));
});

test('the program: read from its file, called with the address and one line of topic', async () => {
  const T = await mod('talk.js');
  assert.strictEqual(T.talkRecordOf(null), null, 'no file: the panel only focuses');
  assert.strictEqual(T.talkRecordOf('not json'), false);
  assert.strictEqual(T.talkRecordOf('{"command":"python3","args":[]}'), false, 'an absolute path only');
  assert.strictEqual(T.talkRecordOf('{"command":"/usr/bin/python3","args":[1]}'), false);
  const rec = T.talkRecordOf('{"command":"/usr/bin/python3","args":["/x/go.py"]}');
  assert.deepStrictEqual(T.talkRun(rec, 't1', T.topicOf('CB-1', 'line one\nline two\u0007')), { command: '/usr/bin/python3', args: ['/x/go.py', 't1', '--topic', 'CB-1 line one line two'] });
  assert.ok([...T.topicOf('CB-1', 'x'.repeat(500))].length <= 120);
  assert.deepStrictEqual(T.talkRun(rec, 't1', 'x', 'CB-1').args, ['/x/go.py', 't1', '--task', 'CB-1', '--topic', 'x'], 'the address came from that task');
  assert.deepStrictEqual(T.backRun(rec),{ command: '/usr/bin/python3', args: ['/x/go.py', '--back'] });
});

// The drawn panel, with one task an agent is on, one whose agent is gone, and one with none.
const node = (tickets) => ({ project: 'shop', root: 'root', notes: [], review: {}, nodes: new Map([['root', { id: 'root', parent: null, children: [], purpose: '', status: 'active', manual: [], tickets }]]) });
const tk = (id) => ({ id, title: `title ${id}`, url: '', active: false, state: 'idle', node: 'root', done: false, needsDecision: false, due: '' });
const card = (over) => ({ key: 'view:1', plugin: 'view', uid: '1', id: 'D-1', title: 'q', ticket: '', project: 'shop', text: '', buttons: [{ label: 'A' }], reply: false, note: '', links: [], details: [], state: '', error: '', rev: '', ...over });

async function drawn({ cards = [], items = [], live = ['t1'], focus = null, back = 't9', files = {}, select, missing }) {
  const calls = [];
  const p = await panel({ shop: node([tk('CB-1'), tk('CB-2'), tk('CB-3')]) }, cards, missing);
  globalThis.HERDR = { files, agents: live.map((address) => ({ address })), focused: focus && { terminal: focus }, calls };
  Object.assign(p, { open: 'shop', today: { items }, back, views: { '': { tickets: 'on', scope: 'all', empty: 'on', folds: {} } }, sel: select ?? null, selProj: 'shop' });
  const ids = () => flat(p.render()).filter((x) => x?.args?.id).map((x) => x.args.id[0]);
  const press = async (id) => {
    const el = flat(p.render()).find((x) => x?.args?.id?.[0] === id);
    const jobs = [];
    el.args.on_click[0]({}, { stop_propagation() {}, notify() {}, timer: { after() {} }, spawn: (f) => jobs.push(f({ notify() {}, timer: { after() {} } })) });
    await Promise.all(jobs);
  };
  return { p, ids, press, calls };
}
const items = [{ id: 'CB-1', agent: 't1', flags: [] }, { id: 'CB-2', agent: 't2', flags: [] }];

test('panel: only a task whose agent is there gets the button', async () => {
  const s = await drawn({ items });
  assert.deepStrictEqual(s.ids().filter((i) => i.startsWith('pt-talk-')), ['pt-talk-CB-1'], 'CB-2: agent closed; CB-3: none');
});

test('panel: a card gets it from itself, else from the task it hangs on', async () => {
  const s = await drawn({ items, live: ['t1', 't5'], cards: [card({ ticket: 'CB-1' }), card({ key: 'view:2', uid: '2', id: 'D-2', ticket: 'CB-3', agent: 't5' }), card({ key: 'view:3', uid: '3', id: 'D-3', ticket: 'CB-3' })], select: { node: 'root', ticket: 'CB-1' } });
  assert.ok(s.ids().includes('pc-talk-view:1'));
  s.p.sel = { node: 'root', ticket: 'CB-3' };
  assert.deepStrictEqual(s.ids().filter((i) => i.startsWith('pc-talk-')), ['pc-talk-view:2']);
});

test('panel, Talk: with no program it focuses the agent; with one it runs that and nothing else', async () => {
  const s = await drawn({ items });
  await s.press('pt-talk-CB-1');
  assert.deepStrictEqual(s.calls, [['run', 'agent.focus', { terminal: 't1' }]]);
  const t = await drawn({ items, files: { 'talk.json': '{"command":"/usr/bin/python3","args":["/x/go.py"]}' } });
  await t.press('pt-talk-CB-1');
  assert.deepStrictEqual(t.calls, [['exec', '/usr/bin/python3', ['/x/go.py', 't1', '--task', 'CB-1', '--topic', 'CB-1 title CB-1']]]);
});

test('panel, Talk on a card: the task is named only when the address came from it', async () => {
  const files = { 'talk.json': '{"command":"/usr/bin/python3","args":[]}' };
  const s = await drawn({ items, files, live: ['t1', 't5'], cards: [card({ ticket: 'CB-1' }), card({ key: 'view:2', uid: '2', id: 'D-2', ticket: 'CB-1', agent: 't5' })], select: { node: 'root', ticket: 'CB-1' } });
  await s.press('pc-talk-view:1');
  await s.press('pc-talk-view:2');
  assert.deepStrictEqual(s.calls.map((c) => c[2]), [['t1', '--task', 'CB-1', '--topic', 'D-1 q'], ['t5', '--topic', 'D-2 q']]);
});

test('panel: Back shows only while an agent other than that one is in front', async () => {
  for (const [focus, want] of [['t1', true], ['t9', false], ['t4', false], [null, false]]) {
    const s = await drawn({ items, live: ['t1', 't9'], focus });
    assert.strictEqual(s.ids().includes('pt-back'), want, `focused ${focus}`);
  }
  assert.ok(!(await drawn({ items, focus: 't1', back: '' })).ids().includes('pt-back'), 'the data names no way back');
  const s = await drawn({ items, live: ['t1', 't9'], focus: 't1' });
  await s.press('pt-back');
  assert.deepStrictEqual(s.calls, [['run', 'agent.focus', { terminal: 't9' }]]);
});

test('panel: a Herdr without agents, focused or nextCommand still opens, only without Talk and Back', async () => {
  for (const missing of [['agents', 'focused', 'nextCommand'], ['agents'], ['focused'], ['nextCommand']]) {
    const s = await drawn({ items, live: ['t1', 't9'], focus: 't1', missing, cards: [card({ ticket: 'CB-1' })], select: { node: 'root', ticket: 'CB-1' } });
    const ids = s.ids();
    assert.ok(ids.some((i) => i.startsWith('pcx-') || i.startsWith('pco-')), `the card is still drawn, without ${missing}`);
    assert.deepStrictEqual(ids.filter((i) => /^(pt-talk|pc-talk|pt-back)/.test(i)), [], `without ${missing}`);
    const host = { spaces: [], files: { 'cabin.json': view({ back: 't9' }) }, store: {}, calls: [], missing };
    const p = await open(host);
    assert.ok(flat(p.render()).length > 1, `init, load and render run without ${missing}`);
  }
});

test('panel: a program that fails says why', async () => {
  const s = await drawn({ items, files: { 'talk.json': '{"command":"/usr/bin/python3","args":[]}' } });
  globalThis.HERDR.result = { code: 1, stdout: '', stderr: 'the agent is gone\n' };
  await s.press('pt-talk-CB-1');
  assert.match(s.p.err, /the agent is gone/);
});

test('panel: the key command "back" goes back', async () => {
  let give;
  const host = { spaces: [], files: { 'cabin.json': view({ back: 't9' }) }, store: {}, agents: [], calls: [], command: new Promise((r) => { give = r; }) };
  await open(host);
  give('back');
  await new Promise((r) => setTimeout(r, 20));
  assert.deepStrictEqual(host.calls, [['run', 'agent.focus', { terminal: 't9' }]]);
});
