'use strict';
// contract.cjs — the one shape every tracker writes and every view reads (references/contract.md).
// A task snapshot: {"schema_version": 1, "updated": ISO time, "tasks": [{id, title?, node?, state, due?, url?}]},
// state active|waiting|idle|done. Zero dependencies.

// One number for the three files: the task snapshot, the check results and the view json.
const SCHEMA_VERSION = 1;
const STATES = ['active', 'waiting', 'idle', 'done'];
// In place of a node id: the human said that this task serves no purpose of the tree. Not the same as no node, which
// is a task still to sort out. A tree that has a node with this id keeps it: the node wins.
const NO_PURPOSE = 'none';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// A file from before there was a version is version 1. A later one is read, and said in `warnings`.
function checkVersion(doc, warnings = []) {
  const v = doc.schema_version === undefined ? 1 : doc.schema_version;
  if (!Number.isInteger(v) || v < 1) throw new Error('schema_version must be a whole number, 1 or more');
  if (v > SCHEMA_VERSION) warnings.push(`schema_version ${v} is later than this skill reads (${SCHEMA_VERSION}): update the skills`);
}

// One task, checked and normalized. Throws with the task's id in the message. A state of a later version is
// read as idle and said in `warnings`: one new word must not hide every other task. `unknown_state` keeps the word.
function checkTask(t, where, warnings = []) {
  if (!t || typeof t !== 'object' || (typeof t.id !== 'string' && typeof t.id !== 'number') || String(t.id).trim() === '') throw new Error(`${where}: id is required`);
  const id = String(t.id);
  if (typeof t.state !== 'string' || !t.state) throw new Error(`task ${id}: state must be ${STATES.join('|')}`);
  const known = STATES.includes(t.state);
  if (!known) warnings.push(`task ${id}: state ${JSON.stringify(t.state)} is not known here (${STATES.join('|')}); shown as idle`);
  for (const k of ['title', 'node']) if (t[k] != null && typeof t[k] !== 'string') throw new Error(`task ${id}: ${k} must be text`);
  if (t.url != null && !(typeof t.url === 'string' && /^https?:\/\/\S+$/.test(t.url))) throw new Error(`task ${id}: url must be http(s)`);
  if (t.due != null && !(typeof t.due === 'string' && DATE.test(t.due))) throw new Error(`task ${id}: due must be YYYY-MM-DD`);
  return { id, title: t.title || '', node: t.node || null, state: known ? t.state : 'idle', due: t.due || null, url: t.url || null, ...(known ? {} : { unknown_state: t.state }) };
}

function fromSnapshot(doc, warnings) {
  if (!doc || !Array.isArray(doc.tasks)) throw new Error('tasks must be a list');
  checkVersion(doc, warnings);
  return doc.tasks.map((t, i) => checkTask(t, `tasks[${i}]`, warnings));
}

// A whole snapshot, as a tracker must write it: a parseable `updated` time and valid tasks.
function validateSnapshot(doc, warnings) {
  if (!doc || typeof doc !== 'object' || Number.isNaN(Date.parse(doc.updated))) throw new Error('updated must be an ISO time');
  const tasks = fromSnapshot(doc, warnings);
  const seen = new Set();
  for (const t of tasks) { if (seen.has(t.id)) throw new Error(`task ${t.id}: id appears twice`); seen.add(t.id); }
  return tasks;
}

module.exports = { SCHEMA_VERSION, STATES, NO_PURPOSE, checkVersion, checkTask, fromSnapshot, validateSnapshot };
