'use strict';
// Run: node --test skills/purpose-decide/tests/decide.test.cjs
// decide.cjs: make a decision card from the purpose path, record the answer under it in purpose-tree.work.yaml.
// An answer is recorded, or the person is told at once that it was not.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { repo, SK, DECIDE, OPTS, CARD } = require('./fakes.cjs');
const PENDING = path.join(SK, 'purpose-tree', 'scripts', 'pending.cjs');
const { revOf } = require(path.join(SK, 'purpose-tree', 'scripts', 'decisions.cjs'));

test('card: path from the root with each purpose, the question, one cost line per option; recorded as open', () => {
  const r = repo();
  const res = r.run(['card'], CARD);
  assert.strictEqual(res.code, 0, res.err);
  const lines = res.out.split('\n');
  assert.match(res.out, /Which errors does login retry\?/);
  const idx = (re) => lines.findIndex((l) => re.test(l));
  assert.ok(idx(/root.*Work is done well/) >= 0 && idx(/root.*Work/) < idx(/login_works.*Users can log in/) && idx(/login_works/) < idx(/retry_ok.*retried safely/), 'path in order, with purposes');
  assert.ok(lines.some((l) => /^\s*A\..*Retry only network errors.*misses server-side flakiness/.test(l)));
  assert.ok(lines.some((l) => /^\s*B\..*Retry every error.*can hide the real failure/.test(l)));
  assert.doesNotMatch(res.out, /undefined|\[object/);
  const d = r.read();
  assert.strictEqual(d.length, 1);
  assert.strictEqual(d[0].node, 'retry_ok');
  assert.strictEqual(d[0].answer, undefined);
});

test('card: a task resolves to the node its intake chose', () => {
  const r = repo({ work: 'intake:\n  - id: g1\n    idea: "x"\n    chose: "login_works"\n    premortem:\n      - "y"\n    tasks:\n      - "T-12"\n' });
  const res = r.run(['card'], { task: 'T-12', question: 'Q?', options: OPTS });
  assert.strictEqual(res.code, 0, res.err);
  assert.match(res.out, /login_works.*Users can log in/);
  assert.strictEqual(r.read()[0].node, 'login_works');
  assert.strictEqual(r.read()[0].task, 'T-12');
});

test('card: a task bound to a draft shows the draft under its parent path', () => {
  const r = repo({ work: 'intake:\n  - id: g1\n    idea: "x"\n    chose: "draft:retry_safely"\n    premortem:\n      - "y"\n    tasks:\n      - "T-13"\n' });
  r.exec(PENDING, ['--source', 'work'], { items: [{ kind: 'draft', slug: 'retry_safely', parent: 'login_works', text: 'Retry safely' }] });
  const res = r.run(['card'], { task: 'T-13', question: 'Q?', options: OPTS });
  assert.strictEqual(res.code, 0, res.err);
  assert.match(res.out, /login_works.*Users can log in/);
  assert.match(res.out, /draft:retry_safely.*Retry safely/);
});

test('card: ids count up', () => {
  const r = repo();
  r.run(['card'], CARD); r.run(['card'], CARD);
  assert.deepStrictEqual(r.read().map((d) => d.id), ['D-1', 'D-2']);
});

test('card: no tree → exit 2, one line that names /pt-plant, nothing written', () => {
  const r = repo({ tree: null });
  const res = r.run(['card'], CARD);
  assert.strictEqual(res.code, 2);
  assert.match(res.err + res.out, /^[^\n]*\/pt-plant[^\n]*\n$/);
  assert.strictEqual(fs.existsSync(r.file), false);
});

test('card: unparseable tree → exit 4, nothing written', () => {
  const r = repo({ tree: 'version: "3.0"\nroot: [unclosed\n  - : :\n' });
  const res = r.run(['card'], CARD);
  assert.strictEqual(res.code, 4);
  assert.match(res.err, /purpose-tree\.yaml/);
  assert.strictEqual(fs.existsSync(r.file), false);
});

test('card: a node or task that does not exist → exit 1, nothing written', () => {
  const r = repo();
  const a = r.run(['card'], { ...CARD, node: 'no_such_node' });
  assert.strictEqual(a.code, 1);
  assert.match(a.err, /no_such_node/);
  const b = r.run(['card'], { task: 'T-99', question: 'Q?', options: OPTS });
  assert.strictEqual(b.code, 1);
  assert.match(b.err, /T-99/);
  assert.strictEqual(fs.existsSync(r.file), false);
});

test('card: bad input is rejected (both node and task, <2 options, option without cost, multi-line)', () => {
  const r = repo();
  const bad = [
    { ...CARD, task: 'T-1' },
    { ...CARD, node: undefined },
    { ...CARD, options: [OPTS[0]] },
    { ...CARD, options: [OPTS[0], { label: 'x' }] },
    { ...CARD, options: [OPTS[0], { label: 'x', cost: 'a\nb' }] },
    { ...CARD, question: '  ' },
  ];
  for (const b of bad) assert.strictEqual(r.run(['card'], b).code, 1, JSON.stringify(b));
  assert.strictEqual(fs.existsSync(r.file), false);
  const notJson = repo();
  assert.strictEqual(notJson.exec(DECIDE, ['card'], undefined).code, 1);
});

test('answer: records the answer; list has one fewer open decision', () => {
  const r = repo();
  r.run(['card'], CARD); r.run(['card'], { ...CARD, question: 'Second?' });
  assert.match(r.run(['list']).out, /D-1[\s\S]*D-2/);
  const res = r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  assert.strictEqual(res.code, 0, res.err);
  const d = r.read()[0];
  assert.strictEqual(d.answer, 'Retry only network errors');
  assert.strictEqual(d.choice, 'A');
  assert.match(String(d.answered), /^\d{4}-\d{2}-\d{2}$/);
  const [open, answered] = r.run(['list']).out.split('Answered, and no agent has taken it yet');
  assert.doesNotMatch(open, /D-1/);
  assert.match(open, /D-2/);
  assert.match(answered, /D-1.*Retry only network errors/);
  assert.strictEqual(r.read()[1].answer, undefined, 'the other card is untouched');
});

test('answer: free text is accepted instead of a letter', () => {
  const r = repo();
  r.run(['card'], CARD);
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--text', 'Retry 5xx too, max 2 times']).code, 0);
  assert.strictEqual(r.read()[0].answer, 'Retry 5xx too, max 2 times');
  assert.strictEqual(r.read()[0].choice, undefined);
});

test('answer: a card that does not exist, a letter that is not an option, another answer → exit 1, nothing written', () => {
  const r = repo();
  r.run(['card'], CARD);
  const before = fs.readFileSync(r.file, 'utf8');
  for (const a of [['--id', 'D-9', '--choice', 'A'], ['--id', 'D-1', '--choice', 'C'], ['--id', 'D-1'], ['--id', 'D-1', '--choice', 'A', '--text', 'x']]) {
    assert.strictEqual(r.run(['answer', ...a]).code, 1, a.join(' '));
  }
  assert.strictEqual(fs.readFileSync(r.file, 'utf8'), before);
  r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--choice', 'B']).code, 1);
  assert.strictEqual(r.read()[0].choice, 'A');
});

test('answer with no card file at all → exit 1', () => {
  const r = repo();
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--choice', 'A']).code, 1);
  assert.strictEqual(fs.existsSync(r.file), false);
});

test('answer: no tree → exit 2; unparseable tree → exit 4', () => {
  assert.strictEqual(repo({ tree: null }).run(['answer', '--id', 'D-1', '--choice', 'A']).code, 2);
  assert.strictEqual(repo({ tree: 'root: [x\n  - : :\n' }).run(['answer', '--id', 'D-1', '--choice', 'A']).code, 4);
});

const readOnly = (dir, fn) => { fs.chmodSync(dir, 0o555); try { return fn(); } finally { fs.chmodSync(dir, 0o755); } };

test('the answer cannot be written: exit 1, it says so and where; the file is as it was, and the same answer can be given again', { skip: process.getuid?.() === 0 }, () => {
  const r = repo();
  r.run(['card'], CARD); r.run(['card'], CARD);
  const before = fs.readFileSync(r.file, 'utf8');
  const res = readOnly(r.dir, () => r.run(['answer', '--id', 'D-1', '--choice', 'B']));
  assert.strictEqual(res.code, 1);
  assert.match(res.err, /^Not recorded: .*purpose-tree\.work\.yaml/);
  assert.strictEqual(res.out, '');
  assert.strictEqual(fs.readFileSync(r.file, 'utf8'), before);
  assert.deepStrictEqual(fs.readdirSync(r.dir).sort(), ['.git', 'purpose-tree.work.yaml', 'purpose-tree.yaml']);
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--choice', 'B']).code, 0);
  assert.strictEqual(r.read()[0].choice, 'B');
});

test('a lock a crashed program left: told to try again; one older than 30 seconds is cleared', () => {
  const r = repo();
  r.run(['card'], CARD);
  const lock = r.file + '.lock';
  fs.writeFileSync(lock, 'someone');
  const res = r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  assert.strictEqual(res.code, 1);
  assert.match(res.err, /try again in 30 seconds/);
  assert.strictEqual(fs.readFileSync(lock, 'utf8'), 'someone', 'a fresh lock is left to its owner');
  const old = new Date(Date.now() - 31000);
  fs.utimesSync(lock, old, old);
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--choice', 'A']).code, 0);
  assert.strictEqual(fs.existsSync(lock), false);
});

test('an answer changes its own card only: intakes, comments and fields this version does not know stay byte for byte', () => {
  const head = 'intake:\n  - id: g1 # mine\n    chose: "retry_ok"\n    premortem:\n      - "y"\n';
  const r = repo({ work: head });
  r.run(['card'], CARD); r.run(['card'], { ...CARD, question: 'Second?' });
  const text = fs.readFileSync(r.file, 'utf8').replace('    question: "Second?"', '    later_field: "kept" # why\n    question: "Second?"');
  assert.match(text, /later_field/, 'control: the field is in the file');
  fs.writeFileSync(r.file, text);
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--choice', 'A']).code, 0);
  assert.strictEqual(r.run(['answer', '--id', 'D-2', '--choice', 'A']).code, 0);
  const now = fs.readFileSync(r.file, 'utf8');
  assert.ok(now.startsWith(head));
  assert.strictEqual(now.replace(/    (answer|choice|answered|to_take): .*\n/g, ''), text);
});

test('answer --change replaces an answer; without it the first answer stands and is shown', () => {
  const r = repo();
  r.run(['card'], CARD);
  r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  r.run(['take', '--id', 'D-1']);
  const no = r.run(['answer', '--id', 'D-1', '--choice', 'B']);
  assert.strictEqual(no.code, 1);
  assert.match(no.err, /already answered: .*Retry only network errors.*--change/);
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--text', 'neither', '--change']).code, 0);
  assert.deepStrictEqual([r.read()[0].answer, r.read()[0].choice, r.read()[0].to_take], ['neither', undefined, true], 'the new answer waits to be taken');
});

test('take: the agent gets the answer once; taking it again says it was taken; an open card cannot be taken', () => {
  const r = repo();
  r.run(['card'], CARD);
  assert.strictEqual(r.run(['take', '--id', 'D-1']).code, 1);
  r.run(['answer', '--id', 'D-1', '--choice', 'B']);
  assert.strictEqual(r.read()[0].to_take, true);
  const first = r.run(['take', '--id', 'D-1']);
  assert.strictEqual(first.code, 0);
  assert.match(first.out, /Which errors does login retry\?[\s\S]*Retry every error/);
  assert.doesNotMatch(first.out, /already taken/);
  assert.strictEqual(r.read()[0].to_take, undefined);
  assert.strictEqual(r.read()[0].answer, 'Retry every error');
  assert.match(r.run(['take', '--id', 'D-1']).out, /already taken/);
  assert.doesNotMatch(r.run(['list']).out, /D-1/);
});

test('answer --take: the agent that heard the answer records and takes it in one go', () => {
  const r = repo();
  r.run(['card'], CARD);
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--choice', 'A', '--take']).code, 0);
  assert.deepStrictEqual([r.read()[0].choice, r.read()[0].to_take], ['A', undefined]);
});

// The panel records the answer first; the agent that asked then records the same one with --take.
test('answer --take on an answer that waits takes it, and does not say that nobody has', () => {
  const r = repo();
  r.run(['card'], CARD);
  r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  assert.match(r.run(['answer', '--id', 'D-1', '--choice', 'A']).out, /no agent has taken it yet/, 'control: it waits');
  const took = r.run(['answer', '--id', 'D-1', '--choice', 'A', '--take']);
  assert.strictEqual(took.code, 0);
  assert.match(took.out, /you have taken it now/);
  assert.doesNotMatch(took.out, /no agent has taken|notify|nothing was done/);
  assert.strictEqual(r.read()[0].to_take, undefined);
  assert.match(r.run(['answer', '--id', 'D-1', '--choice', 'A', '--take']).out, /taken; nothing was done/, 'the second time there is nothing left to take');
});

test('--rev: an answer to a card whose text changed is refused; the present one is accepted', () => {
  const r = repo();
  r.run(['card'], CARD);
  const old = revOf(r.read()[0]);
  fs.writeFileSync(r.file, fs.readFileSync(r.file, 'utf8').replace('can hide the real failure', 'costs a day'));
  const no = r.run(['answer', '--id', 'D-1', '--choice', 'B', '--rev', old]);
  assert.strictEqual(no.code, 1);
  assert.strictEqual(r.read()[0].answer, undefined);
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--choice', 'B', '--rev', revOf(r.read()[0])]).code, 0);
});

test('list: nothing open → says so (positive control: it does list when something is open)', () => {
  const r = repo();
  assert.match(r.run(['list']).out, /No open decisions/);
  r.run(['card'], CARD);
  assert.doesNotMatch(r.run(['list']).out, /No open decisions/);
});

test('docs: purpose-decide loads purpose-tree first and handles nobody-to-ask; purpose-work hands over', () => {
  const md = fs.readFileSync(path.join(SK, 'purpose-decide', 'SKILL.md'), 'utf8');
  assert.match(md, /^---\nname: purpose-decide\n/);
  assert.match(md, /purpose-tree\/SKILL\.md/);
  assert.match(md, /DECISION/);
  assert.match(md, /exit 2: .*`\/pt-plant`/);
  assert.match(fs.readFileSync(path.join(SK, 'purpose-work', 'SKILL.md'), 'utf8'), /purpose-decide/);
});

test('characters the YAML reader cannot round-trip are rejected (U+2028/2029, control, lone surrogate)', () => {
  const r = repo();
  for (const bad of ['a\u2028b', 'a\u2029b', 'form\ffeed', 'a\u0001b', 'a\ud800b']) {
    assert.strictEqual(r.run(['card'], { ...CARD, question: bad }).code, 1, JSON.stringify(bad));
    assert.strictEqual(r.run(['card'], { ...CARD, options: [OPTS[0], { label: 'x', cost: bad }] }).code, 1);
  }
  assert.strictEqual(fs.existsSync(r.file), false);
  r.run(['card'], CARD);
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--text', 'a\u2028b']).code, 1);
  assert.strictEqual(r.run(['list']).code, 0, 'file still readable');
});
