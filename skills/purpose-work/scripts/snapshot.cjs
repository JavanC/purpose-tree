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
const { parseYaml } = require(path.join(lib, 'validate.cjs'));
const { collectNodes } = require(path.join(lib, 'tree.cjs'));
const { SCHEMA_VERSION, validateSnapshot } = require(path.join(lib, 'contract.cjs'));
const { loadConfig, loadTracker, ConfigError, CONFIG_FILE } = require(path.join(__dirname, '..', 'adapters', 'trackers', 'common.cjs'));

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
  try {
    const nodes = collectNodes(parseYaml(fs.readFileSync(loc.file, 'utf8')).root).map((n) => n.id).filter(Boolean);
    const doc = await loadTracker(config.tracker).snapshot({ root: loc.root, config, nodes, env: process.env, fetch: globalThis.fetch, now: new Date() });
    const warnings = [];
    validateSnapshot(doc, warnings);
    for (const w of warnings) console.error(`warning: ${w}`);
    const text = JSON.stringify({ schema_version: SCHEMA_VERSION, ...doc }, null, 2) + '\n';
    if (!o.out) return process.stdout.write(text);
    // Write then rename: a view reading at the same moment sees the old file or the new one, never half.
    const out = path.resolve(process.cwd(), o.out);
    const tmp = `${out}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, out);
    console.error(`purpose-work: ${doc.tasks.length} tasks from ${config.tracker} -> ${o.out}`);
  } catch (e) { fail(`${e instanceof ConfigError ? CONFIG_FILE : config.tracker}: ${e.message}`); }
}

if (require.main === module) main();
