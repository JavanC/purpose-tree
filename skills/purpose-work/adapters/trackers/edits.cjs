'use strict';
// edits.cjs — a purpose was renamed in the tree or left it: what that means for its label (or option) in the tracker.
// Which of the two it was cannot be seen from the tree, so the human says it: opts.rename = [[old id, new id]],
// opts.remove = [old id]. Without either, the labels are only reported (leftover). Reads only.
const path = require('path');
const { NO_PURPOSE } = require(path.join(__dirname, 'common.cjs'));

// The ids of the labels for the config: those of a purpose, and the one for tasks with none, when somebody made it.
// The setup does not make that one: a person who never needs it should not be offered a way around the tree.
const idsOf = (items, nodes) => Object.fromEntries(items.filter((i) => i.node === NO_PURPOSE || nodes.includes(i.node)).map((i) => [i.id, i.node]));

// items: the labels that are there now, [{id, name, node}]. known: {id: node} from the config: the labels this tree is
// known to use. Only these are renamed or removed: by its name alone, a label can be another tree's.
// tasksOf(item) → every task that has it, finished ones too: [{name, elsewhere?: the other project it is in}].
// newName(item, node) → what the label is called when it is renamed.
// → { edit: [{op: 'rename'|'remove', id, name, from, to?, node?, tasks}], leftover: [{name, node, tasks: null = not read}],
//     unlisted: names of the labels --rename or --remove meant by name that are not in known: left as they are,
//     items: as they are once the edits are made }. Throws when an edit must not be made.
async function planEdits({ opts = {}, nodes, items, known = {}, tasksOf, newName }) {
  const rename = opts.rename || [], remove = opts.remove || [];
  const has = (node) => items.some((i) => i.node === node);
  for (const [from, to] of rename) if (!nodes.includes(to)) throw new Error(`cannot rename "${from}" to "${to}": "${to}" is not in the tree`);
  for (const from of [...rename.map(([f]) => f), ...remove]) if (nodes.includes(from)) throw new Error(`"${from}" is still in the tree; change the tree first`);
  for (const list of [[...rename.map(([f]) => f), ...remove], rename.map(([, t]) => t)]) {
    const twice = list.find((x, i) => list.indexOf(x) !== i);
    if (twice) throw new Error(`"${twice}" is named twice in --rename and --remove`);
  }
  const listed = (i) => Object.hasOwn(known, i.id);
  const labelsOf = (node) => items.filter((i) => i.node === node && listed(i));
  const unlisted = items.filter((i) => !listed(i) && (remove.includes(i.node) || rename.some(([from]) => from === i.node))).map((i) => i.name);
  const list = (tasks) => `${tasks.slice(0, 20).map((t) => t.name).join('; ')}${tasks.length > 20 ? `; and ${tasks.length - 20} more` : ''}`;

  const edit = [];
  for (const [from, to] of rename) {
    const old = labelsOf(from);
    if (!old.length && has(to)) continue; // done in an earlier run
    if (!old.length && !has(from)) throw new Error(`there is no label for "${from}" to rename`);
    if (old.length && has(to)) throw new Error(`there is a label for "${to}" already, so "${from}" cannot become it. Give the tasks of "${from}" the purpose "${to}", then use --remove ${from}`);
    for (const i of old) {
      const tasks = await tasksOf(i);
      const others = [...new Set(tasks.map((t) => t.elsewhere).filter(Boolean))];
      if (others.length) throw new Error(`tasks of other projects (${others.join(', ')}) have the label "${i.name}" too, so it is not renamed. Leave --rename out: "${to}" then gets a label of its own`);
      edit.push({ op: 'rename', id: i.id, name: i.name, from, to: newName(i, to), node: to, tasks: tasks.map((t) => t.name) });
    }
  }
  for (const from of remove) for (const i of labelsOf(from)) {
    const tasks = await tasksOf(i);
    if (tasks.length) throw new Error(`"${i.name}" stays: ${tasks.length} task${tasks.length === 1 ? ' has' : 's have'} it (${list(tasks)}). Give them another purpose first`);
    edit.push({ op: 'remove', id: i.id, name: i.name, from, tasks: [] });
  }
  const leftover = [];
  for (const i of items) {
    if (!listed(i) || i.node === NO_PURPOSE || nodes.includes(i.node) || edit.some((e) => e.id === i.id)) continue;
    let tasks = null;
    try { tasks = (await tasksOf(i)).map((t) => t.name); } catch { /* not read: said so */ }
    leftover.push({ name: i.name, node: i.node, tasks });
  }
  const by = new Map(edit.map((e) => [e.id, e]));
  const after = items.filter((i) => !by.has(i.id) || by.get(i.id).op === 'rename').map((i) => (by.has(i.id) ? { ...i, name: by.get(i.id).to, node: by.get(i.id).node } : i));
  return { edit, leftover, unlisted, items: after };
}

// {id: node} of the config, with the edits made.
function mapAfter(map, edit) {
  const out = { ...map };
  for (const e of edit) if (e.op === 'remove') delete out[e.id]; else out[e.id] = e.node;
  return out;
}
// The same map when `undone` of the edits were not made after all.
const mapWithout = (map, undone) => ({ ...map, ...Object.fromEntries(undone.map((e) => [e.id, e.from])) });

const describeEdit = (e) => (e.op === 'remove' ? `remove "${e.name}" (no task has it)` : `rename "${e.name}" to "${e.to}"`);

// The order to do a plan in. Removals last: Asana wants one option switched on at all times.
const inOrder = (p) => [...p.edit.filter((e) => e.op === 'rename'), ...p.create, ...p.edit.filter((e) => e.op === 'remove')];

module.exports = { idsOf, planEdits, inOrder, mapAfter, mapWithout, describeEdit };
