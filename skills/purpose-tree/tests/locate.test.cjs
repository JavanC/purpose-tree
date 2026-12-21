'use strict';
// Run: node --test skills/purpose-tree/tests/locate.test.cjs
// locate.cjs: exit 0 = tree found (path printed), 2 = no tree, 4 = tree unparseable.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'locate.cjs');

function repo(files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-locate-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  for (const [f, s] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), s);
  fs.mkdirSync(path.join(dir, 'sub'));
  const run = (cwd = dir) => {
    try { return { code: 0, out: execFileSync('node', [SCRIPT], { cwd, stdio: 'pipe' }).toString() }; }
    catch (e) { return { code: e.status, out: String(e.stdout), err: String(e.stderr) }; }
  };
  return { dir, run };
}

test('exit 0 and prints the tree path, also from a subdirectory', () => {
  const r = repo({ 'purpose-tree.yaml': 'version: "3.0"\nroot:\n  id: root\n  purpose: Why.\n' });
  const a = r.run();
  assert.strictEqual(a.code, 0);
  assert.strictEqual(fs.realpathSync(a.out.trim()), fs.realpathSync(path.join(r.dir, 'purpose-tree.yaml')));
  assert.strictEqual(r.run(path.join(r.dir, 'sub')).out.trim(), a.out.trim());
});

test('exit 2 when there is no tree', () => {
  const r = repo();
  const a = r.run();
  assert.strictEqual(a.code, 2);
  assert.strictEqual(a.out.trim(), '');
});

test('exit 4 when the tree cannot be parsed', () => {
  const r = repo({ 'purpose-tree.yaml': 'root:\n\t- tab indent\n' });
  const a = r.run();
  assert.strictEqual(a.code, 4);
  assert.match(a.err, /purpose-tree\.yaml/);
});

test('exit 4 when the file parses but has no root', () => {
  const r = repo({ 'purpose-tree.yaml': '' });
  assert.strictEqual(r.run().code, 4);
});
