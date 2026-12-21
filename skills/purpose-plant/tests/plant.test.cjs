'use strict';
// Run: node --test skills/purpose-plant/tests/plant.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'plant.cjs');

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-plant-'));
  const sh = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString().trim();
  sh('init', '-q');
  sh('config', 'user.email', 't@example.com');
  sh('config', 'user.name', 't');
  const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  const run = () => JSON.parse(execFileSync('node', [SCRIPT], { cwd: dir, stdio: 'pipe' }).toString());
  return { dir, sh, write, run };
}

test('no tree → bootstrap inventory without plumbing', () => {
  const r = repo();
  r.write('src/a.js', '1'); r.write('src/b.js', '1'); r.write('README.md', 'x'); r.write('tests/t.js', '1');
  r.sh('add', '.'); r.sh('commit', '-qm', 'init');
  const out = r.run();
  assert.strictEqual(out.mode, 'bootstrap');
  assert.deepStrictEqual(out.inventory, [{ entry: 'src/', files: 2 }]);
  assert.deepStrictEqual(out.intent_docs, ['README.md']);
  assert.strictEqual(out.pending, null);
});

test('bootstrap inventory goes one level deeper into feature areas', () => {
  const r = repo();
  r.write('src/compliance/a.js', '1'); r.write('src/compliance/b.js', '1');
  r.write('src/sync/c.js', '1'); r.write('src/main.js', '1'); r.write('ops/deploy.sh', '1');
  r.sh('add', '.'); r.sh('commit', '-qm', 'init');
  assert.deepStrictEqual(r.run().inventory, [
    { entry: 'ops/', files: 1 },
    { entry: 'src/', files: 4, areas: [{ entry: 'src/compliance/', files: 2 }, { entry: 'src/sync/', files: 1 }] },
  ]);
});

test('bootstrap lists intent docs: README, agent files, briefs, ADRs, docs/', () => {
  const r = repo();
  for (const f of ['README.md', 'CLAUDE.md', 'AGENTS.md', 'docs/product-brief.md', 'docs/adr/0001-db.md',
    'app/README.md', 'PRD.md', 'src/x.js', 'notes.txt']) r.write(f, 'x');
  r.sh('add', '.'); r.sh('commit', '-qm', 'init');
  assert.deepStrictEqual(r.run().intent_docs.sort(), ['AGENTS.md', 'CLAUDE.md', 'PRD.md', 'README.md', 'app/README.md',
    'docs/adr/0001-db.md', 'docs/product-brief.md']);
});

test('a parseable tree is never planted over → tree_exists, no inventory', () => {
  const r = repo();
  r.write('purpose-tree.yaml', 'version: "3.0"\nroot:\n  purpose: Root.\n'); r.write('src/a.js', '1');
  r.sh('add', '.'); r.sh('commit', '-qm', 'init');
  const out = r.run();
  assert.strictEqual(out.mode, 'tree_exists');
  assert.strictEqual(out.inventory, undefined);
});

test('unparseable tree → exit 4, mode rebuild with the error and the material', () => {
  const r = repo();
  r.write('purpose-tree.yaml', 'root:\n  realized_by:\n    - {id: x}\n'); r.write('README.md', '# x');
  r.sh('add', '.'); r.sh('commit', '-qm', 'init');
  let e;
  try { execFileSync('node', [SCRIPT], { cwd: r.dir, stdio: 'pipe' }); } catch (x) { e = x; }
  assert.strictEqual(e && e.status, 4);
  const out = JSON.parse(e.stdout.toString());
  assert.strictEqual(out.mode, 'rebuild');
  assert.match(out.error, /flow mappings/);
  assert.ok(out.intent_docs.includes('README.md'));
});

test('pending items an earlier run left are surfaced', () => {
  const r = repo();
  r.write('README.md', 'x');
  r.write('purpose-tree.pending.yaml', 'version: 1\nrepo: "x"\ntree: "purpose-tree.yaml"\nhead: "abc"\nitems:\n  - n: 1\n    source: bootstrap\n    kind: question\n    text: "Is the root X?"\n');
  r.sh('add', '.'); r.sh('commit', '-qm', 'init');
  const p = r.run().pending;
  assert.strictEqual(p.items[0].text, 'Is the root X?');
});

test('outside a git repo → exit 3', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-plant-nogit-'));
  assert.throws(() => execFileSync('node', [SCRIPT], { cwd: dir, stdio: 'pipe' }), (e) => e.status === 3 && /Not inside a git repository/.test(String(e.stderr)));
});

test('run from a subdirectory it still finds the repo root', () => {
  const r = repo();
  r.write('purpose-tree.yaml', 'version: "3.0"\nroot:\n  purpose: Root.\n'); r.write('src/a.js', '1');
  r.sh('add', '.'); r.sh('commit', '-qm', 'init');
  const out = JSON.parse(execFileSync('node', [SCRIPT], { cwd: path.join(r.dir, 'src'), stdio: 'pipe' }).toString());
  assert.strictEqual(out.mode, 'tree_exists');
});
