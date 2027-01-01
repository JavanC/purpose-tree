'use strict';
// Run: node --test skills/purpose-tree/tests/output-language.test.cjs
// Scripts print English; the agent that shows their output puts it in the human's language. A script with
// text in another language would show it to everyone. The Herdr panel has its own words per language.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SKILLS = path.join(__dirname, '..', '..');
const PANEL = path.join('views', 'herdr') + path.sep;
// Words and marks a script reads in what people wrote (a metric's `healthy`, an implementation), not words it prints.
const READS = new Map([
  [path.join('purpose-review', 'scripts', 'review.cjs'), /每|率|比例/g],
  [path.join('purpose-tree', 'scripts', 'tree.cjs'), /外部|[，。、；：！？（）「」『』【】《》〈〉]/g],
]);
const HAN = /[\p{Script=Han}\u3000-\u303f]/u;

const scripts = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? scripts(path.join(dir, e.name)) : /\.c?js$/.test(e.name) ? [path.join(dir, e.name)] : []));

test('scripts and adapters print English only', () => {
  const all = fs.readdirSync(SKILLS).flatMap((s) => ['scripts', 'adapters'].map((d) => path.join(SKILLS, s, d)).filter((d) => fs.existsSync(d)).flatMap(scripts));
  const panel = all.filter((f) => f.includes(PANEL));
  assert.ok(panel.some((f) => HAN.test(fs.readFileSync(f, 'utf8'))), 'control: the panel\'s Chinese words are found');
  const found = [];
  for (const f of all.filter((x) => !panel.includes(x))) {
    const rel = path.relative(SKILLS, f);
    fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => { if (HAN.test(READS.has(rel) ? l.replace(READS.get(rel), '') : l)) found.push(`${rel}:${i + 1}`); });
  }
  assert.deepStrictEqual(found, []);
});

test('the body of a SKILL.md is English; only its description may hold trigger words in other languages', () => {
  const found = [];
  for (const s of fs.readdirSync(SKILLS)) {
    const file = path.join(SKILLS, s, 'SKILL.md');
    if (!fs.existsSync(file)) continue;
    const md = fs.readFileSync(file, 'utf8');
    const head = md.indexOf('\n---', 3);
    assert.ok(head > 0, `control: ${s} has a frontmatter`);
    md.slice(head).split('\n').forEach((l) => { if (HAN.test(l)) found.push(`${s}: ${l.trim().slice(0, 80)}`); });
  }
  assert.deepStrictEqual(found, []);
});
