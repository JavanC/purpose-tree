#!/usr/bin/env node
'use strict';
// plant.cjs — the facts for building a purpose tree: intent docs, the project inventory and
// anything an earlier run left in the pending file. Never writes. Zero dependencies.
// Usage: plant.cjs   (run anywhere inside the repo)
// Output: JSON on stdout.
//   mode: bootstrap    no tree yet; intent_docs, inventory (deep) and pending are the material
//   mode: rebuild      the tree exists but does not parse (exit 4); same material plus tree, error
//   mode: tree_exists  a parseable tree is already there; nothing to plant (never overwritten)
// Exit 0 = ok, 3 = setup problem, 4 = the tree does not parse.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const LIB = path.join(__dirname, '..', '..', 'purpose-tree', 'scripts');
if (!fs.existsSync(path.join(LIB, 'tree.cjs'))) {
  console.error('purpose-tree skill not found next to purpose-plant. Install it: npx skills add JavanC/purpose-tree');
  process.exit(3);
}
const { findTree } = require(path.join(LIB, 'tree.cjs'));
const { parseYaml } = require(path.join(LIB, 'validate.cjs'));
const { readPending, PENDING_FILE } = require(path.join(LIB, 'pending.cjs'));
const { inventory, intentDocs } = require(path.join(LIB, 'inventory.cjs'));

function pendingFacts() {
  try {
    const doc = readPending();
    return doc ? { file: PENDING_FILE, head: doc.head, items: doc.items } : null;
  } catch (e) {
    return { file: PENDING_FILE, error: e.message };
  }
}

function main() {
  try { process.chdir(execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()); } catch {
    console.error('Not inside a git repository.');
    process.exit(3);
  }
  const out = (o) => process.stdout.write(JSON.stringify(o, null, 2) + '\n');
  const tree = findTree();
  if (tree) {
    try { parseYaml(fs.readFileSync(tree, 'utf8')); } catch (e) {
      console.error(`${tree}: ${e.message}`);
      out({ mode: 'rebuild', tree, error: e.message, pending: pendingFacts(), intent_docs: intentDocs(), inventory: inventory({ deep: true }) });
      process.exit(4);
    }
    out({ mode: 'tree_exists', tree });
    return;
  }
  out({ mode: 'bootstrap', pending: pendingFacts(), intent_docs: intentDocs(), inventory: inventory({ deep: true }) });
}

main();
