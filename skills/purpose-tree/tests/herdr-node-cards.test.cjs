'use strict';
// Run: node --test skills/purpose-tree/tests/herdr-node-cards.test.cjs
// A plugin card with no task in a tree may name a purpose (`node`): it hangs under that purpose, can be opened and answered there.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const { PANEL, flat, panel } = require('./panel.cjs');
const mod = (f) => import(path.join(PANEL, f));

async function doc(slug, tasks = {}) {
  const { docFromView } = await mod('view-data.js');
  const node = (id, parent) => ({ id, parent, purpose: `why ${id}`, status: 'active', tasks: (tasks[id] ?? []).map((t) => ({ id: t, title: t, state: 'idle', due: '2020-01-01' })) });
  const r = docFromView(JSON.stringify({ sources: {}, nodes: [node('root', null), node('a', 'root'), node('b', 'a'), node('c', 'root')] }), slug);
  assert.ok(r.doc, r.err);
  return r.doc;
}
const card = (id, over = {}) => ({ key: `p:${id}`, plugin: 'p', uid: id, id, title: `q ${id}`, text: '', ticket: '', project: '', fallback: [], unplaced: '', node: '', nodeProject: '', buttons: [{ label: 'A', desc: '', star: false }], details: [], links: [], ...over });
const ids = (cs) => cs.map((c) => c.id);
const byNode = (g) => [...g.byNode].map(([k, v]) => [k, ids(v)]);
const elementIds = (el) => flat(el).map((x) => x?.args?.id?.[0]).filter(Boolean);
const click = (p, id) => flat(p.render()).find((x) => x?.args?.id?.[0] === id).args.on_click[0]({}, { notify() {}, stop_propagation() {} });

test('a plugin card keeps node and nodeProject; junk is dropped', async () => {
  const { pluginCards } = await mod('plugins.js');
  const [a, b] = pluginCards({ x: { at: 1, cards: [{ uid: 'u1', title: 't', node: 'a', nodeProject: 'shop' }, { uid: 'u2', title: 't', node: 3 }] } }, 1);
  assert.deepStrictEqual([a.node, a.nodeProject, 'node' in b], ['a', 'shop', false]);
});

test('grouping: node cards go under the purpose; a task on the tree wins; what names no purpose stays in the list below', async () => {
  const { groupCards, parseNames } = await mod('logic.js');
  const docs = { shop: await doc('shop', { a: ['SH-1'] }), blog: await doc('blog') };
  const names = parseNames(JSON.stringify({ projects: [{ slug: 'shop', aliases: ['Storefront'] }] }));
  const g = groupCards([
    card('D1', { node: 'b', nodeProject: 'Storefront' }),
    card('D2', { node: 'b', project: 'blog' }),
    card('D3', { node: 'c', project: 'Company IT', fallback: ['shop'] }),
    card('D4', { node: 'a', nodeProject: 'shop', ticket: 'SH-1' }),
    card('D5', { node: 'b', ticket: 'ZZ-9', project: 'shop' }),
    card('D6', { node: 'nowhere', project: 'shop' }),
    card('D7', { node: 'a' }),
    card('D8', { project: 'shop' }),
  ], docs, undefined, names);
  assert.deepStrictEqual(byNode(g), [['shop|b', ['D1', 'D5']], ['blog|b', ['D2']], ['shop|c', ['D3']]]);
  assert.deepStrictEqual([...g.byTicket].map(([k, v]) => [k, ids(v)]), [['shop|SH-1', ['D4']]]);
  assert.deepStrictEqual([...g.orphans].map(([k, v]) => [k, ids(v)]), [['shop', ['D6', 'D8']]]);
  assert.deepStrictEqual(ids(g.stray), ['D7'], 'two trees have "a" and the card says neither: not guessed');
});

test('grouping: a purpose only one tree has needs no project; a stated project that lacks it is not overridden', async () => {
  const { groupCards } = await mod('logic.js');
  const { docFromView } = await mod('view-data.js');
  const only = docFromView(JSON.stringify({ sources: {}, nodes: [{ id: 'root', parent: null, purpose: 'r' }, { id: 'zed', parent: 'root', purpose: 'z' }] }), 'solo').doc;
  const docs = { shop: await doc('shop'), solo: only };
  const g = groupCards([card('D1', { node: 'zed' }), card('D2', { node: 'zed', nodeProject: 'shop' })], docs);
  assert.deepStrictEqual(byNode(g), [['solo|zed', ['D1']]]);
  assert.deepStrictEqual(ids(g.stray), ['D2']);
});

test('panel: the purpose with a card is drawn though it has no task, red with the card number; selecting it shows the card', async () => {
  const p = await panel({ shop: await doc('shop', { c: ['SH-1'] }) }, [card('D1', { node: 'b', nodeProject: 'shop' })]);
  Object.assign(p, { open: 'shop', cur: 'shop', views: { '': { tickets: true, scope: 'near', empty: false, folds: {} } } });
  let drawn = p.render();
  assert.ok(elementIds(drawn).includes('pt-r-b'), 'branch view would hide an empty purpose; one with a card is kept');
  const words = (el) => flat(el).filter((x) => typeof x === 'string');
  assert.ok(words(drawn).includes('D1 b'), 'the card number is on the row');
  assert.ok(!elementIds(drawn).includes('pc-p:D1'), 'closed until selected');
  click(p, 'pt-n-b');
  assert.deepStrictEqual(p.sel, { node: 'b' });
  drawn = p.render();
  assert.ok(elementIds(drawn).includes('pc-p:D1'), 'the card and its buttons are under the purpose');
  click(p, 'pt-n-b');
  assert.strictEqual(p.sel, null);
});

test('panel: a root card opens under the project row', async () => {
  const p = await panel({ shop: await doc('shop') }, [card('D1', { node: 'root', nodeProject: 'shop' })]);
  Object.assign(p, { open: 'shop', cur: 'shop', views: { '': { tickets: true, scope: 'near', empty: false, folds: {} } } });
  p.render();
  p.sel = { node: 'root' };
  assert.ok(elementIds(p.render()).includes('pc-p:D1'));
  assert.deepStrictEqual([byNode(p.group), p.group.orphans.size], [[['shop|root', ['D1']]], 0], 'under the project row, not in the list below');
});

test('panel: clicking a red purpose above a purpose with a card goes to that card, also through folded rows', async () => {
  const p = await panel({ shop: await doc('shop', { c: ['SH-1'] }) }, [card('D1', { node: 'b', nodeProject: 'shop' })]);
  Object.assign(p, { open: 'shop', cur: 'shop', views: { '': { tickets: true, scope: 'near', empty: false, folds: { shop: { collapsed: ['a'] } } } } });
  p.render();
  click(p, 'pt-n-a');
  assert.deepStrictEqual(p.sel, { node: 'b', ticket: undefined });
  assert.ok(elementIds(p.render()).includes('pc-p:D1'), 'the fold is opened and the card is on screen');
  click(p, 'pt-n-a');
  assert.strictEqual(p.sel, null);
});

test('panel: clicking a tab or the red project walks to purpose cards as it does to task cards', async () => {
  const p = await panel({ shop: await doc('shop', { c: ['SH-1'] }) }, [card('D1', { node: 'b', nodeProject: 'shop' }), card('D2', { ticket: 'SH-1' })]);
  p.openTab('work', 's1', { notify() {} });
  assert.deepStrictEqual([p.open, p.sel], ['shop', { node: 'b', ticket: undefined }]);
  p.render();
  click(p, 'pt-p-shop');
  assert.strictEqual(p.sel?.ticket, 'SH-1');
  click(p, 'pt-p-shop');
  assert.strictEqual(p.sel, null);
});
