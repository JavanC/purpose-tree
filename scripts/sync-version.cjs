#!/usr/bin/env node
'use strict';
// sync-version.cjs — copy the version of package.json, its only source, into every skills/*/SKILL.md
// (metadata.version, where the Agent Skills spec puts it). `npm version` runs this. Zero dependencies.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
for (const d of fs.readdirSync(path.join(ROOT, 'skills'))) {
  const f = path.join(ROOT, 'skills', d, 'SKILL.md');
  if (!fs.existsSync(f)) continue;
  const md = fs.readFileSync(f, 'utf8');
  const end = md.indexOf('\n---\n', 4);
  if (!md.startsWith('---\n') || end < 0) throw new Error(`${f}: no frontmatter`);
  const head = md.slice(0, end);
  const field = `metadata:\n  version: "${version}"`;
  const next = /^metadata:/m.test(head) ? head.replace(/^metadata:\n {2}version: ".*"$/m, field) : `${head}\n${field}`;
  if (!next.includes(field)) throw new Error(`${f}: metadata is there without a version; add it by hand`);
  fs.writeFileSync(f, next + md.slice(end));
}
