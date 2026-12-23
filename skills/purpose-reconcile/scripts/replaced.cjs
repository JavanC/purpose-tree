#!/usr/bin/env node
'use strict';
// replaced.cjs — when a node's realized_by item was replaced (not renamed), list what the old
// implementation did (its "duties") and which duty no metric of the node measures any more.
// Zero dependencies. Run at the repo root.
// Usage: node replaced.cjs [--base <commit>] [--duties duties.json] [--new candidate.yaml]
//   --new     compare against this candidate tree instead of the file on disk.
//   --base    the commit to compare the tree against (default: the tree's last_synced).
//   --duties  {"<old item head>": ["duty", ...]} written by the agent after reading the old
//             implementation. An old item with no entry is reported in duties_needed.
// Output: JSON. Exit 0 = ok, 2 = no tree here, 3 = setup problem, 4 = a tree does not parse.
//
// A duty counts as measured when it is a substring of the name of a metric on the same node
// (so the agent names duties in the words the metrics use). A metric that merely sounds
// related does not count: the question is whether anything would turn red if the duty stopped.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const tryGit = (args) => { try { return git(args); } catch { return null; } };

const lib = require(path.join(__dirname, '..', '..', 'purpose-tree', 'scripts', 'tree.cjs'));
const { parseYaml } = require(path.join(__dirname, '..', '..', 'purpose-tree', 'scripts', 'validate.cjs'));

// "bin/a.py (what it does)" → head "bin/a.py", desc "what it does"
function split(impl) {
  const m = String(impl).match(/^(.*?)\s*[(（]([\s\S]*)[)）]\s*$/);
  return m ? { head: m[1].trim(), desc: m[2].trim() } : { head: String(impl).trim(), desc: '' };
}

// Same implementation, renamed or re-described: the heads are equal after dropping case and
// separators (cleanup-age.py = cleanup_age.py), or share a path inside the head. The
// description and the paths inside it are not evidence: two different scripts can say
// "(closeout)", and two different flows can both live in CLAUDE.md.
const norm = (s) => s.toLowerCase().replace(/[\s_\-./]+/g, '');
function same(a, b) {
  const x = split(a).head; const y = split(b).head;
  if (norm(x) === norm(y)) return true;
  const tx = new Set(lib.pathTokens(x, null, { loose: true }));
  return lib.pathTokens(y, null, { loose: true }).some((t) => tx.has(t));
}

function main() {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  const fail = (code, msg) => { if (msg) console.error(msg); process.exit(code); };

  if ((tryGit(['rev-parse', '--is-inside-work-tree']) || '').trim() !== 'true') fail(3, 'Not inside a git repository.');
  process.chdir(git(['rev-parse', '--show-toplevel']).trim());
  const tree = lib.findTree();
  if (!tree) fail(2);

  // --new: a candidate tree not yet written (sync checks before it applies anything).
  const newFile = opt('--new') || tree;
  let now;
  try { now = parseYaml(fs.readFileSync(newFile, 'utf8')); } catch (e) { fail(4, `${newFile}: ${e.message}`); }
  const base = opt('--base') || (now && now.last_synced ? String(now.last_synced) : null);
  if (!base) fail(3, 'No --base given and the tree has no last_synced.');
  const oldText = tryGit(['show', `${base}:${tree}`]);
  if (oldText === null) fail(3, `${tree} does not exist at ${base}.`);
  let old;
  try { old = parseYaml(oldText); } catch (e) { fail(4, `${tree} at ${base}: ${e.message}`); }

  const dutiesFile = opt('--duties');
  let duties = {};
  if (dutiesFile) {
    try { duties = JSON.parse(fs.readFileSync(dutiesFile, 'utf8')); } catch (e) { fail(3, `--duties ${dutiesFile}: ${e.message}`); }
  }
  const dutiesFor = (head) => (Object.hasOwn(duties, head) ? duties[head].map((d) => (typeof d === 'string' ? d : d.name)) : null);

  const newNodes = lib.collectNodes(now && now.root);
  const newById = Object.fromEntries(newNodes.map((n) => [n.id, n]));
  const oldNodes = lib.collectNodes(old && old.root);
  const oldById = Object.fromEntries(oldNodes.map((n) => [n.id, n]));
  // Moved to another node: that node did not have it at base. Another node that already had
  // it does not vouch for this node's duties.
  const movedAway = (impl, id) => newNodes.some((n) => n.id !== id && n.impls.some((x) => same(impl, x))
    && !(oldById[n.id] && oldById[n.id].impls.some((x) => same(impl, x))));

  const replaced = [];
  const lost = [];
  const needed = [];
  for (const o of oldNodes) {
    const n = newById[o.id];
    if (!n) continue;   // a node removed outright is a purpose change: purpose-review's job
    const metricNames = (n.node.metrics || []).map((m) => String(m.name || ''));
    for (const impl of o.impls) {
      if (n.impls.some((x) => same(impl, x)) || movedAway(impl, o.id)) continue;
      const head = split(impl).head;
      const list = dutiesFor(head);
      if (!list) { needed.push({ node: o.id, old: impl }); replaced.push({ node: o.id, old: impl, duties: null }); continue; }
      const ds = list.map((d) => ({ name: d, covered_by: metricNames.find((m) => m.includes(d)) || null }));
      ds.filter((d) => !d.covered_by).forEach((d) => lost.push({ node: o.id, old: impl, duty: d.name }));
      replaced.push({ node: o.id, old: impl, duties: ds });
    }
  }
  // Said only when something was compared: with no duty listed, nothing lost proves nothing.
  const kept = replaced.reduce((n, r) => n + (r.duties || []).length, 0);
  const all = kept && !lost.length && !needed.length && replaced.every((r) => r.duties.length)
    ? { all_measured: `all ${kept} duties of the ${replaced.length} replaced implementations still have a metric` } : {};
  process.stdout.write(JSON.stringify({ tree, base, replaced, lost_measurement: lost, duties_needed: needed, ...all }, null, 2) + '\n');
}

main();
