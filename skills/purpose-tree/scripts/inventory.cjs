#!/usr/bin/env node
'use strict';
// inventory.cjs — what a project holds, for drafting a tree (purpose-plant) and for finding
// code no purpose owns (purpose-review). Zero dependencies. Needs the cwd to be the repo root.
// Usage: inventory.cjs   (prints {intent_docs, inventory} as JSON)

const path = require('path');
const { execFileSync } = require('child_process');
const { findTree } = require('./tree.cjs');

// Top-level entries that are project plumbing, not functionality.
const PLUMBING = /^(\..*|README.*|LICENSE.*|CHANGELOG.*|CONTRIBUTING.*|[^/]+\.md|package\.json|pyproject\.toml|setup\.(py|cfg)|requirements.*\.txt|Cargo\.toml|go\.mod|Gemfile|tsconfig.*\.json|Makefile|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|Cargo\.lock|go\.sum|Gemfile\.lock|poetry\.lock|node_modules|docs|tests?|__tests__|spec)$/i;

function tracked() {
  // -z: without it git quotes non-ASCII paths ("dir/\350...") and the quote becomes a fake top-level entry.
  const out = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 512 * 1024 * 1024 });
  return out.split('\0').filter(Boolean);
}

function plumbing(entry) {
  return PLUMBING.test(entry.replace(/\/$/, '')) || entry === findTree();
}

// Tracked top-level entries with how many tracked files each holds. With deep, each
// directory also lists its subdirectories (one level down), so feature areas such as
// src/compliance/ show up instead of hiding inside src/.
function inventory({ deep = false } = {}) {
  const counts = new Map();
  const subs = new Map();
  for (const f of tracked()) {
    const parts = f.split('/');
    const top = parts.length === 1 ? f : parts[0] + '/';
    counts.set(top, (counts.get(top) || 0) + 1);
    if (deep && parts.length > 2) {
      const m = subs.get(top) || new Map();
      const sub = top + parts[1] + '/';
      m.set(sub, (m.get(sub) || 0) + 1);
      subs.set(top, m);
    }
  }
  return [...counts].filter(([entry]) => !plumbing(entry)).map(([entry, files]) => {
    const e = { entry, files };
    if (deep && subs.has(entry)) e.areas = [...subs.get(entry)].map(([a, n]) => ({ entry: a, files: n }));
    return e;
  });
}

// Tracked documents that may state why the project exists: READMEs, agent instructions,
// product briefs, ADRs, and anything under docs/.
const INTENT = /(^|\/)(README|CLAUDE|AGENTS|VISION|PRODUCT|BRIEF|PRD|ROADMAP)[^/]*\.(md|txt|rst)$|(^|\/)(docs?|adrs?|decisions)\/.*\.(md|txt|rst)$/i;
function intentDocs() {
  return tracked().filter((f) => INTENT.test(f) && !f.includes('node_modules/'));
}

module.exports = { inventory, intentDocs, tracked, plumbing };

if (require.main === module) {
  try { process.chdir(execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()); } catch {
    console.error('Not inside a git repository.');
    process.exit(3);
  }
  process.stdout.write(JSON.stringify({ intent_docs: intentDocs(), inventory: inventory({ deep: true }) }, null, 2) + '\n');
}
