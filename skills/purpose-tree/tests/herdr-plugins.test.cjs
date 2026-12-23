'use strict';
// Run: node --test skills/purpose-tree/tests/herdr-plugins.test.cjs
// The herdr panel's extension point. A plugin is another herdr mod: it publishes cards in
// shared("purpose-tree.cards"), the panel draws them, writes a press to shared("purpose-tree.requests")
// and wakes the plugin with run("<plugin>.request"). The panel itself runs no command and sends nothing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const HERDR = path.join(__dirname, '..', 'adapters', 'views', 'herdr');
const PANEL = path.join(HERDR, 'mods', 'purpose-tree');
const mod = (f) => import(path.join(PANEL, f));
const { FILES } = require(path.join(HERDR, 'install.cjs'));

const NOW = 1_000_000_000;
const card = (over) => ({ uid: 'u1', id: 'D1', title: 'Ship the new search?', buttons: [{ label: 'A' }], ...over });

test('plugin cards: fresh cards of each plugin are read and normalized; sent, stale and malformed ones are not', async () => {
  const { pluginCards, STALE_MS } = await mod('plugins.js');
  const shared = {
    'pt-a': { at: NOW - 1000, cards: [
      card({ ticket: 'CB-12', project: 'cabin', text: 'more words', buttons: [{ label: 'A', desc: 'now', star: true }, { label: 'B' }, { label: '' }, 'junk'],
        reply: true, note: 'last reply', details: ['asked 12/20', 3], links: [{ label: 'notes.md', path: '/home/u/notes.md' }, { label: 'x' }] }),
      card({ uid: 'u2', state: 'sent' }),
      card({ uid: 'u3', id: undefined }),
      card({ uid: 'u4', title: '' }),
      { id: 'no-uid', title: 'x', buttons: [] },
      'junk',
    ] },
    'pt-old': { at: NOW - STALE_MS - 1, cards: [card({ uid: 'o1' })] },
    'pt-bad': 'x',
  };
  const cs = pluginCards(shared, NOW);
  assert.deepStrictEqual(cs.map((c) => c.key), ['pt-a:u1', 'pt-a:u3'], 'sent, untitled, uid-less, stale and junk entries are left out');
  assert.deepStrictEqual(cs[0], {
    key: 'pt-a:u1', plugin: 'pt-a', uid: 'u1', id: 'D1', title: 'Ship the new search?', ticket: 'CB-12', project: 'cabin', text: 'more words',
    buttons: [{ label: 'A', desc: 'now', star: true }, { label: 'B', desc: '', star: false }],
    reply: true, note: 'last reply', details: ['asked 12/20'], links: [{ label: 'notes.md', path: '/home/u/notes.md', machine: null }],
    state: '', error: '', rev: '', fallback: [], unplaced: '',
  });
  assert.strictEqual(pluginCards({ 'pt-a': { at: NOW, cards: [card({ rev: 'r7' })] } }, NOW)[0].rev, 'r7', 'a card keeps its revision');
  assert.strictEqual(cs[1].id, '', 'a card may have no id');
  assert.deepStrictEqual(pluginCards(undefined, NOW), [], 'no plugin: no cards');
});

test('plugin notices and errors: one line each, from fresh plugins only', async () => {
  const { pluginNotices, pluginErrors, STALE_MS } = await mod('plugins.js');
  const shared = {
    'pt-a': { at: NOW, cards: [], error: 'not sent, press again',
      notices: [{ id: 'n1', text: 'D3 was recorded but nobody was told', action: 'Resend' }, { id: 'n2', text: 'plain' }, { text: 'no id' }] },
    'pt-old': { at: NOW - STALE_MS - 1, error: 'old', notices: [{ id: 'n9', text: 'old' }] },
  };
  assert.deepStrictEqual(pluginNotices(shared, NOW), [
    { key: 'pt-a:n1', plugin: 'pt-a', id: 'n1', text: 'D3 was recorded but nobody was told', action: 'Resend' },
    { key: 'pt-a:n2', plugin: 'pt-a', id: 'n2', text: 'plain', action: '' },
  ]);
  assert.deepStrictEqual(pluginErrors(shared, NOW), ['not sent, press again']);
});

test('requests: a press is appended with the next number; old ones are dropped; a bad one is refused', async () => {
  const { addRequest, REQUEST_KEEP_MS } = await mod('plugins.js');
  let list = addRequest(undefined, { plugin: 'pt-a', uid: 'u1', button: 'A', index: 0 }, NOW);
  assert.deepStrictEqual(list, [{ seq: 1, at: NOW, plugin: 'pt-a', uid: 'u1', button: 'A', index: 0 }]);
  list = addRequest(list, { plugin: 'pt-a', uid: 'u1', text: 'why not B?' }, NOW + 5);
  assert.deepStrictEqual(list.map((r) => [r.seq, r.text ?? r.button]), [[1, 'A'], [2, 'why not B?']]);
  list = addRequest(list, { plugin: 'pt-a', notice: 'n1' }, NOW + 5 + REQUEST_KEEP_MS + 1);
  assert.deepStrictEqual(list.map((r) => r.seq), [3], 'requests older than the keep window are dropped; numbers keep rising');
  assert.deepStrictEqual(addRequest(list, { uid: 'u1' }, NOW), list, 'no plugin: not added');
  assert.deepStrictEqual(addRequest(list, { plugin: 'pt-a', uid: 'u1', junk: 1 }, NOW + 5 + REQUEST_KEEP_MS + 2).at(-1),
    { seq: 4, at: NOW + 5 + REQUEST_KEEP_MS + 2, plugin: 'pt-a', uid: 'u1' }, 'only known fields are kept');
  assert.strictEqual(addRequest([], { plugin: 'pt-a', uid: 'u1', button: 'A', rev: 'r7' }, NOW)[0].rev, 'r7',
    'the revision of the card the person saw goes with the press, so the plugin can refuse a press on an older version');
});

test('pending presses: the card is hidden until its plugin has seen the press; no answer in time is an error', async () => {
  const { settlePending, ACK_MS } = await mod('plugins.js');
  const pending = { 'pt-a:u1': { plugin: 'pt-a', seq: 3, at: NOW }, 'pt-b:u9': { plugin: 'pt-b', seq: 4, at: NOW } };
  // pt-a has handled up to seq 3; pt-b has not answered yet
  let r = settlePending(pending, { 'pt-a': { at: NOW, seen: 3, cards: [] }, 'pt-b': { at: NOW, seen: 2, cards: [] } }, NOW + 100);
  assert.deepStrictEqual(Object.keys(r.pending), ['pt-b:u9'], 'seen: no longer pending (the plugin\'s own card state shows from now on)');
  assert.deepStrictEqual(r.expired, []);
  r = settlePending(r.pending, { 'pt-b': { at: NOW, seen: 2, cards: [] } }, NOW + ACK_MS + 1);
  assert.deepStrictEqual(r.pending, {}, 'too late: the card comes back');
  assert.deepStrictEqual(r.expired, ['pt-b'], 'and the panel says that plugin did not answer');
  r = settlePending({ 'pt-c:u1': { plugin: 'pt-c', seq: 1, at: NOW } }, undefined, NOW + ACK_MS + 1);
  assert.deepStrictEqual(r.expired, ['pt-c'], 'a plugin that is not loaded never answers');
  assert.deepStrictEqual(settlePending(undefined, {}, NOW), { pending: {}, expired: [] });
  const { STALE_MS } = await mod('plugins.js');
  r = settlePending({ 'pt-d:u1': { plugin: 'pt-d', seq: 2, at: NOW } }, { 'pt-d': { at: NOW - STALE_MS - 1, seen: 9 } }, NOW + 10);
  assert.deepStrictEqual(Object.keys(r.pending), ['pt-d:u1'], 'a stale entry (its mod is gone) settles nothing');
});

test('request numbers never fall below what a plugin has already seen, so a reset request list cannot fake an answer', async () => {
  const { addRequest, maxSeen, STALE_MS } = await mod('plugins.js');
  const cards = { 'pt-a': { at: NOW, seen: 41 }, 'pt-b': { at: NOW - STALE_MS - 1, seen: 90 }, 'pt-c': 'junk' };
  assert.strictEqual(maxSeen(cards), 90, 'stale entries count too: their numbers were used');
  assert.strictEqual(maxSeen(undefined), 0);
  assert.strictEqual(addRequest([], { plugin: 'pt-a', uid: 'u1' }, NOW, maxSeen(cards))[0].seq, 91);
  assert.strictEqual(addRequest([{ seq: 95, at: NOW, plugin: 'pt-a' }], { plugin: 'pt-a', uid: 'u1' }, NOW, 90).at(-1).seq, 96);
});

test('view json cards: a button label that is not on the card shows the general command, never a guessed choice', async () => {
  const V = await mod('view-data.js');
  const c = { id: 'D-1', buttons: [{ label: 'Fast' }, { label: 'Safe' }] };
  assert.match(V.answerHint(c, 'Safe'), /--choice B/);
  assert.match(V.answerHint(c, 'Gone'), /--choice A\|B/, 'unknown label: A|B, not A');
});

test('purpose-decide cards from the view json use the same card shape; the panel answers them itself (shows the command)', async () => {
  const V = await mod('view-data.js');
  const text = JSON.stringify({ sources: {}, nodes: [{ id: 'root', purpose: 'p' }, { id: 'a', parent: 'root', purpose: 'q' }],
    decisions: [{ id: 'D-1', node: 'a', task: 'T-1', question: 'Which way?', asked: '2026-12-20', options: [{ label: 'Fast', cost: 'more bugs' }, { label: 'Safe' }] }] });
  const [c] = V.cardsFromView(text, 'shop');
  assert.strictEqual(c.plugin, V.VIEW_SRC);
  assert.strictEqual(c.key, `${V.VIEW_SRC}:shop:D-1`);
  assert.deepStrictEqual([c.id, c.title, c.ticket, c.project, c.reply], ['D-1', 'Which way?', 'T-1', 'shop', true]);
  assert.deepStrictEqual(c.buttons, [{ label: 'Fast', desc: 'more bugs', star: false }, { label: 'Safe', desc: '', star: false }]);
  assert.strictEqual(c.details.length, 2, 'asked date and purpose path, then how to record the answer');
  assert.match(c.details[1], /decide\.cjs answer --id D-1/);
  assert.match(V.answerHint(c, 'Safe'), /--choice B/);
});

test('cards hang on tasks by their ticket field first, then by task ids in their words', async () => {
  const L = await mod('logic.js');
  const V = await mod('view-data.js');
  const doc = V.docFromView(JSON.stringify({ sources: {}, nodes: [{ id: 'root', purpose: 'p', tasks: [{ id: 'CB-12' }, { id: 'CB-15' }] }] }), 'cabin').doc;
  const cards = [
    { key: 'p:1', title: 'about CB-15 too', ticket: 'CB-12', text: '' },
    { key: 'p:2', title: 'plain', text: 'see CB-15' },
    { key: 'p:3', title: 'nothing', project: 'cabin', text: '' },
    { key: 'p:4', title: 'nowhere', text: '' },
  ];
  const g = L.groupCards(cards, { cabin: doc });
  assert.deepStrictEqual([...g.byTicket].map(([k, cs]) => [k, cs.map((c) => c.key)]), [['cabin|CB-12', ['p:1']], ['cabin|CB-15', ['p:2']]]);
  assert.deepStrictEqual([...g.orphans].map(([k, cs]) => [k, cs.map((c) => c.key)]), [['cabin', ['p:3']]]);
  assert.strictEqual(L.cardTitle({ id: 'D1', title: 'CB-12 Ship it: which way?' }, 'CB-12', 'Ship it now'), 'D1 which way?', 'the task id and its title are not repeated');
  assert.strictEqual(L.cardTitle({ id: '', title: 'Pick one' }), 'Pick one', 'no id: the title alone');
  // The task's id in brackets: the brackets go with it, unless they hold more than the id.
  for (const [title, want] of [
    ['Ship it (CB-12)', 'Ship it'], ['Ship it (CB-12) now?', 'Ship it now?'], ['Ship it (CB-12): how?', 'Ship it: how?'],
    ['要不要上線（CB-12）？', '要不要上線？'], ['[CB-12] Which way?', 'Which way?'], ['【CB-12】哪一個', '哪一個'],
    ['[CB-12] Ship it: which way?', 'which way?'],
    ['Keep it (after CB-12)?', 'Keep it (after CB-12)?'], ['Order (CB-12, CB-15)', 'Order (CB-12, CB-15)'], ['Ship it (CB-15)', 'Ship it (CB-15)'],
  ]) assert.strictEqual(L.cardTitle({ id: '', title }, 'CB-12', 'Ship it now'), want, title);
});

test('the panel runs no command of its own and sends nothing: no hc, no terminals, exec only for ls and open', () => {
  const src = fs.readFileSync(path.join(PANEL, 'main.js'), 'utf8');
  const herdrImport = /import \{([^}]*)\} from "herdr"/.exec(src)[1].split(',').map((s) => s.trim());
  for (const name of ['hc', 'terminals', 'agents']) assert.ok(!herdrImport.includes(name), `main.js does not import ${name}`);
  assert.deepStrictEqual([...new Set([...src.matchAll(/\bexec\("([^"]+)"/g)].map((m) => m[1]))].sort(), ['ls', 'open']);
  assert.strictEqual([...src.matchAll(/\bexec\(/g)].length, [...src.matchAll(/\bexec\("(ls|open)"/g)].length, 'every exec names its program');
  for (const f of ['parse.js', 'sources.js', 'filter.js']) {
    assert.ok(!fs.existsSync(path.join(PANEL, f)), `${f} is not in the public panel`);
    assert.ok(!FILES.includes(f), `install.cjs does not copy ${f}`);
  }
  assert.ok(FILES.includes('plugins.js'), 'install.cjs copies plugins.js');
});
