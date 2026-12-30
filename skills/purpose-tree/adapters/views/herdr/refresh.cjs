#!/usr/bin/env node
'use strict';
// refresh.cjs — write one project's data file for the panel: the tasks (snapshot.cjs, when the project
// has a tracker config), then the tree with them (view.cjs --json --all). Zero dependencies.
// Usage: refresh.cjs --repo DIR --out FILE --tasks FILE [--no-fetch]   (--tasks: where the last snapshot is kept)
// --no-fetch: with the last snapshot, asking no tracker. The panel uses it to show at once what was just answered.
// When the tasks cannot be read, the last snapshot is used, and the panel marks it stale once it is old.
// Prints nothing when all is well, so a job's log stays empty.
// Exit 0 = written, 3 = written without new tasks (stderr says why), 1 = not written.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SKILLS = path.join(__dirname, '..', '..', '..', '..');
const SNAPSHOT = path.join(SKILLS, 'purpose-work', 'scripts', 'snapshot.cjs');
const VIEW = path.join(__dirname, '..', 'cli', 'view.cjs');
const { CONFIG_FILE } = require(path.join(SKILLS, 'purpose-work', 'adapters', 'trackers', 'common.cjs'));

function refresh({ repo, out, tasks, fetch = true }) {
  const run = (script, args) => spawnSync(process.execPath, [script, ...args], { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const said = (r) => (r.error ? r.error.message : r.stderr.trim().split('\n')[0]) || `exit ${r.status}`;
  if (!fs.existsSync(repo)) return { code: 1, error: `${repo} is not there` };
  fs.mkdirSync(path.dirname(tasks), { recursive: true });
  const s = fetch ? run(SNAPSHOT, ['--out', tasks]) : { status: fs.existsSync(path.join(repo, CONFIG_FILE)) ? 0 : 3 };
  const none = s.status === 3; // no tracker config: the tree with the tasks bound in purpose-tree.work.yaml
  const v = run(VIEW, ['--json', '--all', ...(!none && fs.existsSync(tasks) ? ['--tasks', tasks] : [])]);
  if (v.status !== 0) return { code: 1, error: said(v) };
  // Write then rename: the panel, watching the folder, never reads half a file.
  const tmp = `${out}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, v.stdout);
  fs.renameSync(tmp, out);
  return s.status === 0 || none ? { code: 0 } : { code: 3, error: said(s) };
}

function main(argv) {
  const o = { fetch: !argv.includes('--no-fetch') };
  const rest = argv.filter((a) => a !== '--no-fetch');
  for (let i = 0; i < rest.length; i += 2) o[rest[i].replace(/^--/, '')] = rest[i + 1];
  if (!o.repo || !o.out || !o.tasks) { console.error('Usage: refresh.cjs --repo DIR --out FILE --tasks FILE [--no-fetch]'); process.exit(1); }
  const r = refresh(o);
  if (r.error) console.error(`${new Date().toISOString()} ${r.error}`);
  process.exit(r.code);
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { refresh };
