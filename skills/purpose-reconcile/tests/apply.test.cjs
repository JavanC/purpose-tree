'use strict';
// Run: node --test skills/purpose-reconcile/tests/apply.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const APPLY = path.join(__dirname, '..', 'scripts', 'apply.cjs');
const CHANGES = path.join(__dirname, '..', 'scripts', 'changes.cjs');
const { parseYaml } = require(path.join(__dirname, '..', '..', 'purpose-tree', 'scripts', 'validate.cjs'));

const TREE = `version: "3.0"
# a comment that stays
root:
  purpose: Root.
  realized_by:
    - id: brief
      purpose: Know what matters each morning.   # stays too
      realized_by:
        - scripts/brief.js
        - "scripts/old.js (cron)"
        - id: digest
          purpose: A weekly digest.
          realized_by:
            - scripts/digest.js
    - id: planned_one
      purpose: Has nothing yet.
      status: planned
      paused_reason: later
    - id: inline
      purpose: Written on one line.
      realized_by: [a.js, b.js]
`;

// on: true/false writes the user's config file with that value, null writes none.
function repo({ on = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-apply-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-home-'));
  if (on !== null) {
    fs.mkdirSync(path.join(home, '.config', 'purpose-tree'), { recursive: true });
    fs.writeFileSync(path.join(home, '.config', 'purpose-tree', 'reconcile.json'), JSON.stringify({ auto_apply: on }));
  }
  const env = { ...process.env, HOME: home };
  const sh = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString().trim();
  sh('init', '-q'); sh('config', 'user.email', 't@example.com'); sh('config', 'user.name', 't');
  const file = path.join(dir, 'purpose-tree.yaml');
  fs.writeFileSync(file, TREE);
  sh('add', '.'); sh('commit', '-qm', 'init');
  const read = () => fs.readFileSync(file, 'utf8');
  const apply = (input, ...args) => spawnSync('node', [APPLY, ...args], { cwd: dir, env, input: JSON.stringify(input), encoding: 'utf8' });
  const changes = () => JSON.parse(execFileSync('node', [CHANGES], { cwd: dir, env, stdio: 'pipe' }).toString());
  return { dir, read, apply, changes };
}

const ONE = { changes: [{ node: 'brief', add: ['scripts/new.js'], remove: ['scripts/old.js (cron)'] }] };

for (const [name, on] of [['no config file', null], ['auto_apply false', false]]) {
  test(`off by default (${name}): changes.cjs says so and apply.cjs writes nothing`, () => {
    const r = repo({ on });
    assert.strictEqual(r.changes().auto_apply, false);
    const res = r.apply(ONE);
    assert.strictEqual(res.status, 5);
    assert.match(res.stderr, /auto_apply/);
    assert.strictEqual(r.read(), TREE);
  });
}

test('a repo cannot turn it on: only the user file counts', () => {
  const r = repo({ on: null });
  fs.mkdirSync(path.join(r.dir, '.config', 'purpose-tree'), { recursive: true });
  fs.writeFileSync(path.join(r.dir, '.config', 'purpose-tree', 'reconcile.json'), '{"auto_apply": true}');
  assert.strictEqual(r.apply(ONE).status, 5);
});

test('on: only realized_by of the named node changes; the rest of the file is as it was', () => {
  const r = repo();
  assert.strictEqual(r.changes().auto_apply, true);
  const res = r.apply(ONE);
  assert.strictEqual(res.status, 0, res.stderr);
  assert.strictEqual(r.read(), TREE.replace('        - "scripts/old.js (cron)"\n', '        - "scripts/new.js"\n'));
});

test('on: it prints what changed and the input that undoes it', () => {
  const r = repo();
  const res = r.apply(ONE);
  assert.match(res.stdout, /^purpose-reconcile-applied node=brief add=\["scripts\/new\.js"\] remove=\["scripts\/old\.js \(cron\)"\]$/m);
  const undo = JSON.parse(res.stdout.match(/^undo: (\{.*\})$/m)[1]);
  assert.strictEqual(r.apply(undo).status, 0);
  const impls = parseYaml(r.read()).root.realized_by[0].realized_by.filter((x) => typeof x === 'string');
  assert.deepStrictEqual(impls.sort(), ['scripts/brief.js', 'scripts/old.js (cron)']);
});

test('a repo cannot turn it on even when HOME is the checkout', () => {
  const r = repo({ on: null });
  fs.mkdirSync(path.join(r.dir, '.config', 'purpose-tree'), { recursive: true });
  fs.writeFileSync(path.join(r.dir, '.config', 'purpose-tree', 'reconcile.json'), '{"auto_apply": true}');
  execFileSync('git', ['add', '.'], { cwd: r.dir });
  const res = spawnSync('node', [APPLY], { cwd: r.dir, env: { ...process.env, HOME: r.dir }, input: JSON.stringify(ONE), encoding: 'utf8' });
  assert.strictEqual(res.status, 5);
  assert.strictEqual(r.read(), TREE);
});

const undoOf = (res) => JSON.parse(res.stdout.match(/^undo: (\{.*\})$/m)[1]);

for (const [name, input, args] of [
  ['the first entry of a node', { changes: [{ node: 'planned_one', add: ['x.js'] }] }, []],
  ['--synced where there was none', ONE, ['--synced', 'abc1234']],
]) {
  test(`undo restores the file byte for byte: ${name}`, () => {
    const r = repo();
    const entry = name.startsWith('--synced') ? { changes: [{ node: 'brief', add: ['scripts/new.js'] }] } : input;
    const res = r.apply(entry, ...args);
    assert.strictEqual(res.status, 0, res.stderr);
    const back = r.apply(undoOf(res));
    assert.strictEqual(back.status, 0, back.stderr);
    assert.strictEqual(r.read(), TREE);
  });
}

test('undo puts the earlier last_synced back and keeps its comment', () => {
  const r = repo();
  const file = path.join(r.dir, 'purpose-tree.yaml');
  const before = TREE.replace('version: "3.0"\n', 'version: "3.0"\nlast_synced: aaaaaaa   # why we trust it\n');
  fs.writeFileSync(file, before);
  const res = r.apply({ changes: [{ node: 'brief', add: ['scripts/new.js'] }] }, '--synced', 'abc1234');
  assert.strictEqual(res.status, 0, res.stderr);
  assert.match(r.read(), /^last_synced: abc1234   # why we trust it$/m);
  assert.strictEqual(r.apply(undoOf(res)).status, 0);
  assert.strictEqual(r.read(), before);
});

test('undo removes an entry whose own text has quotes and a #', () => {
  const r = repo();
  const res = r.apply({ changes: [{ node: 'brief', add: ['b.js (run "task" # details)'] }] });
  assert.strictEqual(res.status, 0, res.stderr);
  const back = r.apply(undoOf(res));
  assert.strictEqual(back.status, 0, back.stderr);
  assert.strictEqual(r.read(), TREE);
});

for (const line of ['last_synced: null # pending review', 'last_synced: aaaaaaa   ']) {
  test(`--synced and its undo keep the line as written: ${JSON.stringify(line)}`, () => {
    const r = repo();
    const file = path.join(r.dir, 'purpose-tree.yaml');
    const before = TREE.replace('version: "3.0"\n', `version: "3.0"\n${line}\n`);
    fs.writeFileSync(file, before);
    const res = r.apply({ changes: [{ node: 'brief', add: ['scripts/new.js'] }] }, '--synced', 'abc1234');
    assert.strictEqual(res.status, 0, res.stderr);
    assert.strictEqual(parseYaml(r.read()).last_synced, 'abc1234');
    assert.strictEqual(r.apply(undoOf(res)).status, 0);
    assert.strictEqual(r.read(), before);
  });
}

test('on: an entry that carries a comment is not removed', () => {
  const r = repo();
  const file = path.join(r.dir, 'purpose-tree.yaml');
  const before = TREE.replace('- scripts/brief.js', '- scripts/brief.js   # ask the owner before dropping');
  fs.writeFileSync(file, before);
  const res = r.apply({ changes: [{ node: 'brief', remove: ['scripts/brief.js'], add: ['x.js'] }] });
  assert.strictEqual(res.status, 1);
  assert.match(res.stderr, /comment/);
  assert.strictEqual(r.read(), before);
});

test('on: --synced also moves last_synced, nothing else', () => {
  const r = repo();
  assert.strictEqual(r.apply(ONE, '--synced', 'abc1234').status, 0);
  assert.strictEqual(parseYaml(r.read()).last_synced, 'abc1234');
});

test('on: a node with no realized_by gets one', () => {
  const r = repo();
  const res = r.apply({ changes: [{ node: 'planned_one', add: ['x.js'] }] });
  assert.strictEqual(res.status, 0, res.stderr);
  assert.deepStrictEqual(parseYaml(r.read()).root.realized_by[1].realized_by, ['x.js']);
});

for (const [name, input] of [
  ['a purpose', { changes: [{ node: 'brief', add: ['x.js'], purpose: 'Other.' }] }],
  ['a node that does not exist', { changes: [{ node: 'nope', add: ['x.js'] }] }],
  ['removing an entry that is not there', { changes: [{ node: 'brief', add: ['x.js'], remove: ['gone.js'] }] }],
  ['leaving a node with nothing', { changes: [{ node: 'digest', remove: ['scripts/digest.js'] }] }],
  ['a sub-purpose passed as a string', { changes: [{ node: 'brief', remove: ['digest'] }] }],
  ['a list on one line', { changes: [{ node: 'inline', add: ['c.js'] }] }],
  ['a second bad change after a good one', { changes: [...ONE.changes, { node: 'nope', add: ['x'] }] }],
  ['a value with a line break', { changes: [{ node: 'brief', add: ['x\n  purpose: y'] }] }],
]) {
  test(`on: refused, file untouched: ${name}`, () => {
    const r = repo();
    const res = r.apply(input);
    assert.strictEqual(res.status, 1, res.stderr);
    assert.strictEqual(r.read(), TREE);
  });
}
