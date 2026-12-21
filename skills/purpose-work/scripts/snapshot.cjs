#!/usr/bin/env node
'use strict';
// snapshot.cjs — ask the project's tracker for its tasks and write one task snapshot, the file
// view.cjs reads with --tasks (purpose-tree/references/contract.md). Zero dependencies.
// Usage: node snapshot.cjs [--out tasks.json]   (no --out: print to stdout)
// The tracker is named in purpose-tree.tracker.json at the repo root; tokens come from env vars only.
// Exit 0 = written, 1 = bad config, input or fetch, 2 = no tree, 3 = no tracker config, 4 = tree unparseable.
const fs = require('fs');
const path = require('path');
const lib = path.join(__dirname, '..', '..', 'purpose-tree', 'scripts');
const { locate } = require(path.join(lib, 'locate.cjs'));
const { validateSnapshot } = require(path.join(lib, 'contract.cjs'));
const { loadConfig, CONFIG_FILE } = require(path.join(__dirname, '..', 'adapters', 'trackers', 'common.cjs'));

const TRACKERS = path.join(__dirname, '..', 'adapters', 'trackers');
const KINDS = fs.readdirSync(TRACKERS).filter((d) => fs.existsSync(path.join(TRACKERS, d, 'tracker.cjs')));

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] !== '--out') throw new Error(`unknown argument ${argv[i]}`);
    if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error('--out needs a file');
    o.out = argv[++i];
  }
  return o;
}

async function main() {
  const fail = (m, code = 1) => { if (m) console.error(m); process.exit(code); };
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { return fail(e.message); }
  const loc = locate(process.cwd());
  if (loc.code === 2) return fail('', 2);
  if (loc.code === 4) return fail(`${path.basename(loc.file)}: ${loc.error}. Fix it first (validate.cjs).`, 4);
  let config;
  try { config = loadConfig(loc.root); } catch (e) { return fail(`${CONFIG_FILE}: ${e.message}`); }
  if (!config) return fail(`no ${CONFIG_FILE} at ${loc.root}; see purpose-work/adapters/trackers/`, 3);
  if (!KINDS.includes(config.tracker)) return fail(`${CONFIG_FILE}: unknown tracker "${config.tracker}" (${KINDS.join(', ')})`);
  try {
    const doc = await require(path.join(TRACKERS, config.tracker, 'tracker.cjs')).snapshot({ root: loc.root, config, env: process.env });
    validateSnapshot(doc);
    const text = JSON.stringify(doc, null, 2) + '\n';
    if (!o.out) return process.stdout.write(text);
    // Write then rename: a view reading at the same moment sees the old file or the new one, never half.
    const out = path.resolve(process.cwd(), o.out);
    const tmp = `${out}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, out);
    console.error(`purpose-work: ${doc.tasks.length} tasks from ${config.tracker} -> ${o.out}`);
  } catch (e) { fail(`${config.tracker}: ${e.message}`); }
}

if (require.main === module) main();
