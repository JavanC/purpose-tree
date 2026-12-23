'use strict';
// Run: node --test purpose-tree/tests/method-docs.test.cjs
// The method must say what to do when a realized_by item is replaced, and the two
// skills that act on it must point at the tool that does the check.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const skills = path.join(__dirname, '..', '..');
const read = (...p) => fs.readFileSync(path.join(skills, ...p), 'utf8');

test('purpose-tree SKILL.md: replacing an implementation needs a duty-by-duty metric mapping', () => {
  const md = read('purpose-tree', 'SKILL.md');
  const m = md.match(/^## Replacing an implementation\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
  assert.ok(m, 'has a "## Replacing an implementation" section');
  const s = m[1];
  assert.match(s, /每條|each duty|every duty/i);
  assert.match(s, /metric/);
  assert.match(s, /measurement lost after the replacement/);
  assert.match(s, /replaced\.cjs/);
});

test('purpose-tree SKILL.md: a purpose measured only by a stock number is a risk', () => {
  const md = read('purpose-tree', 'SKILL.md');
  assert.match(md, /stock/i);
  assert.match(md, /flow/i);
});

test('purpose-reconcile SKILL.md runs replaced.cjs and turns lost measurement into proposals', () => {
  const md = read('purpose-reconcile', 'SKILL.md');
  assert.match(md, /replaced\.cjs/);
  assert.match(md, /lost_measurement/);
  assert.match(md, /duties_needed/);
});

test('purpose-plant SKILL.md: the draft and the questions are two lists, and accepting the draft does not answer a question', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', '..', 'purpose-plant', 'SKILL.md'), 'utf8').split('\n## Bootstrap\n')[1].split('\n## ')[0];
  const step = s.split(/^5\. /m)[1].split(/^6\. /m)[0];
  assert.doesNotMatch(step, /one numbered list/);
  assert.match(step, /\*\*The draft\*\*[\s\S]*1, 2, 3[\s\S]*\*\*Questions\*\*[\s\S]*Q1, Q2/);
  assert.match(step, /"Accept all" .*draft only/);
});

test('purpose-tree SKILL.md: a "## View" section says how to show the tree with its work, and that view runs no check', () => {
  const md = read('purpose-tree', 'SKILL.md');
  const m = md.match(/^## View\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
  assert.ok(m, 'has a "## View" section');
  for (const re of [/view\.cjs/, /--tasks/, /--checks/, /--all/, /stale/, /never runs a check|does not run/i]) assert.match(m[1], re);
});

test('purpose-review SKILL.md has a stock_only row', () => {
  assert.match(read('purpose-review', 'SKILL.md'), /stock_only/);
});
