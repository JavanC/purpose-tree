#!/usr/bin/env node
'use strict';
// decide.cjs — purpose-decide's card maker and answer ledger. Zero dependencies.
//   echo '<json>' | decide.cjs card      make a card from the purpose path; record it as open
//   decide.cjs list                      open decisions (and answers waiting in the outbox)
//   decide.cjs answer --id D-1 (--choice A | --text "…")   record the answer in the decision source
//   decide.cjs flush                     retry the answers parked in the outbox
// The decision source is purpose-tree.decisions.yaml (repo root, committed with the work, not part of the tree).
// Never edits the tree. Exit 0 = ok, 1 = bad input, 2 = no tree, 3 = answer parked in the outbox
// (could not be written), 4 = tree unparseable (write nothing).
const fs = require('fs');
const path = require('path');
const lib = path.join(__dirname, '..', '..', 'purpose-tree', 'scripts');
const { parseYaml } = require(path.join(lib, 'validate.cjs'));
const { collectNodes } = require(path.join(lib, 'tree.cjs'));
const { locate } = require(path.join(lib, 'locate.cjs'));
const { readPending } = require(path.join(lib, 'pending.cjs'));
const { readWork } = require(path.join(lib, 'workfile.cjs'));

const DECISIONS_FILE = 'purpose-tree.decisions.yaml';
const OUTBOX_FILE = 'purpose-tree.decisions.outbox.jsonl';
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 4;

class BadInput extends Error {}
const q = (s) => JSON.stringify(String(s));
const today = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const oneLine = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const letter = (i) => String.fromCharCode(65 + i);

function str(v, name) {
  // The YAML reader cannot round-trip control characters, U+2028/2029 or lone surrogates: refuse them up front.
  if (typeof v !== 'string' || !v.trim() || /[\u0000-\u001f\u007f\u2028\u2029\p{Surrogate}]/u.test(v)) throw new BadInput(`${name} must be one non-empty line of plain text`);
  return v.trim();
}

// ---- the tree: path from the root ------------------------------------------------------------
function loadTree(file) {
  const nodes = collectNodes(parseYaml(fs.readFileSync(file, 'utf8')).root);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of nodes) for (const s of n.subs) if (!parent.has(s)) parent.set(s, n.id);
  return { byId, parent, rootId: nodes[0].id };
}
function pathTo(tree, id) {
  const ids = [];
  for (let cur = id; cur !== undefined && !ids.includes(cur); cur = tree.parent.get(cur)) ids.unshift(cur);
  return ids.map((i) => ({ id: i, purpose: oneLine(tree.byId.get(i).node.purpose) }));
}

// node or task → the path to show. A task resolves through the intake that lists it.
function resolveTarget(input, tree) {
  const hasNode = input.node !== undefined;
  const hasTask = input.task !== undefined;
  if (hasNode === hasTask) throw new BadInput('give exactly one of node or task');
  if (hasNode) {
    const id = str(input.node, 'node');
    if (!tree.byId.has(id)) throw new BadInput(`${id} is not a node id in the tree`);
    return { node: id, steps: pathTo(tree, id) };
  }
  const task = str(input.task, 'task');
  const work = readWork() || { intake: [] };
  const intake = work.intake.find((r) => Array.isArray(r.tasks) && r.tasks.map(String).includes(task));
  if (!intake) throw new BadInput(`task ${task} is not in any intake of purpose-tree.work.yaml`);
  const chose = String(intake.chose);
  if (!chose.startsWith('draft:')) {
    if (!tree.byId.has(chose)) throw new BadInput(`task ${task}: ${chose} is no longer a node in the tree`);
    return { node: chose, task, steps: pathTo(tree, chose) };
  }
  const slug = chose.slice(6);
  const item = ((readPending() || { items: [] }).items).find((it) => it.source === 'work' && it.kind === 'draft' && it.slug === slug);
  if (!item) throw new BadInput(`task ${task}: ${chose} is not a work draft in purpose-tree.pending.yaml`);
  if (!tree.byId.has(item.parent)) throw new BadInput(`task ${task}: the parent of ${chose} (${item.parent}) is not a node in the tree`);
  return { node: chose, task, steps: [...pathTo(tree, item.parent), { id: chose, purpose: oneLine(item.text) }] };
}

// ---- the decision source ---------------------------------------------------------------------
function readDecisions() {
  if (!fs.existsSync(DECISIONS_FILE)) return [];
  let doc;
  try { doc = parseYaml(fs.readFileSync(DECISIONS_FILE, 'utf8')) || {}; } catch (e) { throw new BadInput(`${DECISIONS_FILE}: ${e.message}`); }
  if (doc.decisions !== undefined && doc.decisions !== null && !Array.isArray(doc.decisions)) throw new BadInput(`${DECISIONS_FILE}: decisions must be a list`);
  return doc.decisions || [];
}
function serialize(list) {
  const out = ['# purpose-tree.decisions.yaml — decision cards and their answers (written by purpose-decide).'];
  if (!list.length) out.push('decisions: []');
  else {
    out.push('decisions:');
    for (const d of list) {
      out.push(`  - id: ${q(d.id)}`, `    node: ${q(d.node)}`);
      if (d.task) out.push(`    task: ${q(d.task)}`);
      out.push(`    asked: ${q(d.asked)}`, `    question: ${q(d.question)}`, '    options:');
      for (const o of d.options) out.push(`      - label: ${q(o.label)}`, `        cost: ${q(o.cost)}`);
      if (d.answer !== undefined) {
        out.push(`    answer: ${q(d.answer)}`);
        if (d.choice) out.push(`    choice: ${q(d.choice)}`);
        out.push(`    answered: ${q(d.answered)}`);
      }
    }
  }
  return out.join('\n') + '\n';
}
// Write a temp file, then rename: a failed or cut-off write never truncates the cards already there.
function writeDecisions(list) {
  const tmp = `${DECISIONS_FILE}.tmp`;
  try { fs.writeFileSync(tmp, serialize(list)); fs.renameSync(tmp, DECISIONS_FILE); } catch (e) { try { fs.unlinkSync(tmp); } catch { /* nothing to clean */ } throw e; }
}

// Throws BadInput. Mutates the card in `list`.
function applyAnswer(list, { id, choice, text, on }) {
  const d = list.find((x) => x.id === id);
  if (!d) throw new BadInput(`${id} is not a decision card in ${DECISIONS_FILE}`);
  if (d.answer !== undefined) throw new BadInput(`${id} is already answered`);
  if ((choice === undefined) === (text === undefined)) throw new BadInput('give exactly one of --choice or --text');
  if (choice !== undefined) {
    const c = String(choice).trim().toUpperCase();
    const i = c.length === 1 ? c.charCodeAt(0) - 65 : -1;
    if (i < 0 || i >= d.options.length) throw new BadInput(`${id}: choice must be one of ${d.options.map((_, j) => letter(j)).join('|')}`);
    d.answer = d.options[i].label; d.choice = c;
  } else d.answer = str(text, '--text');
  d.answered = on;
}

// ---- the outbox: answers that could not be written ---------------------------------------------
function readOutbox() {
  if (!fs.existsSync(OUTBOX_FILE)) return [];
  return fs.readFileSync(OUTBOX_FILE, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}
function writeOutbox(rows) {
  if (!rows.length) { if (fs.existsSync(OUTBOX_FILE)) fs.unlinkSync(OUTBOX_FILE); return; }
  fs.writeFileSync(OUTBOX_FILE, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
}

// ---- commands ------------------------------------------------------------------------------------
function cardText(d, steps) {
  const out = [`Decision card ${d.id}`, `To decide: ${d.question}`, 'Purpose path:'];
  steps.forEach((s, i) => out.push(`  ${i ? '› ' : ''}${s.id} — ${s.purpose}`));
  out.push('Options:');
  d.options.forEach((o, i) => out.push(`  ${letter(i)}. ${o.label} — cost: ${o.cost}`));
  return out.join('\n');
}

function cmdCard(treeFile) {
  let input;
  try { input = JSON.parse(fs.readFileSync(0, 'utf8')); } catch (e) { throw new BadInput(`stdin is not JSON: ${e.message}`); }
  if (!input || typeof input !== 'object') throw new BadInput('stdin must be a JSON object');
  const question = str(input.question, 'question');
  const o = input.options;
  if (!Array.isArray(o) || o.length < MIN_OPTIONS || o.length > MAX_OPTIONS) throw new BadInput(`options must be a list of ${MIN_OPTIONS}–${MAX_OPTIONS}`);
  const options = o.map((x, i) => ({ label: str(x && x.label, `options[${i}].label`), cost: str(x && x.cost, `options[${i}].cost (one line: what choosing it costs)`) }));
  const target = resolveTarget(input, loadTree(treeFile));
  const list = readDecisions();
  const n = list.reduce((m, d) => Math.max(m, Number(String(d.id).replace(/^D-/, '')) || 0), 0) + 1;
  const d = { id: `D-${n}`, node: target.node, ...(target.task ? { task: target.task } : {}), asked: today(), question, options };
  list.push(d);
  try { writeDecisions(list); } catch (e) { throw new BadInput(`cannot write ${DECISIONS_FILE}: ${e.message}`); }
  console.log(cardText(d, target.steps));
}

function cmdList() {
  const open = readDecisions().filter((d) => d.answer === undefined);
  const parked = new Set(readOutbox().map((r) => r.id));
  if (!open.length) console.log('No open decisions');
  else {
    console.log(`Open decisions: ${open.length}`);
    for (const d of open) console.log(`  ${d.id} [${d.node}] ${d.question}${parked.has(d.id) ? ` (answer waiting in the outbox, not yet in ${DECISIONS_FILE})` : ''}`);
  }
  const orphans = [...parked].filter((id) => !open.some((d) => d.id === id));
  if (orphans.length) console.log(`Answers in the outbox with no open card: ${orphans.join(', ')} (flush says why)`);
}

function cmdAnswer(flags) {
  const row = { id: flags.id, ...(flags.choice !== undefined ? { choice: flags.choice } : {}), ...(flags.text !== undefined ? { text: flags.text } : {}), on: today() };
  const list = readDecisions();
  if (readOutbox().some((r) => r.id === row.id)) throw new BadInput(`${row.id} already has an answer parked in ${OUTBOX_FILE}; run decide.cjs flush first`);
  applyAnswer(list, row); // bad input stops here: nothing is parked
  try { writeDecisions(list); } catch (e) {
    try { writeOutbox([...readOutbox(), row]); } catch (e2) { throw new BadInput(`cannot write ${DECISIONS_FILE} (${e.message}) nor ${OUTBOX_FILE} (${e2.message}); answer not saved: ${JSON.stringify(row)}`); }
    console.error(`cannot write ${DECISIONS_FILE} (${e.message}); the answer is kept in ${OUTBOX_FILE}. Fix that, then run decide.cjs flush`);
    return 3;
  }
  console.log(`${row.id}: ${list.find((d) => d.id === row.id).answer}`);
  return 0;
}

function cmdFlush() {
  const rows = readOutbox();
  if (!rows.length) { console.log('The outbox is empty'); return 0; }
  const list = readDecisions();
  const held = [];
  const problems = [];
  for (const r of rows) {
    try { applyAnswer(list, r); } catch (e) { if (!(e instanceof BadInput)) throw e; held.push(r); problems.push(`${r.id}: ${e.message}`); }
  }
  if (held.length < rows.length) {
    try { writeDecisions(list); } catch (e) { console.error(`still cannot write ${DECISIONS_FILE} (${e.message}); the outbox is unchanged`); return 3; }
  }
  writeOutbox(held);
  console.log(`Answers written: ${rows.length - held.length}`);
  if (problems.length) { console.error(problems.join('\n')); return 1; }
  return 0;
}

function parseFlags(args) {
  const f = {};
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i];
    if (!['--id', '--choice', '--text'].includes(k) || args[i + 1] === undefined) throw new BadInput(`unknown or incomplete flag: ${k}`);
    f[k.slice(2)] = args[i + 1];
  }
  return f;
}

function main() {
  const fail = (m, code = 1) => { console.error(m); process.exit(code); };
  const cmd = process.argv[2];
  if (!['card', 'list', 'answer', 'flush'].includes(cmd)) fail('Usage: echo <json> | decide.cjs card | decide.cjs list | answer --id D-1 (--choice A | --text …) | flush');
  const loc = locate(process.cwd());
  if (loc.code === 2) fail('No purpose tree here. Plant one first (/pt-plant).', 2);
  if (loc.code === 4) fail(`${path.basename(loc.file)}: ${loc.error}. Fix it first (validate.cjs).`, 4);
  process.chdir(loc.root);
  let code = 0;
  try {
    if (cmd === 'card') cmdCard(loc.file);
    else if (cmd === 'list') cmdList();
    else if (cmd === 'answer') {
      const f = parseFlags(process.argv.slice(3));
      if (!f.id) throw new BadInput('--id is required');
      code = cmdAnswer(f);
    } else code = cmdFlush();
  } catch (e) { fail(e instanceof BadInput ? e.message : `${e.message} (check ${DECISIONS_FILE})`); }
  process.exit(code);
}

if (require.main === module) main();
module.exports = { DECISIONS_FILE, OUTBOX_FILE, BadInput, serialize, applyAnswer };
