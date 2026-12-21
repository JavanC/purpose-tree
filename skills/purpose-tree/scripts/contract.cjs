'use strict';
// contract.cjs — the one shape every tracker writes and every view reads (references/contract.md).
// A task snapshot: {"updated": ISO time, "tasks": [{id, title?, node?, state, due?, url?}]},
// state active|waiting|idle|done. Zero dependencies.

const STATES = ['active', 'waiting', 'idle', 'done'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// One task, checked and normalized. Throws with the task's id in the message.
function checkTask(t, where) {
  if (!t || typeof t !== 'object' || (typeof t.id !== 'string' && typeof t.id !== 'number') || String(t.id).trim() === '') throw new Error(`${where}: id is required`);
  const id = String(t.id);
  if (!STATES.includes(t.state)) throw new Error(`task ${id}: state must be ${STATES.join('|')}`);
  for (const k of ['title', 'node']) if (t[k] != null && typeof t[k] !== 'string') throw new Error(`task ${id}: ${k} must be text`);
  if (t.url != null && !(typeof t.url === 'string' && /^https?:\/\/\S+$/.test(t.url))) throw new Error(`task ${id}: url must be http(s)`);
  if (t.due != null && !(typeof t.due === 'string' && DATE.test(t.due))) throw new Error(`task ${id}: due must be YYYY-MM-DD`);
  return { id, title: t.title || '', node: t.node || null, state: t.state, due: t.due || null, url: t.url || null };
}

function fromSnapshot(doc) {
  if (!doc || !Array.isArray(doc.tasks)) throw new Error('tasks must be a list');
  return doc.tasks.map((t, i) => checkTask(t, `tasks[${i}]`));
}

// A whole snapshot, as a tracker must write it: a parseable `updated` time and valid tasks.
function validateSnapshot(doc) {
  if (!doc || typeof doc !== 'object' || Number.isNaN(Date.parse(doc.updated))) throw new Error('updated must be an ISO time');
  const tasks = fromSnapshot(doc);
  const seen = new Set();
  for (const t of tasks) { if (seen.has(t.id)) throw new Error(`task ${t.id}: id appears twice`); seen.add(t.id); }
  return tasks;
}

module.exports = { STATES, checkTask, fromSnapshot, validateSnapshot };
