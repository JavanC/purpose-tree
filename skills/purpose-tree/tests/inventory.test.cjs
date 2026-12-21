'use strict';
// Run: node --test skills/purpose-tree/tests/inventory.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'inventory.cjs');

function repo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-inventory-'));
  const sh = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  sh('init', '-q');
  sh('config', 'user.email', 't@t'); sh('config', 'user.name', 't');
  for (const [f, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), c);
  }
  sh('add', '.'); sh('commit', '-qm', 'init');
  return dir;
}

const run = (dir) => JSON.parse(execFileSync('node', [SCRIPT], { cwd: dir, encoding: 'utf8' }));

test('inventory drops plumbing and goes one level into feature areas; intent docs listed', () => {
  const dir = repo({ 'src/compliance/a.js': '1', 'src/compliance/b.js': '1', 'src/sync/c.js': '1', 'src/main.js': '1', 'README.md': 'x', 'tests/t.js': '1' });
  const out = run(dir);
  assert.deepStrictEqual(out.inventory, [
    { entry: 'src/', files: 4, areas: [{ entry: 'src/compliance/', files: 2 }, { entry: 'src/sync/', files: 1 }] },
  ]);
  assert.deepStrictEqual(out.intent_docs, ['README.md']);
});

test('outside a git repo → exit 3', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-inventory-nogit-'));
  assert.throws(() => execFileSync('node', [SCRIPT], { cwd: dir, stdio: 'pipe' }), (e) => e.status === 3);
});
