#!/usr/bin/env node
'use strict';
// gate.cjs — Claude Code PreToolUse hook: a new task in the tracker project of a repo with a purpose
// tree must carry a purpose label (Linear) or purpose field (Asana) naming a node in the tree.
// Only the label or field counts; a "purpose:" line in the description does not.
// Reads the hook payload {cwd, tool_name, tool_input} on stdin. Exit 2 = blocked (stderr tells
// the agent what to add or fix); exit 0 = allowed. A payload it cannot read, a tool that creates
// no task, a repo with no tree or no tracker config: allowed. A task-creating call in a repo whose
// tracker config or tree is present but broken is blocked with the reason, so a broken setup is
// seen instead of silently guarding nothing. Zero dependencies, no network.
const fs = require('fs');
const path = require('path');
const lib = path.join(__dirname, '..', '..', '..', '..', 'purpose-tree', 'scripts');
const { locate } = require(path.join(lib, 'locate.cjs'));
const { parseYaml } = require(path.join(lib, 'validate.cjs'));
const { collectNodes } = require(path.join(lib, 'tree.cjs'));
const trackers = path.join(__dirname, '..', '..', 'trackers');
const { loadConfig, labelNode, CONFIG_FILE } = require(path.join(trackers, 'common.cjs'));

// The task-creating tools of Linear and Asana MCP servers. Every other tool passes untouched.
const CREATE = /^mcp__.+__(save_issue|create_issue|create_tasks|create_task)$/;
const broken = (what, why) => `purpose-tree gate: ${what}: ${why}. Fix it, or remove ${CONFIG_FILE} to turn the gate off.`;

function decide(payload) {
  if (!payload || typeof payload !== 'object' || typeof payload.tool_name !== 'string') return null;
  if (!CREATE.test(payload.tool_name)) return null;
  const loc = locate(typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd());
  if (loc.code === 2) return null;
  let config;
  try { config = loadConfig(loc.code === 0 ? loc.root : path.dirname(loc.file)); } catch (e) { return broken(CONFIG_FILE, e.message); }
  if (!config) return null;
  if (loc.code === 4) return broken(path.basename(loc.file), loc.error);
  const file = /^[a-z]+$/.test(config.tracker) && path.join(trackers, config.tracker, 'tracker.cjs');
  if (!file || !fs.existsSync(file)) return broken(CONFIG_FILE, `unknown tracker "${config.tracker}"`);
  const { createCall } = require(file);
  if (typeof createCall !== 'function') return null; // a tracker with nothing to create through (local)
  let creates;
  try { creates = createCall(payload.tool_name, payload.tool_input, config); } catch (e) {
    if (e.message.startsWith(`${CONFIG_FILE}: `)) return broken(CONFIG_FILE, e.message.slice(CONFIG_FILE.length + 2));
    throw e;
  }
  if (!creates) return null;
  const ids = collectNodes(parseYaml(fs.readFileSync(loc.file, 'utf8')).root).map((n) => n.id).filter(Boolean);
  const known = new Set(ids);
  const missing = creates.filter((c) => !c.labels.some((l) => known.has(labelNode(l))));
  if (!missing.length) return null;
  const which = missing.length === creates.length ? 'this task' : missing.map((c) => JSON.stringify(c.name || '?')).join(', ');
  return `purpose-tree gate: ${which} in ${missing[0].where} serves no purpose in ${path.basename(loc.file)}. `
    + `${missing[0].how} naming one node, then retry: ${ids.join(', ')}. `
    + 'If none fits, the work needs a new purpose first (purpose-work).';
}

function main() {
  let raw = '';
  try { raw = fs.readFileSync(0, 'utf8'); } catch { process.exit(0); }
  let payload;
  try { payload = JSON.parse(raw); } catch { process.exit(0); }
  let msg = null;
  // decide() returns early for every tool that creates no task, so a throw here is a create call
  // the gate could not check: block it rather than let an unchecked task through.
  try { msg = decide(payload); } catch (e) { msg = `purpose-tree gate: could not check this call (${e.message}). Retry with a plain list of label names, or remove ${CONFIG_FILE} to turn the gate off.`; }
  if (msg) { console.error(msg); process.exit(2); }
  process.exit(0);
}

if (require.main === module) main();
module.exports = { decide };
