'use strict';
// Run: node --test skills/purpose-tree/tests/version.test.cjs
// One version: package.json's. Every installed SKILL.md carries it under metadata (the Agent Skills
// spec has no top-level version field), and the newest changelog entry of each README is for it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const pkg = path.join(ROOT, 'package.json');
// An installed copy of the skill has no repo around it: nothing to compare with.
const skip = fs.existsSync(path.join(ROOT, 'scripts', 'sync-version.cjs')) ? false : 'not the repo';
const version = skip ? null : JSON.parse(fs.readFileSync(pkg, 'utf8')).version;
const skills = () => fs.readdirSync(path.join(ROOT, 'skills')).filter((d) => fs.existsSync(path.join(ROOT, 'skills', d, 'SKILL.md')));
const inSkill = (md) => (md.split(/^---$/m)[1].match(/^metadata:\n {2}version: "([^"\n]+)"$/m) || [])[1];

test('every SKILL.md carries the version of package.json', { skip }, () => {
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.ok(skills().length >= 10, 'control: the skills are found');
  for (const s of skills()) assert.strictEqual(inSkill(fs.readFileSync(path.join(ROOT, 'skills', s, 'SKILL.md'), 'utf8')), version, `skills/${s}/SKILL.md (run: node scripts/sync-version.cjs)`);
});

test('the newest changelog entry of each README is for the version of package.json', { skip }, () => {
  for (const f of ['README.md', 'docs/zh-TW/README.md', 'docs/zh-CN/README.md']) {
    const heads = [...fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/^### (v\d\S*|skills-\d\S*)$/gm)].map((m) => m[1]);
    assert.strictEqual(heads[0], `v${version}`, f);
    assert.ok(heads.includes('skills-2026-12-22'), 'the entries of the dated releases stay');
  }
});

test('sync-version.cjs writes the version into every SKILL.md, adding the field once and keeping the rest', { skip }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-version-'));
  const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true }); fs.writeFileSync(path.join(tmp, f), s); };
  const get = (f) => fs.readFileSync(path.join(tmp, f), 'utf8');
  put('scripts/sync-version.cjs', fs.readFileSync(path.join(ROOT, 'scripts', 'sync-version.cjs'), 'utf8'));
  put('skills/a/SKILL.md', '---\nname: a\ndescription: A.\n---\n\nversion: "9.9.9" in the body stays\n');
  put('skills/b/SKILL.md', '---\nname: b\nmetadata:\n  version: "0.0.1"\n---\nB\n');
  for (const v of ['1.2.3', '1.2.4']) {
    put('package.json', JSON.stringify({ version: v }));
    execFileSync('node', [path.join(tmp, 'scripts', 'sync-version.cjs')]);
    assert.strictEqual(get('skills/a/SKILL.md'), `---\nname: a\ndescription: A.\nmetadata:\n  version: "${v}"\n---\n\nversion: "9.9.9" in the body stays\n`);
    assert.strictEqual(get('skills/b/SKILL.md'), `---\nname: b\nmetadata:\n  version: "${v}"\n---\nB\n`);
  }
});
