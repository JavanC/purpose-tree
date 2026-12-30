'use strict';
// The herdr panel's three buttons (Fold/Open, Today/Near/All, Lean/Full): one setting per space, for both tabs and every
// project. What the buttons say and what the trees list must agree. Drives the drawn panel: its clicks, its rows, its words.
const test = require('node:test');
const assert = require('node:assert');
const { flat, open } = require('./panel.cjs');

const task = (id, due) => ({ id, title: id, state: 'idle', due });
const NEAR = '2020-01-01', FAR = '2099-01-01';
// root > a (one near task, one far) > a1 (one near), b (one far), c (none)
const tree = (k) => JSON.stringify({ sources: {}, nodes: [{ id: 'root', parent: null, purpose: 'r' },
  { id: `${k}a`, parent: 'root', purpose: 'a', tasks: [task(`${k}-1`, NEAR), task(`${k}-2`, FAR)] },
  { id: `${k}a1`, parent: `${k}a`, purpose: 'a1', tasks: [task(`${k}-4`, NEAR)] },
  { id: `${k}b`, parent: 'root', purpose: 'b', tasks: [task(`${k}-3`, FAR)] },
  { id: `${k}c`, parent: 'root', purpose: 'c' }] });
const files = { 'shop.json': tree('S'), 'wiki.json': tree('W'), 'blog.json': tree('B'),
  'projects.json': JSON.stringify({ projects: [{ slug: 'blog', tab: 'personal' }] }) }; // shop and wiki: the Work tab
const spaces = (active, all = ['s1', 's2']) => all.map((id) => ({ id, name: id, active: id === active, tabs: [] }));
const host = (store = {}) => ({ spaces: spaces('s1'), files, store: { project: 'shop', ...store } });

const cx = { notify() {}, stop_propagation() {}, spawn() {}, timer: { after() {} } };
const els = (p) => flat(p.render()).filter((x) => x?.args?.id);
const click = (p, id) => {
  const el = els(p).find((x) => x.args.id[0] === id && x.args.on_click);
  assert.ok(el, `${id} is on the panel`);
  el.args.on_click[0]({}, cx);
};
const press = (p, ...keys) => keys.forEach((k) => click(p, `pt-sw-${k}`));
const buttons = (p) => els(p).filter((x) => x.args.id[0].startsWith('pt-sw-')).map((x) => x.kids[0]).join(' ');
const rows = (p) => els(p).map((x) => /^pt-(?:n|tr)-(.*)$/.exec(x.args.id[0])?.[1]).filter(Boolean).join(' ');
const counts = (p) => ['work', 'personal'].map((t) => els(p).find((x) => x.args.id[0] === `pt-tab-${t}`).kids[1]?.kids[0] ?? '0').join(' ');
const look = (p) => [buttons(p), rows(p)];

const START = ['Fold Near Lean', 'Sa Sa1'];
const EVERYTHING = 'Sa Sa1 S-4 S-1 S-2 Sb S-3 Sc';
const as = (k, s) => s.replaceAll('S', k);

test('buttons: the other tab and the other project say the same, and their trees match', async () => {
  const p = await open(host());
  assert.deepStrictEqual(look(p), START);
  assert.strictEqual(counts(p), '4 2');
  press(p, 'tickets', 'scope', 'empty');
  assert.deepStrictEqual(look(p), ['Open All Full', EVERYTHING]);
  assert.strictEqual(counts(p), '8 4', 'both tabs count the same range');
  click(p, 'pt-tab-personal');
  assert.deepStrictEqual(look(p), ['Open All Full', as('B', EVERYTHING)]);
  press(p, 'scope', 'empty');
  assert.deepStrictEqual(look(p), ['Open Today Lean', 'Ba Ba1 B-4 B-1']);
  click(p, 'pt-tab-work');
  assert.deepStrictEqual(look(p), ['Open Today Lean', 'Sa Sa1 S-4 S-1']);
  click(p, 'pt-p-wiki');
  assert.deepStrictEqual(look(p), ['Open Today Lean', 'Wa Wa1 W-4 W-1']);
  press(p, 'tickets');
  click(p, 'pt-p-shop');
  assert.deepStrictEqual(look(p), ['Fold Today Lean', 'Sa Sa1']);
});

test('buttons: another space keeps its own, trees included; a space never used starts at Fold, Near, Lean', async () => {
  const h = host(), p = await open(h);
  press(p, 'tickets', 'scope', 'empty');
  h.spaces = spaces('s2');
  assert.deepStrictEqual(look(p), START);
  press(p, 'empty');
  click(p, 'pt-dot-Sa');
  assert.deepStrictEqual(look(p), ['Fold Near Full', 'Sa Sb Sc']);
  h.spaces = spaces('s1');
  assert.deepStrictEqual(look(p), ['Open All Full', EVERYTHING], 'neither the buttons nor the fold of the other space');
  h.spaces = spaces('s3', ['s1', 's2', 's3']);
  assert.deepStrictEqual(look(p), START);
});

test('buttons: they are the same after a restart, in each space', async () => {
  const h = host();
  let p = await open(h);
  press(p, 'tickets', 'scope');
  h.spaces = spaces('s2');
  press(p, 'empty');
  p = await open(h);
  assert.deepStrictEqual(look(p), ['Fold Near Full', 'Sa Sa1 Sb Sc']);
  h.spaces = spaces('s1');
  assert.deepStrictEqual(look(p), ['Open All Lean', 'Sa Sa1 S-4 S-1 S-2 Sb S-3']);
});

test('buttons: what one click folded, listed or closed stays, in its project, also after a restart; Fold/Open starts over in every project', async () => {
  const h = host();
  let p = await open(h);
  click(p, 'pt-dot-Sa');
  assert.strictEqual(rows(p), 'Sa');
  click(p, 'pt-p-wiki');
  assert.strictEqual(rows(p), 'Wa Wa1');
  click(p, 'pt-p-shop');
  press(p, 'scope');
  assert.strictEqual(rows(p), 'Sa Sb', 'another range keeps the fold');
  p = await open(h);
  assert.deepStrictEqual(look(p), ['Fold All Lean', 'Sa Sb']);
  click(p, 'pt-p-wiki');
  press(p, 'tickets');
  click(p, 'pt-p-shop');
  assert.deepStrictEqual(look(p), ['Open All Lean', 'Sa Sa1 S-4 S-1 S-2 Sb S-3'], 'pressed in the other project');
  click(p, 'pt-n-Sb'); click(p, 'pt-n-Sb'); // selects it, then closes its tasks
  assert.strictEqual(rows(p), 'Sa Sa1 S-4 S-1 S-2 Sb');
  p = await open(h);
  assert.strictEqual(rows(p), 'Sa Sa1 S-4 S-1 S-2 Sb');
});

test('buttons: with Lean on, the dot lists the purposes left out; that stays after a restart, and Lean/Full starts over', async () => {
  const files = { 'shop.json': JSON.stringify({ sources: {}, nodes: [{ id: 'root', parent: null, purpose: 'r' }, { id: 'a', parent: 'root', purpose: 'a', tasks: [task('S-1', NEAR)] }, { id: 'quiet', parent: 'a', purpose: 'q' }] }) };
  const h = { ...host(), files };
  let p = await open(h);
  assert.strictEqual(rows(p), 'a');
  click(p, 'pt-dot-a');
  assert.deepStrictEqual(look(p), ['Fold Near Lean', 'a quiet']);
  p = await open(h);
  assert.deepStrictEqual(look(p), ['Fold Near Lean', 'a quiet']);
  press(p, 'empty', 'empty');
  assert.deepStrictEqual(look(p), ['Fold Near Lean', 'a']);
});

test('buttons: a task that comes in later is listed when they say Open', async () => {
  const h = host();
  let p = await open(h);
  press(p, 'tickets');
  h.files = { ...files, 'shop.json': files['shop.json'].replaceAll(FAR, NEAR) };
  p = await open(h);
  assert.deepStrictEqual(look(p), ['Open Near Lean', 'Sa Sa1 S-4 S-1 S-2 Sb S-3']);
});

// Up to 12/2026 the buttons were saved per project, under `views`, with the folds of all spaces beside them.
const OLD = { views: JSON.stringify({ shop: { tickets: true, scope: 'all', empty: true }, wiki: { tickets: false, scope: 'today', empty: false } }),
  collapsed: JSON.stringify({ shop: ['Sa'], wiki: [] }), hideEmpty: JSON.stringify({ shop: [], wiki: ['root', 'Wa'] }), tkOpen: JSON.stringify({ shop: ['Sa', 'Sa1', 'Sb'], wiki: [] }) };

test('buttons: the old record is taken over once: every space there is starts as the project that was open last', async () => {
  const h = host(OLD);
  let p = await open(h);
  const was = ['Open All Full', 'Sa Sb S-3 Sc'];
  assert.deepStrictEqual(look(p), was);
  click(p, 'pt-p-wiki');
  assert.strictEqual(buttons(p), 'Open All Full');
  click(p, 'pt-p-shop');
  h.spaces = spaces('s2');
  assert.deepStrictEqual(look(p), was);
  h.spaces = spaces('s1');
  press(p, 'scope');
  p = await open(h);
  assert.strictEqual(buttons(p), 'Open Today Full', 'the old record does not come back');
  h.spaces = spaces('s3', ['s1', 's2', 's3']);
  assert.deepStrictEqual(look(p), START, 'a space opened later');
});

test('buttons: when the project that was open last is gone, the old record of one still here is taken', async () => {
  const p = await open(host({ ...OLD, project: 'gone' }));
  assert.strictEqual(buttons(p), 'Open All Full');
});

test('buttons: right after the old record is taken over, a press or a fold in one space does not show in another', async () => {
  const h = host(OLD), p = await open(h);
  p.render();
  h.spaces = spaces('s2');
  const was = look(p);
  h.spaces = spaces('s1');
  click(p, 'pt-dot-Sa');
  press(p, 'scope', 'empty');
  h.spaces = spaces('s2');
  assert.deepStrictEqual(look(p), was);
});

test('buttons: with no space open yet, a press works and the old record still reaches the first space', async () => {
  const h = { ...host(OLD), spaces: [] };
  let p = await open(h);
  press(p, 'scope');
  assert.strictEqual(buttons(p), 'Open Today Full');
  h.spaces = spaces('s1');
  assert.strictEqual(buttons(p), 'Open Today Full');
  p = await open(h);
  assert.strictEqual(buttons(p), 'Open Today Full');
});

test('buttons: a space whose id is a project name does not get that project\'s old record', async () => {
  const h = { ...host({ ...OLD, project: 'wiki' }), spaces: spaces('shop', ['shop']) };
  assert.strictEqual(buttons(await open(h)), 'Fold Today Lean');
});

test('buttons: older records count too: the far switch, and folds from before the buttons', async () => {
  const at = async (store) => buttons(await open(host(store)));
  assert.strictEqual(await at({ views: '{"shop":{"tickets":false,"far":true,"empty":false}}' }), 'Fold All Lean');
  assert.strictEqual(await at({ collapsed: '{"shop":[]}', hideEmpty: '{"shop":[]}' }), 'Fold Near Full');
  assert.strictEqual(await at({ collapsed: '{"shop":[]}', hideEmpty: '{"shop":["root"]}', tkOpen: '{"shop":["Sa"]}' }), 'Open Near Lean');
});

test('buttons: a broken record, old or new, is Fold, Near, Lean', async () => {
  for (const bad of ['{', '[]', 'null', '3', '{"shop":5}', '{"shop":{"tickets":"x","scope":"week","empty":1}}']) assert.deepStrictEqual(look(await open(host({ views: bad }))), START, `views ${bad}`);
  for (const bad of ['{', '[]', 'null', '3', '{"s1":5}', '{"s1":{"tickets":"x","scope":"week","empty":1,"folds":[]}}', '{"s1":{"folds":{"shop":3,"wiki":{"collapsed":"Wa"}}}}']) {
    assert.deepStrictEqual(look(await open(host({ ...OLD, spaceViews: bad }))), START, `spaceViews ${bad}`);
  }
  const s1 = { tickets: true, scope: 'all', empty: false };
  assert.strictEqual(buttons(await open(host({ spaceViews: JSON.stringify({ s1, s2: 5 }) }))), 'Open All Lean', 'control: a good one is read, next to a broken one');
});

test('buttons: the layout\'s `far` shows every task and is not saved', async () => {
  const h = host();
  let p = await open({ ...h, props: { far: true } });
  assert.strictEqual(buttons(p), 'Fold All Lean');
  press(p, 'tickets');
  p = await open(h);
  assert.strictEqual(buttons(p), 'Open Near Lean');
  p = await open({ ...h, props: { far: true } });
  press(p, 'scope', 'scope');
  p = await open(h);
  assert.strictEqual(buttons(p), 'Open Today Lean', 'counted from Near, not from the All it showed');
});
