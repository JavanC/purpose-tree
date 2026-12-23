'use strict';
// Run: node --test skills/purpose-decide/tests/decide.test.cjs
// decide.cjs: make a decision card from the purpose path, record the answer in
// purpose-tree.decisions.yaml; an answer that cannot be written is parked in an outbox, not lost.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SK = path.join(__dirname, '..', '..');
const DECIDE = path.join(SK, 'purpose-decide', 'scripts', 'decide.cjs');
const PENDING = path.join(SK, 'purpose-tree', 'scripts', 'pending.cjs');
const { parseYaml } = require(path.join(SK, 'purpose-tree', 'scripts', 'validate.cjs'));

const TREE = `version: "3.0"
root:
  id: root
  purpose: Work is done well.
  realized_by:
    - id: login_works
      purpose: Users can log in.
      realized_by:
        - id: retry_ok
          purpose: A failed login is retried safely.
    - id: errors_visible
      purpose: Errors are seen.
`;
const OPTS = [
  { label: 'Retry only network errors', cost: 'misses server-side flakiness' },
  { label: 'Retry every error', cost: 'can hide the real failure' },
];
const CARD = { node: 'retry_ok', question: 'Which errors does login retry?', options: OPTS };

function repo({ tree = TREE, work } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-decide-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  if (tree !== null) fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), tree);
  if (work !== undefined) fs.writeFileSync(path.join(dir, 'purpose-tree.work.yaml'), work);
  const file = path.join(dir, 'purpose-tree.decisions.yaml');
  const outbox = path.join(dir, 'purpose-tree.decisions.outbox.jsonl');
  const exec = (script, args, input) => {
    try { return { code: 0, out: execFileSync('node', [script, ...args], { cwd: dir, input: input === undefined ? '' : JSON.stringify(input), stdio: 'pipe' }).toString() }; }
    catch (e) { return { code: e.status, out: String(e.stdout), err: String(e.stderr) }; }
  };
  return { dir, file, outbox, exec, run: (args, input) => exec(DECIDE, args, input),
    read: () => parseYaml(fs.readFileSync(file, 'utf8')).decisions };
}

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
  const list = r.run(['list']).out;
  assert.doesNotMatch(list, /D-1/);
  assert.match(list, /D-2/);
  assert.strictEqual(r.read()[1].answer, undefined, 'the other card is untouched');
});

test('answer: free text is accepted instead of a letter', () => {
  const r = repo();
  r.run(['card'], CARD);
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--text', 'Retry 5xx too, max 2 times']).code, 0);
  assert.strictEqual(r.read()[0].answer, 'Retry 5xx too, max 2 times');
  assert.strictEqual(r.read()[0].choice, undefined);
});

test('answer: a card that does not exist, a letter that is not an option, a second answer → exit 1, nothing parked', () => {
  const r = repo();
  r.run(['card'], CARD);
  const before = fs.readFileSync(r.file, 'utf8');
  for (const a of [['--id', 'D-9', '--choice', 'A'], ['--id', 'D-1', '--choice', 'C'], ['--id', 'D-1'], ['--id', 'D-1', '--choice', 'A', '--text', 'x']]) {
    assert.strictEqual(r.run(['answer', ...a]).code, 1, a.join(' '));
  }
  assert.strictEqual(fs.readFileSync(r.file, 'utf8'), before);
  assert.strictEqual(fs.existsSync(r.outbox), false);
  r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--choice', 'B']).code, 1);
  assert.strictEqual(r.read()[0].choice, 'A');
});

test('answer with no card file at all → exit 1', () => {
  const r = repo();
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--choice', 'A']).code, 1);
  assert.strictEqual(fs.existsSync(r.outbox), false);
});

test('answer: no tree → exit 2; unparseable tree → exit 4', () => {
  assert.strictEqual(repo({ tree: null }).run(['answer', '--id', 'D-1', '--choice', 'A']).code, 2);
  assert.strictEqual(repo({ tree: 'root: [x\n  - : :\n' }).run(['answer', '--id', 'D-1', '--choice', 'A']).code, 4);
});

test('write-back fails → answer parked in the outbox, list still shows the card; flush records it later', () => {
  const r = repo();
  r.run(['card'], CARD);
  fs.mkdirSync(r.file + '.tmp');
  const res = r.run(['answer', '--id', 'D-1', '--choice', 'B']);
  assert.strictEqual(res.code, 3);
  const parked = fs.readFileSync(r.outbox, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.strictEqual(parked.length, 1);
  assert.strictEqual(parked[0].id, 'D-1');
  assert.strictEqual(parked[0].choice, 'B');
  assert.strictEqual(r.read()[0].answer, undefined, 'the source has no answer yet');
  const list = r.run(['list']).out;
  assert.match(list, /D-1/);
  assert.match(list, /answer waiting in the outbox/);
  // still unwritable: flush keeps it
  assert.strictEqual(r.run(['flush']).code, 3);
  assert.strictEqual(fs.readFileSync(r.outbox, 'utf8').trim().split('\n').length, 1);
  fs.rmdirSync(r.file + '.tmp');
  const f = r.run(['flush']);
  assert.strictEqual(f.code, 0, f.err);
  assert.strictEqual(r.read()[0].answer, 'Retry every error');
  assert.strictEqual(fs.existsSync(r.outbox), false);
  assert.doesNotMatch(r.run(['list']).out, /D-1/);
});

test('flush: a parked answer for a card that is gone stays parked and exits 1; empty outbox is fine', () => {
  const r = repo();
  r.run(['card'], CARD);
  assert.strictEqual(r.run(['flush']).code, 0);
  fs.writeFileSync(r.outbox, JSON.stringify({ id: 'D-7', choice: 'A', on: '2026-12-18' }) + '\n');
  assert.strictEqual(r.run(['flush']).code, 1);
  assert.strictEqual(fs.readFileSync(r.outbox, 'utf8').trim().split('\n').length, 1);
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

test('a failed write never truncates the decision file (other cards survive)', () => {
  const r = repo();
  r.run(['card'], CARD); r.run(['card'], CARD);
  const before = fs.readFileSync(r.file, 'utf8');
  fs.mkdirSync(r.file + '.tmp');
  assert.strictEqual(r.run(['answer', '--id', 'D-2', '--choice', 'A']).code, 3);
  assert.strictEqual(fs.readFileSync(r.file, 'utf8'), before);
  assert.strictEqual(fs.readdirSync(r.dir).includes('purpose-tree.decisions.yaml'), true);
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

test('a card with an answer already parked rejects a second answer; flush then clears cleanly', () => {
  const r = repo();
  r.run(['card'], CARD);
  fs.mkdirSync(r.file + '.tmp');
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--choice', 'A']).code, 3);
  const second = r.run(['answer', '--id', 'D-1', '--choice', 'B']);
  assert.strictEqual(second.code, 1);
  assert.match(second.err, /flush/);
  assert.strictEqual(fs.readFileSync(r.outbox, 'utf8').trim().split('\n').length, 1);
  fs.rmdirSync(r.file + '.tmp');
  assert.strictEqual(r.run(['flush']).code, 0);
  assert.strictEqual(r.read()[0].choice, 'A');
});
