#!/usr/bin/env node
'use strict';
// tasks.cjs — purpose-work's task ledger. Zero dependencies. Only edits purpose-tree.work.yaml.
//   tasks.cjs bind   --intake <id> --task <task>          tie a task to the node (or draft) the intake chose
//   tasks.cjs rebind --from <draft:slug|node> --to <node> move every intake whose `chose` is --from to --to
//   tasks.cjs done   --task <task> [--on YYYY-MM-DD]      write `done` and `awaiting_check` (runs no check)
// Exit 0 = written, 1 = bad input, 2 = no tree, 4 = tree unparseable.
const fs = require('fs');
const path = require('path');
const lib = path.join(__dirname, '..', '..', 'purpose-tree', 'scripts');
const { parseYaml } = require(path.join(lib, 'validate.cjs'));
const { collectNodes } = require(path.join(lib, 'tree.cjs'));
const { locate } = require(path.join(lib, 'locate.cjs'));
const { readPending } = require(path.join(lib, 'pending.cjs'));
const { readWork, dropEntries, WORK_FILE } = require(path.join(lib, 'workfile.cjs'));

class BadInput extends Error {}
const q = (s) => JSON.stringify(String(s));
const indentOf = (l) => l.match(/^\s*/)[0].length;
const today = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

function nodeIds(treeFile) {
  return new Set(collectNodes(parseYaml(fs.readFileSync(treeFile, 'utf8')).root).map((n) => n.id));
}
const draftSlugs = () => new Set((readPending() || { items: [] }).items.filter((it) => it.source === 'work' && it.kind === 'draft').map((it) => it.slug));

// chose must name a node in the tree, or (when allowDraft) a work draft in the pending file.
function checkTarget(chose, ids, { allowDraft }) {
  if (chose.startsWith('draft:')) {
    if (!allowDraft) throw new BadInput(`${chose} is a draft; a draft has no node yet`);
    if (!draftSlugs().has(chose.slice(6))) throw new BadInput(`${chose} is not a work draft in purpose-tree.pending.yaml`);
  } else if (!ids.has(chose)) throw new BadInput(`${chose} is not a node id in the tree`);
}

// Work with LF in memory; write back with the file's own line ending.
const readText = () => fs.readFileSync(WORK_FILE, 'utf8');
const eolOf = (t) => (t.includes('\r\n') ? '\r\n' : '\n');
const lf = (t) => t.replace(/\r\n/g, '\n');
const writeText = (orig, next) => fs.writeFileSync(WORK_FILE, eolOf(orig) === '\r\n' ? next.replace(/\n/g, '\r\n') : next);
function reparse(text) {
  try { return parseYaml(text); } catch (e) { throw new BadInput(`${WORK_FILE}: cannot edit this layout (${e.message}); write the sections as plain block lists`); }
}

function loadWork() {
  const work = readWork(WORK_FILE);
  if (!work) throw new BadInput(`${WORK_FILE} does not exist; write an intake first (work.cjs intake)`);
  return work;
}

// Append one block (array of lines, first starts with "  - ") to a top-level list section.
function appendToSection(text, section, block) {
  const lines = text.split('\n');
  const re = new RegExp(`^${section}:\\s*(\\[\\])?\\s*(#.*)?$`);
  const head = lines.findIndex((l) => re.test(l));
  if (head === -1) return `${text === '' || text.endsWith('\n') ? text : text + '\n'}${section}:\n${block.join('\n')}\n`;
  let end = head + 1;
  while (end < lines.length && (lines[end] === '' || /^\s/.test(lines[end]) || /^-\s/.test(lines[end]))) end++;
  while (end > head + 1 && lines[end - 1] === '') end--;
  lines[head] = lines[head].replace(/\s*\[\]/, '');
  lines.splice(end, 0, ...block);
  const out = lines.join('\n');
  return out.endsWith('\n') ? out : out + '\n';
}

function intakeSpan(lines, id) {
  const re = new RegExp(`^(\\s*)- id:\\s*["']?${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']?\\s*(#.*)?$`);
  const start = lines.findIndex((l) => re.test(l));
  if (start === -1) throw new BadInput(`${WORK_FILE}: cannot edit intake ${id} here; each intake must start with "- id:" in a block list`);
  const dash = indentOf(lines[start]);
  let end = start + 1;
  while (end < lines.length && (lines[end] === '' || indentOf(lines[end]) > dash)) end++;
  while (end > start + 1 && lines[end - 1] === '') end--;
  return { start, end, key: ' '.repeat(dash + 2) };
}

function addTask(text, id, task) {
  const lines = text.split('\n');
  const { start, end, key } = intakeSpan(lines, id);
  const item = `${key}  - ${q(task)}`;
  const t = lines.findIndex((l, i) => i > start && i < end && new RegExp(`^${key}tasks:\\s*(\\[\\])?\\s*(#.*)?$`).test(l));
  if (t === -1) lines.splice(end, 0, `${key}tasks:`, item);
  else {
    lines[t] = lines[t].replace(/\s*\[\]/, '');
    let e = t + 1;
    while (e < end && (lines[e] === '' || indentOf(lines[e]) > key.length || /^\s*- /.test(lines[e]) && indentOf(lines[e]) >= key.length)) e++;
    while (e > t + 1 && lines[e - 1] === '') e--;
    lines.splice(e, 0, item);
  }
  return lines.join('\n');
}

function bind(opts, ids) {
  const intakeId = need(opts, 'intake'), task = need(opts, 'task');
  const work = loadWork();
  const rec = work.intake.find((r) => String(r.id) === intakeId);
  if (!rec) throw new BadInput(`no intake ${intakeId} in ${WORK_FILE}`);
  const holder = work.intake.find((r) => (r.tasks || []).map(String).includes(task));
  if (holder) throw new BadInput(`task ${task} is already bound (intake ${holder.id})`);
  if (work.done.some((d) => String(d.task) === task)) throw new BadInput(`task ${task} is already done`);
  checkTarget(String(rec.chose), ids, { allowDraft: true });
  const orig = readText();
  const next = addTask(lf(orig), intakeId, task);
  const back = reparse(next);
  const got = back.intake.find((r) => String(r.id) === intakeId);
  if (!got || !(got.tasks || []).map(String).includes(task)) throw new BadInput(`${WORK_FILE}: cannot add a task to this layout; write intake as a plain block list`);
  writeText(orig, next);
  return `purpose-work: ${task} bound to ${rec.chose} (intake ${intakeId})`;
}

function rebind(opts, ids) {
  const from = need(opts, 'from'), to = need(opts, 'to');
  if (from === to) throw new BadInput('--from and --to are the same');
  if (to.startsWith('draft:')) throw new BadInput(`--to ${to}: rebind targets a node in the tree`);
  checkTarget(to, ids, { allowDraft: false });
  const work = loadWork();
  const hit = work.intake.filter((r) => String(r.chose) === from).map((r) => String(r.id));
  if (!hit.length) throw new BadInput(`no intake in ${WORK_FILE} has chose: ${from}`);
  const orig = readText();
  const lines = lf(orig).split('\n');
  for (const id of hit) {
    const { start, end, key } = intakeSpan(lines, id);
    const re = new RegExp(`^${key}chose:\\s*["']?${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']?(\\s*#.*)?$`);
    const i = lines.findIndex((l, n) => n > start && n < end && re.test(l));
    if (i === -1) throw new BadInput(`${WORK_FILE}: cannot find the chose line of intake ${id}`);
    lines[i] = `${key}chose: ${q(to)}${(lines[i].match(re)[1] || '')}`;
  }
  const next = lines.join('\n');
  const back = reparse(next);
  if (back.intake.some((r) => String(r.chose) === from) || back.intake.filter((r) => String(r.chose) === to).length < hit.length) throw new BadInput(`${WORK_FILE}: rebind did not apply cleanly`);
  writeText(orig, next);
  return `purpose-work: rebound ${from} -> ${to} (intake ${hit.join(', ')})`;
}

function done(opts, ids) {
  const task = need(opts, 'task');
  const on = opts.on === undefined ? today() : opts.on;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(on)) || new Date(`${on}T00:00:00Z`).toISOString().slice(0, 10) !== on) throw new BadInput(`--on must be YYYY-MM-DD, got ${on}`);
  const work = loadWork();
  const rec = work.intake.find((r) => (r.tasks || []).map(String).includes(task));
  if (!rec) throw new BadInput(`task ${task} is not bound to any intake; bind it first`);
  if (work.done.some((d) => String(d.task) === task)) throw new BadInput(`task ${task} is already done`);
  const node = String(rec.chose);
  if (node.startsWith('draft:')) throw new BadInput(`task ${task} is bound to ${node}, which is not in the tree yet; rebind it to a node first (tasks.cjs rebind --from ${node} --to <node>)`);
  checkTarget(node, ids, { allowDraft: false });
  const orig = readText();
  let text = lf(orig);
  const mine = work.awaiting_check.filter((w) => String(w.node) === node);
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));
  const held = mine.filter((w) => isDate(w.since)).map((w) => String(w.since)).sort().pop() || '';
  const keep = held >= on; // a later (or equal) since already in the file stays; it is the stricter one
  text = appendToSection(text, 'done', [`  - task: ${q(task)}`, `    node: ${q(node)}`, `    on: ${on}`]);
  if (!keep) text = appendToSection(text, 'awaiting_check', [`  - node: ${q(node)}`, `    since: ${on}`]);
  const back = reparse(text);
  if (!(back.done || []).some((d) => String(d.task) === task) || (!keep && !(back.awaiting_check || []).some((w) => String(w.node) === node))) throw new BadInput(`${WORK_FILE}: cannot append to this layout; write done and awaiting_check as plain block lists`);
  writeText(orig, text);
  if (!keep) dropEntries(WORK_FILE, 'awaiting_check', (w) => String(w.node) === node && (!isDate(w.since) || String(w.since) < on));
  return `purpose-work: ${task} done -> ${node}, awaiting_check since ${keep ? held : on} (${WORK_FILE})`;
}

function need(opts, k) {
  if (typeof opts[k] !== 'string' || !opts[k].trim()) throw new BadInput(`--${k} <value> is required`);
  return opts[k].trim();
}
const FLAGS = { bind: ['intake', 'task'], rebind: ['from', 'to'], done: ['task', 'on'] };
function parseArgs(argv, cmd) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].startsWith('--') ? argv[i].slice(2) : null;
    if (!k || !FLAGS[cmd].includes(k)) throw new BadInput(`unknown argument ${argv[i]} (${cmd} takes ${FLAGS[cmd].map((f) => `--${f}`).join(' ')})`);
    if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new BadInput(`--${k} needs a value`);
    if (k in o) throw new BadInput(`--${k} given twice`);
    o[k] = argv[++i];
  }
  return o;
}

function main() {
  const fail = (m, code = 1) => { console.error(m); process.exit(code); };
  const cmd = process.argv[2];
  const cmds = { bind, rebind, done };
  if (!cmds[cmd]) fail('Usage: tasks.cjs bind --intake <id> --task <t> | rebind --from <x> --to <node> | done --task <t> [--on date]');
  const loc = locate(process.cwd());
  if (loc.code === 2) fail('No purpose tree here. Run /pt-plant first.', 2);
  if (loc.code === 4) fail(`${path.basename(loc.file)}: ${loc.error}. Fix it first (validate.cjs).`, 4);
  process.chdir(loc.root);
  try {
    console.log(cmds[cmd](parseArgs(process.argv.slice(3), cmd), nodeIds(loc.file)));
  } catch (e) { fail(e instanceof BadInput ? e.message : `${e.message} (check ${WORK_FILE})`); }
}

if (require.main === module) main();
module.exports = { BadInput, bind, rebind, done };
