'use strict';
// Run: node --test skills/purpose-tree/tests/herdr-demo.test.cjs
// The herdr panel's demo data shows what red means: the panel turns a project name red only for a decision card on
// one of its tasks, so every task waiting on a person carries a card — else its row is red and its project is not.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const DEMO = path.join(__dirname, '..', 'adapters', 'views', 'herdr', 'demo');
const LANGS = ['en', 'zh-TW'];
const views = (l) => fs.readdirSync(path.join(DEMO, l)).filter((f) => f.endsWith('.json'))
  .map((f) => [f.slice(0, -5), JSON.parse(fs.readFileSync(path.join(DEMO, l, f), 'utf8'))]);

test('demo: every waiting task has a decision card, so its project turns red too', () => {
  for (const l of LANGS) {
    for (const [slug, v] of views(l)) {
      const carded = new Set((v.decisions || []).map((d) => String(d.task)));
      for (const n of v.nodes) for (const t of n.tasks || []) {
        if (t.state === 'waiting') assert.ok(carded.has(String(t.id)), `${l}/${slug}: ${t.id} waits on a person but has no card`);
      }
    }
  }
});

test('demo: two tasks wait on a person (CB-14, IS-9), and something is spinning in cabin', () => {
  for (const l of LANGS) {
    const all = views(l).flatMap(([slug, v]) => v.nodes.flatMap((n) => (n.tasks || []).map((t) => ({ slug, ...t }))));
    assert.deepStrictEqual(all.filter((t) => t.state === 'waiting').map((t) => t.id).sort(), ['CB-14', 'IS-9'], l);
    assert.ok(all.some((t) => t.slug === 'cabin' && t.id === 'CB-12' && t.state === 'active'), `${l}: CB-12 is active`);
  }
});
