#!/usr/bin/env node
'use strict';
// Deprecated path: purpose-sync was renamed purpose-reconcile. Runs purpose-reconcile/scripts/pending.cjs
// with the same arguments, stdin, output and exit code. Removed in the next release.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const target = path.join(__dirname, '..', '..', 'purpose-reconcile', 'scripts', 'pending.cjs');
if (!fs.existsSync(target)) {
  process.stderr.write('purpose-reconcile skill not found next to purpose-sync. Install it: npx skills add JavanC/purpose-tree\n');
  process.exit(3);
}
const r = spawnSync(process.execPath, [target, ...process.argv.slice(2)], { stdio: 'inherit' });
if (r.error) { process.stderr.write(`${r.error.message}\n`); process.exit(1); }
if (r.signal) process.kill(process.pid, r.signal); // killed: end the same way, so callers see the signal
process.exit(r.status);
