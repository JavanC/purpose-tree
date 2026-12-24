'use strict';
// Run: node --test skills/purpose-tree/tests/herdr.test.cjs
// The herdr panel: it reads the demo data (real view.cjs --json output), the demo data covers the states the panel draws,
// the installer edits a layout safely, and its README's links and commands exist.
// The panel is the private panel copied whole (main.js, logic.js…) with a new data layer (view-data.js) and a words table (words.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const HERDR = path.join(__dirname, '..', 'adapters', 'views', 'herdr');
const PANEL = path.join(HERDR, 'mods', 'purpose-tree');
const DEMO = path.join(HERDR, 'demo');
const { build, LANGS, trees } = require(path.join(DEMO, 'build.cjs'));
const { addToLayout, checkMod, FILES } = require(path.join(HERDR, 'install.cjs'));
const { parseYaml, validate } = require(path.join(__dirname, '..', 'scripts', 'validate.cjs'));
const mod = (f) => import(path.join(PANEL, f));
const logic = () => mod('logic.js');
const read = (lang, name) => fs.readFileSync(path.join(DEMO, lang, `${name}.json`), 'utf8');
const json = (lang, name) => JSON.parse(read(lang, name));
const projects = (lang) => fs.readdirSync(path.join(DEMO, lang)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();

// ---- the demo data -----------------------------------------------------------------------------
test('demo: the committed files are what view.cjs --json writes today (no hand edits, no drift from the format)', () => {
  for (const l of LANGS) {
    const fresh = build(l);
    assert.deepStrictEqual(Object.keys(fresh).sort(), projects(l).map((p) => `${p}.json`), `${l}: same files`);
    for (const [name, text] of Object.entries(fresh)) assert.strictEqual(read(l, name.slice(0, -5)), text, `${l}/${name} matches a fresh build (run demo/build.cjs)`);
  }
});

test('demo: the trees pass the validator', () => {
  for (const l of LANGS) for (const t of trees(l)) assert.deepStrictEqual(validate(parseYaml(t)).errors, [], `${l} tree valid`);
});

test('demo: eight projects, only cabin has sub-purposes, and cabin is several levels deep with tasks and checks', () => {
  for (const l of LANGS) {
    assert.strictEqual(projects(l).length, 8, l);
    const withSubs = projects(l).filter((p) => json(l, p).nodes.length > 1);
    assert.deepStrictEqual(withSubs, ['cabin'], `${l}: one full project`);
    const h = json(l, 'cabin');
    assert.ok(Math.max(...h.nodes.map((n) => n.depth)) >= 3, 'at least four levels (root + 3)');
    assert.ok(h.nodes.filter((n) => n.depth > 0 && n.tasks.length).length >= 5, 'tasks under sub-purposes');
    const health = new Set(h.nodes.map((n) => n.health).filter(Boolean));
    for (const s of ['ok', 'failing', 'manual_overdue', 'planned', 'paused']) assert.ok(health.has(s), `health ${s} is shown somewhere`);
  }
});

test('demo: the states the panel draws are all there: active (spinning), waiting, a card on a task, unbound', () => {
  for (const l of LANGS) {
    const h = json(l, 'cabin');
    const tasks = h.nodes.flatMap((n) => n.tasks);
    assert.ok(tasks.some((t) => t.state === 'active'), 'active');
    // Red marks what waits on a person: the whole demo keeps two such tasks, so the color still means something
    const waiting = projects(l).flatMap((p) => { const j = json(l, p); return [...j.nodes.flatMap((n) => n.tasks), ...j.unbound].filter((t) => t.state === 'waiting').map((t) => t.id); });
    assert.deepStrictEqual(waiting.sort(), ['CB-14', 'IS-9'], `${l}: two tasks wait on a person`);
    assert.deepStrictEqual(h.decisions.map((d) => d.task), ['CB-14'], 'one card, on CB-14');
    assert.ok(tasks.every((t) => !t.due || t.due >= '2026-12-19'), 'nothing overdue in cabin (an overdue date is red too)');
    assert.ok(h.decisions.every((d) => d.question && d.options.length >= 2 && d.options.every((o) => o.label && o.cost)), 'cards carry a question and options with costs');
    assert.ok(h.unbound.length >= 2, 'tasks not in the tree');
    const small = projects(l).filter((p) => p !== 'cabin').map((p) => json(l, p).nodes[0].tasks.map((t) => t.state));
    assert.ok(small.some((s) => s.length === 0) && small.some((s) => s.includes('active')) && small.some((s) => s.includes('waiting')), 'small projects: empty, active, waiting');
  }
});

test('demo: English and Chinese trees differ only in words: same ids, same tasks, Chinese purposes', () => {
  for (const p of projects('en')) {
    const en = json('en', p), zh = json('zh-TW', p);
    assert.deepStrictEqual(zh.nodes.map((n) => [n.id, n.tasks.map((t) => [t.id, t.state, t.due])]), en.nodes.map((n) => [n.id, n.tasks.map((t) => [t.id, t.state, t.due])]), p);
    for (const [i, n] of zh.nodes.entries()) {
      assert.match(n.purpose, /[\u4e00-\u9fff]/, `${p}/${n.id} purpose is Chinese`);
      assert.doesNotMatch(en.nodes[i].purpose, /[\u4e00-\u9fff]/, `${p}/${n.id} purpose is English`);
    }
  }
});

// ---- the panel reads the demo data -----------------------------------------------------------
// cabin as main.js load() and render() set it up: tree, today (active / waiting), cards and where they hang
async function cabin(lang = 'en') {
  const [L, V, Wd] = await Promise.all([logic(), mod('view-data.js'), mod('words.js')]);
  Wd.setLang(lang);
  const text = read(lang, 'cabin');
  const { doc } = V.docFromView(text, 'cabin');
  const byId = new Map(V.todayFromViews({ cabin: text }).items.map((i) => [i.id, i]));
  const info = (id) => byId.get(id) ?? null;
  const cards = V.cardsFromView(text, 'cabin');
  const group = L.groupCards(cards, { cabin: doc });
  const hasCard = (tk) => group.byTicket.has(`cabin|${tk.id}`);
  return { L, V, W: Wd.W, doc, info, cards, group, hasCard, order: (l) => L.orderTickets(l, info) };
}
const rowIds = (L, d, v, order) => {
  const st = L.viewState(d, v);
  return L.visibleRows(d, st.collapsed, st.hideEmpty, null, { tkOpen: st.tkOpen ?? new Set(), order }).map((r) => (r.kind === 'ticket' ? r.ticket.id : r.node.id));
};

test('panel: main.js parses (it runs only inside Herdr, so a name declared twice would leave the panel blank)', () => {
  const check = (f) => { try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); return 0; } catch (e) { return e.status; } };
  assert.strictEqual(check(path.join(PANEL, 'main.js')), 0);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-check-'));
  fs.writeFileSync(path.join(tmp, 'dup.mjs'), 'import { W } from "./words.js";\nconst W = 22;\n');
  assert.notStrictEqual(check(path.join(tmp, 'dup.mjs')), 0, 'control: the check catches a name declared twice');
});

test('panel: main.js imports only names its files export', async () => {
  const src = fs.readFileSync(path.join(PANEL, 'main.js'), 'utf8');
  // sources.js imports "herdr", which only Herdr has: read its exports from the source
  const exportsOf = async (f) => {
    try { return new Set(Object.keys(await mod(f))); } catch { return new Set([...fs.readFileSync(path.join(PANEL, f), 'utf8').matchAll(/export (?:async )?(?:const|function|class|let) (\w+)/g)].map((m) => m[1])); }
  };
  let n = 0;
  for (const m of src.matchAll(/import \{([^}]*)\} from "\.\/([\w.-]+)"/g)) {
    const ex = await exportsOf(m[2]);
    for (const name of m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean)) { n++; assert.ok(ex.has(name), `${name} is exported by ${m[2]}`); }
  }
  assert.ok(n > 50, `control: the import lists were found (${n})`);
});

test('panel: every demo file reads; broken input gives a named error in the panel language, not a crash', async () => {
  const { V, W } = await cabin('en');
  for (const l of LANGS) for (const p of projects(l)) { const r = V.docFromView(read(l, p), p); assert.ok(r.doc, `${l}/${p}`); assert.strictEqual(r.doc.source, 'view'); }
  assert.deepStrictEqual(V.docFromView(null), { err: W.noData });
  assert.deepStrictEqual(V.docFromView('{'), { err: W.broken });
  assert.deepStrictEqual(V.docFromView('{"schema":1,"nodes":[]}'), { err: W.notView }, 'the old private format is not read');
  assert.deepStrictEqual(V.docFromView('{"sources":{},"nodes":[]}'), { err: W.noNodes });
  // A task bound to a drafted purpose goes under "needs new purpose", not with the unlabeled ones.
  const j = json('en', 'cabin');
  j.draft_bound = [{ id: 'CB-90', title: 'draft-bound', state: 'active', node: 'draft:retry_safely' }];
  const { doc } = V.docFromView(JSON.stringify(j), 'cabin');
  assert.deepStrictEqual(doc.review.new_purpose.map((t) => t.id), ['CB-90']);
  const L = await logic();
  assert.strictEqual(L.suggestion('new_purpose', doc.review.new_purpose[0]), 'draft:retry_safely', 'the row names the draft it waits on');
  assert.ok(!doc.review.unlabeled.some((t) => t.id === 'CB-90') && !doc.review.unknown_node.some((t) => t.id === 'CB-90'));
  assert.ok(V.todayFromViews({ cabin: JSON.stringify(j) }).items.some((t) => t.id === 'CB-90'), 'it still counts as today\'s work');
  assert.deepStrictEqual(V.docFromView('{"sources":{},"nodes":[{"id":"a"},{"id":"b","parent":"gone"}]}'), { err: W.oneRoot }, 'two roots: not one tree');
  const dup = V.docFromView('{"sources":{},"nodes":[{"id":"a"},{"id":"b","parent":"a"},{"id":"b","parent":"a"}]}').doc;
  assert.deepStrictEqual(dup.nodes.get('a').children, ['b'], 'a repeated id is read once');
});

test('panel words: English and Chinese have the same entries, and setLang switches what the panel shows', async () => {
  const [Wd, L] = await Promise.all([mod('words.js'), logic()]);
  const shape = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v && typeof v === 'object' ? shape(v) : typeof v]));
  assert.deepStrictEqual(shape(Wd.WORDS['zh-TW']), shape(Wd.WORDS.en));
  const shown = () => [L.viewLabel('tickets', false), L.REVIEW_KINDS[0].label, L.buttonText({ label: 'A', desc: 'x' }), L.suggestion('unknown_node', { node: 'n' })];
  Wd.setLang('zh-TW');
  assert.deepStrictEqual(shown(), ['折疊', '未標目的', 'A：x', '寫的目的 n 不在樹上']);
  Wd.setLang('en');
  assert.deepStrictEqual(shown(), ['Fold', 'No purpose', 'A: x', 'names n, which is not in the tree']);
  assert.strictEqual(Wd.setLang('fr').loading, 'Loading…', 'an unknown language falls back to English');
});

test('panel words: main.js has no Chinese of its own (every word the panel shows is in words.js)', () => {
  const code = fs.readFileSync(path.join(PANEL, 'main.js'), 'utf8').split('\n').map((l) => l.replace(/\/\*.*?\*\//g, '').replace(/\/\/.*$/, ''));
  assert.deepStrictEqual(code.filter((l) => /[\u4e00-\u9fff]/.test(l)).map((l) => l.trim()), []);
  assert.ok(code.some((l) => /W\.other\b/.test(l)), 'control: the code lines were read');
});

test('panel: cabin drawn as the panel draws it: the whole tree, then near only', async () => {
  const { L, doc, info, hasCard, order } = await cabin('en');
  const all = L.scopeDoc(doc, { today: '2026-12-19', info, hasCard, includeFar: true });
  assert.deepStrictEqual(rowIds(L, all, { tickets: true, empty: true }, order), ['root', 'find_stay', 'search_fast', 'CB-12', 'prices_right', 'CB-15', 'CB-14', 'book_stay', 'pay_once', 'refunds_fast', 'CB-21', 'CB-20',
    'confirm_mail', 'CB-22', 'room_ready', 'cleaning_plan', 'CB-30', 'CB-31', 'keys_work', 'CB-33', 'owners_paid', 'CB-40', 'CB-5']);
  assert.deepStrictEqual(L.dot(all.nodes.get('root')), { busy: true, total: 11 });
  const near = L.scopeDoc(doc, { today: '2026-12-19', info, hasCard, includeFar: false });
  assert.deepStrictEqual(rowIds(L, near, { tickets: true, empty: false }, order), ['root', 'find_stay', 'search_fast', 'CB-12', 'prices_right', 'CB-15', 'CB-14', 'book_stay', 'pay_once', 'CB-20', 'confirm_mail', 'CB-22', 'room_ready', 'cleaning_plan', 'CB-30'],
    'far tasks (CB-21 12/30, CB-31 no date, CB-33 1/8, CB-40, CB-5 12/23) and their empty purposes drop');
  assert.deepStrictEqual(L.dot(near.nodes.get('root')), { busy: true, total: 6 });
});

test('panel: a card hangs on its task, even when its question names another task; the purposes above turn red', async () => {
  const { L, V, doc, cards, group } = await cabin('en');
  assert.deepStrictEqual([...group.byTicket.keys()], ['cabin|CB-14']);
  assert.strictEqual(group.orphans.size, 0);
  assert.deepStrictEqual([...L.flaggedNodes(doc, new Set(['CB-14']))].sort(), ['find_stay', 'prices_right', 'root']);
  const named = { ...cards[0], title: `${cards[0].title} (after CB-12)` };
  assert.deepStrictEqual([...L.groupCards([named], { cabin: doc }).byTicket.keys()], ['cabin|CB-14'], 'the task field wins over an id in the question');
  const loose = { ...cards[0], uid: 'cabin:D-9', ticket: '' };
  assert.deepStrictEqual([...L.groupCards([loose], { cabin: doc }).orphans.keys()], ['cabin'], 'no task: goes to the list at the bottom, under its project');
  assert.strictEqual(V.answerCommand(cards[0]), 'decide.cjs answer --id D-1 --choice A|B');
});

test('panel: a card reads as one line per option, then Other… and Details (asked, purpose path, how to record the answer)', async () => {
  for (const l of LANGS) {
    const { L, V, W, cards } = await cabin(l);
    const c = cards[0];
    assert.deepStrictEqual(c.details, [`${W.asked('2026-12-18')}  ${W.purposePath('root › find_stay › prices_right')}`, W.recordAnswer('decide.cjs answer --id D-1 --choice A|B')], l);
    const b = c.buttons;
    assert.strictEqual(b.length, 2);
    assert.ok(b.every((x) => !x.star), 'the view json has no recommendation: no starred button');
    assert.strictEqual(L.buttonText(b[0]), `${b[0].label}${W.sep}${b[0].desc}`);
    assert.strictEqual(V.answerHint(c, b[1].label), W.recordAnswer('decide.cjs answer --id D-1 --choice B'), 'the panel writes nothing: it shows the command');
    assert.strictEqual(V.answerHint(c, '', 'later'), W.recordAnswer('decide.cjs answer --id D-1 --text "later"'));
  }
  (await mod('words.js')).setLang('en');
});

test('panel: projects can be dragged into an order per tab; the order is kept and new projects go last', async () => {
  const L = await logic();
  assert.deepStrictEqual(L.parseOrder('{"work":["b","a","b",3]}'), { work: ['b', 'a'], personal: [] }, 'strings only, each once');
  for (const bad of [null, '', '{', '[1]', '"x"']) assert.deepStrictEqual(L.parseOrder(bad), { work: [], personal: [] }, `bad: ${bad}`);
  assert.deepStrictEqual(L.applyOrder(['a', 'b', 'c', 'd'], ['c', 'gone', 'a']), ['c', 'a', 'b', 'd'], 'saved first, a removed project skipped, new ones after in their own order');
  assert.deepStrictEqual(L.reorder(['a', 'b', 'c', 'd'], 'a', 'c'), ['b', 'c', 'a', 'd'], 'dragged down: lands after the target');
  assert.deepStrictEqual(L.reorder(['a', 'b', 'c', 'd'], 'd', 'b'), ['a', 'd', 'b', 'c'], 'dragged up: lands before the target');
  assert.deepStrictEqual(L.reorder(['a', 'b'], 'a', 'a'), ['a', 'b']);
  assert.deepStrictEqual(L.reorder(['a', 'b'], 'x', 'a'), ['a', 'b'], 'unknown project: no change');
  // pressing is not dragging until the pointer moves past the slop
  let s = L.dragNext(null, { type: 'down', p: 'a', y: 100 });
  assert.strictEqual(s.active, false);
  s = L.dragNext(s, { type: 'move', p: 'a', y: 100 + L.DRAG_SLOP });
  assert.strictEqual(s.active, false, 'within the slop');
  assert.ok(!L.dropOn(s, 'a'));
  s = L.dragNext(s, { type: 'move', p: 'c', y: 140 });
  assert.deepStrictEqual([s.active, s.over], [true, 'c']);
  assert.ok(L.dropOn(s, 'c') && !L.dropOn(s, 'b'), 'drops only on the project under the pointer');
  assert.strictEqual(L.dropLine(['a', 'b', 'c'], s, 'c'), 'bottom', 'dragging down: line under the target');
  assert.strictEqual(L.dropLine(['a', 'b', 'c'], { ...s, from: 'c', over: 'a' }, 'a'), 'top');
  assert.strictEqual(L.dropLine(['a', 'b', 'c'], s, 'b'), null, 'not the target');
  for (const type of ['up', 'click', 'leave']) assert.strictEqual(L.dragNext(s, { type }), null, `${type} ends it`);
});

test('panel: no health-check tags (as the private panel); paused and planned purposes still get a tag', async () => {
  const src = fs.readFileSync(path.join(PANEL, 'main.js'), 'utf8');
  assert.doesNotMatch(src, /\.health\b/, 'main.js draws no health tag');
  assert.match(src, /tag\(W\.paused, t\)/, 'control: the paused tag is still drawn');
  const { doc } = await cabin('en');
  const nodes = [...doc.nodes.values()];
  assert.ok(nodes.every((n) => n.health === ''), 'the data layer drops health');
  assert.ok(nodes.some((n) => n.status === 'paused') && nodes.some((n) => n.status === 'planned'), 'control: the demo has both');
});

test('panel: clicking a purpose picks its waiting task first, then an active one; again clears', async () => {
  const { L, doc, info, hasCard, order } = await cabin('en');
  const decide = (tk) => L.decideTicket(tk, info(tk.id), hasCard(tk)), busy = (tk) => info(tk.id)?.working === true;
  const pick = L.pickInNode(doc, 'find_stay', decide, busy, order);
  assert.deepStrictEqual(pick, { node: 'prices_right', ticket: 'CB-14' });
  assert.deepStrictEqual(L.pickInNode(doc, 'search_fast', decide, busy, order), { node: 'search_fast', ticket: 'CB-12' }, 'no waiting task: the active one');
  assert.strictEqual(L.pickInNode(doc, 'owners_paid', decide, busy, order), null);
  const sel = L.clickPurpose(null, 'find_stay', pick);
  assert.deepStrictEqual(sel, pick);
  assert.strictEqual(L.clickPurpose(sel, 'find_stay', pick), null);
  assert.ok(L.cardsVisible(sel, 'prices_right', 'CB-14'));
});

test('panel: only https task links are kept (main.js opens them with `open`)', async () => {
  const V = await mod('view-data.js');
  const url = (u) => V.docFromView(JSON.stringify({ sources: {}, nodes: [{ id: 'r', purpose: 'p', tasks: [{ id: 'T-1', url: u }] }] })).doc.nodes.get('r').tickets[0].url;
  assert.strictEqual(url('https://tracker.example.com/T-1'), 'https://tracker.example.com/T-1');
  for (const bad of ['file:///etc/passwd', 'http://x', 'javascript:alert(1)', 'https://a b', 42]) assert.strictEqual(url(bad), '', String(bad));
});

test('panel: a task state or a file version it does not know is said above the tree, in the panel language', async () => {
  const [V, Wd] = await Promise.all([mod('view-data.js'), mod('words.js')]);
  const { buildView } = require(path.join(HERDR, '..', 'cli', 'view.cjs'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-notes-'));
  const at = (f, s) => { fs.writeFileSync(path.join(dir, f), s); return path.join(dir, f); };
  const view = (tasks) => buildView({ root: dir, treeFile: at('purpose-tree.yaml', 'version: "3.0"\nroot:\n  id: r\n  purpose: p.\n'),
    tasksFile: at('tasks.json', JSON.stringify({ updated: new Date().toISOString(), tasks })), all: true });
  const notes = (v) => V.docFromView(JSON.stringify(v), 'x').doc.notes;
  const odd = view([{ id: 'T-1', state: 'blocked' }, { id: 'T-2', state: 'blocked' }, { id: 'T-3', state: 'parked' }, { id: 'T-4', state: 'active' }]);
  Wd.setLang('zh-TW');
  assert.deepStrictEqual(notes(odd), ['不認得的狀態「blocked」，先當成 idle：T-1、T-2', '不認得的狀態「parked」，先當成 idle：T-3']);
  Wd.setLang('en');
  assert.deepStrictEqual(notes(odd), ['Unknown state "blocked", shown as idle: T-1, T-2', 'Unknown state "parked", shown as idle: T-3']);
  assert.deepStrictEqual(notes(view([{ id: 'T-4', state: 'active' }])), [], 'nothing to say');
  assert.match(notes({ ...odd, schema_version: 2 })[0], /newer.*update/i);
  assert.match(notes({ ...odd, sources: { ...odd.sources, tasks: { state: 'ok', schema_version: 2 } } })[0], /newer.*update/i, 'a source file of a later version');
  const many = view(Array.from({ length: 8 }, (_, i) => ({ id: `T-${i}`, state: 'blocked' })));
  assert.deepStrictEqual(notes(many), ['Unknown state "blocked", shown as idle: T-0, T-1, T-2, T-3, T-4 and 3 more']);
  const { SCHEMA_VERSION } = require(path.join(HERDR, '..', '..', '..', 'scripts', 'contract.cjs'));
  assert.match(fs.readFileSync(path.join(PANEL, 'view-data.js'), 'utf8'), new RegExp(`^const SCHEMA_VERSION = ${SCHEMA_VERSION};`, 'm'), 'the panel knows the same version');
  assert.match(fs.readFileSync(path.join(PANEL, 'main.js'), 'utf8'), /doc\.notes/, 'main.js draws them');
});

test('panel: long numeric task ids show short (two letters + the last 4 digits, more when two collide); a card may name the bare number', async () => {
  const L = await logic();
  const ids = ['task-1209876543210001', 'task-1209876543200001', 'task-1209876543212222', 'CB-12', 'gh-1234'];
  assert.deepStrictEqual(Object.fromEntries(L.shortIds(ids)), {
    'task-1209876543210001': 'TA-10001', 'task-1209876543200001': 'TA-00001', 'task-1209876543212222': 'TA-2222', 'CB-12': 'CB-12', 'gh-1234': 'gh-1234',
  }, 'short numbers are not touched');
  assert.deepStrictEqual(L.cardTicketIds('see 1209876543212222, TA-10001 and CB-12; 1209876543299999 is not in the tree', new Set(ids)),
    ['task-1209876543212222', 'task-1209876543210001', 'CB-12', '1209876543299999']);
});

// ---- install ---------------------------------------------------------------------------------
const LAYOUT = { id: 'root', type: 'row', children: [{ id: 'panel', type: 'column', children: [{ id: 'panel-body', type: 'stack', children: [{ id: 'files', type: 'block', content: { mod: 'files' } }] }] }] };

test('install: adds the panel next to Files once, keeps the rest, and refuses a layout with no side panel', () => {
  const once = addToLayout(LAYOUT, 'zh-TW');
  const body = once.children[0].children[0].children;
  assert.deepStrictEqual(body.map((c) => c.id), ['files', 'purpose-tree']);
  assert.deepStrictEqual(body[1].content, { mod: 'purpose-tree', props: { lang: 'zh-TW' } });
  assert.deepStrictEqual(addToLayout(once, 'en').children[0].children[0].children.map((c) => c.id), ['files', 'purpose-tree'], 'twice: still one');
  assert.deepStrictEqual(LAYOUT.children[0].children[0].children.length, 1, 'the input is not changed');
  assert.throws(() => addToLayout({ id: 'root', children: [] }), /panel-body/);
});

test('install: refuses to replace a purpose-tree mod it did not install; copies every file the panel loads', () => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-herdr-app-'));
  fs.mkdirSync(path.join(app, 'mods', 'purpose-tree'), { recursive: true });
  assert.throws(() => checkMod(app), /not installed by this script/);
  fs.writeFileSync(path.join(app, 'mods', 'purpose-tree', '.purpose-tree-install'), '');
  assert.doesNotThrow(() => checkMod(app));
  // every file reached from main.js, through the files it imports too
  const loaded = new Set(['main.js', 'mod.json', 'package.json']);
  const crawl = (f) => {
    for (const m of fs.readFileSync(path.join(PANEL, f), 'utf8').matchAll(/mods\/purpose-tree\/([\w.-]+)|from "\.\/([\w.-]+)"/g)) {
      const g = m[1] || m[2];
      if (!loaded.has(g)) { loaded.add(g); if (g.endsWith('.js')) crawl(g); }
    }
  };
  crawl('main.js');
  assert.ok(loaded.size >= 10, `control: the crawl found the panel's files (${loaded.size})`);
  for (const f of loaded) assert.ok(FILES.includes(f), `${f} is copied`);
  for (const f of FILES) assert.ok(fs.existsSync(path.join(PANEL, f)), `${f} exists`);
});

test('install: bad arguments are refused before anything is touched', () => {
  const run = (args) => { try { execFileSync('node', [path.join(HERDR, 'install.cjs'), ...args], { stdio: 'pipe', env: { ...process.env, HERDR_APP_HOME: '/nonexistent-pt' } }); return 0; } catch (e) { return { code: e.status, err: String(e.stderr) }; } };
  assert.match(run(['--demo', 'fr']).err, /--demo must be one of/);
  assert.match(run(['--bogus', 'x']).err, /unknown argument/);
  assert.match(run([]).err, /not a Herdr app folder/);
});

// A stand-in for herdr-app on PATH: status / layout.clone / layout.switch on a temp app folder; FAKE_FAIL=<command> makes that one fail.
const FAKE = `#!/usr/bin/env node
const fs = require('fs'), path = require('path');
const app = process.env.HERDR_APP_HOME, a = process.argv.slice(2);
fs.appendFileSync(path.join(app, 'calls.log'), a.slice(0, 2).join(' ') + '\\n');
const state = path.join(app, 'current-layout');
if (a[0] === 'status') { console.log(JSON.stringify({ layout: fs.existsSync(state) ? fs.readFileSync(state, 'utf8') : 'main' })); process.exit(0); }
if (a[1] === process.env.FAKE_FAIL) { console.error('boom'); process.exit(1); }
const arg = JSON.parse(a[2] || '{}');
if (a[1] === 'layout.clone') { const t = JSON.parse(fs.readFileSync(path.join(app, 'layouts', arg.name + '.json'), 'utf8')); fs.writeFileSync(path.join(app, 'layouts', arg.as + '.json'), JSON.stringify({ cloned_from: { name: arg.name }, ...t })); }
if (a[1] === 'layout.switch') fs.writeFileSync(state, arg.name);
console.log('{"ok":true}');
`;
function fakeHerdr() {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-herdr-app-'));
  fs.mkdirSync(path.join(app, 'layouts'));
  fs.writeFileSync(path.join(app, 'layouts', 'main.json'), JSON.stringify(LAYOUT));
  fs.writeFileSync(path.join(app, 'installed.json'), JSON.stringify({ 'layout:main': { json: 'x' } }));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-herdr-bin-'));
  fs.writeFileSync(path.join(bin, 'herdr-app'), FAKE, { mode: 0o755 });
  const install = (args = [], env = {}) => {
    try { return { code: 0, out: execFileSync('node', [path.join(HERDR, 'install.cjs'), ...args], { stdio: 'pipe', encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, HERDR_APP_HOME: app, ...env } }) }; }
    catch (e) { return { code: e.status, err: String(e.stderr) }; }
  };
  const layout = (n) => { const f = path.join(app, 'layouts', `${n}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
  const calls = () => (fs.existsSync(path.join(app, 'calls.log')) ? fs.readFileSync(path.join(app, 'calls.log'), 'utf8').trim().split('\n') : []);
  const panel = (t) => t.children[0].children[0].children.map((c) => c.id);
  return { app, install, layout, calls, panel };
}

test('install end to end: a shipped layout is copied, the panel added, the copy switched to; a second run reuses the copy', () => {
  const h = fakeHerdr();
  const r = h.install(['--demo', 'en']);
  assert.strictEqual(r.code, 0, r.err);
  assert.deepStrictEqual(h.panel(h.layout('main')), ['files'], 'the shipped layout is not touched');
  assert.deepStrictEqual(h.panel(h.layout('main-purpose-tree')), ['files', 'purpose-tree']);
  assert.ok(fs.existsSync(path.join(h.app, 'mods', 'purpose-tree', 'main.js')) && fs.existsSync(path.join(h.app, 'mods', 'purpose-tree', '.purpose-tree-install')));
  assert.strictEqual(fs.readdirSync(path.join(h.app, 'purpose-tree')).length, 8, 'demo projects');
  assert.deepStrictEqual(h.calls().filter((c) => /clone|switch/.test(c)), ['do layout.clone', 'do layout.switch']);
  const again = h.install(['--demo', 'en', '--lang', 'zh-TW']);
  assert.strictEqual(again.code, 0, again.err);
  assert.deepStrictEqual(h.calls().filter((c) => /clone/.test(c)).length, 1, 'no second copy');
  assert.deepStrictEqual(h.panel(h.layout('main-purpose-tree')), ['files', 'purpose-tree']);
  assert.deepStrictEqual(h.layout('main-purpose-tree').children[0].children[0].children[1].content.props, { lang: 'zh-TW' });
});

test('install end to end: a failure after the copy removes the copy', () => {
  const h = fakeHerdr();
  const r = h.install([], { FAKE_FAIL: 'layout.switch' });
  assert.strictEqual(r.code, 1);
  assert.ok(h.calls().includes('do layout.clone'), 'control: the copy was made');
  assert.strictEqual(h.layout('main-purpose-tree'), null, 'and removed');
});

test('install end to end: refuses a foreign *-purpose-tree layout and a data file that is not the demo, before any write', () => {
  const h = fakeHerdr();
  fs.writeFileSync(path.join(h.app, 'layouts', 'main-purpose-tree.json'), JSON.stringify({ id: 'mine' }));
  let r = h.install();
  assert.strictEqual(r.code, 1);
  assert.match(r.err, /is not a copy of main/);
  assert.deepStrictEqual(h.layout('main-purpose-tree'), { id: 'mine' });
  assert.ok(!fs.existsSync(path.join(h.app, 'mods')), 'no mod copied');

  const g = fakeHerdr();
  fs.mkdirSync(path.join(g.app, 'purpose-tree'));
  fs.writeFileSync(path.join(g.app, 'purpose-tree', 'cabin.json'), '{"mine":true}');
  r = g.install(['--demo', 'en']);
  assert.strictEqual(r.code, 1);
  assert.match(r.err, /is not the demo's/);
  assert.strictEqual(fs.readFileSync(path.join(g.app, 'purpose-tree', 'cabin.json'), 'utf8'), '{"mine":true}');
  assert.ok(!g.calls().includes('do layout.clone') && !fs.existsSync(path.join(g.app, 'mods')), 'nothing written');
});

// ---- docs ------------------------------------------------------------------------------------
const READMES = ['README.md', 'README.zh-TW.md'];
for (const file of READMES) test(`herdr ${file}: every relative link exists, and it names the installer and the demo`, () => {
  const md = fs.readFileSync(path.join(HERDR, file), 'utf8');
  assert.ok(READMES.every((f) => md.split('\n')[0].includes(`](${f})`)), 'the first line links both languages');
  const slugs = [...md.matchAll(/^#+ (.+)$/gm)].map((m) => m[1].toLowerCase().replace(/[^\p{L}\p{N} -]/gu, '').replace(/ /g, '-'));
  for (const [, a] of md.matchAll(/\]\(#([^)]+)\)/g)) assert.ok(slugs.includes(a), `#${a} is a heading`);
  const links = [...md.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)].map((m) => m[1]).filter((u) => !/^https?:/.test(u));
  assert.ok(links.length >= 2, 'control: links found');
  for (const u of links) assert.ok(fs.existsSync(path.resolve(HERDR, u)), `${u} exists`);
  assert.match(md, /install\.cjs/);
  assert.match(md, /--demo/);
  assert.match(md, /view\.cjs" --json --all/);
  // the README sends people to the command palette: the entry it names is in mod.json and shows this panel
  const palette = JSON.parse(fs.readFileSync(path.join(PANEL, 'mod.json'), 'utf8')).palette ?? [];
  const named = md.match(/command palette[^\n]*?\*\*([^*\n]+)\*\*/)?.[1];
  assert.ok(named, 'control: the README names a palette entry');
  assert.deepStrictEqual(palette.filter((p) => p.title === named).map((p) => [p.command, p.args]), [['layout.select', { stack: 'panel-body', child: 'purpose-tree' }]]);
});

test('herdr READMEs: the guide to the panel names every word on its tabs, switches and bottom lists', async () => {
  const { WORDS } = await import(path.join(PANEL, 'words.js'));
  for (const [file, lang] of [['README.md', 'en'], ['README.zh-TW.md', 'zh-TW']]) {
    const md = fs.readFileSync(path.join(HERDR, file), 'utf8'), w = WORDS[lang];
    const words = [...Object.values(w.tabs), ...Object.values(w.views).flatMap((v) => [v.off, v.on]), w.orphans, w.toSort, w.paused, w.planned, w.other];
    for (const x of words) assert.ok(md.includes(`**${x}**`), `${file} explains ${x}`);
  }
});
