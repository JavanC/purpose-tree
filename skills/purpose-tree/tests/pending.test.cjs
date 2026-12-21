'use strict';
// Run: node --test skills/purpose-tree/tests/pending.test.cjs
// The shared pending path: when nobody can be asked, a skill writes its questions to
// purpose-tree.pending.yaml (committed with the work); any later session reads and applies it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'pending.cjs');
const { parseYaml } = require(path.join(__dirname, '..', 'scripts', 'validate.cjs'));

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-pending-shared-'));
  const sh = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString().trim();
  sh('init', '-q'); sh('config', 'user.email', 't@example.com'); sh('config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'README.md'), 'x');
  sh('add', '.'); sh('commit', '-qm', 'init');
  const run = (args, input) => {
    try { return { code: 0, out: execFileSync('node', [SCRIPT, ...args], { cwd: dir, input: JSON.stringify(input || {}), stdio: 'pipe' }).toString() }; }
    catch (e) { return { code: e.status, out: String(e.stdout), err: String(e.stderr) }; }
  };
  const file = path.join(dir, 'purpose-tree.pending.yaml');
  return { dir, sh, run, file };
}

const TEXT = 'billing: is "Customers pay once" still the purpose? it # changed 4×: 為什麼?';

test('bootstrap: writes purpose-tree.pending.yaml whose items read back verbatim', () => {
  const r = repo();
  const { code, out } = r.run(['--source', 'bootstrap'], { items: [{ kind: 'question', node: 'billing', text: TEXT }, { kind: 'draft', text: 'drafted node "export" (no human confirmed it)' }] });
  assert.strictEqual(code, 0, out);
  const doc = parseYaml(fs.readFileSync(r.file, 'utf8'));
  assert.strictEqual(doc.items.length, 2);
  assert.strictEqual(doc.items[0].text, TEXT);
  assert.strictEqual(doc.items[0].node, 'billing');
  assert.strictEqual(doc.items[0].source, 'bootstrap');
  assert.strictEqual(doc.items[0].n, 1);
  assert.strictEqual(doc.head, r.sh('rev-parse', 'HEAD'));
  assert.ok(out.includes('purpose-tree.pending.yaml'));
  assert.ok(out.startsWith('```purpose-plant-pending'), out);
  assert.strictEqual(out.trimEnd().split('\n').pop(), 'purpose-plant: pending items=2');
});

test('a second run adds new items, drops duplicates and renumbers', () => {
  const r = repo();
  r.run(['--source', 'bootstrap'], { items: [{ kind: 'question', text: 'a?' }] });
  r.run(['--source', 'review'], { items: [{ kind: 'question', text: 'a?' }, { kind: 'proposal', text: 'split billing' }] });
  const doc = parseYaml(fs.readFileSync(r.file, 'utf8'));
  assert.deepStrictEqual(doc.items.map((i) => [i.n, i.source, i.text]), [[1, 'bootstrap', 'a?'], [2, 'review', 'split billing']]);
});

test('no items: nothing is written', () => {
  const r = repo();
  const { code } = r.run(['--source', 'review'], { items: [] });
  assert.strictEqual(code, 0);
  assert.strictEqual(fs.existsSync(r.file), false);
});

test('bad input: unknown kind, multi-line text, unknown source exit 1 and write nothing', () => {
  const r = repo();
  assert.strictEqual(r.run(['--source', 'review'], { items: [{ kind: 'wish', text: 'x' }] }).code, 1);
  assert.strictEqual(r.run(['--source', 'review'], { items: [{ kind: 'question', text: 'a\nb' }] }).code, 1);
  assert.strictEqual(r.run(['--source', 'chat'], { items: [] }).code, 1);
  assert.strictEqual(fs.existsSync(r.file), false);
});

test('--clear removes the file after the answers are applied', () => {
  const r = repo();
  r.run(['--source', 'review'], { items: [{ kind: 'question', text: 'a?' }] });
  const { code, out } = r.run(['--clear']);
  assert.strictEqual(code, 0);
  assert.match(out, /removed purpose-tree\.pending\.yaml/);
  assert.strictEqual(fs.existsSync(r.file), false);
  assert.match(r.run(['--clear']).out, /nothing pending/);
});

test('review round 1: same text on different nodes is kept (dedupe includes node and source)', () => {
  const { addPending } = require('../scripts/pending.cjs');
  const fs = require('fs'), os = require('os'), path = require('path');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pend-'));
  const cwd = process.cwd();
  process.chdir(d);
  try {
    const doc = addPending({ source: 'review', items: [{ kind: 'question', node: 'a', text: 'Same?' }, { kind: 'question', node: 'b', text: 'Same?' }] });
    assert.strictEqual(doc.items.length, 2);
    const again = addPending({ source: 'review', items: [{ kind: 'question', node: 'a', text: 'Same?' }] });
    assert.strictEqual(again.items.length, 2);
  } finally { process.chdir(cwd); }
});

test('work draft: slug and parent are required and kept', () => {
  const r = repo();
  const bad = r.run(['--source', 'work'], { items: [{ kind: 'draft', text: 'retry safely' }] });
  assert.strictEqual(bad.code, 1);
  assert.match(bad.err, /slug/);
  const bad2 = r.run(['--source', 'work'], { items: [{ kind: 'draft', slug: 'retry_safely', text: 'x' }] });
  assert.strictEqual(bad2.code, 1);
  assert.match(bad2.err, /parent/);
  assert.strictEqual(fs.existsSync(r.file), false);
  const ok = r.run(['--source', 'work'], { items: [{ kind: 'draft', slug: 'retry_safely', parent: 'in_project', text: 'retry safely' }] });
  assert.strictEqual(ok.code, 0, ok.err);
  const doc = parseYaml(fs.readFileSync(r.file, 'utf8'));
  assert.deepStrictEqual([doc.items[0].source, doc.items[0].slug, doc.items[0].parent], ['work', 'retry_safely', 'in_project']);
  // a second run keeps the fields on the existing item
  r.run(['--source', 'review'], { items: [{ kind: 'question', text: 'q?' }] });
  const again = parseYaml(fs.readFileSync(r.file, 'utf8'));
  assert.strictEqual(again.items[0].slug, 'retry_safely');
  assert.strictEqual(again.items[0].parent, 'in_project');
});

test('bootstrap drafts still need no slug', () => {
  const r = repo();
  assert.strictEqual(r.run(['--source', 'bootstrap'], { items: [{ kind: 'draft', text: 'drafted node' }] }).code, 0);
});

test('--clear keeps unresolved work drafts; --resolve drops the named ones', () => {
  const r = repo();
  r.run(['--source', 'review'], { items: [{ kind: 'question', text: 'q?' }] });
  r.run(['--source', 'work'], { items: [
    { kind: 'draft', slug: 'a_draft', parent: 'root', text: 'A' },
    { kind: 'draft', slug: 'b_draft', parent: 'root', text: 'B' }] });
  const c = r.run(['--clear']);
  assert.strictEqual(c.code, 0, c.err);
  const doc = parseYaml(fs.readFileSync(r.file, 'utf8'));
  assert.deepStrictEqual(doc.items.map((i) => [i.n, i.slug]), [[1, 'a_draft'], [2, 'b_draft']]);
  const d = r.run(['--clear', '--resolve', 'a_draft']);
  assert.strictEqual(d.code, 0, d.err);
  assert.deepStrictEqual(parseYaml(fs.readFileSync(r.file, 'utf8')).items.map((i) => i.slug), ['b_draft']);
  r.run(['--clear', '--resolve', 'b_draft']);
  assert.strictEqual(fs.existsSync(r.file), false);
});

test('--clear rewrite keeps parent and text of surviving work drafts', () => {
  const r = repo();
  r.run(['--source', 'work'], { items: [{ kind: 'draft', slug: 'a_draft', parent: 'in_project', text: 'Keep "this" text' }] });
  r.run(['--clear']);
  const it = parseYaml(fs.readFileSync(r.file, 'utf8')).items[0];
  assert.deepStrictEqual([it.parent, it.text, it.source, it.kind], ['in_project', 'Keep "this" text', 'work', 'draft']);
});

test('--resolve needs a slug that is in the file; nothing changes otherwise', () => {
  const r = repo();
  r.run(['--source', 'work'], { items: [{ kind: 'draft', slug: 'a_draft', parent: 'root', text: 'A' }] });
  const before = fs.readFileSync(r.file, 'utf8');
  for (const args of [['--clear', '--resolve', 'typo'], ['--clear', '--resolve']]) {
    const a = r.run(args);
    assert.strictEqual(a.code, 1, args.join(' '));
    assert.match(a.err, /resolve/);
  }
  assert.strictEqual(fs.readFileSync(r.file, 'utf8'), before);
});

test('a work draft slug is unique: a different draft under the same slug is rejected', () => {
  const r = repo();
  r.run(['--source', 'work'], { items: [{ kind: 'draft', slug: 'a_draft', parent: 'root', text: 'A' }] });
  const same = r.run(['--source', 'work'], { items: [{ kind: 'draft', slug: 'a_draft', parent: 'root', text: 'A' }] });
  assert.strictEqual(same.code, 0, same.err);
  assert.strictEqual(parseYaml(fs.readFileSync(r.file, 'utf8')).items.length, 1);
  for (const item of [{ slug: 'a_draft', parent: 'root', text: 'B' }, { slug: 'a_draft', parent: 'other', text: 'A' }]) {
    const a = r.run(['--source', 'work'], { items: [{ kind: 'draft', ...item }] });
    assert.strictEqual(a.code, 1);
    assert.match(a.err, /slug/);
  }
  assert.strictEqual(parseYaml(fs.readFileSync(r.file, 'utf8')).items.length, 1);
});

test('work draft ids may contain - and .; --clear still removes a file that has no items or is unparseable', () => {
  const r = repo();
  assert.strictEqual(r.run(['--source', 'work'], { items: [{ kind: 'draft', slug: 'retry-safely', parent: 'login-works', text: 'x' }] }).code, 0);
  for (const body of ['version: 1\nitems:\n', 'version: 1\nitems:\n<<<<<<< HEAD\n  - n: 1\n=======\n>>>>>>> x\n']) {
    fs.writeFileSync(r.file, body);
    const c = r.run(['--clear']);
    assert.strictEqual(c.code, 0, c.err);
    assert.strictEqual(fs.existsSync(r.file), false, body);
  }
});

test('--clear drops stale sync fields from the rewritten file', () => {
  const r = repo();
  r.run(['--source', 'work'], { items: [{ kind: 'draft', slug: 'a_draft', parent: 'root', text: 'A' }] });
  const doc = parseYaml(fs.readFileSync(r.file, 'utf8'));
  fs.writeFileSync(r.file, fs.readFileSync(r.file, 'utf8').replace('items:', 'last_synced_on_apply: "abc"\nitems:'));
  r.run(['--clear']);
  assert.strictEqual(parseYaml(fs.readFileSync(r.file, 'utf8')).last_synced_on_apply, undefined);
  assert.strictEqual(doc.items.length, 1);
});

test('--clear refuses to delete an unreadable file that holds work drafts', () => {
  const r = repo();
  r.run(['--source', 'work'], { items: [{ kind: 'draft', slug: 'retry', parent: 'root', text: 'R' }] });
  const conflict = 'version: 1\nitems:\n<<<<<<< HEAD\n  - n: 1\n    source: work\n    kind: draft\n    slug: retry\n=======\n  - n: 1\n    source: work\n    kind: draft\n    slug: other\n>>>>>>> feature\n';
  fs.writeFileSync(r.file, conflict);
  for (const args of [['--clear'], ['--clear', '--resolve', 'nonexistent']]) {
    const c = r.run(args);
    assert.strictEqual(c.code, 1, args.join(' '));
    assert.match(c.err, /conflict|unreadable|work/i);
    assert.strictEqual(fs.readFileSync(r.file, 'utf8'), conflict);
  }
});

test('--source reconcile and its old alias sync both store source: reconcile, tag purpose-reconcile-pending, keep the purpose-sync: prefix', () => {
  for (const name of ['reconcile', 'sync']) {
    const r = repo();
    const { code, out } = r.run(['--source', name], { items: [{ kind: 'proposal', text: 'x: add "a/"' }] });
    assert.strictEqual(code, 0, out);
    assert.strictEqual(parseYaml(fs.readFileSync(r.file, 'utf8')).items[0].source, 'reconcile');
    assert.ok(out.startsWith('```purpose-reconcile-pending'), out);
    assert.strictEqual(out.trimEnd().split('\n').pop(), 'purpose-sync: pending items=1');
  }
});

test('an old pending file with source: sync merges with new reconcile items, deduped', () => {
  const r = repo();
  fs.writeFileSync(r.file, 'version: 1\nrepo: "x"\ntree: "purpose-tree.yaml"\nhead: "abc"\nitems:\n  - n: 1\n    source: sync\n    kind: proposal\n    text: "a: add \\"x/\\""\n');
  const { code, out } = r.run(['--source', 'reconcile'], { items: [{ kind: 'proposal', text: 'a: add "x/"' }, { kind: 'gap', text: 'y serves no purpose' }] });
  assert.strictEqual(code, 0, out);
  const doc = parseYaml(fs.readFileSync(r.file, 'utf8'));
  assert.deepStrictEqual(doc.items.map((i) => [i.source, i.text]), [['sync', 'a: add "x/"'], ['reconcile', 'y serves no purpose']]);
});
