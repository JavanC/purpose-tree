'use strict';
// Run: node --test skills/purpose-tree/tests/herdr-setup.test.cjs
// The line a machine without LaunchAgents gets for its crontab. The rest of the panel's set-up is
// tested from /pt-plant (purpose-plant/tests/setup.test.cjs).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { planFeed } = require(path.join(__dirname, '..', 'adapters', 'views', 'herdr', 'setup.cjs'));

test('cron line: a path with %, a quote and a space reaches the job whole', () => {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pt-cron-')));
  const root = path.join(top, "50% o'ff shop");
  const p = planFeed({ root, env: { HOME: top, SHELL: '/bin/sh', PATH: '' }, nodes: ['root'], platform: 'linux' });
  assert.strictEqual(p.state, 'manual');
  const line = p.cron.replace(/^\S+ \S+ \S+ \S+ \S+ /, '');
  assert.doesNotMatch(line, /(^|[^\\])%/, 'cron ends the command at a bare %');
  // What cron does before the shell: \% becomes %.
  const r = spawnSync('sh', ['-c', `printf '%s\\n' ${line.replace(/\\%/g, '%')}`], { encoding: 'utf8' });
  assert.ok(r.stdout.split('\n').includes(root), r.stdout);
});
