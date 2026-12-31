'use strict';
// Run: node --test skills/purpose-decide/tests/decide-together.test.cjs
// Several programs write the cards at the same moment (the panel, an agent, another agent): nothing that was
// reported as saved may be missing afterwards.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

const SK = path.join(__dirname, '..', '..');
const DECIDE = path.join(SK, 'purpose-decide', 'scripts', 'decide.cjs');
const WORK = path.join(SK, 'purpose-work', 'scripts', 'work.cjs');
const { parseYaml } = require(path.join(SK, 'purpose-tree', 'scripts', 'validate.cjs'));

const TREE = 'version: "3.0"\nroot:\n  id: root\n  purpose: Work is done well.\n';
const OPTIONS = [{ label: 'yes', cost: 'x' }, { label: 'no', cost: 'y' }];
const TIMES = 10;

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-together-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-home-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), TREE);
  const run = (script, args, input) => new Promise((done) => {
    const p = spawn(process.execPath, [script, ...args], { cwd: dir, env: { ...process.env, HOME: home } });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => done({ code, err }));
    p.stdin.end(input === undefined ? '' : JSON.stringify(input));
  });
  // Where the cards are: the work file, or the file an older version kept them in.
  const cards = () => ['purpose-tree.work.yaml', 'purpose-tree.decisions.yaml'].map((f) => path.join(dir, f)).filter(fs.existsSync)
    .flatMap((f) => parseYaml(fs.readFileSync(f, 'utf8')).decisions || []);
  return { dir, run, cards };
}
const all = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));

test('ten cards made at the same moment: ten are kept, each with its own number', async () => {
  const r = repo();
  const said = await all(TIMES, (i) => r.run(DECIDE, ['card'], { node: 'root', question: `Question ${i}?`, options: OPTIONS }));
  assert.deepStrictEqual(said.filter((x) => x.code !== 0), []);
  assert.strictEqual(r.cards().length, TIMES);
  assert.strictEqual(new Set(r.cards().map((c) => c.id)).size, TIMES, 'no number is used twice');
  assert.strictEqual(new Set(r.cards().map((c) => c.question)).size, TIMES);
});

test('ten cards answered at the same moment: ten answers are kept', async () => {
  const r = repo();
  for (let i = 0; i < TIMES; i++) await r.run(DECIDE, ['card'], { node: 'root', question: `Question ${i}?`, options: OPTIONS });
  const said = await all(TIMES, (i) => r.run(DECIDE, ['answer', '--id', `D-${i + 1}`, '--choice', i % 2 ? 'A' : 'B']));
  assert.deepStrictEqual(said.filter((x) => x.code !== 0), []);
  assert.deepStrictEqual(r.cards().map((c) => c.choice), Array.from({ length: TIMES }, (_, i) => (i % 2 ? 'A' : 'B')));
});

test('ten cards made at the same moment, with a file of an earlier version there: its cards and the ten are kept, and it is gone', async () => {
  const r = repo();
  const old = path.join(r.dir, 'purpose-tree.decisions.yaml');
  const n = 30; // enough that reading it back takes a while
  fs.writeFileSync(old, `decisions:\n${Array.from({ length: n }, (_, i) => `  - id: "D-${i + 1}"\n    node: "root"\n    question: "Old ${i}?"\n    options:\n      - label: "yes"\n        cost: "x"\n      - label: "no"\n        cost: "y"\n`).join('')}`);
  const said = await all(TIMES, (i) => r.run(DECIDE, ['card'], { node: 'root', question: `Question ${i}?`, options: OPTIONS }));
  assert.deepStrictEqual(said.filter((x) => x.code !== 0), []);
  assert.deepStrictEqual(said.filter((x) => /left as it is/.test(x.err)), [], 'the one that moves it is not disturbed by the others');
  assert.strictEqual(said.filter((x) => /is now part of/.test(x.err)).length, 1, 'one of them moved it');
  assert.strictEqual(fs.existsSync(old), false);
  assert.strictEqual(new Set(r.cards().map((c) => c.question)).size, n + TIMES);
  assert.strictEqual(new Set(r.cards().map((c) => c.id)).size, n + TIMES);
});

test('the file of an earlier version is removed while the lock is held: no other program comes in between', (t) => {
  const { write } = require(path.join(SK, 'purpose-tree', 'scripts', 'decisions.cjs'));
  const { dir } = repo();
  const old = path.join(dir, 'purpose-tree.decisions.yaml'), lock = `${path.join(fs.realpathSync(dir), 'purpose-tree.work.yaml')}.lock`;
  fs.writeFileSync(old, 'decisions:\n  - id: "D-1"\n    node: "root"\n    question: "Q?"\n    options:\n      - label: "a"\n        cost: "b"\n');
  const unlink = fs.unlinkSync, locked = [];
  t.mock.method(fs, 'unlinkSync', (f) => { if (f === old) locked.push(fs.existsSync(lock) || fs.existsSync(`${path.join(dir, 'purpose-tree.work.yaml')}.lock`)); return unlink(f); });
  write({ root: dir }, 0, (text) => text);
  assert.deepStrictEqual(locked, [true]);
  assert.strictEqual(fs.existsSync(lock), false, 'and let go after');
});

test('another program holds the file for half a second: the answer waits for it, and is kept', async () => {
  const r = repo();
  await r.run(DECIDE, ['card'], { node: 'root', question: 'Q?', options: OPTIONS });
  const lock = `${fs.realpathSync(path.join(r.dir, 'purpose-tree.work.yaml'))}.lock`;
  fs.writeFileSync(lock, 'another');
  const answer = r.run(DECIDE, ['answer', '--id', 'D-1', '--choice', 'A']);
  await new Promise((done) => setTimeout(done, 500));
  assert.strictEqual(r.cards()[0].choice, undefined, 'control: it is still waiting');
  fs.unlinkSync(lock);
  assert.strictEqual((await answer).code, 0);
  assert.strictEqual(r.cards()[0].choice, 'A');
});

test('one card, two different answers at the same moment: one is kept, and the other is told so', async () => {
  const r = repo();
  await r.run(DECIDE, ['card'], { node: 'root', question: 'Q?', options: OPTIONS });
  const said = await Promise.all(['A', 'B'].map((c) => r.run(DECIDE, ['answer', '--id', 'D-1', '--choice', c])));
  assert.deepStrictEqual(said.map((x) => x.code).sort(), [0, 1]);
  assert.strictEqual(r.cards()[0].choice, said[0].code === 0 ? 'A' : 'B');
  assert.match(said.find((x) => x.code === 1).err, /already answered/);
});

test('cards and task records written to the same file at the same moment: both are kept', async () => {
  const r = repo();
  const intake = (i) => ({ id: `g${i}`, idea: 'x', purpose: 'y', candidates: [], chose: 'root', realized_by: { who: 'a', when: 'b', trigger: 'hook' },
    verify: { metric: 'm', healthy: '1', check: 'c', negative_control: 'n' }, premortem: ['p'] });
  const said = await all(TIMES, (i) => (i % 2 ? r.run(WORK, ['intake'], intake(i)) : r.run(DECIDE, ['card'], { node: 'root', question: `Question ${i}?`, options: OPTIONS })));
  assert.deepStrictEqual(said.filter((x) => x.code !== 0), []);
  assert.strictEqual(r.cards().length, TIMES / 2);
  assert.deepStrictEqual(parseYaml(fs.readFileSync(path.join(r.dir, 'purpose-tree.work.yaml'), 'utf8')).intake.map((x) => x.id).sort(), ['g1', 'g3', 'g5', 'g7', 'g9']);
});
