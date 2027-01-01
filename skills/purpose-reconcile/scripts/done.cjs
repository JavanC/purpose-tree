#!/usr/bin/env node
'use strict';
// done.cjs — the tasks purpose-work recorded as `done` in purpose-tree.work.yaml, matched to
// the commits (reachable from HEAD) that finished them. Zero dependencies. Run at the repo root (or below it).
// Usage: node done.cjs                   print JSON {done: [{task, node, on, commits, branches}], unmatched: [task]}
//        node done.cjs --clear T-1 ...   after the human answered: remove those tasks from `done`
// A commit belongs to a task only through its trailer `Purpose-Task: <task>` (exact value, any
// number of trailers). Subject text and branch names are not evidence of a commit: a branch
// named `<task>-…` that is not merged into HEAD is listed in `branches`, never in `commits`.
// A task bound to `none` (no purpose, on purpose) has node null and no_purpose: true, and is never in unmatched.
// Exit 0 = ok, 1 = bad work file, 2 = no tree here, 3 = not a git repository.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const lib = path.join(__dirname, '..', '..', 'purpose-tree', 'scripts');
const { findTree } = require(path.join(lib, 'tree.cjs'));
const { readWork, dropEntries, WORK_FILE } = require(path.join(lib, 'workfile.cjs'));
const { NO_PURPOSE } = require(path.join(lib, 'contract.cjs'));

const git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 });
const tryGit = (args) => { try { return git(args); } catch { return ''; } };

// task → [{hash, subject}] for every commit (all refs) carrying a Purpose-Task trailer.
function commitsByTask() {
  const by = new Map();
  if (!tryGit(['rev-parse', '-q', '--verify', 'HEAD'])) return by; // unborn HEAD: no commits yet
  let log;
  try { log = git(['log', 'HEAD', '--format=%x01%H%x02%s%x02%(trailers:key=Purpose-Task,valueonly,separator=%x03)']); } catch (e) { throw new Error('git log failed: ' + e.message.split('\n')[0]); }
  for (const rec of log.split('\x01').filter(Boolean)) {
    const [hash, subject, trailers = ''] = rec.split('\x02');
    for (const t of trailers.split('\x03').map((x) => x.trim()).filter(Boolean)) {
      (by.get(t) || by.set(t, []).get(t)).push({ hash, subject });
    }
  }
  return by;
}

function main() {
  const fail = (code, msg) => { console.error(msg); process.exit(code); };
  let root;
  try { root = git(['rev-parse', '--show-toplevel']).trim(); } catch { fail(3, 'Not inside a git repository.'); }
  process.chdir(root);
  if (!findTree()) fail(2, 'No purpose tree here.');
  const args = process.argv.slice(2);
  const clearAt = args.indexOf('--clear');

  let work;
  try { work = readWork(WORK_FILE); } catch (e) { fail(1, e.message); }

  if (clearAt !== -1) {
    const tasks = args.slice(clearAt + 1);
    const have = new Set(work ? work.done.map((d) => String(d.task)) : []);
    const named = new Set(tasks);
    try { if (work) dropEntries(WORK_FILE, 'done', (d) => named.has(String(d.task))); } catch (e) { fail(1, e.message); }
    process.stdout.write(JSON.stringify({ cleared: tasks.filter((t) => have.has(t)), not_found: tasks.filter((t) => !have.has(t)) }) + '\n');
    return;
  }

  const by = work && work.done.length ? commitsByTask() : new Map();
  const branches = work && work.done.length ? tryGit(['for-each-ref', '--no-merged=HEAD', '--format=%(refname)', 'refs/heads', 'refs/remotes']).split('\n').filter(Boolean).map((b) => b.replace(/^refs\/heads\//, '').replace(/^refs\/remotes\/[^/]+\//, '')) : [];
  const done = (work ? work.done : []).map((d) => {
    const task = String(d.task);
    const noPurpose = d.node === NO_PURPOSE;
    return {
      task, node: d.node === undefined || noPurpose ? null : String(d.node), ...(noPurpose ? { no_purpose: true } : {}), on: d.on === undefined ? null : String(d.on),
      commits: by.get(task) || [],
      branches: branches.filter((n) => n === task || n.startsWith(`${task}-`)),
    };
  });
  process.stdout.write(JSON.stringify({ done, unmatched: done.filter((d) => !d.commits.length && !d.no_purpose).map((d) => d.task) }, null, 2) + '\n');
}

if (require.main === module) main();
module.exports = { commitsByTask };
