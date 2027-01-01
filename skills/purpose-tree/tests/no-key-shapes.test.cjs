'use strict';
// Run: node --test skills/purpose-tree/tests/no-key-shapes.test.cjs
// Skills are scanned before they are installed, tests included, and a scanner cannot tell a made-up key from a leaked
// one. So no file holds a string with the shape of a key; a test that needs one puts it together when it runs.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SKILLS = path.join(__dirname, '..', '..');
const SHAPES = [
  /\bsk-[A-Za-z0-9_-]{12,}/,
  /\b(ghp|gho|ghu|ghs|github_pat|glpat|xox[abprs])[-_][A-Za-z0-9_-]{8,}/,
  /\bAKIA[0-9A-Z]{8,}/,
  /\blin_(api|oauth)_\w{4,}/,
  /\bAIza[\w-]{12,}/,
  /\beyJ[\w-]{10,}\.[\w-]{5,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
  /:\/\/[^\s/:@'"`$[\]]+:[^\s/@'"`$[\]]+@/,
  /\b(?=\w*[a-z])(?=\w*[A-Z])(?:[A-Za-z]{1,3}\d){7,}\w*/,
];
const hit = (s) => SHAPES.some((re) => re.test(s));
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.(c?js|json|md|sh|ya?ml)$/.test(e.name) ? [path.join(dir, e.name)] : []));

test('no file of a skill holds a string with the shape of a key', () => {
  const abc = 'abcdefghijklmnop';
  for (const made of [`sk-${abc}`, `ghp_${abc}`, `AKIA${abc.toUpperCase()}`, `lin_api_${abc}`, `AIza${abc}`, `eyJ${abc}.${abc}`, `-----BEGIN ${'RSA'} PRIVATE KEY`, `https://u${':'}pw@host`, 'aB3'.repeat(8)]) {
    assert.ok(hit(made), `control: ${made.slice(0, 5)}… is found`);
  }
  const found = files(SKILLS).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').flatMap((l, i) => (hit(l) ? [`${path.relative(SKILLS, f)}:${i + 1}`] : [])));
  assert.deepStrictEqual(found, []);
});
