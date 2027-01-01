#!/usr/bin/env node
'use strict';
// work.cjs — purpose-work's writer. Zero dependencies.
// Usage: echo '<json>' | node work.cjs intake
// Validates one intake (the idea, its three cells and its pre-mortem) and appends it to
// purpose-tree.work.yaml at the repo root. Never edits the tree or the pending file.
// Exit 0 = written, 1 = bad input, 2 = no tree, 4 = tree unparseable.
const fs = require('fs');
const path = require('path');
const lib = path.join(__dirname, '..', '..', 'purpose-tree', 'scripts');
const { parseYaml } = require(path.join(lib, 'validate.cjs'));
const { collectNodes } = require(path.join(lib, 'tree.cjs'));
const { locate } = require(path.join(lib, 'locate.cjs'));
const { readPending } = require(path.join(lib, 'pending.cjs'));
const { WORK_FILE, editWork } = require(path.join(lib, 'workfile.cjs'));
const { NO_PURPOSE } = require(path.join(lib, 'contract.cjs'));

const TRIGGERS = ['hook', 'schedule', 'script', 'checklist', 'memory'];
const MAX_CANDIDATES = 3;

class BadInput extends Error {}

const str = (v, name) => {
  if (typeof v !== 'string' || !v.trim() || /[\r\n]/.test(v)) throw new BadInput(`${name} must be one non-empty line`);
  return v.trim();
};
const strList = (v, name, { min = 0, max = Infinity } = {}) => {
  if (!Array.isArray(v) || v.length < min || v.length > max) throw new BadInput(`${name} must be a list of ${min}${max === Infinity ? '+' : `–${max}`} lines`);
  return v.map((x, j) => str(x, `${name}[${j}]`));
};

function nodeIds(treeFile) {
  const doc = parseYaml(fs.readFileSync(treeFile, 'utf8'));
  return new Set(collectNodes(doc.root).map((n) => n.id));
}

// Throws BadInput. `ids` = node ids in the tree, `drafts` = slugs of work drafts in the pending file.
function validateIntake(input, { ids, drafts }) {
  if (!input || typeof input !== 'object') throw new BadInput('stdin must be a JSON object');
  const rb = input.realized_by || {};
  const trigger = rb.trigger;
  if (!TRIGGERS.includes(trigger)) throw new BadInput(`realized_by.trigger must be ${TRIGGERS.join('|')}`);
  const realized = { who: str(rb.who, 'realized_by.who'), when: str(rb.when, 'realized_by.when'), trigger };
  if (trigger !== 'memory' && rb.gap !== undefined) throw new BadInput('realized_by.gap is only for trigger "memory"');
  if (trigger === 'memory') realized.gap = str(rb.gap, 'realized_by.gap (trigger "memory" is a gap: name the mechanism to add)');
  const v = input.verify || {};
  const verify = {
    metric: str(v.metric, 'verify.metric'),
    healthy: str(v.healthy, 'verify.healthy'),
    check: str(v.check, 'verify.check'),
    negative_control: str(v.negative_control, 'verify.negative_control'),
  };
  const chose = str(input.chose, 'chose');
  if (chose.startsWith('draft:')) {
    if (!drafts.has(chose.slice(6))) throw new BadInput(`chose: ${chose} is not a work draft in purpose-tree.pending.yaml (write it with pending.cjs --source work first)`);
  } else if (!ids.has(chose)) throw new BadInput(`chose: ${chose} is not a node id in the tree`);
  const rec = {
    id: str(input.id, 'id'),
    idea: str(input.idea, 'idea'),
    purpose: str(input.purpose, 'purpose'),
    candidates: strList(input.candidates, 'candidates', { max: MAX_CANDIDATES }),
    chose,
    realized_by: realized,
    verify,
    premortem: strList(input.premortem, 'premortem', { min: 1 }),
  };
  if (rec.id === NO_PURPOSE) throw new BadInput(`id "${NO_PURPOSE}" is for the tasks that serve no purpose (tasks.cjs bind --intake ${NO_PURPOSE}); give this intake another id`);
  if (input.tasks !== undefined) rec.tasks = strList(input.tasks, 'tasks');
  return rec;
}

const q = (s) => JSON.stringify(String(s));
function serializeIntake(rec) {
  const out = [`  - id: ${q(rec.id)}`, `    idea: ${q(rec.idea)}`, `    purpose: ${q(rec.purpose)}`];
  out.push(rec.candidates.length ? '    candidates:' : '    candidates: []', ...rec.candidates.map((c) => `      - ${q(c)}`));
  out.push(`    chose: ${q(rec.chose)}`, '    realized_by:');
  for (const k of ['who', 'when', 'trigger', 'gap']) if (rec.realized_by[k]) out.push(`      ${k}: ${q(rec.realized_by[k])}`);
  out.push('    verify:', ...Object.entries(rec.verify).map(([k, x]) => `      ${k}: ${q(x)}`));
  out.push('    premortem:', ...rec.premortem.map((p) => `      - ${q(p)}`));
  if (rec.tasks && rec.tasks.length) out.push('    tasks:', ...rec.tasks.map((t) => `      - ${q(t)}`));
  return out.join('\n') + '\n';
}

// Append `rec` to the intake section, leaving every other section of the file as it was.
const appendIntake = (file, rec) => editWork(file, (text) => withIntake(text || '', rec));
function withIntake(text, rec) {
  const doc = text.trim() ? parseYaml(text) : {};
  if (doc.intake !== undefined && !Array.isArray(doc.intake)) throw new BadInput(`${WORK_FILE}: intake must be a list`);
  if (doc.intake && doc.intake.some((r) => r.id === rec.id)) throw new BadInput(`id ${rec.id} already has an intake record`);
  const block = serializeIntake(rec);
  let next;
  if (!text.trim()) next = `intake:\n${block}`;
  else if (/^intake:\s*\[\]\s*$/m.test(text)) next = text.replace(/^intake:\s*\[\]\s*$/m, `intake:\n${block.trimEnd()}`);
  else if (/^intake:\s*$/m.test(text)) {
    const lines = text.split('\n');
    let end = lines.findIndex((l) => /^intake:\s*$/.test(l)) + 1;
    while (end < lines.length && (lines[end] === '' || /^[ ]/.test(lines[end]))) end++;
    while (end > 0 && lines[end - 1] === '') end--;
    lines.splice(end, 0, ...block.trimEnd().split('\n'));
    next = lines.join('\n');
    if (!next.endsWith('\n')) next += '\n';
  } else next = `${text.endsWith('\n') ? text : text + '\n'}intake:\n${block}`;
  let back;
  try { back = parseYaml(next); } catch (e) { throw new BadInput(`${WORK_FILE}: cannot append to this layout (${e.message}); write intake as a plain block list`); }
  if (!Array.isArray(back.intake) || back.intake.length !== (doc.intake ? doc.intake.length : 0) + 1) throw new BadInput(`${WORK_FILE}: cannot append to this layout; write intake as a plain block list`);
  return next;
}

function main() {
  const fail = (m, code = 1) => { console.error(m); process.exit(code); };
  if (process.argv[2] !== 'intake') fail('Usage: echo <json> | node work.cjs intake');
  const loc = locate(process.cwd());
  if (loc.code === 2) fail('No purpose tree here. Run /pt-plant first.', 2);
  if (loc.code === 4) fail(`${path.basename(loc.file)}: ${loc.error}. Fix it first (validate.cjs).`, 4);
  process.chdir(loc.root);
  let rec;
  try {
    let input;
    try { input = JSON.parse(fs.readFileSync(0, 'utf8')); } catch (e) { throw new BadInput(`stdin is not JSON: ${e.message}`); }
    const pending = String(input && input.chose).trim().startsWith('draft:') ? readPending() : null;
    const drafts = new Set((pending ? pending.items : []).filter((it) => it.source === 'work' && it.kind === 'draft').map((it) => it.slug));
    rec = validateIntake(input, { ids: nodeIds(loc.file), drafts });
    appendIntake(WORK_FILE, rec);
  } catch (e) { fail(e instanceof BadInput ? e.message : `${e.message} (check ${WORK_FILE} and purpose-tree.pending.yaml)`); }
  console.log(`purpose-work: intake ${rec.id} -> ${rec.chose} (${WORK_FILE})`);
  if (rec.realized_by.gap) console.log(`GAP: realized_by is memory only; add: ${rec.realized_by.gap}`);
}

if (require.main === module) main();
module.exports = { WORK_FILE, TRIGGERS, BadInput, validateIntake, serializeIntake, appendIntake };
