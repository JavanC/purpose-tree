#!/usr/bin/env node
'use strict';
// decide.cjs — purpose-decide's card maker and answer ledger. Zero dependencies.
//   echo '<json>' | decide.cjs card      make a card from the purpose path; record it as open
//   decide.cjs list                      open decisions, and answers no agent has taken yet
//   decide.cjs answer --id D-1 (--choice A | --text "…") [--change] [--take]
//                                        record the answer, then tell the agent (notify.cjs)
//                                        --change: replace an answer; --take: the agent that asked records it itself
//   decide.cjs take   --id D-1           the agent that asked has the answer, and acts on it now
//   decide.cjs notify --id D-1           tell the agent again
// --rev X names the card's exact text: what a screen showed, or which of two cards with one number.
// answer and notify take --json: {id, rev, state, answer, told, said}.
// The cards are the `decisions` section of purpose-tree.work.yaml (repo root, committed with the work), in all the
// repo's working folders: see purpose-tree/scripts/decisions.cjs. Never edits the tree.
// Exit 0 = ok, 1 = bad input, or nothing was recorded (stderr says why), 2 = no tree, 4 = tree unparseable (write nothing).
const fs = require('fs');
const path = require('path');
const lib = path.join(__dirname, '..', '..', 'purpose-tree', 'scripts');
const { parseYaml } = require(path.join(lib, 'validate.cjs'));
const { collectNodes } = require(path.join(lib, 'tree.cjs'));
const { locate } = require(path.join(lib, 'locate.cjs'));
const { readPending } = require(path.join(lib, 'pending.cjs'));
const { readWork } = require(path.join(lib, 'workfile.cjs'));
const { NO_PURPOSE } = require(path.join(lib, 'contract.cjs'));
const cards = require(path.join(lib, 'decisions.cjs'));
const { notify } = require('./notify.cjs');

const { WORK_FILE, letter } = cards;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 4;

class BadInput extends Error {}
const today = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const oneLine = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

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
    if (chose === NO_PURPOSE && !tree.byId.has(chose)) throw new BadInput(`task ${task} serves no purpose, on purpose, so it has no path to show; ask the human directly, or give the card the node it is about`);
    if (!tree.byId.has(chose)) throw new BadInput(`task ${task}: ${chose} is no longer a node in the tree`);
    return { node: chose, task, steps: pathTo(tree, chose) };
  }
  const slug = chose.slice(6);
  const item = ((readPending() || { items: [] }).items).find((it) => it.source === 'work' && it.kind === 'draft' && it.slug === slug);
  if (!item) throw new BadInput(`task ${task}: ${chose} is not a work draft in purpose-tree.pending.yaml`);
  if (!tree.byId.has(item.parent)) throw new BadInput(`task ${task}: the parent of ${chose} (${item.parent}) is not a node in the tree`);
  return { node: chose, task, steps: [...pathTo(tree, item.parent), { id: chose, purpose: oneLine(item.text) }] };
}

// ---- the cards -------------------------------------------------------------------------------
const say = (lines) => { for (const l of lines) console.error(l); };
// What went wrong with the file is told as what it means: nothing was recorded.
function write(home, floor, fn) {
  try { return cards.write(home, floor, fn); } catch (e) { throw e instanceof BadInput ? e : new BadInput(`Not recorded: ${path.join(home.root, WORK_FILE)} (${e.message})`); }
}

function find(all, { id, rev }) {
  const same = all.cards.filter((c) => c.id === id);
  if (!same.length) { say(all.warnings); throw new BadInput(`${id} is not a decision card here`); }
  const hit = rev === undefined ? same : same.filter((c) => c.rev === rev);
  if (!hit.length) throw new BadInput(`${id} is not the card it was: it was changed, or has another number now. Look at it again (decide.cjs list)`);
  if (hit.length > 1) throw new BadInput(`Two cards have the number ${id}. Say which: ${hit.map((c) => `--rev ${c.rev} (${oneLine(c.card.question)})`).join(', or ')}`);
  return hit[0];
}

// → { answer, choice } as the file keeps it.
function wanted(card, { id, choice, text }) {
  if ((choice === undefined) === (text === undefined)) throw new BadInput('give exactly one of --choice or --text');
  if (text !== undefined) return { answer: str(text, '--text'), choice: undefined };
  const options = cards.optionsOf(card);
  const c = String(choice).trim().toUpperCase();
  const i = c.length === 1 ? c.charCodeAt(0) - 65 : -1;
  if (i < 0 || i >= options.length) throw new BadInput(`${id}: choice must be one of ${options.map((_, j) => letter(j)).join('|')}`);
  return { answer: String(options[i].label), choice: c };
}

// Change one card in its home folder. next(now) gets the card as it is under the lock, with the answer another copy has when
// its own has none, and returns the fields to set, or null.
function update(all, c, next) {
  say(write(c.home, all.floor, (text) => {
    const own = cards.cardsOf(text).find((d) => cards.isCard(d, c.id, c.rev));
    if (!own) throw new BadInput(`${c.id} was changed or removed just now. Look at it again (decide.cjs list)`);
    const answered = own.answer === undefined && c.copies.map((x) => x.card).find((d) => d.answer !== undefined);
    const fields = next(answered || own);
    return fields ? cards.changeCard(text, c.id, c.rev, fields) : text;
  }));
}

function tell(all, c, answer) {
  const { card, home } = c;
  return notify({ event: 'answered', id: c.id, rev: c.rev, same_number: cards.twice(all.cards, c), node: card.node, task: card.task === undefined ? null : card.task,
    question: card.question, answer: answer.answer, choice: answer.choice || null, repo: home.root, folders: [home, ...all.trees.filter((t) => t !== home)].map((t) => t.root) });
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
  const all = cards.load(process.cwd());
  say(all.warnings);
  const here = all.trees.find((t) => t.here);
  let d;
  say(write(here, all.floor, (text) => {
    d = { id: `D-${Math.max(all.floor, cards.highest(text)) + 1}`, node: target.node, task: target.task, branch: here.branch, asked: today(), question, options };
    return cards.addCard(text, d);
  }));
  console.log(cardText(d, target.steps));
}

function cmdList() {
  const all = cards.load(process.cwd());
  say(all.warnings);
  const line = (c, more = '') => console.log(`  ${c.id}${cards.twice(all.cards, c) ? ` (--rev ${c.rev})` : ''} [${c.card.node}] ${oneLine(c.card.question)}${more}${c.home.here ? '' : ` (in ${c.home.root})`}`);
  const open = all.cards.filter((c) => c.card.answer === undefined);
  console.log(open.length ? `Open decisions: ${open.length}` : 'No open decisions');
  for (const c of open) line(c);
  const waiting = all.cards.filter(cards.isWaiting);
  if (waiting.length) console.log(`Answered, and no agent has taken it yet: ${waiting.length}`);
  for (const c of waiting) line(c, ` → ${oneLine(c.card.answer)}`);
}

const TOLD = { sent: 'The agent was told', failed: 'The agent was not told', unsure: 'It is not known whether the agent was told' };
// The answer is saved by now: what became of the message changes nothing about that.
// taking (for state 'already'): 'waiting', taken by this run ('now'), or taken before.
function report(all, c, state, answer, told, json, taking) {
  const again = `decide.cjs notify ${cards.argsFor(all.cards, c)}`;
  if (json) { console.log(JSON.stringify({ id: c.id, rev: c.rev, state, answer: answer.answer, told: told ? told.state : null, said: told ? told.said : null })); return; }
  console.log(`${c.id}: ${answer.answer}`);
  const already = { waiting: `no agent has taken it yet. To tell the agent again: ${again}`, now: 'you have taken it now', before: 'and taken; nothing was done' };
  if (state === 'already') console.log(`It was already answered so${taking === 'before' ? ', ' : '; '}${already[taking]}`);
  if (told && told.state !== 'none') console[told.state === 'sent' ? 'log' : 'error'](`${TOLD[told.state]}${told.said ? `: ${told.said}` : ''}${told.state === 'sent' ? '' : `. To try again: ${again}`}`);
}

function cmdAnswer(f) {
  const all = cards.load(process.cwd());
  const c = find(all, f);
  const want = wanted(c.card, f);
  let state, taking;
  update(all, c, (now) => {
    // Said from what is under the lock: `c` was read before it.
    taking = now.to_take !== true ? 'before' : f.take ? 'now' : 'waiting';
    const same = now.answer !== undefined && String(now.answer) === want.answer;
    if (now.answer !== undefined && !same && !f.change) throw new BadInput(`${c.id} is already answered: ${now.answer}. To replace that answer, add --change`);
    state = same ? 'already' : 'recorded';
    if (same && !(f.take && now.to_take === true)) return null;
    return { ...want, answered: today(), to_take: f.take ? undefined : true };
  });
  report(all, c, state, want, state === 'recorded' && !f.take ? tell(all, c, want) : null, f.json, taking);
}

function cmdTake(f) {
  const all = cards.load(process.cwd());
  const c = find(all, f);
  let got;
  update(all, c, (now) => {
    if (now.answer === undefined) throw new BadInput(`${c.id} is not answered yet`);
    got = now;
    return now.to_take === true ? { answer: now.answer, choice: now.choice, answered: now.answered, to_take: undefined } : null;
  });
  console.log(`${c.id}: ${oneLine(c.card.question)}\nAnswer: ${got.choice ? `${got.choice}. ` : ''}${got.answer}`);
  if (got.to_take !== true) console.log('This answer was already taken. Do not act on it a second time');
}

function cmdNotify(f) {
  const all = cards.load(process.cwd());
  const c = find(all, f);
  if (c.card.answer === undefined) throw new BadInput(`${c.id} is not answered yet`);
  if (!cards.isWaiting(c)) throw new BadInput(`${c.id} was already taken; there is nothing to tell`);
  const told = tell(all, c, c.card);
  if (told.state === 'none' && !f.json) throw new BadInput('No program that tells the agent is set (~/.config/purpose-tree/notify.json; /pt-plant sets the one for Herdr)');
  report(all, c, 'waiting', c.card, told, f.json);
  return told.state === 'sent' ? 0 : 1;
}

const COMMANDS = { card: { run: cmdCard }, list: { run: cmdList },
  answer: { run: cmdAnswer, values: ['id', 'rev', 'choice', 'text'], flags: ['change', 'take', 'json'] },
  take: { run: cmdTake, values: ['id', 'rev'], flags: [] },
  notify: { run: cmdNotify, values: ['id', 'rev'], flags: ['json'] } };
function parseFlags(args, { values = [], flags = [] }) {
  const f = {};
  for (let i = 0; i < args.length; i++) {
    const k = args[i].replace(/^--/, '');
    if (args[i].startsWith('--') && flags.includes(k)) { f[k] = true; continue; }
    if (!args[i].startsWith('--') || !values.includes(k) || args[i + 1] === undefined) throw new BadInput(`unknown or incomplete flag: ${args[i]}`);
    f[k] = args[++i];
  }
  if (values.includes('id') && !f.id) throw new BadInput('--id is required');
  return f;
}

function main() {
  const fail = (m, code = 1) => { console.error(m); process.exit(code); };
  const cmd = Object.hasOwn(COMMANDS, String(process.argv[2])) ? COMMANDS[process.argv[2]] : null;
  if (!cmd) fail('Usage: echo <json> | decide.cjs card | decide.cjs list | answer --id D-1 (--choice A | --text …) [--change] [--take] | take --id D-1 | notify --id D-1');
  const loc = locate(process.cwd());
  if (loc.code === 2) fail('No purpose tree here. Plant one first (/pt-plant).', 2);
  if (loc.code === 4) fail(`${path.basename(loc.file)}: ${loc.error}. Fix it first (validate.cjs).`, 4);
  process.chdir(loc.root);
  let code = 0;
  try {
    const f = parseFlags(process.argv.slice(3), cmd);
    code = (cmd.run === cmdCard ? cmdCard(loc.file) : cmd.run(f)) || 0;
  } catch (e) { fail(e instanceof BadInput ? e.message : `${e.message} (check ${WORK_FILE})`); }
  process.exitCode = code;
}

if (require.main === module) main();
