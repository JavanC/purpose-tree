'use strict';
// Run: node --test skills/purpose-tree/tests/entries.test.cjs
// The 4 entries (D133): thin skills only a human can call, each handing over to its building block.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SKILLS = path.join(__dirname, '..', '..');
const ENTRIES = {
  'pt-plant': ['purpose-plant'],
  'pt-grow': ['purpose-work', 'purpose-decide'],
  'pt-tend': ['purpose-reconcile'],
  'pt-prune': ['purpose-review'],
};

function frontmatter(md) {
  const m = md.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  assert.ok(m, 'has YAML frontmatter');
  const fm = Object.fromEntries(m[1].split('\n').filter((l) => /^\w[\w-]*:/.test(l)).map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
  return { fm, body: m[2] };
}

for (const [name, blocks] of Object.entries(ENTRIES)) {
  test(`${name}: only a human can call it, and it hands over to ${blocks.join(' then ')}`, () => {
    const file = path.join(SKILLS, name, 'SKILL.md');
    assert.ok(fs.existsSync(file), `${name}/SKILL.md exists`);
    const { fm, body } = frontmatter(fs.readFileSync(file, 'utf8'));
    assert.strictEqual(fm.name, name);
    assert.ok(fm.description, 'has a description');
    assert.strictEqual(fm['disable-model-invocation'], 'true');
    const calls = [...body.matchAll(/Call the Skill tool for ([\w-]+)/g)];
    assert.deepStrictEqual(calls.map((m) => m[1]), blocks, 'one call per block, in order');
    for (const b of blocks) assert.ok(fs.existsSync(path.join(SKILLS, b, 'SKILL.md')), `${b} exists`);
    const first = body.slice(calls[0].index, calls[1] ? calls[1].index : undefined).split('\n')[0];
    assert.match(first, /\$ARGUMENTS/, 'the first call passes on what the human typed');
    assert.match(fm.description, new RegExp(`only when the human types /${name}\\b`, 'i'), 'the description says it is for the human only');
    assert.ok(!fs.existsSync(path.join(SKILLS, name, 'scripts')), 'an entry has no scripts of its own');
  });
}

test('every /pt-<name> a skill tells the human to type exists as an entry', () => {
  const dirs = fs.readdirSync(SKILLS).filter((d) => fs.existsSync(path.join(SKILLS, d, 'SKILL.md')));
  const named = new Set();
  for (const d of dirs) for (const m of fs.readFileSync(path.join(SKILLS, d, 'SKILL.md'), 'utf8').matchAll(/\/(pt-[a-z]+)/g)) named.add(m[1]);
  assert.ok(named.size > 0, 'control: the skills do name /pt- entries');
  for (const n of named) assert.ok(dirs.includes(n), `/${n} is named in a SKILL.md but skills/${n}/ does not exist`);
});
