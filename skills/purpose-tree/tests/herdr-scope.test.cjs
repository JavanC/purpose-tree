// The herdr panel's second switch: it goes Today → Near → All → Today.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { PANEL, panel } = require('./panel.cjs');

const logic = () => import(path.join(PANEL, 'logic.js'));
const viewData = () => import(path.join(PANEL, 'view-data.js'));

// 2026-12-30 is a Wednesday: the next two working days are 12/31 and 1/1.
const TODAY = '2026-12-30';
const TASKS = [
  { id: 'yesterday', state: 'idle', due: '2026-12-29' },
  { id: 'today', state: 'idle', due: '2026-12-30' },
  { id: 'tomorrow', state: 'idle', due: '2026-12-31' },
  { id: 'second_day', state: 'idle', due: '2027-01-01' },
  { id: 'later', state: 'idle', due: '2027-01-20' },
  { id: 'no_date', state: 'idle' },
  { id: 'active', state: 'active', due: '2027-01-20' },
  { id: 'waiting', state: 'waiting' },
  { id: 'carded', state: 'idle', due: '2027-01-20' },
  { id: 'done_today', state: 'done' },
];

async function doc(tasks, slug = 'shop') {
  const V = await viewData();
  const json = { sources: {}, nodes: [{ id: 'root', purpose: 'r' }, { id: 'a', parent: 'root', purpose: 'a', tasks: tasks.map((t) => ({ title: t.id, ...t })) }] };
  return V.docFromView(JSON.stringify(json), slug).doc;
}

test('scope: the three ranges list different tasks, and the numbers are counted from what is listed', async () => {
  const L = await logic(), d = await doc(TASKS);
  const listed = (scope) => {
    const s = L.scopeDoc(d, { today: TODAY, info: () => null, hasCard: (tk) => tk.id === 'carded', scope });
    return { ids: s.nodes.get('a').tickets.map((t) => t.id), count: L.dot(s.nodes.get('root')).total };
  };
  const todays = ['yesterday', 'today', 'active', 'waiting', 'carded', 'done_today'];
  assert.deepStrictEqual(listed('today'), { ids: todays, count: 5 });
  assert.deepStrictEqual(listed('near'), { ids: ['yesterday', 'today', 'tomorrow', 'second_day', 'active', 'waiting', 'carded', 'done_today'], count: 7 });
  assert.deepStrictEqual(listed('all'), { ids: TASKS.map((t) => t.id), count: 9 });
});

test('scope: the button goes today, near, all and back, and its word says which one is on', async () => {
  const L = await logic(), { setLang } = await import(path.join(PANEL, 'words.js'));
  assert.deepStrictEqual(['today', 'near', 'all'].map(L.nextScope), ['near', 'all', 'today']);
  setLang('en');
  assert.deepStrictEqual(['near', 'today', 'all'].map((s) => L.viewLabel('scope', s)), ['Near', 'Today', 'All']);
  setLang('zh-TW');
  assert.deepStrictEqual(['near', 'today', 'all'].map((s) => L.viewLabel('scope', s)), ['近期', '今日', '全期']);
  setLang('en');
});

test('scope: what was saved is read, the old far switch too, and anything else is near', async () => {
  const L = await logic();
  const old = (v) => L.oldView({ views: JSON.stringify({ p: v }) }, 'p').scope, now = (v) => L.parseSpaceViews(JSON.stringify({ s: v })).s.scope;
  assert.strictEqual(old({ far: true }), 'all');
  assert.strictEqual(old({ far: false }), 'near');
  for (const read of [old, now]) {
    assert.strictEqual(read({ scope: 'today' }), 'today');
    assert.strictEqual(read({ scope: 'all' }), 'all');
    for (const bad of [{}, { scope: 'week' }, { scope: 1 }, { scope: null }, { far: 'yes' }]) assert.strictEqual(read(bad), 'near', JSON.stringify(bad));
  }
  assert.strictEqual(L.spaceView({}, 's').scope, 'near');
});

test('scope: the panel recounts every project on each press', async () => {
  const L = await logic();
  const far = [{ id: 'S-1', state: 'idle', due: '2099-01-01' }, { id: 'S-2', state: 'idle', due: '2000-01-01' }];
  const p = await panel({ shop: await doc(far), blog: await doc(far, 'blog') }, []);
  p.group = { byTicket: new Map() };
  p.cur = 'shop';
  const cx = { notify() {} };
  const seen = () => [p.view().scope, ...['shop', 'blog'].map((x) => L.dot(p.viewDoc(x).nodes.get('root')).total)];
  const steps = [seen()];
  for (let i = 0; i < 3; i++) { p.setView('scope', cx); steps.push(seen()); }
  assert.deepStrictEqual(steps, [['near', 1, 1], ['all', 2, 2], ['today', 1, 1], ['near', 1, 1]]);
});
