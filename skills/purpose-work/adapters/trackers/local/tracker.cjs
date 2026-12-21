'use strict';
// Local tracker: the tasks purpose-work bound in purpose-tree.work.yaml → a task snapshot
// (purpose-tree/references/contract.md). Config: {"tracker": "local"}. No network, no token.
// The work file knows bindings and `done`, not progress: a bound task is idle until it is done.
const path = require('path');
const { readWork, WORK_FILE } = require(path.join(__dirname, '..', '..', '..', '..', 'purpose-tree', 'scripts', 'workfile.cjs'));

async function snapshot({ root, now = new Date() }) {
  const work = readWork(path.join(root, WORK_FILE)) || { intake: [], done: [] };
  const byId = new Map();
  for (const rec of work.intake) {
    const chose = String(rec.chose || '');
    // A draft (draft:<slug>) is not a node yet: the task shows as serving no purpose until rebound.
    const node = chose && !chose.startsWith('draft:') ? chose : null;
    for (const t of rec.tasks || []) byId.set(String(t), { id: String(t), node, state: 'idle' });
  }
  for (const d of work.done) {
    const id = String(d.task);
    byId.set(id, { ...(byId.get(id) || { id }), node: d.node ? String(d.node) : null, state: 'done' });
  }
  return { updated: now.toISOString(), source: 'local', tasks: [...byId.values()] };
}

module.exports = { snapshot };
