'use strict';
// Run: node --test skills/purpose-tree/tests/herdr-plugins.test.cjs
// The herdr panel's extension point. A plugin is another herdr mod: it publishes cards in
// shared("purpose-tree.cards"), the panel draws them, writes a press to shared("purpose-tree.requests")
// and wakes the plugin with run("<plugin>.request"). A card of the project's own is recorded by decide.cjs, which the panel runs.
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

test('purpose-decide cards from the view json use the same card shape; the panel records the answer itself', async () => {
  const V = await mod('view-data.js');
  const text = JSON.stringify({ sources: {}, nodes: [{ id: 'root', purpose: 'p' }, { id: 'a', parent: 'root', purpose: 'q' }],
    decisions: [{ id: 'D-1', rev: 'ab12cd34', node: 'a', task: 'T-1', question: 'Which way?', asked: '2026-12-20', options: [{ label: 'Fast', cost: 'more bugs' }, { label: 'Safe' }] }] });
  const [c] = V.cardsFromView(text, 'shop');
  assert.strictEqual(c.plugin, V.VIEW_SRC);
  assert.strictEqual(c.key, `${V.VIEW_SRC}:shop:D-1:ab12cd34`);
  assert.deepStrictEqual([c.id, c.title, c.ticket, c.project, c.reply], ['D-1', 'Which way?', 'T-1', 'shop', true]);
  assert.deepStrictEqual(c.buttons, [{ label: 'Fast', desc: 'more bugs', star: false }, { label: 'Safe', desc: '', star: false }]);
  assert.strictEqual(c.details.length, 1, 'asked date and purpose path');
  assert.match(V.answerHint(c, 'Safe'), /--choice B/);
});

const NASTY = `'; touch /tmp/x; $(id) \`id\` "`;
test('the panel answers and tells: only the program /pt-plant recorded, in the folder it recorded, each word its own argument', async () => {
  const V = await mod('view-data.js');
  assert.strictEqual(V.recordFile('/home/u', 'shop'), '/home/u/.config/purpose-tree/panel/shop.json');
  const rec = V.recordOf(JSON.stringify({ repo: '/r', node: '/bin/node', skills: '/s', run: ['evil'] }));
  assert.deepStrictEqual(rec, { repo: '/r', node: '/bin/node', skills: '/s' });
  for (const bad of [null, '', '{', '[]', 'null', { repo: '/r', node: '/n' }, { repo: '/r', node: 'node', skills: '/s' }, { repo: 'r', node: '/n', skills: '/s' }]) {
    assert.strictEqual(V.recordOf(typeof bad === 'object' && bad ? JSON.stringify(bad) : bad), bad === null ? null : false, JSON.stringify(bad)); // null: there is no record
  }
  const c = { id: 'D-1', rev: 'ab12cd34', buttons: [{ label: 'Fast' }, { label: NASTY }] };
  const decide = '/s/purpose-decide/scripts/decide.cjs', named = ['--id', 'D-1', '--rev', 'ab12cd34'];
  assert.deepStrictEqual(V.answerRun(rec, c, { index: 1 }), { command: '/bin/node', cwd: '/r', args: [decide, 'answer', ...named, '--choice', 'B', '--json'] });
  assert.deepStrictEqual(V.answerRun(rec, c, { text: NASTY }).args, [decide, 'answer', ...named, '--text', NASTY, '--json']);
  assert.deepStrictEqual(V.tellRun(rec, c).args, [decide, 'notify', ...named, '--json']);
  assert.ok(V.refreshRun(rec, { dir: '/d', home: '/home/u', slug: 'shop' }).args.includes('--no-fetch'), 'the tracker is not asked again');
  // Shown to a person to paste into a shell: nothing in it may run there.
  const { execFileSync } = require('child_process');
  const shown = V.answerHint(c, '', NASTY).split('--text ')[1];
  assert.strictEqual(execFileSync('/bin/sh', ['-c', `printf %s ${shown}`], { encoding: 'utf8' }), NASTY);
});

test('what decide.cjs said → recorded or not, and one line for the person', async () => {
  const V = await mod('view-data.js');
  const { W } = await mod('words.js');
  const ran = (o, code = 0) => ({ code, stdout: `${JSON.stringify(o)}\n`, stderr: '' });
  const ok = (told, said = null) => V.answerResult(ran({ id: 'D-1', state: 'recorded', answer: 'Fast', told, said }));
  assert.deepStrictEqual(ok('sent'), { ok: true, note: W.told, answer: 'Fast' });
  assert.strictEqual(ok('failed', 'nobody home').note, W.notTold('nobody home'), 'recorded all the same');
  assert.strictEqual(ok('unsure', 'no answer in 15 seconds').note, W.maybeTold, 'the message may be there');
  assert.strictEqual(ok('none').note, W.noNotifier);
  assert.strictEqual(ok(null).note, '', 'the same answer again: nothing was sent');
  const not = (stderr, code = 1) => V.answerResult({ code, stdout: '', stderr });
  assert.deepStrictEqual(not('D-1 is already answered: Fast\n'), { ok: false, note: W.notRecorded('D-1 is already answered: Fast') });
  assert.strictEqual(not('Not recorded: /r/x.yaml (busy)\n').note, W.notRecorded('/r/x.yaml (busy)'), 'the words are not there twice');
  assert.strictEqual(not('', 7).note, W.notRecorded('exit 7'));
  assert.deepStrictEqual(V.answerResult(null), { ok: false, note: W.notSure }, 'no answer in time');
  assert.strictEqual(V.tellResult(ran({ told: 'failed', said: 'blocked' }, 1)), W.notTold('blocked'));
  assert.strictEqual(V.tellResult(ran({ told: 'none' }, 1)), W.noNotifier);
  assert.strictEqual(V.tellResult(null), W.maybeTold);
});

test('the program /pt-plant recorded is not there any more (the skills or the repo were moved): the panel says to run /pt-plant again', async () => {
  const V = await mod('view-data.js');
  const { W } = await mod('words.js');
  // What Node really says when its script is gone.
  const { spawnSync } = require('child_process');
  const r = spawnSync(process.execPath, ['/gone/decide.cjs'], { encoding: 'utf8' });
  const node = { code: r.status, stdout: r.stdout, stderr: r.stderr };
  const none = { code: -1, stdout: '', stderr: '', error: '`herdr.exec`: cannot run /n: No such file or directory (os error 2)' }; // Node itself, or the repo's folder
  const denied = '`herdr.exec`: cannot run /n: Permission denied (os error 13)';
  assert.strictEqual(V.answerResult({ ...none, error: denied }).note, W.notRecorded(denied), 'another reason is shown as it is');
  for (const x of [node, none]) {
    assert.deepStrictEqual(V.answerResult(x), { ok: false, note: W.notRecorded(W.rerun) });
    assert.strictEqual(V.tellResult(x), W.notTold(W.rerun));
    assert.strictEqual(V.refreshResult(x), W.rerun);
  }
  const crash = spawnSync(process.execPath, ['-e', 'throw new TypeError("odd")'], { encoding: 'utf8' });
  assert.strictEqual(V.refreshResult({ code: crash.status, stdout: '', stderr: crash.stderr }), 'TypeError: odd', 'not the last line, which is Node\'s version');
  assert.strictEqual(V.refreshResult({ code: 0, stdout: '', stderr: '' }), '');
  assert.strictEqual(V.refreshResult({ code: 1, stdout: '', stderr: '2026-12-29T01:02:03.004Z /r is not there\n' }), '/r is not there');
  assert.ok(V.refreshResult(null));
});

test('answered and not taken: one line each, newest first, a long answer cut; an older data file has none', async () => {
  const V = await mod('view-data.js');
  const text = (to_take) => JSON.stringify({ sources: {}, nodes: [{ id: 'root', purpose: 'p' }], to_take });
  const rows = V.takingFromView(text([{ id: 'D-1', rev: 'a', choice: 'B', answer: 'Safe' }, { id: 'D-2', rev: 'b', answer: 'x'.repeat(60) }]), 'shop');
  assert.deepStrictEqual(rows.map((d) => [d.key, d.project]), [[V.takingKey('shop', 'D-2', 'b', 'x'.repeat(60)), 'shop'], [V.takingKey('shop', 'D-1', 'a', 'Safe'), 'shop']]);
  assert.notStrictEqual(V.takingKey('shop', 'D-1', 'a', 'Safe'), V.takingKey('shop', 'D-1', 'a', 'Fast'), 'what was said of one answer is not shown on another');
  assert.match(rows[1].text, /D-1.*B/);
  assert.match(rows[0].text, /x{24}…/);
  assert.deepStrictEqual(V.takingFromView(text(undefined), 'shop'), []);
  assert.deepStrictEqual(V.takingFromView('{', 'shop'), []);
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

test('the panel sends nothing itself: no hc, no terminals; it runs ls, open, and in one place a program named by a file in the home folder', () => {
  const src = fs.readFileSync(path.join(PANEL, 'main.js'), 'utf8');
  const herdrImport = /import \{([^}]*)\} from "herdr"/.exec(src)[1].split(',').map((s) => s.trim());
  for (const name of ['hc', 'terminals']) assert.ok(!herdrImport.includes(name), `main.js does not import ${name}`);
  // the whole module is imported only for what an older Herdr may lack
  assert.deepStrictEqual([...new Set([...src.matchAll(/\bherdr(?:\.(\w+)|\[(\w+)\])/g)].map((m) => m[1] ?? `[${m[2]}]`))].sort(), ['[n]', 'agents', 'focused', 'nextCommand']);
  // agents() is only read: which addresses are on screen
  assert.deepStrictEqual([...new Set([...src.matchAll(/\bagents\(\)[^;\n]*/g)].map((m) => m[0]))], ['agents().map((a) => a.address) : [])']);
  assert.deepStrictEqual([...new Set([...src.matchAll(/\bexec\("([^"]+)"/g)].map((m) => m[1]))].sort(), ['ls', 'open']);
  assert.strictEqual([...src.matchAll(/\bexec\(/g)].length, [...src.matchAll(/\bexec\("(ls|open)"/g)].length + 1, 'every other exec names its program');
  const given = [...src.matchAll(/\brunProgram\((?!\{)(.*)/g)].map((m) => m[1]);
  assert.ok(given.length >= 5 && given.every((x) => /^(answerRun|tellRun|refreshRun|talkRun|backRun)\(rec[,)]/.test(x)), 'and that one gets only what these make from a record');
  for (const f of ['parse.js', 'sources.js', 'filter.js']) {
    assert.ok(!fs.existsSync(path.join(PANEL, f)), `${f} is not in the public panel`);
    assert.ok(!FILES.includes(f), `install.cjs does not copy ${f}`);
  }
  assert.ok(FILES.includes('plugins.js'), 'install.cjs copies plugins.js');
});
