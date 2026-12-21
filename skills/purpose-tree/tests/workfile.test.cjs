'use strict';
// Run: node --test skills/purpose-tree/tests/workfile.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readWork, dropEntries } = require('../scripts/workfile.cjs');

const tmp = (s) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'workfile-')), 'w.yaml'); if (s !== undefined) fs.writeFileSync(f, s); return f; };

test('readWork: missing file → null; sections default to []', () => {
  assert.strictEqual(readWork(tmp()), null);
  assert.deepStrictEqual(readWork(tmp('intake: []\n')).awaiting_check, []);
});

test('dropEntries removes matching items only, keeps other sections byte for byte', () => {
  const f = tmp('intake:\n  - id: "a"\n    idea: "x y"\nawaiting_check:\n  - node: a\n    since: 2026-12-18\n  - node: b\n    since: 2026-12-18\ndone:\n  - task: T-1\n    node: a\n    on: 2026-12-18\n');
  dropEntries(f, 'awaiting_check', (e) => e.node === 'a');
  assert.strictEqual(fs.readFileSync(f, 'utf8'), 'intake:\n  - id: "a"\n    idea: "x y"\nawaiting_check:\n  - node: b\n    since: 2026-12-18\ndone:\n  - task: T-1\n    node: a\n    on: 2026-12-18\n');
});

test('dropEntries: emptying a section drops its header; emptying the file deletes it', () => {
  const f = tmp('awaiting_check:\n  - node: a\n    since: 2026-12-18\n');
  dropEntries(f, 'awaiting_check', () => true);
  assert.ok(!fs.existsSync(f));
});

test('dropEntries: no match leaves the file untouched', () => {
  const text = 'awaiting_check:\n  - node: a\n    since: 2026-12-18\n';
  const f = tmp(text);
  assert.strictEqual(dropEntries(f, 'awaiting_check', (e) => e.node === 'zzz'), 0);
  assert.strictEqual(fs.readFileSync(f, 'utf8'), text);
});

test('dropEntries keeps comments: leading ones, and a comment above a kept item when the item before it is dropped', () => {
  const f = tmp('done:\n  # lead\n  - task: T-1\n  # about T-2\n  - task: T-2\n');
  dropEntries(f, 'done', (e) => e.task === 'T-1');
  assert.strictEqual(fs.readFileSync(f, 'utf8'), 'done:\n  # lead\n  # about T-2\n  - task: T-2\n');
});

test('dropEntries accepts CRLF and a header with trailing comment', () => {
  const f = tmp('done: # x\r\n  - task: T-1\r\n  - task: T-2\r\n');
  assert.strictEqual(dropEntries(f, 'done', (e) => e.task === 'T-1'), 1);
  assert.strictEqual(fs.readFileSync(f, 'utf8'), 'done: # x\r\n  - task: T-2\r\n');
});

test('a comment indented under an item stays with that item', () => {
  const f = tmp('done:\n  - task: T-1\n    node: a\n    # T-1 verified\n  - task: T-2\n');
  dropEntries(f, 'done', (e) => e.task === 'T-2');
  assert.strictEqual(fs.readFileSync(f, 'utf8'), 'done:\n  - task: T-1\n    node: a\n    # T-1 verified\n');
});

test('column-0 list with a column-0 comment between items trims', () => {
  const f = tmp('done:\n- task: T-1\n# about T-2\n- task: T-2\n');
  dropEntries(f, 'done', (e) => e.task === 'T-1');
  assert.strictEqual(fs.readFileSync(f, 'utf8'), 'done:\n# about T-2\n- task: T-2\n');
});

test('CRLF: a column-0 comment before the next section survives dropping the last item', () => {
  const f = tmp('done:\r\n  - task: T-1\r\n  - task: T-2\r\n# next section\r\nawaiting_check:\r\n  - task: T-3\r\n');
  dropEntries(f, 'done', (e) => e.task === 'T-2');
  assert.match(fs.readFileSync(f, 'utf8'), /# next section\r\nawaiting_check:/);
});
