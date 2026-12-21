#!/usr/bin/env node
'use strict';
// locate.cjs — the shared pre-check of every purpose-* skill.
// Prints the absolute path of the project's tree and exits 0; exit 2 = no tree;
// exit 4 = the tree cannot be parsed (same codes as purpose-reconcile's changes.cjs). Zero dependencies.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { parseYaml } = require('./validate.cjs');
const { findTree } = require('./tree.cjs');

function locate(dir) {
  let root = dir;
  try { root = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* not a git repo: use dir */ }
  const name = findTree(root);
  if (!name) return { code: 2 };
  const file = path.join(root, name);
  try {
    const doc = parseYaml(fs.readFileSync(file, 'utf8'));
    if (!doc || typeof doc !== 'object' || !doc.root || typeof doc.root !== 'object') throw new Error('no root node');
  } catch (e) { return { code: 4, file, error: e.message }; }
  return { code: 0, file, root };
}

function main() {
  const r = locate(process.cwd());
  if (r.code === 0) console.log(r.file);
  else if (r.code === 4) console.error(`${path.basename(r.file)}: ${r.error}`);
  process.exit(r.code);
}

if (require.main === module) main();
module.exports = { locate };
