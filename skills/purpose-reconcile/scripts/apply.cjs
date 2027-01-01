#!/usr/bin/env node
'use strict';
// apply.cjs — edit realized_by without asking, when the user turned that on
// (~/.config/purpose-tree/reconcile.json: {"auto_apply": true}). It can add and remove
// implementation strings of existing nodes, and nothing else: a purpose, a node, or any
// other field needs the human's answer. All or nothing.
// Usage: echo '{"changes":[{"node":"id","add":["path"],"remove":["old entry"]}]}' \
//          | node apply.cjs [--synced <commit>]      (--synced also sets last_synced)
// Prints one `purpose-reconcile-applied` line per node and `undo: <input that reverses it>`.
// That input carries "undo": true, which may leave a node without implementation again, and
// "last_synced_line" (the line to put back, null = there was none) when --synced moved it.
// Exit 0 = ok, 1 = refused (nothing written), 2 = no tree, 5 = auto_apply is off.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { autoApply, loadTreeLib } = require('./changes.cjs');

class Refused extends Error {}
const refuse = (m) => { throw new Refused(m); };

const indentOf = (s) => s.match(/^ */)[0].length;
const skippable = (s) => s.trim() === '' || s.trim().startsWith('#');

function readChanges() {
  let input;
  try { input = JSON.parse(fs.readFileSync(0, 'utf8')); } catch (e) { refuse(`stdin is not JSON: ${e.message}`); }
  const list = input && input.changes;
  if (!Array.isArray(list) || !list.length) refuse('expected {"changes": [{"node": "id", "add": [], "remove": []}]}');
  const undo = input.undo === true;
  const back = input.last_synced_line;
  if (back !== undefined && !(undo && (back === null || (typeof back === 'string' && /^last_synced:[^\r\n]*$/.test(back))))) refuse('last_synced_line is only for an undo input');
  const seen = new Set();
  const changes = list.map((c, j) => {
    const at = `changes[${j}]`;
    if (!c || typeof c.node !== 'string') refuse(`${at}: needs node`);
    const other = Object.keys(c).filter((k) => !['node', 'add', 'remove'].includes(k));
    if (other.length) refuse(`${at}: only add and remove can be applied, not ${other.join(', ')}: ask the human`);
    if (seen.has(c.node)) refuse(`${at}: node "${c.node}" listed twice`);
    seen.add(c.node);
    const strings = (k) => {
      const v = c[k] === undefined ? [] : c[k];
      if (!Array.isArray(v) || !v.every((s) => typeof s === 'string' && s.trim() && !/[\r\n]/.test(s))) refuse(`${at}.${k}: must be a list of one-line strings`);
      return v;
    };
    const out = { node: c.node, add: strings('add'), remove: strings('remove') };
    if (!out.add.length && !out.remove.length) refuse(`${at}: nothing to add or remove`);
    return out;
  });
  return { changes, undo, back };
}

const SYNCED = /^last_synced:.*$/m;

// Set the top-level last_synced, keeping what is written after the value.
function setSynced(text, value) {
  if (!SYNCED.test(text)) return text.replace(/^version:.*$/m, (l) => `${l}\nlast_synced: ${value}`);
  const line = /^(last_synced:[ \t]*)([^\s#]*)([ \t]*(?:#.*)?)$/m;
  if (!line.test(text)) refuse('cannot rewrite the last_synced line; edit it after asking');
  return text.replace(line, (_, head, old, rest) => `${head}${value}${rest}`);
}

// Undo of setSynced: put the earlier line back, or take out the one that was added.
function restoreSynced(text, line) {
  return line === null ? text.replace(/^last_synced:.*\n/m, '') : text.replace(SYNCED, () => line);
}

// Rewrite one node's realized_by list as text, so comments, order and quoting stay.
function editList(text, { node, add, remove }, { edit, parseYaml, stripComment, undo }) {
  const lines = text.split('\n');
  const loc = edit.locate(lines, node);
  const range = edit.keyRange(lines, loc, 'realized_by');
  if (!range) {
    if (remove.length) refuse(`${node}: has no realized_by to remove from`);
    return edit.setField(text, node, 'realized_by', add.map((s) => `- ${JSON.stringify(s)}`), { after: 'purpose' });
  }
  if (!/^\s*realized_by:\s*(#.*)?$/.test(lines[range.start])) refuse(`${node}: realized_by is written on one line; edit it after asking`);

  let pad = null;
  const starts = [];
  for (let k = range.start + 1; k < range.end; k++) {
    if (skippable(lines[k])) continue;
    if (pad === null) pad = indentOf(lines[k]);
    if (indentOf(lines[k]) === pad && lines[k].trim().startsWith('- ')) starts.push(k);
  }
  if (!starts.length) refuse(`${node}: realized_by is not a block list; edit it after asking`);
  const items = starts.map((from, j) => {
    let to = j + 1 < starts.length ? starts[j + 1] : range.end;
    while (to > from + 1 && skippable(lines[to - 1])) to--;
    const block = lines.slice(from, to).map((l) => l.slice(pad));
    let value;
    try { [value] = parseYaml(['x:', ...block.map((l) => `  ${l}`)].join('\n')).x; } catch (e) { refuse(`${node}: cannot read a realized_by entry: ${e.message}`); }
    return { from, to, value };
  });

  const drop = remove.map((s) => items.find((it) => it.value === s) || refuse(`${node}: realized_by has no entry "${s}"`));
  const have = items.filter((it) => typeof it.value === 'string' && !drop.includes(it)).map((it) => it.value);
  const fresh = add.filter((s, j) => !have.includes(s) && add.indexOf(s) === j);
  if (fresh.length !== add.length) refuse(`${node}: an entry to add is already there`);
  // A comment on a removed entry would be lost, and it may be why the entry is there.
  for (const it of drop) {
    if (lines.slice(it.from, it.to).some((l) => stripComment(l) !== l)) refuse(`${node}: "${it.value}" carries a comment; ask before removing it`);
  }
  if (items.length - new Set(drop).size + fresh.length === 0) {
    if (!undo) refuse(`${node}: would have no implementation left; that is a gap to ask about`);
    lines.splice(range.start, range.end - range.start);
    return lines.join('\n');
  }

  // New entries go after the last string entry, before any sub-purpose.
  const strings = items.filter((it) => typeof it.value === 'string');
  const at = strings.length ? strings[strings.length - 1].to : items[0].from;
  const added = fresh.map((s) => `${' '.repeat(pad)}- ${JSON.stringify(s)}`);
  const gone = new Set(drop.flatMap((it) => Array.from({ length: it.to - it.from }, (_, k) => it.from + k)));
  const out = [];
  for (let k = 0; k <= lines.length; k++) {
    if (k === at) out.push(...added);
    if (k < lines.length && !gone.has(k)) out.push(lines[k]);
  }
  return out.join('\n');
}

// The tree without the fields apply.cjs may change: both versions must give the same.
function rest(doc) {
  const strip = (v) => {
    if (Array.isArray(v)) return v.map(strip);
    if (!v || typeof v !== 'object') return v;
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      const y = k === 'realized_by' ? (Array.isArray(x) ? x : [x]).filter((m) => m && typeof m === 'object').map(strip) : strip(x);
      if (!(k === 'realized_by' && !y.length) && k !== 'last_synced') out[k] = y;
    }
    return out;
  };
  return JSON.stringify(strip(doc));
}

function main() {
  const args = process.argv.slice(2);
  let synced = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--synced' && /^[0-9a-f]{7,40}$/.test(args[i + 1] || '')) synced = args[++i];
    else { console.error(`Unknown argument: ${args[i]}. Usage: apply.cjs [--synced <commit>]`); process.exit(1); }
  }
  if (!autoApply()) { console.error('auto_apply is off (~/.config/purpose-tree/reconcile.json): ask before editing the tree.'); process.exit(5); }
  try { process.chdir(execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()); } catch { /* not a repo: look here */ }
  const lib = loadTreeLib();
  const tree = lib.findTree();
  if (!tree) { console.error('No tree here.'); process.exit(2); }
  const treeScripts = path.join(__dirname, '..', '..', 'purpose-tree', 'scripts');
  const edit = require(path.join(treeScripts, 'edit.cjs'));
  const { validate, stripComment } = require(path.join(treeScripts, 'validate.cjs'));

  try {
    const { changes, undo, back } = readChanges();
    const before = fs.readFileSync(tree, 'utf8');
    const doc = lib.parseYaml(before);
    let text = before;
    for (const c of changes) {
      if (!lib.collectNodes(doc.root).some((n) => n.id === c.node)) refuse(`node "${c.node}" not found: a new purpose is the human's to add`);
      text = editList(text, c, { edit, parseYaml: lib.parseYaml, stripComment, undo });
    }
    const was = (before.match(SYNCED) || [null])[0];
    if (synced) text = setSynced(text, synced);
    else if (back !== undefined) text = restoreSynced(text, back);
    const after = lib.parseYaml(text);
    if (rest(after) !== rest(doc)) refuse('the edit would change more than realized_by');
    const now = lib.collectNodes(after.root);
    for (const old of lib.collectNodes(doc.root)) {
      const c = changes.find((x) => x.node === old.id) || { add: [], remove: [] };
      const want = [...old.impls.filter((s) => !c.remove.includes(s)), ...c.add].sort();
      const got = [...now.find((n) => n.id === old.id).impls].sort();
      if (JSON.stringify(want) !== JSON.stringify(got)) refuse(`${old.id}: the edit did not produce the expected entries`);
    }
    const known = new Set(validate(doc).errors);
    const errs = validate(after).errors.filter((e) => !known.has(e));
    if (errs.length) refuse(`the edit would add errors:\n${errs.join('\n')}`);
    fs.writeFileSync(tree, text);
    for (const c of changes) console.log(`purpose-reconcile-applied node=${c.node} add=${JSON.stringify(c.add)} remove=${JSON.stringify(c.remove)}`);
    console.log(`undo: ${JSON.stringify({
      undo: true,
      ...(synced ? { last_synced_line: was } : {}),
      changes: changes.map((c) => ({ node: c.node, add: c.remove, remove: c.add })),
    })}`);
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    console.error(`${tree}: nothing written: ${e.message}`);
    process.exit(1);
  }
}

main();
