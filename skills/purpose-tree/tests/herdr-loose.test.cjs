'use strict';
// Run: node --test skills/purpose-tree/tests/herdr-loose.test.cjs
// Every open card has a place in the herdr panel, red always leads to a card, and clicking a red tab selects its first card.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PANEL = path.join(__dirname, '..', 'adapters', 'views', 'herdr', 'mods', 'purpose-tree');
const mod = (f) => import(path.join(PANEL, f));
const main = () => fs.readFileSync(path.join(PANEL, 'main.js'), 'utf8');

const CONFIG = JSON.stringify({
  projects: [
    { slug: 'shop', space: 'Corner Shop', aliases: ['Storefront', 'shop-repo'] },
    { slug: 'blog', aliases: ['shop', 'Notes'] }, // "shop" is another project's slug: the slug wins
    { slug: 'cabin', tab: 'personal' },
    { aliases: ['no slug'] }, 'junk',
  ],
  tab_names: { work: 'Company', other: 'x', personal: 5 },
  personal_spaces: ['laptop/', 7, ''],
});
// root > (a, b); tasks: { a: [...], b: [...], root: [...] }; review lists as given
async function doc(slug, tasks = {}, extra = {}) {
  const { docFromView } = await mod('view-data.js');
  const node = (id, parent) => ({ id, parent, purpose: id, status: 'active', tasks: (tasks[id] ?? []).map((t) => (typeof t === 'string' ? { id: t, title: t, state: 'idle', due: '2020-01-01' } : t)) });
  const r = docFromView(JSON.stringify({ sources: {}, nodes: [node('root', null), node('a', 'root'), node('b', 'root')], ...extra }), slug);
  assert.ok(r.doc, r.err);
  return r.doc;
}
const card = (id, over = {}) => ({ key: `p:${id}`, uid: id, id, title: id, text: '', ticket: '', project: '', fallback: [], unplaced: '', buttons: [], details: [], links: [], ...over });
const ids = (cs) => cs.map((c) => c.id);

test('aliases: slug, space and aliases name a project, in any case and punctuation; a slug is never taken over; a broken file is empty', async () => {
  const { parseNames } = await mod('logic.js');
  const names = parseNames(CONFIG);
  for (const [k, slug] of [['shop', 'shop'], ['cornershop', 'shop'], ['storefront', 'shop'], ['shoprepo', 'shop'], ['notes', 'blog'], ['cabin', 'cabin']]) assert.strictEqual(names.get(k), slug, k);
  assert.strictEqual(names.get('noslug'), undefined);
  assert.strictEqual(parseNames('{').size, 0);
  assert.strictEqual(parseNames(null).size, 0);
});

test('a card finds its place: its task, then its project (or an alias), then its fallback names; one that fits nowhere is stray, not dropped', async () => {
  const { groupCards, parseNames } = await mod('logic.js');
  const docs = { shop: await doc('shop', { a: ['SH-1'] }), blog: await doc('blog', { b: ['BL-1'] }), cabin: await doc('cabin') };
  const g = groupCards([
    card('D1', { ticket: 'SH-1' }),
    card('D2', { project: 'Storefront' }),
    card('D3', { fallback: ['nothing', 'Notes', 'shop'] }),
    card('D4', { project: 'Taxes' }),
    card('D5'),
    card('D6', { unplaced: 'hide' }),
    card('D7', { ticket: 'BL-1', fallback: ['shop'] }), // a fallback never beats the task
    card('D8', { project: 'Taxes', fallback: ['cabin'] }),
  ], docs, undefined, parseNames(CONFIG));
  assert.deepStrictEqual([...g.byTicket].map(([k, cs]) => [k, ids(cs)]), [['shop|SH-1', ['D1']], ['blog|BL-1', ['D7']]]);
  assert.deepStrictEqual(Object.fromEntries([...g.orphans].map(([k, cs]) => [k, ids(cs)])), { shop: ['D2'], blog: ['D3'], cabin: ['D8'] });
  assert.deepStrictEqual(ids(g.stray), ['D4', 'D5']);
});

test('loose cards: one list per tab, in project order, stray ones last under the name they gave; the other tab\'s are left out', async () => {
  const { groupCards, looseCards, parseNames } = await mod('logic.js');
  const docs = { shop: await doc('shop'), blog: await doc('blog'), cabin: await doc('cabin') };
  const g = groupCards([card('D1', { project: 'blog' }), card('D2', { project: 'shop' }), card('D3', { project: 'cabin' }), card('D4', { project: 'Taxes' }), card('D5')], docs, undefined, parseNames(CONFIG));
  const at = (ps) => looseCards(g, ps).map((x) => [x.label, ids(x.cards)]);
  assert.deepStrictEqual(at(['shop', 'blog']), [['Shop', ['D2']], ['Blog', ['D1']], ['Taxes', ['D4']], ['No project', ['D5']]]);
  assert.deepStrictEqual(at(['cabin']), [['Cabin', ['D3']], ['Taxes', ['D4']], ['No project', ['D5']]]);
  assert.deepStrictEqual(looseCards(groupCards([], docs), ['shop']), []);
});

test('red agrees: a tab is red exactly when one of its projects is red or a stray card is listed under it', async () => {
  const { groupCards, tabFlagged, projectFlagged } = await mod('logic.js');
  const docs = { shop: await doc('shop', { a: ['SH-1'] }), blog: await doc('blog'), cabin: await doc('cabin') };
  const cases = [[], [card('D1', { ticket: 'SH-1' })], [card('D2', { project: 'blog' })], [card('D3', { project: 'cabin' })], [card('D4')]];
  const red = cases.map((cs) => {
    const g = groupCards(cs, docs);
    for (const ps of [['shop', 'blog'], ['cabin']]) assert.strictEqual(tabFlagged(g, ps), ps.some((p) => projectFlagged(g, p)) || g.stray.length > 0);
    return [tabFlagged(g, ['shop', 'blog']), tabFlagged(g, ['cabin']), ['shop', 'blog', 'cabin'].filter((p) => projectFlagged(g, p))];
  });
  assert.deepStrictEqual(red, [[false, false, []], [true, false, ['shop']], [true, false, ['blog']], [false, true, ['cabin']], [true, true, []]]);
});

test('clicking a tab: the first card from the top — in a tree, else in the loose list; nothing when the tab is not red', async () => {
  const { groupCards, firstTabCard } = await mod('logic.js');
  const docs = { shop: await doc('shop', { a: ['SH-1'], b: ['SH-2', 'SH-3'] }), blog: await doc('blog', { root: ['BL-1'], a: ['BL-2'] }), cabin: await doc('cabin', { a: ['CB-1'] }) };
  const pick = (cs, projects = ['shop', 'blog']) => firstTabCard(groupCards(cs, docs), projects, (p) => docs[p]);
  const tie = [card('D1', { ticket: 'BL-1' }), card('D2', { ticket: 'BL-2' }), card('D3', { project: 'shop' })];
  assert.deepStrictEqual(pick(tie), { project: 'blog', node: 'a', ticket: 'BL-2' }, 'a card in a tree comes before the loose list, and a child\'s task before the root\'s own');
  assert.deepStrictEqual(pick([...tie, card('D4', { ticket: 'SH-3' })]), { project: 'shop', node: 'b', ticket: 'SH-3' }, 'projects in the order shown');
  assert.deepStrictEqual(pick([...tie, card('D4', { ticket: 'SH-3' })], ['blog', 'shop']), { project: 'blog', node: 'a', ticket: 'BL-2' }, 'a dragged order counts');
  assert.deepStrictEqual(pick([card('D5'), card('D3', { project: 'blog' })]), { card: 'p:D3' }, 'only loose cards: the first of that list');
  assert.deepStrictEqual(pick([card('D5')], ['cabin']), { card: 'p:D5' });
  assert.strictEqual(pick([]), null, 'no card');
  assert.strictEqual(pick([card('D6', { ticket: 'CB-1' })]), null, 'a card in the other tab is not picked here');
  assert.deepStrictEqual(pick([card('D6', { ticket: 'CB-1' })], ['cabin']), { project: 'cabin', node: 'a', ticket: 'CB-1' }); // positive control
});

test('clicking a tab: a task that waits with no card does not redden the tab, so it is not picked', async () => {
  const { groupCards, firstTabCard } = await mod('logic.js');
  const docs = { shop: await doc('shop', { a: [{ id: 'SH-1', title: 'x', state: 'waiting' }] }) };
  assert.strictEqual(firstTabCard(groupCards([], docs), ['shop'], (p) => docs[p]), null);
});

test('panel: cards are grouped over every project, and the loose list comes after the project list, not inside a project', () => {
  const src = main();
  assert.match(src, /this\.group = groupCards\(cards, docsOf\(this\.projects\)/);
  assert.ok(src.indexOf('this.looseFooter(shown, t)') > src.indexOf('this.projectBlock(p, t, openP, shown)'));
  assert.doesNotMatch(src, /orphanRows/);
});

test('tasks to sort out: one list, each line says which kind; empty when there is none', async () => {
  const { reviewList } = await mod('logic.js');
  const t = (id, node) => ({ id, title: id, state: 'idle', node });
  const d = await doc('shop', {}, { unbound: [t('X-1', null), t('X-2', 'gone')], draft_bound: [t('X-3', 'draft:gifts')], mismatch: [{ ...t('X-4', 'a'), line: 'b' }] });
  assert.deepStrictEqual(reviewList(d).map((x) => [x.ticket.id, x.hint]), [
    ['X-1', 'No purpose'], ['X-2', 'names gone, which is not in the tree'], ['X-3', 'Needs new purpose: draft:gifts'], ['X-4', 'label a, text says b (the label wins)'],
  ]);
  assert.deepStrictEqual(reviewList(await doc('shop')), []);
});

test('view json: a task may say it is done (struck through, not counted) and whether anyone is working on it now', async () => {
  const { todayFromViews } = await mod('view-data.js');
  const { dot, scopeDoc } = await mod('logic.js');
  const tasks = [
    { id: 'S-1', title: 'spinning', state: 'active' },
    { id: 'S-2', title: 'started, nobody at it', state: 'active', working: false },
    { id: 'S-3', title: 'waiting while worked on', state: 'waiting', working: true },
    { id: 'S-4', title: 'finished today', state: 'done' },
  ];
  const d = await doc('shop', { a: tasks });
  const text = JSON.stringify({ sources: {}, nodes: [{ id: 'a', parent: null, tasks }] });
  const items = new Map(todayFromViews({ shop: text }).items.map((i) => [i.id, i]));
  assert.deepStrictEqual([...items.values()].map((i) => [i.id, i.working, i.done]), [['S-1', true, false], ['S-2', false, false], ['S-3', true, false], ['S-4', false, true]]);
  const s = scopeDoc(d, { today: '2026-12-22', info: (id) => items.get(id) ?? null, hasCard: () => false, includeFar: false });
  assert.deepStrictEqual(s.nodes.get('a').tickets.map((x) => [x.id, x.done]), [['S-1', false], ['S-2', false], ['S-3', false], ['S-4', true]], 'all four are near');
  assert.strictEqual(dot(s.nodes.get('root')).total, 3);
});

test('config: tab names and the spaces that open on Personal; anything malformed is ignored', async () => {
  const { parsePanel, tabFor } = await mod('today.js');
  const p = parsePanel(CONFIG);
  assert.deepStrictEqual(p, { tabNames: { work: 'Company' }, personalSpaces: ['laptop/'] });
  assert.deepStrictEqual(parsePanel('{'), { tabNames: {}, personalSpaces: [] });
  assert.strictEqual(tabFor({}, 'laptop/s1', p.personalSpaces), 'personal');
  assert.strictEqual(tabFor({}, 's2', p.personalSpaces), 'work');
  assert.strictEqual(tabFor({ 'laptop/s1': 'work' }, 'laptop/s1', p.personalSpaces), 'work', 'the tab last used in a space wins');
});

test('plugin cards carry fallback names and unplaced; junk in them is dropped', async () => {
  const { pluginCards } = await mod('plugins.js');
  const [c, d] = pluginCards({ x: { at: 1, cards: [
    { uid: 'u1', title: 't', buttons: [], fallback: ['shop', 3, ''], unplaced: 'hide' }, { uid: 'u2', title: 't', buttons: [], fallback: 'shop', unplaced: 'maybe' }] } }, 1);
  assert.deepStrictEqual([c.fallback, c.unplaced, d.fallback, d.unplaced], [['shop'], 'hide', [], '']);
});

// The panel's own methods, run outside Herdr: main.js with stand-ins for Herdr's modules. An element remembers its
// children (`kids`) and the arguments each builder method got (`args`).
const ELEMENT = `const element = () => { const kids = [], args = {}; const el = new Proxy({}, { get: (_, k) => k === 'kids' ? kids : k === 'args' ? args : typeof k === 'symbol' ? undefined
  : k === 'when' ? (c, f) => (c && f(el), el) : k === 'child' ? (x) => (kids.push(x), el) : k === 'children' ? (xs) => (kids.push(...xs), el) : (...a) => (args[k] = a, el) }); return el; };\n`;
const STUB = { View: 'class View {}', theme: 'const theme = () => new Proxy({}, { get: (_, k) => (k === "blocked" ? "#ff0000" : "#101010") });', props: 'const props = () => null;', shared: 'const shared = () => undefined;', home: 'const home = () => "/h";', spaces: 'const spaces = () => [];' };
const flat = (el) => [el, ...(el?.kids ?? []).flatMap(flat)];
const elementIds = (el) => flat(el).map((x) => x?.args?.id?.[0]).filter(Boolean);
async function panel(docs, cards) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-panel-'));
  for (const f of fs.readdirSync(PANEL)) if (/\.js$|^package\.json$/.test(f)) fs.copyFileSync(path.join(PANEL, f), path.join(dir, f));
  for (const [, names, from] of main().matchAll(/^import \{([^}]+)\} from "([^."][^"]*)";$/gm)) {
    const at = path.join(dir, 'node_modules', from);
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, 'package.json'), '{"type":"module","main":"index.js"}');
    fs.writeFileSync(path.join(at, 'index.js'), ELEMENT + names.split(',').map((n) => n.trim()).map((n) => `export ${STUB[n] ?? `const ${n} = () => element();`}`).join('\n'));
  }
  const p = new (await import(path.join(dir, 'main.js'))).default();
  const scroll = () => ({ asked: [], scroll_to_item(i) { this.asked.push(i); } });
  Object.assign(p, { listScroll: scroll(), looseScroll: scroll(), panel: { tabNames: {}, personalSpaces: [] }, today: { items: [] }, pending: {}, viewCards: [], taking: [], busy: {}, failed: {}, said: {}, drafts: {}, asking: null, hint: '', spaceMap: {}, colorMap: {}, colorKept: {} });
  return Object.assign(p, { projects: Object.keys(docs), docs: Object.fromEntries(Object.entries(docs).map(([k, d]) => [k, { doc: d }])),
    views: {}, collapsed: {}, hideEmpty: {}, tkOpen: {}, order: {}, tabs: {}, open: '', cur: '', sel: null, looseSel: null,
    names: new Map(), todayById: new Map(), openCards: () => cards, inTab: () => true, projFlag: () => true, save() {} });
}
const cx = { notify() {} };

// Everything on the panel in the red that means "waits on you": its words, or the id of a colored dot.
const reds = (p) => {
  const out = [], walk = (el, id) => {
    const a = el?.args ?? {}, own = a.id?.[0] ?? id;
    if ([a.text_color, a.bg, a.border_color].some((c) => c?.[0] === '#ff0000')) out.push(el.kids.filter((k) => typeof k === 'string').join('') || own);
    for (const k of el?.kids ?? []) walk(k, own);
  };
  walk(p.render(), '');
  return out;
};
test('panel, red: an overdue task has a red date and nothing else red; its name, the purposes above, the project and the tab are red only when a decision waits', async () => {
  const now = new Date(), today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const late = { id: 'SH-1', title: 'x', state: 'idle', due: '2020-01-02' }, due = { ...late, due: today };
  const above = ['D1 SH-1 x', 'a', 'pt-td-SH-1', 'Shop']; // the card's number comes before the task's; the root is the project's row
  for (const [name, task, cards, want] of [
    ['neither', due, [], []],
    ['overdue', late, [], ['1/2']],
    ['a decision', due, [card('D1', { ticket: 'SH-1' })], above],
    ['both', late, [card('D1', { ticket: 'SH-1' })], ['1/2', ...above]],
    ['waits, with no card', { ...due, state: 'waiting' }, [], ['SH-1 x', 'pt-td-SH-1']],
    ['overdue in the list to sort out', null, [], ['1']], // how many are left to sort: red whatever their dates
  ]) {
    const p = await panel({ shop: await doc('shop', task ? { a: [task] } : {}, task ? {} : { unbound: [late] }) }, cards);
    Object.assign(p, { open: 'shop', cur: 'shop', tkOpen: { shop: new Set(['a']) }, reviewOpen: true });
    const got = reds(p), tab = got.filter((x) => /^pt-tab|^(Work|Personal)$/.test(x));
    assert.deepStrictEqual(got.filter((x) => !tab.includes(x)).sort(), [...want].sort(), name);
    assert.strictEqual(tab.length > 0, cards.length > 0, `${name}: the tab`);
    assert.ok(flat(p.render()).some((x) => typeof x === 'string' && x.endsWith('SH-1 x')),`${name}: control, the task is drawn`);
  }
});

test('panel, clicking a tab: a card on a far-off task is selected though the panel shows near tasks only', async () => {
  const far = { id: 'SH-9', title: 'x', state: 'idle', due: '2099-01-01' };
  const p = await panel({ shop: await doc('shop', { a: [far] }) }, [card('D1', { ticket: 'SH-9' })]);
  p.openTab('work', 's1', cx);
  assert.deepStrictEqual([p.open, p.sel], ['shop', { node: 'a', ticket: 'SH-9' }]);
  assert.ok(elementIds(p.render()).includes('pt-tr-SH-9'), 'it is drawn');
  assert.strictEqual(p.listScroll.asked.length, 1, 'and scrolled to');
  p.openCards = () => []; // control: with no card the same task is out of view
  p.regroup();
  assert.deepStrictEqual(p.viewDoc('shop').nodes.get('a').tickets, []);
});

test('panel, clicking a tab: twice selects the same card; a card answered since the last draw is not selected; no card leaves the selection', async () => {
  const cards = [card('D1', { ticket: 'SH-1' }), card('D2', { project: 'shop' })];
  const p = await panel({ shop: await doc('shop', { a: ['SH-1'] }) }, cards);
  p.openTab('work', 's1', cx);
  p.openTab('work', 's1', cx);
  assert.deepStrictEqual([p.sel, p.looseSel], [{ node: 'a', ticket: 'SH-1' }, null]);
  cards.shift(); // answered, not drawn yet
  p.openTab('work', 's1', cx);
  assert.deepStrictEqual([p.sel, p.looseSel], [null, 'p:D2']);
  cards.shift();
  p.sel = { node: 'b', ticket: null }; p.looseSel = null;
  p.openTab('personal', 's1', cx);
  assert.deepStrictEqual([p.tabs.s1, p.sel], ['personal', { node: 'b', ticket: null }]);
});

test('panel, clicking a red project: a loose card made it red, so that card is selected, not a task that waits without one', async () => {
  const waiting = { id: 'SH-1', title: 'x', state: 'waiting' };
  const open = async (cards) => {
    const p = await panel({ shop: await doc('shop', { a: [waiting], b: ['SH-2'] }) }, cards);
    p.regroup();
    p.openProject('shop', cx);
    return [p.sel, p.looseSel];
  };
  assert.deepStrictEqual(await open([card('D1', { project: 'shop' })]), [null, 'p:D1']);
  assert.deepStrictEqual(await open([card('D1', { project: 'shop' }), card('D2', { ticket: 'SH-2' })]), [{ node: 'b', ticket: 'SH-2' }, null], 'a card in the tree comes first, like a tab');
});

// Herdr scrolls to a direct child of the scroll area, and only once per request.
test('panel, clicking a red tab: the picked card is scrolled into view, once, wherever it is', async () => {
  const many = Array.from({ length: 9 }, (_, i) => `SH-${i + 1}`);
  const cards = [card('D1', { ticket: 'SH-7' })];
  const p = await panel({ blog: await doc('blog'), shop: await doc('shop', { a: many }) }, cards);
  const area = (handle) => flat(p.render()).find((x) => x?.args?.track_scroll?.[0] === handle);
  area(p.listScroll);
  assert.deepStrictEqual(p.listScroll.asked, [], 'nothing picked: the list stays where it is');

  p.openTab('work', 's1', cx);
  const list = area(p.listScroll);
  assert.strictEqual(p.listScroll.asked.length, 1);
  assert.deepStrictEqual(elementIds(list.kids[p.listScroll.asked[0]]).filter((x) => x.startsWith('pt-tr-')), ['pt-tr-SH-7'], 'that child is the picked task alone');
  assert.deepStrictEqual(elementIds(list).filter((x) => x.startsWith('pt-tr-')), many.map((x) => `pt-tr-${x}`), 'every task is still there, once, in order');
  p.render();
  assert.strictEqual(p.listScroll.asked.length, 1, 'a later redraw does not pull the list back');

  // Dragging another project over the split one: still one drop line, at the project's edge.
  const lines = () => area(p.listScroll).kids.map((k) => k.kids.filter((x) => x?.args?.absolute).length);
  assert.deepStrictEqual(lines(), [0, 0, 0, 0]);
  p.drag = { from: 'blog', over: 'shop', y0: 0, active: true };
  assert.deepStrictEqual(lines(), [0, 0, 0, 1]);
  p.drag = null;

  // A broken file keeps the last good tree under a notice line, and so does each note of its data: the picked
  // task is that many rows further down.
  p.docs.shop.stale = 'old data';
  p.docs.shop.doc.notes = ['note one', 'note two'];
  assert.deepStrictEqual(flat(area(p.listScroll)).filter((x) => ['old data', 'note one', 'note two'].includes(x)), ['old data', 'note one', 'note two']);
  p.openTab('work', 's1', cx);
  const again = area(p.listScroll);
  assert.deepStrictEqual(elementIds(again.kids[p.listScroll.asked.pop()]).filter((x) => x.startsWith('pt-tr-')), ['pt-tr-SH-7']);

  cards.splice(0, 1, card('D2', { project: 'blog' }), card('D3', { project: 'shop' }));
  p.openTab('work', 's1', cx);
  const loose = area(p.looseScroll);
  assert.ok(elementIds(loose.kids[p.looseScroll.asked[0]]).includes('pc-p:D2'));
  assert.deepStrictEqual([p.listScroll.asked.length, p.looseScroll.asked.length], [1, 1]);
});

// Clicking the name of a red project walks every card that reddens it: its tree from the top, then the loose list.
const nameClick = (p) => flat(p.render()).find((x) => x?.args?.id?.[0] === 'pt-p-shop').args.on_click[0]({}, { ...cx, stop_propagation() {} });
const walk = (p, n) => Array.from({ length: n }, () => { nameClick(p); return p.looseSel ?? p.sel?.ticket ?? null; });

test('panel, clicking a red project that is already open: the loose card is selected, its list opens and scrolls to it', async () => {
  const p = await panel({ shop: await doc('shop', { a: ['SH-1'] }) }, [card('D1', { project: 'shop' })]);
  p.open = 'shop'; p.looseShut = true;
  nameClick(p);
  assert.deepStrictEqual([p.sel, p.looseSel, p.looseShut], [null, 'p:D1', false]);
  const loose = flat(p.render()).find((x) => x?.args?.track_scroll?.[0] === p.looseScroll);
  assert.ok(elementIds(loose.kids[p.looseScroll.asked[0]]).includes('pc-p:D1'), 'scrolled to');
});

test('panel, clicking a red project again and again: tree cards, then loose cards, then nothing, then round again — folded or open', async () => {
  const cards = [card('D1', { project: 'shop' }), card('D2', { ticket: 'SH-2' }), card('D3', { ticket: 'SH-3' }), card('D4', { project: 'shop' }), card('D5')];
  const seen = ['SH-2', 'SH-3', 'p:D1', 'p:D4', null, 'SH-2'];
  const make = async () => panel({ shop: await doc('shop', { a: ['SH-1', 'SH-2'], b: ['SH-3'] }) }, cards);
  const open = await make();
  open.open = 'shop';
  assert.deepStrictEqual(walk(open, 6), seen);
  const folded = await make();
  folded.cur = 'other';
  folded.regroup();
  folded.openProject('shop', cx);
  assert.deepStrictEqual([folded.sel?.ticket, ...walk(folded, 5)], seen, 'the click that opens it is the first step');
});

test('panel, clicking a red project: a card gone since the last draw is not walked to', async () => {
  const cards = [card('D1', { ticket: 'SH-1' }), card('D2', { ticket: 'SH-2' })];
  const p = await panel({ shop: await doc('shop', { a: ['SH-1', 'SH-2'] }) }, cards);
  p.open = 'shop';
  const handler = flat(p.render()).find((x) => x?.args?.id?.[0] === 'pt-p-shop').args.on_click[0];
  cards.shift(); // answered, not drawn yet
  handler({}, { ...cx, stop_propagation() {} });
  assert.deepStrictEqual(p.sel, { node: 'a', ticket: 'SH-2' });
  cards.push(card('D3', { project: 'shop' }));
  p.render();
  cards.shift(); // the same for the click that opens a folded project
  p.cur = 'other';
  p.openProject('shop', cx);
  assert.deepStrictEqual([p.sel, p.looseSel], [null, 'p:D3']);
});

test('panel, clicking a red project: a card on a far-off task is a stop too, though the panel shows near tasks only', async () => {
  const far = { id: 'SH-9', title: 'x', state: 'idle', due: '2099-01-01' };
  const p = await panel({ shop: await doc('shop', { a: ['SH-1'], b: [far] }) }, [card('D1', { ticket: 'SH-1' }), card('D2', { ticket: 'SH-9' })]);
  p.open = 'shop';
  assert.deepStrictEqual(walk(p, 3), ['SH-1', 'SH-9', null]);
});

test('panel, clicking an open project that is not red: it selects the root, as before', async () => {
  const p = await panel({ shop: await doc('shop', { a: ['SH-1'] }) }, []);
  p.open = 'shop';
  nameClick(p);
  assert.deepStrictEqual([p.sel, p.looseSel], [{ node: 'root' }, null]);
});

test('a card on a finished task hangs under its project in the loose list, whether the tree or today says it is done', async () => {
  const { groupCards, projectFlagged } = await mod('logic.js');
  const docs = { shop: await doc('shop', { a: [{ id: 'SH-1', title: 'x', state: 'done' }], b: ['SH-2', 'SH-3'] }) };
  const cards = [card('D1', { ticket: 'SH-1' }), card('D2', { ticket: 'SH-2', text: 'see SH-3' }), card('D3', { ticket: 'SH-3' })];
  const g = groupCards(cards, docs, undefined, new Map(), (id) => id === 'SH-2');
  assert.deepStrictEqual([...g.byTicket.keys()], ['shop|SH-3']);
  assert.deepStrictEqual(ids(g.orphans.get('shop')), ['D1', 'D2'], 'not moved on to another task its text mentions');
  assert.ok(projectFlagged(g, 'shop'));
});

test('panel: a task today says is done gives its card to the loose list, so the red project still leads to it', async () => {
  const p = await panel({ shop: await doc('shop', { a: ['SH-1'] }) }, [card('D1', { ticket: 'SH-1' })]);
  p.today = { items: [{ id: 'SH-1', done: true }] };
  p.open = 'shop';
  nameClick(p);
  assert.deepStrictEqual([p.sel, p.looseSel], [null, 'p:D1']);
});

// The text of every task row, as drawn: { task id: text }
const taskText = (row) => flat(row).find((x) => x?.args?.max_h);
const taskRows = (p) => flat(p.render()).filter((x) => x?.args?.id?.[0]?.startsWith('pt-t-'));
const rowLabels = (p) => Object.fromEntries(taskRows(p).map((row) => [row.args.id[0].slice(5), taskText(row).kids.join('|')]));

test('panel: a task row names the cards that wait on it, until the task is selected and draws them', async () => {
  const LONG = 'tracker-1200000000004321';
  const tasks = ['SH-1', 'SH-2', 'SH-3', 'SH-4', 'SH-5', LONG].map((id) => ({ id, title: 'Title', state: 'idle', due: '2020-01-01' }));
  const p = await panel({ shop: await doc('shop', { a: tasks }) }, [
    card('D-7', { title: 'Question', ticket: 'SH-1' }), card('A-8', { ticket: 'SH-2' }), card('D-9', { ticket: 'SH-2' }),
    card('', { key: 'p:x', uid: 'x', title: 'No number', ticket: 'SH-3' }),
    card('D-1', { key: 'view:shop:D-1', plugin: 'view', ticket: 'SH-5' }), card('D-10', { ticket: LONG }),
  ]);
  p.openTab('work', 's1', cx);
  assert.deepStrictEqual(p.sel, { node: 'a', ticket: 'SH-1' });
  assert.strictEqual(rowLabels(p)['SH-1'], 'SH-1 Title', 'selected: not in the row');
  const drawn = flat(p.render()).find((x) => x?.args?.id?.[0] === 'pc-p:D-7');
  assert.match(flat(drawn).filter((x) => typeof x === 'string').join(''), /D-7/, 'the card below has its number');
  p.sel = { node: 'a', ticket: null };
  assert.deepStrictEqual(rowLabels(p), {
    'SH-1': 'D-7 SH-1 Title',
    'SH-2': 'A-8 D-9 SH-2 Title',
    'SH-3': 'SH-3 Title', // its card has no number
    'SH-4': 'SH-4 Title', // no card
    'SH-5': 'SH-5 Title', // a card of the view json
    [LONG]: 'D-10 TR-4321 Title', // the task's short id stays
  });
  assert.deepStrictEqual(taskRows(p).map((row) => taskText(row).args.max_h), tasks.map(() => [51]), 'still cut after three lines');
});

test('panel: a folded purpose or project shows no card number', async () => {
  const p = await panel({ shop: await doc('shop', { a: ['SH-1'] }) }, [card('D-7', { ticket: 'SH-1' })]);
  const shown = () => flat(p.render()).some((x) => typeof x === 'string' && x.includes('D-7'));
  p.open = 'shop';
  p.sel = { node: 'a', ticket: null };
  assert.ok(shown(), 'control: the purpose is open');
  p.sel = null;
  assert.ok(!shown(), 'the purpose is folded');
  p.open = '';
  assert.ok(!shown(), 'the project is folded');
});

// ---- answering a card of the view json: the programs are stand-ins, `answer` and `refresh` are what each gives back --
const DATA = (over) => JSON.stringify({ sources: {}, nodes: [{ id: 'root', purpose: 'p' }], ...over });
const ASKED = ['D-1', 'D-2'].map((id) => ({ id, rev: 'ab12cd34', node: 'root', question: `${id}?`, options: [{ label: 'Fast', cost: 'x' }, { label: 'Safe', cost: 'y' }] }));
const RAN = (o, code = 0) => ({ code, stdout: `${JSON.stringify(o)}\n`, stderr: '' });
async function answering({ record = { repo: '/r', node: '/n', skills: '/s' }, answer, refresh = { code: 0, stdout: '', stderr: '' } }) {
  const [V, { W }, { OTHER }] = await Promise.all(['view-data.js', 'words.js', 'logic.js'].map((f) => import(path.join(PANEL, f))));
  const p = await panel({ shop: await doc('shop', {}) }, []);
  const jobs = [], runs = [], file = { decisions: ASKED, to_take: [] }; // file: what the project's data file says
  let typed = '';
  const cx = { notify() {}, spawn: (f) => { jobs.push(f(cx)); } };
  Object.assign(p, {
    dir: '/d', input: { value: () => typed, set_value: (s) => { typed = s; }, focus() {} },
    recordFor: async () => V.recordOf(record && JSON.stringify(record)),
    load: async () => { p.allCards = p.viewCards = V.cardsFromView(DATA(file), 'shop'); p.taking = V.takingFromView(DATA(file), 'shop'); },
    runProgram: async ({ args }) => {
      runs.push(args.includes('--no-fetch') ? 'refresh' : args[1]);
      return args.includes('--no-fetch') ? refresh : typeof answer === 'function' ? answer(args) : answer;
    },
  });
  await p.load();
  const card = (id) => p.viewCards.find((c) => c.id === id);
  return { p, cx, runs, file, W, card, other: (id) => p.pick(card(id), OTHER, -1, cx), type: (s) => { typed = s; }, typed: () => typed, done: () => Promise.all(jobs) };
}

test('panel, an answer that is not recorded: the card says why, what was typed stays, and it can be sent again', async () => {
  const s = await answering({ answer: { code: 1, stdout: '', stderr: 'Not recorded: busy\n' } });
  const { key } = s.card('D-1');
  s.other('D-1');
  s.type('my own words');
  s.p.submitAsk(s.cx);
  await s.done();
  assert.strictEqual(s.p.failed[key], s.W.notRecorded('busy'));
  assert.deepStrictEqual([s.p.asking, s.typed(), s.p.busy], [key, 'my own words', {}]);
  s.p.submitAsk(s.cx);
  await s.done();
  assert.strictEqual(s.runs.filter((x) => x === 'answer').length, 2);
});

test('panel, no answer in time: the file is written and read again, so a card that was recorded after all goes away', async () => {
  const s = await answering({ answer: null });
  s.p.answer(s.card('D-1'), { index: 0 }, s.cx);
  s.file.decisions = ASKED.slice(1);
  await s.done();
  assert.deepStrictEqual(s.runs, ['answer', 'refresh']);
  assert.strictEqual(s.card('D-1'), undefined);
});

test('panel, recorded but the data file could not be written again: the card, still there, says that it is recorded', async () => {
  const s = await answering({ answer: RAN({ state: 'recorded', answer: 'Fast', told: 'sent' }), refresh: { code: 1, stdout: '', stderr: 'disk full\n' } });
  s.p.answer(s.card('D-1'), { index: 0 }, s.cx);
  await s.done();
  assert.strictEqual(s.p.failed[s.card('D-1').key], s.W.notShown('disk full'));
});

test('panel, something throws on the way: the card and the line can be pressed again', async () => {
  const s = await answering({ answer: RAN({ state: 'recorded', answer: 'Fast', told: 'sent' }) });
  s.file.to_take = [{ id: 'D-9', rev: 'ab12cd34', answer: 'Fast', choice: 'A' }];
  await s.p.load();
  s.p.load = async () => { throw new Error('folder gone'); };
  s.p.answer(s.card('D-1'), { index: 0 }, s.cx);
  s.p.tell(s.p.taking[0], s.cx);
  await s.done();
  assert.deepStrictEqual(s.p.busy, {});
  assert.strictEqual(s.p.failed[s.card('D-1').key], s.W.notShown('folder gone'));
  s.p.recordFor = async () => { throw new Error('odd'); };
  s.p.answer(s.card('D-2'), { index: 0 }, s.cx);
  await assert.rejects(s.done(), /odd/, 'not swallowed: Herdr logs it');
  assert.deepStrictEqual(s.p.busy, {});
});

test('panel, pressed twice: one program runs', async () => {
  const s = await answering({ answer: RAN({ state: 'recorded', answer: 'Fast', told: 'sent' }) });
  s.p.answer(s.card('D-1'), { index: 0 }, s.cx);
  s.p.answer(s.card('D-1'), { index: 1 }, s.cx);
  await s.done();
  assert.deepStrictEqual(s.runs, ['answer', 'refresh']);
});

test('panel, "Other…" on two cards: each keeps its own words until it is recorded', async () => {
  const s = await answering({ answer: () => { s.file.decisions = ASKED.slice(0, 1); return RAN({ state: 'recorded', answer: 'two', told: 'sent' }); } });
  s.other('D-1'); s.type('one');
  s.other('D-2');
  assert.strictEqual(s.typed(), '');
  s.type('two');
  s.other('D-1');
  assert.strictEqual(s.typed(), 'one');
  s.other('D-2');
  assert.strictEqual(s.typed(), 'two');
  s.p.submitAsk(s.cx);
  await s.done();
  assert.deepStrictEqual([s.p.asking, s.typed()], [null, '']);
  s.other('D-1');
  assert.strictEqual(s.typed(), 'one', 'the other card was recorded; this one is as it was');
});

test('panel: a record of an earlier version says to run /pt-plant again; with no record, the command to run is shown', async () => {
  const s = await answering({ record: { repo: '/r', node: '/n' } });
  s.p.answer(s.card('D-1'), { index: 0 }, s.cx);
  await s.done();
  assert.strictEqual(s.p.failed[s.card('D-1').key], s.W.notRecorded(s.W.rerun));
  assert.deepStrictEqual([s.runs, s.p.hint], [[], '']);
  const none = await answering({ record: null });
  none.p.answer(none.card('D-1'), { index: 0 }, none.cx);
  await none.done();
  assert.match(none.p.hint, /decide\.cjs answer --id D-1 --choice A/);
});

test('panel, answered and not taken: at most four lines, and one with something to say is the first', async () => {
  const s = await answering({ answer: RAN({ told: 'failed', said: 'blocked' }, 1) });
  s.file.to_take = Array.from({ length: 6 }, (_, i) => ({ id: `D-${i + 1}`, rev: 'ab12cd34', answer: 'Fast', choice: 'A' }));
  await s.p.load();
  const rows = () => elementIds({ kids: s.p.takingRows(['shop'], {}) }).filter((id) => id.startsWith('pt-taking-'));
  const oldest = s.p.taking.find((d) => d.id === 'D-1');
  assert.strictEqual(rows().length, 4);
  assert.ok(!rows().includes(`pt-taking-${oldest.key}`), 'control: the oldest has no line');
  s.p.tell(oldest, s.cx);
  assert.strictEqual(rows()[0], `pt-taking-${oldest.key}`, 'while it runs');
  await s.done();
  assert.deepStrictEqual([rows().length, rows()[0], s.p.said[oldest.key]], [4, `pt-taking-${oldest.key}`, s.W.notTold('blocked')]);
});
