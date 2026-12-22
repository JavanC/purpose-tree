#!/usr/bin/env node
'use strict';
// gate.cjs — Claude Code PreToolUse hook: a new task in the tracker project of a repo with a purpose
// tree must carry a purpose label (Linear) or purpose field (Asana) naming a node in the tree.
// Only the label or field counts; a "purpose:" line in the description does not.
// Usage: gate.cjs                  one project: the config and tree of the repo the agent works in
//        gate.cjs --config <file>  several projects: {"projects": [{"tree": "<folder or file>", "tracker": …}]};
//                                  the repo's own config still guards the projects the file does not list
// Reads the hook payload {cwd, tool_name, tool_input} on stdin. Exit 2 = blocked (stderr tells
// the agent what to add or fix); exit 0 = allowed. A payload it cannot read, a tool that creates
// no task, a repo with no tree or no tracker config: allowed. A task-creating call whose tracker
// config or tree is present but broken is blocked with the reason, so a broken setup is
// seen instead of silently guarding nothing. Zero dependencies, no network.
const fs = require('fs');
const os = require('os');
const path = require('path');
const lib = path.join(__dirname, '..', '..', '..', '..', 'purpose-tree', 'scripts');
const { locate } = require(path.join(lib, 'locate.cjs'));
const { parseYaml } = require(path.join(lib, 'validate.cjs'));
const { collectNodes, findTree } = require(path.join(lib, 'tree.cjs'));
const trackers = path.join(__dirname, '..', '..', 'trackers');
const { loadConfig, labelNode, CONFIG_FILE } = require(path.join(trackers, 'common.cjs'));

// The task-creating tools of Linear and Asana MCP servers. Every other tool passes untouched.
const CREATE = /^mcp__.+__(save_issue|create_issue|CreateIssue|create_tasks|create_task)$/;
const PREFIX = `${CONFIG_FILE}: `; // how a tracker starts the message of a config error
const reason = (e) => (e.message.startsWith(PREFIX) ? e.message.slice(PREFIX.length) : e.message);
const broken = (what, why, off) => `purpose-tree gate: ${what}: ${why}. Fix it, or remove ${off} to turn the gate off.`;

// The tasks the call creates in the config's project ([] = none). Throws when the config is incomplete.
function createsIn(config, payload) {
  const file = /^[a-z]+$/.test(config.tracker) && path.join(trackers, config.tracker, 'tracker.cjs');
  if (!file || !fs.existsSync(file)) throw new Error(`${PREFIX}unknown tracker "${config.tracker}"`);
  const { createCall } = require(file);
  if (typeof createCall !== 'function') return []; // a tracker with nothing to create through (local)
  return createCall(payload.tool_name, payload.tool_input, config) || [];
}

function nodeIds(file) {
  const doc = parseYaml(fs.readFileSync(file, 'utf8'));
  if (!doc || typeof doc !== 'object' || !doc.root || typeof doc.root !== 'object') throw new Error('no root node');
  return collectNodes(doc.root).map((n) => n.id).filter(Boolean);
}

function check(creates, file, ids) {
  const known = new Set(ids);
  const missing = creates.filter((c) => !c.labels.some((l) => known.has(labelNode(l))));
  if (!missing.length) return null;
  const which = missing.length === creates.length ? 'this task' : missing.map((c) => JSON.stringify(c.name || '?')).join(', ');
  return `purpose-tree gate: ${which} in ${missing[0].where} serves no purpose in ${path.basename(file)}. `
    + `${missing[0].how} naming one node, then retry: ${ids.join(', ')}. `
    + 'If none fits, the work needs a new purpose first (purpose-work).';
}

// The repo the agent works in. taken = the call's tasks the shared config already decided.
// found = this repo's config had something to say about the call.
function decideRepo(payload, taken) {
  const none = { found: false, msg: null };
  const bad = (what, why) => ({ found: true, msg: broken(what, why, CONFIG_FILE) });
  const loc = locate(typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd());
  if (loc.code === 2) return none;
  let config;
  try { config = loadConfig(loc.code === 0 ? loc.root : path.dirname(loc.file)); } catch (e) { return bad(CONFIG_FILE, e.message); }
  if (!config) return none;
  if (loc.code === 4) return bad(path.basename(loc.file), loc.error);
  let creates;
  try { creates = createsIn(config, payload).filter((c) => !taken.has(c.task)); } catch (e) {
    if (!e.message.startsWith(PREFIX)) throw e;
    return bad(CONFIG_FILE, reason(e));
  }
  if (!creates.length) return none;
  return { found: true, msg: check(creates, loc.file, nodeIds(loc.file)) };
}

function treeOf(entry, configFile) {
  if (typeof entry.tree !== 'string' || !entry.tree) throw new Error('"tree" (the folder or file of its purpose tree) is not set');
  const at = path.resolve(path.dirname(configFile), entry.tree.replace(/^~(?=$|\/)/, os.homedir()));
  if (!fs.existsSync(at)) throw new Error(`the tree path ${at} does not exist`);
  if (!fs.statSync(at).isDirectory()) return at;
  const name = findTree(at);
  if (!name) throw new Error(`there is no purpose tree in ${at}`);
  return path.join(at, name);
}

// The first entry that matches a task decides it; the repo's own config decides the rest.
function decideShared(payload, configFile) {
  let projects;
  try {
    if (!configFile) throw new Error('--config needs the path of a file');
    if (!fs.existsSync(configFile)) throw new Error('no such file');
    projects = (JSON.parse(fs.readFileSync(configFile, 'utf8')) || {}).projects;
    if (!Array.isArray(projects) || !projects.length) throw new Error('"projects" must list at least one project');
  } catch (e) { return broken(configFile || 'the hook command', e.message, 'the hook'); }
  const taken = new Set();
  const msgs = [];
  const unreadable = []; // entries that cannot say whether the call is for their project
  for (const [i, entry] of projects.entries()) {
    let creates;
    try {
      if (!entry || typeof entry !== 'object') throw new Error('not an object');
      creates = createsIn(entry, payload).filter((c) => !taken.has(c.task));
    } catch (e) {
      unreadable.push(broken(`${configFile}, projects[${i}]`, reason(e), 'that entry'));
      continue;
    }
    if (!creates.length) continue;
    for (const c of creates) taken.add(c.task);
    let file;
    let ids;
    try {
      file = treeOf(entry, configFile);
      try { ids = nodeIds(file); } catch (e) { throw new Error(`${file}: ${e.message}`); }
    } catch (e) {
      msgs.push(broken(`${creates[0].where} in ${configFile}`, e.message, 'that entry'));
      continue;
    }
    msgs.push(check(creates, file, ids));
  }
  const { tasks } = payload.tool_input || {}; // one Asana call can create several tasks
  if (taken.size < (Array.isArray(tasks) ? tasks.length : 1)) {
    const own = decideRepo(payload, taken);
    msgs.push(own.msg);
    // Nobody decided the rest: it may be for the project an unreadable entry was meant to name.
    if (!own.found) msgs.push(...unreadable);
  }
  return msgs.filter(Boolean).join('\n') || null;
}

function decide(payload, { shared = false, config } = {}) {
  if (!payload || typeof payload !== 'object' || typeof payload.tool_name !== 'string') return null;
  if (!CREATE.test(payload.tool_name)) return null;
  return shared ? decideShared(payload, config) : decideRepo(payload, new Set()).msg;
}

function main(argv) {
  const at = argv.indexOf('--config');
  const opts = at < 0 ? {} : { shared: true, config: argv[at + 1] };
  let raw = '';
  try { raw = fs.readFileSync(0, 'utf8'); } catch { process.exit(0); }
  let payload;
  try { payload = JSON.parse(raw); } catch { process.exit(0); }
  let msg = null;
  // decide() returns early for every tool that creates no task, so a throw here is a create call
  // the gate could not check: block it rather than let an unchecked task through.
  try { msg = decide(payload, opts); } catch (e) { msg = `purpose-tree gate: could not check this call (${e.message}). Retry with a plain list of label names, or remove ${opts.shared ? 'the hook' : CONFIG_FILE} to turn the gate off.`; }
  if (msg) { console.error(msg); process.exit(2); }
  process.exit(0);
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { decide };
