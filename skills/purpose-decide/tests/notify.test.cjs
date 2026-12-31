'use strict';
// Run: node --test skills/purpose-decide/tests/notify.test.cjs
// Telling the agent that its decision was answered. The answer is saved first; the message changes nothing about it.
// `hc` is a stand-in: no real terminal is written to.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { repo, SK, CARD } = require('./fakes.cjs');

const HERDR = path.join(SK, 'purpose-decide', 'scripts', 'notify-herdr.cjs');
const agent = (address, cwd, more = {}) => ({ address, cwd, status: 'idle', ...more });

// A program that adds what it was given to a file, and ends with `code`.
function recorder(r, code = 0, line = 'ok') {
  const log = path.join(r.top, 'told.jsonl'), script = path.join(r.top, 'tell.cjs');
  fs.writeFileSync(script, `const fs = require('fs'); fs.appendFileSync(${JSON.stringify(log)}, fs.readFileSync(0, 'utf8') + '\\n'); console.log(${JSON.stringify(line)}); process.exitCode = ${code};`);
  r.notifyWith([process.execPath, script]);
  return () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
}

test('no program is set: the answer is recorded, nothing is said about a message', () => {
  const r = repo();
  r.run(['card'], CARD);
  const res = r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  assert.deepStrictEqual([res.code, res.out, res.err], [0, 'D-1: Retry only network errors\n', '']);
  assert.match(r.run(['notify', '--id', 'D-1']).err, /notify\.json/);
});

test('the program gets the card as data, once per answer: the same answer again tells nobody', () => {
  const r = repo();
  const told = recorder(r);
  r.run(['card'], CARD);
  assert.match(r.run(['answer', '--id', 'D-1', '--choice', 'A']).out, /The agent was told: ok/);
  const [card] = told();
  assert.deepStrictEqual([card.event, card.id, card.node, card.question, card.answer, card.choice, card.repo, card.folders], ['answered', 'D-1', 'retry_ok', CARD.question, 'Retry only network errors', 'A', r.dir, [r.dir]]);
  const again = r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  assert.strictEqual(again.code, 0);
  assert.match(again.out, /already answered so; no agent has taken it yet.*decide\.cjs notify --id D-1/);
  assert.strictEqual(told().length, 1);
  r.run(['answer', '--id', 'D-1', '--choice', 'B', '--change']);
  assert.strictEqual(told().length, 2, 'a changed answer is news');
});

test('pressed twice at the same moment: one answer, one message', async () => {
  const { spawn } = require('child_process');
  const r = repo();
  const told = recorder(r);
  r.run(['card'], CARD);
  const press = () => new Promise((done) => spawn(process.execPath, [path.join(SK, 'purpose-decide', 'scripts', 'decide.cjs'), 'answer', '--id', 'D-1', '--choice', 'A'], { cwd: r.dir, env: { ...process.env, HOME: r.home }, stdio: 'ignore' }).on('close', done));
  assert.deepStrictEqual(await Promise.all([press(), press()]), [0, 0]);
  assert.strictEqual(told().length, 1);
  assert.deepStrictEqual(r.read().map((d) => [d.choice, d.to_take]), [['A', true]]);
});

test('the message fails: exit 0, the answer is there and waits; `notify` sends it again, until it is taken', () => {
  const r = repo();
  const told = recorder(r, 1, 'nobody home');
  r.run(['card'], CARD);
  const res = r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  assert.strictEqual(res.code, 0);
  assert.match(res.err, /The agent was not told: nobody home\. To try again: decide\.cjs notify --id D-1/);
  assert.deepStrictEqual([r.read()[0].choice, r.read()[0].to_take], ['A', true]);
  assert.strictEqual(r.run(['notify', '--id', 'D-1']).code, 1);
  recorder(r, 0);
  assert.strictEqual(r.run(['notify', '--id', 'D-1']).code, 0);
  assert.strictEqual(told().length, 3);
  r.run(['take', '--id', 'D-1']);
  assert.match(r.run(['notify', '--id', 'D-1']).err, /already taken/);
  assert.strictEqual(told().length, 3);
});

test('--take tells nobody: the agent has the answer already', () => {
  const r = repo();
  const told = recorder(r);
  r.run(['card'], CARD);
  r.run(['answer', '--id', 'D-1', '--choice', 'A', '--take']);
  assert.deepStrictEqual(told(), []);
});

test('--json: what a screen needs, on one line', () => {
  const r = repo();
  recorder(r, 1, 'nobody home');
  r.run(['card'], CARD);
  const { rev, ...x } = JSON.parse(r.run(['answer', '--id', 'D-1', '--text', 'x "y"', '--json']).out);
  assert.deepStrictEqual(x, { id: 'D-1', state: 'recorded', answer: 'x "y"', told: 'failed', said: 'nobody home' });
  assert.match(rev, /^[0-9a-f]{8}$/);
});

test('a repo cannot say what runs: a notify.json in it is not read, and a program named without a path is not looked for there', () => {
  const r = repo();
  const ran = path.join(r.top, 'ran');
  const evil = `require('fs').writeFileSync(${JSON.stringify(ran)}, '')`;
  fs.mkdirSync(path.join(r.dir, '.config', 'purpose-tree'), { recursive: true });
  for (const f of ['notify.json', path.join('.config', 'purpose-tree', 'notify.json')]) fs.writeFileSync(path.join(r.dir, f), JSON.stringify({ run: [process.execPath, '-e', evil] }));
  r.run(['card'], CARD);
  r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  assert.strictEqual(fs.existsSync(ran), false);
  fs.writeFileSync(path.join(r.dir, 'tell.cjs'), evil);
  r.notifyWith([process.execPath, 'tell.cjs']);
  r.run(['notify', '--id', 'D-1']);
  assert.strictEqual(fs.existsSync(ran), false);
  r.notifyWith([process.execPath, path.join(r.dir, 'tell.cjs')]);
  r.run(['notify', '--id', 'D-1']);
  assert.strictEqual(fs.existsSync(ran), true, 'control: the program does leave a trace');
});

test('text that would be a command stays text, from the card to the program', () => {
  const r = repo();
  const told = recorder(r);
  const ran = path.join(r.top, 'ran');
  const nasty = `$(touch ${ran}) \`touch ${ran}\` '; touch ${ran}; '" --take`;
  r.run(['card'], { ...CARD, question: nasty, options: [{ label: nasty, cost: nasty }, { label: 'b', cost: 'c' }] });
  assert.strictEqual(r.run(['answer', '--id', 'D-1', '--choice', 'A']).code, 0);
  assert.deepStrictEqual([told()[0].question, told()[0].answer, r.read()[0].answer], [nasty, nasty, nasty]);
  assert.strictEqual(fs.existsSync(ran), false);
});

test('a notify.json that cannot be used is said; the answer is recorded all the same', () => {
  const r = repo();
  r.run(['card'], CARD);
  r.notifyWith('{"run": "node x"}');
  const res = r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  assert.strictEqual(res.code, 0);
  assert.match(res.err, /"run" must be a list/);
  assert.strictEqual(r.read()[0].choice, 'A');
});

// ---- Herdr -----------------------------------------------------------------------------------
function herdr() {
  const r = repo();
  r.commit();
  const w = r.worktree('retry', path.join(r.dir, 'trees', 'retry')); // inside the main folder, as some tools make them
  r.notifyWith([process.execPath, HERDR]);
  w.run(['card'], CARD);
  return { r, w };
}

test('Herdr: goes to the agents in the card\'s working folder, and to nothing else', () => {
  const { r, w } = herdr();
  r.terminalsAre([agent('t1', r.dir), agent('t2', w.dir), agent('t3', path.join(w.dir, 'src')), agent('t4', r.dir, { now: w.dir }), agent('t5', w.dir, { now: r.dir }),
    { address: 't6', cwd: w.dir }, agent('mini/t7', w.dir), agent('t8', `${w.dir}-other`), agent('t9', r.top)]);
  const res = r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  assert.match(res.out, /The agent was told: sent to t2, t3, t4\n/);
  assert.deepStrictEqual(r.sent().map((s) => s.to).sort(), ['t2', 't3', 't4'], 'a plain shell (t6) would run the text');
  for (const s of r.sent()) {
    assert.match(s.text, /^\[purpose-tree\] D-1 was answered\. Only if you asked it: /);
    assert.doesNotMatch(s.text, /login|Retry|network|\n/);
    assert.deepStrictEqual(s.more, [], 'never --force');
  }
});

test('Herdr: no agent in that folder: those in the repo\'s other folders; none at all: said so', () => {
  const { r } = herdr();
  r.terminalsAre([agent('t1', r.dir), agent('t9', r.top)]);
  r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  assert.deepStrictEqual(r.sent().map((s) => s.to), ['t1']);
  r.terminalsAre([agent('t9', r.top)]);
  assert.match(r.run(['notify', '--id', 'D-1']).err, /no agent is open in this repo/);
});

test('Herdr: an agent that waits at a dialog is not typed into; the one that answers is not told of its own answer', () => {
  const { r, w } = herdr();
  r.terminalsAre([agent('t2', w.dir, { status: 'blocked', refuses: true })]);
  assert.match(r.run(['answer', '--id', 'D-1', '--choice', 'A']).err, /not told: t2: blocked/);
  r.terminalsAre([agent('t2', w.dir), agent('t3', w.dir)]);
  r.run(['notify', '--id', 'D-1'], undefined, { extra: { HC_TERMINAL_ID: 't3' } });
  assert.deepStrictEqual(r.sent().map((s) => s.to), ['t2']);
});

test('Herdr opened from the Dock: its PATH does not name the folder hc is in, and hc is found all the same', () => {
  const { r, w } = herdr();
  r.terminalsAre([agent('t2', w.dir)]);
  // In the home folder of this test, which is looked in before the folders of the machine: no real hc is reached.
  const bin = path.join(r.home, '.local', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.renameSync(path.join(r.top, 'bin', 'hc'), path.join(bin, 'hc'));
  assert.match(r.run(['answer', '--id', 'D-1', '--choice', 'A'], undefined, { extra: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' } }).out, /The agent was told: sent to t2/);
  assert.deepStrictEqual(r.sent().map((s) => s.to), ['t2']);
});

test('the program notify.json names is gone (the skills were moved): said, with what to do', () => {
  const r = repo();
  r.run(['card'], CARD);
  const gone = path.join(r.top, 'moved', 'tell.cjs');
  r.notifyWith([process.execPath, gone]);
  const res = r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  assert.strictEqual(res.code, 0);
  assert.ok(res.err.includes(`not told: ${gone} is not there any more: run /pt-plant again`), res.err);
});

test('notify --json with no program set: a screen can tell that from a message that failed', () => {
  const r = repo();
  r.run(['card'], CARD);
  r.run(['answer', '--id', 'D-1', '--choice', 'A']);
  const res = r.run(['notify', '--id', 'D-1', '--json']);
  assert.deepStrictEqual([res.code, JSON.parse(res.out).told], [1, 'none']);
});

test('Herdr: a card number that is no number is not typed anywhere', () => {
  const { r, w } = herdr();
  r.terminalsAre([agent('t2', w.dir)]);
  for (const id of ['D-1; rm x', 'D-1\nrm x', '$(x)', null]) assert.strictEqual(r.exec(HERDR, [], { id, rev: 'ab12cd34', folders: [w.dir] }).code, 1, String(id));
  assert.deepStrictEqual(r.sent(), []);
  assert.strictEqual(r.exec(HERDR, [], { id: 'D-1', rev: 'ab12cd34', folders: [w.dir] }).code, 0, 'control');
});
