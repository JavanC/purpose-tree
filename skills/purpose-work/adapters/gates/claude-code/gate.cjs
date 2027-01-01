#!/usr/bin/env node
'use strict';
// gate.cjs — Claude Code PreToolUse hook: a new task in the tracker project of a repo with a purpose
// tree must carry a purpose label (Linear, GitHub) or purpose field (Asana) naming a node in the tree.
// The task may come from an MCP tool, or from a command (gh issue create) when its tracker reads one.
// Only the label or field counts; a "purpose:" line in the description does not. "none" in place of a node is let in:
// the human said that the task serves no purpose.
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
const { KINDS, loadTracker, loads, createsOf, loadConfig, labelNode, ConfigError, CONFIG_FILE, NO_PURPOSE } = require(path.join(trackers, 'common.cjs'));

const broken = (what, why, off) => `purpose-tree gate: ${what}: ${why}. Fix it, or remove ${off} to turn the gate off.`;

const cwdOf = (payload) => (typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd());
const callsOf = (payload, kind) => createsOf(payload.tool_name, payload.tool_input, kind, { cwd: cwdOf(payload) });

// The tasks the call creates in the config's project ([] = none). Throws when the config is incomplete.
// The tool comes first: a call to a tool this tracker does not declare is none of its business, whatever the config says.
function createsIn(config, payload) {
  const { createCall } = loadTracker(config.tracker);
  const calls = callsOf(payload, config.tracker);
  // One shell command can hold several: each has its own first task.
  return calls.flatMap(([name, input], i) => (createCall(name, input, config) || []).map((c) => (calls.length > 1 ? { ...c, task: `${i}.${c.task}` } : c)));
}

function nodeIds(file) {
  const doc = parseYaml(fs.readFileSync(file, 'utf8'));
  if (!doc || typeof doc !== 'object' || !doc.root || typeof doc.root !== 'object') throw new Error('no root node');
  return collectNodes(doc.root).map((n) => n.id).filter(Boolean);
}

function check(creates, file, ids) {
  const known = new Set([...ids, NO_PURPOSE]);
  const missing = creates.filter((c) => !c.labels.some((l) => known.has(labelNode(l))));
  if (!missing.length) return null;
  const which = missing.length === creates.length ? 'this task' : missing.map((c) => JSON.stringify(c.name || '?')).join(', ');
  return `purpose-tree gate: ${which} in ${missing[0].where} serves no purpose in ${path.basename(file)}. `
    + `${missing[0].how} naming one node, then retry: ${ids.join(', ')}. `
    + 'If nothing there fits, the work needs a new purpose first (purpose-work). '
    + `"${NO_PURPOSE}" in place of a node lets it in with no purpose; use it only when the person said that this task serves none.`;
}

// The repo the agent works in. taken = the call's tasks the shared config already decided.
// found = this repo's config had something to say about the call; tasks = the ones it checked.
function decideRepo(payload, taken) {
  const none = { found: false, msg: null, tasks: [] };
  const bad = (what, why) => ({ found: true, msg: broken(what, why, CONFIG_FILE), tasks: [] });
  const loc = locate(cwdOf(payload));
  if (loc.code === 2) return none;
  let config;
  try { config = loadConfig(loc.code === 0 ? loc.root : path.dirname(loc.file)); } catch (e) { return bad(CONFIG_FILE, e.message); }
  if (!config) return none;
  if (loc.code === 4) return bad(path.basename(loc.file), loc.error);
  let creates;
  try { creates = createsIn(config, payload).filter((c) => !taken.has(c.task)); } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    return bad(CONFIG_FILE, e.message);
  }
  if (!creates.length) return none;
  return { found: true, msg: check(creates, loc.file, nodeIds(loc.file)), tasks: creates.map((c) => c.task) };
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

// The first entry that matches a task decides it; the repo's own config decides the rest. A task the tracker is
// `unsure` about may be in any entry's project: a purpose of one of them is enough, and it is refused once.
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
  const refused = new Map(); // unsure task → what the first entry that did not accept it says
  for (const [i, entry] of projects.entries()) {
    let creates;
    try {
      if (!entry || typeof entry !== 'object') throw new Error('not an object');
      creates = createsIn(entry, payload).filter((c) => !taken.has(c.task));
    } catch (e) {
      unreadable.push(broken(`${configFile}, projects[${i}]`, e.message,'that entry'));
      continue;
    }
    if (!creates.length) continue;
    const sure = creates.filter((c) => !c.unsure);
    for (const c of sure) taken.add(c.task);
    let file;
    let ids;
    try {
      file = treeOf(entry, configFile);
      try { ids = nodeIds(file); } catch (e) { throw new Error(`${file}: ${e.message}`); }
    } catch (e) {
      (sure.length ? msgs : unreadable).push(broken(`${creates[0].where} in ${configFile}`, e.message, 'that entry'));
      continue;
    }
    msgs.push(check(sure, file, ids));
    for (const c of creates.filter((x) => x.unsure)) {
      const no = check([c], file, ids);
      if (!no) taken.add(c.task);
      else if (!refused.has(c.task)) refused.set(c.task, no);
    }
  }
  // One call can create several tasks. Only its tracker knows how many, so the repo's own config is always asked
  // for the ones not taken; `rest` is whether some are left as far as can be seen from here.
  const { tasks } = payload.tool_input || {};
  const open = [...refused].filter(([task]) => !taken.has(task));
  const count = Array.isArray(tasks) ? tasks.length : Math.max(1, ...KINDS.map((k) => callsOf(payload, k).length));
  const rest = open.length > 0 || taken.size < count;
  const own = decideRepo(payload, taken);
  if (rest || own.tasks.length) msgs.push(own.msg);
  // The repo's own config says it is broken: that is the first thing to fix, and one refusal is enough.
  const ownBroken = own.found && !own.tasks.length;
  if (!ownBroken) for (const [task, no] of open) if (!own.tasks.includes(task)) msgs.push(no);
  // Nobody decided the rest: it may be for the project an unreadable entry was meant to name.
  if (rest && !own.found) msgs.push(...unreadable);
  return msgs.filter(Boolean).join('\n') || null;
}

function decide(payload, { shared = false, config } = {}) {
  if (!payload || typeof payload !== 'object' || typeof payload.tool_name !== 'string') return null;
  // A tracker that does not load cannot say which tools are its own: go on, and a project that uses it is told.
  const unsure = payload.tool_name.startsWith('mcp__') && !KINDS.every(loads);
  if (!unsure && !KINDS.some((k) => callsOf(payload, k).length)) return null;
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
