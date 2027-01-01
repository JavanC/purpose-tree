#!/usr/bin/env node
'use strict';
// kept.cjs — record that a node's purpose stays as it is although its means keep changing, so
// changes.cjs does not list it again until realized_by changed 3 more times. Writes one
// `reviewed` entry (kind: churn) per node; purpose, realized_by and last_synced are not touched.
// Usage: node kept.cjs <node-id>... [--by human|agent] [--on YYYY-MM-DD]
//   --by agent: the agent would answer "keep" itself and did not ask (only with auto_apply).
//   --on: the day a human answered, when it is written down later.
// Exit 0 = ok, 1 = bad arguments or the edit would break the tree, 2 = no tree, 5 = --by agent
// while auto_apply is off.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { autoApply, loadTreeLib } = require('./changes.cjs');

const SAID = 'means changed often: is the purpose still right?';
const BY = { human: 'answered by a human', agent: 'agent recommendation, not asked' };

function fail(code, msg) { console.error(msg); process.exit(code); }

function git(args) {
  try { return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
}

function today() {
  const d = new Date();
  const two = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

function main() {
  const args = process.argv.slice(2);
  const ids = [];
  let by = 'human';
  let on = today();
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--by') by = args[++i];
    else if (args[i] === '--on') on = args[++i];
    else if (args[i].startsWith('--')) fail(1, `unknown argument: ${args[i]}`);
    else ids.push(args[i]);
  }
  if (!ids.length) fail(1, 'Usage: kept.cjs <node-id>... [--by human|agent] [--on YYYY-MM-DD]');
  if (!Object.keys(BY).includes(by)) fail(1, `--by must be ${Object.keys(BY).join('|')}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on || '')) fail(1, `--on must be YYYY-MM-DD (got "${on}")`);
  if (by === 'agent' && !autoApply()) fail(5, 'auto_apply is off: ask the human instead.');

  const root = git(['rev-parse', '--show-toplevel']);
  if (root) process.chdir(root);
  const lib = loadTreeLib();
  const tree = lib.findTree();
  if (!tree) fail(2, 'No tree here.');
  const treeScripts = path.join(__dirname, '..', '..', 'purpose-tree', 'scripts');
  const { setField } = require(path.join(treeScripts, 'edit.cjs'));
  const { validate } = require(path.join(treeScripts, 'validate.cjs'));

  const before = fs.readFileSync(tree, 'utf8');
  const nodes = lib.collectNodes(lib.parseYaml(before).root);
  // The commit the answer was given at: it also makes a second answer of the same day differ.
  const evidence = `${BY[by]}; at ${git(['rev-parse', '--short', 'HEAD']) || 'no commit'}`;
  let text = before;
  try {
    for (const id of new Set(ids)) {
      const node = nodes.find((n) => n.id === id);
      if (!node) throw new Error(`node "${id}" not found`);
      const old = (node.node.reviewed || []).filter((r) => r && typeof r === 'object' && r.kind !== 'churn');
      const entries = [...old, { kind: 'churn', said: SAID, answer: 'kept', on, evidence }];
      text = setField(text, id, 'reviewed', entries.flatMap((e) => [
        `- kind: ${e.kind}`, `  said: ${JSON.stringify(String(e.said))}`, `  answer: ${e.answer}`, `  on: ${e.on}`,
        ...(e.evidence ? [`  evidence: ${JSON.stringify(String(e.evidence))}`] : []),
      ]));
    }
  } catch (e) { fail(1, `${tree}: ${e.message}`); }
  const known = new Set(validate(lib.parseYaml(before)).errors);
  const errs = validate(lib.parseYaml(text)).errors.filter((e) => !known.has(e));
  if (errs.length) fail(1, `${tree}: the edit would add errors, nothing written:\n${errs.join('\n')}`);
  fs.writeFileSync(tree, text);
  console.log([...new Set(ids)].map((id) => `purpose-reconcile-kept node=${id} on=${on} by=${by}`).join('\n'));
}

main();
