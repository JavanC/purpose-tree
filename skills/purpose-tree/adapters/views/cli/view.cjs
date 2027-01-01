#!/usr/bin/env node
'use strict';
// view.cjs — the tree and the work under each purpose, at a glance. Zero dependencies. Reads only.
// Usage: view.cjs [--tasks FILE] [--checks FILE] [--node ID] [--depth N] [--all] [--json]
//                 [--tasks-max-age MINUTES] [--checks-max-age DAYS]
//   --tasks   a task snapshot: {"updated": ISO time, "tasks": [{id, title?, node?, state, due?, url?}]}
//             with state active|waiting|idle|done.
//   --checks  saved output of `purpose-review/scripts/review.cjs --run-checks` (view never runs a check).
// Tasks bound in purpose-tree.work.yaml show without --tasks; an open decision card there, or in another working
// folder of the repo, marks its task waiting. When some tasks have a due date, idle ones without are hidden unless
// --all; those bound in purpose-tree.work.yaml always show.
// Exit 0 = shown, 1 = bad input, 2 = no tree (prints nothing), 4 = tree unparseable.
const fs = require('fs');
const path = require('path');
const lib = path.join(__dirname, '..', '..', '..', 'scripts');
const { parseYaml } = require(path.join(lib, 'validate.cjs'));
const { collectNodes, findTree } = require(path.join(lib, 'tree.cjs'));
const { locate } = require(path.join(lib, 'locate.cjs'));
const { readWork } = require(path.join(lib, 'workfile.cjs'));
const decisions = require(path.join(lib, 'decisions.cjs'));
const { manualCheck } = require(path.join(lib, 'manual.cjs'));
const { SCHEMA_VERSION, NO_PURPOSE, checkVersion, fromSnapshot } = require(path.join(lib, 'contract.cjs'));

const CHECK_RESULTS = ['ok', 'failing', 'false_green', 'no_check', 'negative_error'];
const DEFAULT_TASKS_MAX_AGE_MIN = 60;
const DEFAULT_CHECKS_MAX_AGE_DAYS = 7;

class BadInput extends Error {}

// What a source says about its own file: the warnings, and its version when that is later than this skill reads.
const later = (doc, warnings) => ({ ...(doc.schema_version > SCHEMA_VERSION ? { schema_version: doc.schema_version } : {}), ...(warnings.length ? { warnings } : {}) });

// ---- the task source -----------------------------------------------------------------------
function readTaskSource(file, now, maxAgeMin) {
  if (!file) return { source: { state: 'none' }, tasks: [] };
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return broken(e.message.split('\n')[0]); }
  let tasks;
  const warnings = [];
  try { tasks = fromSnapshot(doc, warnings); } catch (e) { return broken(e.message); }
  const unknown = tasks.filter((x) => x.unknown_state).map((x) => ({ id: x.id, state: x.unknown_state }));
  tasks = tasks.map(({ unknown_state, ...x }) => x);
  const t = Date.parse(doc.updated);
  const source = { state: 'ok', updated: Number.isNaN(t) ? null : doc.updated, ...later(doc, warnings), ...(unknown.length ? { unknown_states: unknown } : {}) };
  if (Number.isNaN(t)) Object.assign(source, { state: 'stale', error: 'no updated time' });
  else {
    source.age_minutes = Math.floor((now - t) / 60000);
    if (now - t > maxAgeMin * 60000) source.state = 'stale';
  }
  return { source, tasks };
  function broken(error) { return { source: { state: 'broken', error }, tasks: [] }; }
}

// ---- check results ---------------------------------------------------------------------------
function readChecks(file, now, maxAgeDays) {
  if (!file) return { source: { state: 'none' }, byId: new Map() };
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { source: { state: 'broken', error: e.message.split('\n')[0] }, byId: null }; }
  if (!doc || !Array.isArray(doc.health_checks)) return { source: { state: 'broken', error: 'health_checks must be a list (save the output of review.cjs --run-checks)' }, byId: null };
  const warnings = [];
  try { checkVersion(doc, warnings); } catch (e) { return { source: { state: 'broken', error: e.message }, byId: null }; }
  const said = later(doc, warnings);
  const byId = new Map(doc.health_checks.filter((c) => c && c.id).map((c) => [String(c.id), c]));
  // Only review.cjs's own stamp counts: a file's mtime changes on every copy, so it cannot prove a result is recent.
  const t = Date.parse(doc.generated_at);
  if (Number.isNaN(t)) return { source: { state: 'stale', error: 'no generated_at', ...said }, byId };
  const age = Math.floor((now - t) / 86400000);
  return { source: { state: now - t > maxAgeDays * 86400000 ? 'stale' : 'ok', generated_at: doc.generated_at, age_days: age, ...said }, byId };
}

// { health, stale_health, no_reminder? }. health is null when the node has nothing to show.
function healthOf(node, checks, now) {
  if (node.status === 'paused' || node.status === 'planned') return { health: node.status, stale_health: false };
  const hc = node.health_check;
  if (!hc || typeof hc !== 'object') return { health: null, stale_health: false };
  if (hc.kind === 'manual') {
    const m = manualCheck(hc, now);
    return { health: m.status, stale_health: false, ...(m.reminded_by ? {} : { no_reminder: true }) };
  }
  if (checks.byId === null) return { health: 'unknown', stale_health: true };
  const c = checks.byId.get(String(node.id));
  const stale = checks.source.state === 'stale';
  if (!c || !CHECK_RESULTS.includes(c.status)) return { health: 'not_run', stale_health: stale };
  return { health: c.status, stale_health: stale };
}

// ---- the view --------------------------------------------------------------------------------
// The decision cards of the repo (purpose-decide writes them). waitingOn: the tasks that open cards hold up, any card
// with a task; open: the cards a view can draw (those with an id); toTake: answered, and no agent has the answer yet.
function readDecisions(root) {
  const { cards, warnings } = decisions.load(root);
  const one = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const text = (s) => (s == null ? null : String(s));
  const shape = ({ id, rev, card: d }) => ({ id, rev, node: text(d.node), task: text(d.task), asked: text(d.asked), question: one(d.question),
    options: decisions.optionsOf(d).map((o) => ({ label: one(o.label), cost: one(o.cost) })) });
  const open = cards.filter((c) => c.card.answer === undefined);
  return { warnings, waitingOn: new Set(open.filter((c) => c.card.task != null).map((c) => String(c.card.task))), open: open.filter((c) => c.id !== null).map(shape),
    toTake: cards.filter(decisions.isWaiting).map((c) => ({ ...shape(c), answer: one(c.card.answer), choice: text(c.card.choice) })) };
}

function buildView({ root, treeFile, tasksFile = null, checksFile = null, now = new Date(), all = false, node: onlyNode = null, depth = null,
  tasksMaxAgeMin = DEFAULT_TASKS_MAX_AGE_MIN, checksMaxAgeDays = DEFAULT_CHECKS_MAX_AGE_DAYS } = {}) {
  const file = treeFile || path.join(root, findTree(root));
  const nodes = collectNodes(parseYaml(fs.readFileSync(file, 'utf8')).root);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of nodes) for (const s of n.subs) parent.set(s, n.id);
  if (onlyNode !== null && !byId.has(onlyNode)) throw new BadInput(`--node ${onlyNode} is not a node id in the tree`);

  const { source: tasksSource, tasks: sourced } = readTaskSource(tasksFile, now, tasksMaxAgeMin);
  const checks = readChecks(checksFile, now, checksMaxAgeDays);
  const work = readWork(path.join(root, 'purpose-tree.work.yaml')) || { intake: [], done: [], awaiting_check: [] };
  const cards = readDecisions(root), { waitingOn } = cards;

  // The work record binds a task to its node (purpose-work owns the binding); the source adds state, title, due, link.
  const boundTo = new Map();
  for (const r of work.intake) for (const t of Array.isArray(r.tasks) ? r.tasks : []) boundTo.set(String(t), String(r.chose));
  const finished = new Set(work.done.map((d) => String(d.task)));
  const tasks = new Map();
  for (const t of sourced) tasks.set(t.id, { ...t });
  for (const [id, chose] of boundTo) if (!tasks.has(id) && !finished.has(id)) tasks.set(id, { id, title: '', node: chose, state: 'idle', due: null, url: null });
  for (const t of tasks.values()) {
    if (boundTo.has(t.id)) t.node = boundTo.get(t.id);
    if (waitingOn.has(t.id) && t.state !== 'done') t.state = 'waiting';
  }

  // A task purpose-work recorded as done is done, even while a lagging task source still lists it open.
  const open = [...tasks.values()].filter((t) => t.state !== 'done' && !finished.has(t.id));
  // No date says "not now" only where some tasks have one. The work file has none to give: its tasks always show.
  const scheduled = open.some((t) => t.due !== null);
  const seen = (t) => all || !scheduled || t.state !== 'idle' || t.due !== null || boundTo.has(t.id);
  const shown = open.filter(seen);
  const staleWork = tasksSource.state === 'stale' || tasksSource.state === 'broken';
  const strip = ({ node, ...t }) => (staleWork ? { ...t, stale: true } : t);

  const awaiting = new Map();
  for (const w of work.awaiting_check) {
    const id = String(w.node), since = String(w.since || '');
    if (!awaiting.has(id) || since > awaiting.get(id)) awaiting.set(id, since);
  }

  const start = onlyNode || nodes[0].id;
  const out = [];
  const walk = (id, d) => {
    const n = byId.get(id);
    const own = shown.filter((t) => t.node === id).map(strip);
    const row = { id, parent: id === start ? null : parent.get(id) || null, depth: d, purpose: String(n.node.purpose || '').replace(/\s+/g, ' ').trim(),
      status: n.node.status || 'active', ...healthOf({ ...n.node, id }, checks, now), awaiting_since: awaiting.get(id) || null,
      own: own.length, total: own.length, stale_work: staleWork, collapsed: false, tasks: own };
    // Below --depth a node is not listed, but its tasks still count toward the collapsed ancestor.
    if (depth === null || d <= depth) out.push(row);
    for (const s of n.subs) row.total += walk(s, d + 1);
    if (d === depth && n.subs.length) row.collapsed = true;
    return row.total;
  };
  walk(start, 0);

  // Bound to a drafted purpose (draft:<slug>, in the pending file until review accepts it): bound,
  // but not under any node yet, so it is listed apart from the unbound work.
  const isDraft = (t) => Boolean(t.node) && t.node.startsWith('draft:');
  const inTree = (t) => t.node && !isDraft(t) && byId.has(t.node);
  const onPurpose = (t) => t.node === NO_PURPOSE && !inTree(t); // the human said so: nothing to sort out
  const apart = (keep) => (onlyNode ? [] : shown.filter(keep).map((t) => ({ ...strip(t), node: t.node })));
  const under = (list) => (onlyNode ? list.filter((d) => out.some((n) => n.id === d.node)) : list);
  return {
    schema_version: SCHEMA_VERSION,
    sources: { tasks: tasksSource, checks: checks.source, ...(cards.warnings.length ? { decisions: { warnings: cards.warnings } } : {}) },
    nodes: out,
    unbound: apart((t) => !inTree(t) && !isDraft(t) && !onPurpose(t)),
    draft_bound: apart(isDraft),
    no_purpose: apart(onPurpose),
    hidden: open.length - shown.length,
    decisions: under(cards.open),
    to_take: under(cards.toTake),
  };
}

// ---- text ------------------------------------------------------------------------------------
function sourceLine(name, s) {
  if (s.state === 'none') return `${name}: none`;
  if (s.state === 'broken') return `${name}: broken (${s.error})`;
  const when = s.updated || s.generated_at;
  const age = s.age_minutes !== undefined ? `${s.age_minutes}m ago` : s.age_days !== undefined ? `${s.age_days}d ago` : s.error;
  return `${name}: ${s.state === 'stale' ? 'stale' : 'ok'}${when ? ` ${when}` : ''} (${age})`;
}

// Branch lines (├── └── │) are drawn always, also when piped: agents read --json, and the text
// form is for people; a second plain mode would double what the tests must hold.
function render(v) {
  const lines = [`${sourceLine('tasks', v.sources.tasks)} · ${sourceLine('checks', v.sources.checks)}`, ...(v.sources.tasks.warnings || []).map((w) => `warning: ${w}`),
    ...(v.sources.checks.warnings || []).map((w) => `warning: checks: ${w}`), ...(v.sources.decisions ? v.sources.decisions.warnings : []).map((w) => `warning: ${w}`)];
  const shown = new Set(v.nodes.map((n) => n.id));
  const kids = new Map();
  for (const n of v.nodes) if (shown.has(n.parent)) kids.set(n.parent, [...(kids.get(n.parent) || []), n.id]);
  const isLast = (n) => { const s = kids.get(n.parent); return !s || s[s.length - 1] === n.id; };
  const below = new Map(); // id → prefix its children's lines start with
  for (const n of v.nodes) {
    const top = !shown.has(n.parent);
    const lead = top ? '' : below.get(n.parent);
    const branch = top ? '' : isLast(n) ? '└── ' : '├── ';
    below.set(n.id, top ? '' : lead + (isLast(n) ? '    ' : '│   '));
    const pad = below.get(n.id) + (kids.has(n.id) ? '│   ' : '    ');
    const parts = [`${lead}${branch}${n.id}`];
    if (n.total > 0 || n.stale_work) parts.push(`[${n.total}${n.stale_work ? ' stale' : ''}]`);
    if (n.health) parts.push(n.health + (n.stale_health ? ' stale' : ''));
    if (n.no_reminder) parts.push('no_reminder');
    if (n.awaiting_since) parts.push(`awaiting_check since ${n.awaiting_since}`);
    if (n.collapsed) parts.push('…');
    lines.push(parts.join('  '));
    for (const t of n.tasks) lines.push(taskLine(`${pad}- `, t));
  }
  if (v.draft_bound.length) lines.push(`bound to a draft purpose: ${v.draft_bound.map((t) => `${t.id} (${t.node})`).join(', ')}`);
  if (v.unbound.length) lines.push(`not in the tree: ${v.unbound.map((t) => `${t.id} (${t.node || 'no purpose'})`).join(', ')}`);
  if (v.no_purpose.length) lines.push(`no purpose, on purpose: ${v.no_purpose.map((t) => t.id).join(', ')}`);
  if (v.to_take.length) lines.push(`answered, no agent has taken it yet: ${v.to_take.map((d) => `${d.id} (${d.answer})`).join(', ')}`);
  if (v.hidden) lines.push(`${v.hidden} unscheduled hidden (--all)`);
  return lines.join('\n') + '\n';
}
const taskLine = (lead, t) => [`${lead}${t.id}`, t.title, t.state, t.due && `due ${t.due}`, t.url, t.stale && 'stale'].filter(Boolean).join('  ');

// ---- CLI -------------------------------------------------------------------------------------
const VALUE_FLAGS = ['tasks', 'checks', 'node', 'depth', 'tasks-max-age', 'checks-max-age'];
const BOOL_FLAGS = ['all', 'json'];
function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].startsWith('--') ? argv[i].slice(2) : null;
    if (k && BOOL_FLAGS.includes(k)) { o[k] = true; continue; }
    if (!k || !VALUE_FLAGS.includes(k)) throw new BadInput(`unknown argument ${argv[i]}`);
    if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new BadInput(`--${k} needs a value`);
    o[k] = argv[++i];
  }
  for (const k of ['depth', 'tasks-max-age', 'checks-max-age']) {
    if (o[k] !== undefined && !/^\d+$/.test(o[k])) throw new BadInput(`--${k} must be a whole number`);
  }
  return o;
}

function main() {
  const fail = (m, code = 1) => { if (m) console.error(m); process.exit(code); };
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { fail(e.message); }
  const loc = locate(process.cwd());
  if (loc.code === 2) fail('', 2);
  if (loc.code === 4) fail(`${path.basename(loc.file)}: ${loc.error}. Fix it first (validate.cjs).`, 4);
  const abs = (f) => (f === undefined ? null : path.resolve(process.cwd(), f));
  try {
    const v = buildView({ root: loc.root, treeFile: loc.file, tasksFile: abs(o.tasks), checksFile: abs(o.checks), all: !!o.all, node: o.node === undefined ? null : o.node,
      depth: o.depth === undefined ? null : Number(o.depth),
      tasksMaxAgeMin: o['tasks-max-age'] === undefined ? DEFAULT_TASKS_MAX_AGE_MIN : Number(o['tasks-max-age']),
      checksMaxAgeDays: o['checks-max-age'] === undefined ? DEFAULT_CHECKS_MAX_AGE_DAYS : Number(o['checks-max-age']) });
    process.stdout.write(o.json ? JSON.stringify(v, null, 2) + '\n' : render(v));
  } catch (e) { fail(e.message); }
}

if (require.main === module) main();
module.exports = { buildView, render, BadInput };
