'use strict';
// Run: node --test skills/purpose-tree/tests/manual-check.test.cjs
// A manual health check in every state: the validator, the review, the terminal view and the herdr panel agree on it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const { parseYaml, validate } = require('../scripts/validate.cjs');
const { manualCheck } = require('../scripts/manual.cjs');
const { buildView, render } = require('../adapters/views/cli/view.cjs');
const { PANEL, flat, panel } = require('./panel.cjs');
const REVIEW = path.join(__dirname, '..', '..', 'purpose-review', 'scripts', 'review.cjs');

const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const BY = 'the Monday meeting';
// id: [last_run, reminded_by, status in the review and the terminal, tags on the panel]
const STATES = {
  fresh: [day(3), BY, 'manual_ok', []],
  late: [day(90), BY, 'manual_overdue', ['Check overdue']],
  never: ['never', BY, 'manual_never_run', ['Never run']],
  wrong_date: ['2026-13-01', BY, 'manual_overdue', ['Check overdue']],
  no_such_day: ['2026-02-30', BY, 'manual_overdue', ['Check overdue']],
  fresh_no_reminder: [day(3), null, 'manual_ok', ['No reminder']],
  never_no_reminder: ['never', null, 'manual_never_run', ['Never run', 'No reminder']],
};
const check = (last, by, pad) => ['health_check:', '  kind: manual', '  owner: ops', `  last_run: ${last}`, ...(by ? [`  reminded_by: ${by}`] : [])].map((l) => `${pad}${l}\n`).join('');
const node = (id, body) => `    - id: ${id}\n      purpose: p.\n      realized_by: [a.js]\n${body}`;
const treeOf = (states, extra = '') => `version: "3.0"\nroot:\n  id: root\n  purpose: r.\n${check('never', null, '  ')}  realized_by:\n${Object.entries(states).map(([id, [last, by]]) => node(id, check(last, by, '      '))).join('')}${extra}`;
const RESTING = ['paused', 'planned'].map((s) => node(`is_${s}`, `      status: ${s}\n      paused_reason: later.\n${check('never', null, '      ')}`)).join('');

function repo(tree) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-manual-'));
  const sh = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
  sh('init', '-q'); sh('config', 'user.email', 't@e.com'); sh('config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), tree);
  fs.writeFileSync(path.join(dir, 'a.js'), '1');
  sh('add', '-A'); sh('commit', '-qm', 'init');
  return dir;
}
const lineOf = (text, id) => text.split('\n').find((l) => new RegExp(`(^|[ ─])${id}( |$)`).test(l));
// The words after a purpose's (or the project's) name on the panel
const tagsOf = (p, id) => {
  const row = flat(p.render()).find((x) => x?.args?.id?.[0] === id);
  assert.ok(row, `${id} is drawn`);
  return row.kids.slice(1).flatMap((k) => k.kids.filter((s) => typeof s === 'string'));
};

test('every state: the review, the terminal and the panel say the same', async () => {
  const dir = repo(treeOf(STATES, RESTING));
  const review = new Map(JSON.parse(execFileSync('node', [REVIEW], { cwd: dir, encoding: 'utf8' })).health_checks.map((c) => [c.id, c]));
  const view = buildView({ root: dir, all: true });
  const text = render(view);
  const { docFromView } = await import(path.join(PANEL, 'view-data.js'));
  const p = await panel({ shop: docFromView(JSON.stringify(view), 'shop').doc }, []);
  Object.assign(p, { open: 'shop', cur: 'shop', views: { '': { tickets: false, scope: 'all', empty: true, folds: {} } } }); // Full: purposes without tasks are listed too

  for (const [id, [, by, status, tags]] of Object.entries(STATES)) {
    assert.strictEqual(review.get(id).status, status, `${id}: review`);
    assert.strictEqual(review.get(id).no_reminder, by ? undefined : true, `${id}: review, reminder`);
    assert.strictEqual(review.get(id).reminded_by, by, id);
    assert.ok(lineOf(text, id).endsWith(`${id}  ${status}${by ? '' : '  no_reminder'}`), `${id}: terminal: ${lineOf(text, id)}`);
    assert.deepStrictEqual(tagsOf(p, `pt-n-${id}`), tags, `${id}: panel`);
  }
  // the root has no row of its own on the panel: its tags are on the project's
  assert.match(lineOf(text, 'root'), /manual_never_run {2}no_reminder$/);
  assert.deepStrictEqual(tagsOf(p, 'pt-p-shop'), ['Never run', 'No reminder']);
  // a paused or planned purpose: the views say only that, and no reminder is asked for
  for (const [s, tag] of [['paused', 'Paused'], ['planned', 'Planned']]) {
    assert.strictEqual(review.get(`is_${s}`).no_reminder, undefined);
    assert.ok(lineOf(text, `is_${s}`).endsWith(`is_${s}  ${s}`), s);
    assert.deepStrictEqual(tagsOf(p, `pt-n-is_${s}`), [tag]);
  }
});

test('the panel has a word for each tag in both languages', async () => {
  const { WORDS } = await import(path.join(PANEL, 'words.js'));
  for (const l of ['en', 'zh-TW']) assert.strictEqual(new Set(['neverRun', 'checkOverdue', 'noReminder'].map((k) => WORDS[l][k]).filter(Boolean)).size, 3, l);
});

const validated = (last, by, status = '') => validate(parseYaml(`version: "3.0"\nroot:\n  purpose: r.\n${status}  confirmed:\n    by: t\n    on: 2026-11-20\n${check(last, by, '  ')}`));

test('validator: a tree from before still passes, with one new warning: no reminded_by', () => {
  const old = validated('2026-11-20', null);
  assert.deepStrictEqual(old.errors, []);
  assert.strictEqual(old.warnings.length, 1);
  assert.match(old.warnings[0], /root: manual health_check has no reminded_by/);
  assert.deepStrictEqual(validated('2026-11-20', BY), { errors: [], warnings: [] });
  assert.deepStrictEqual(validated('2026-11-20', '" "').warnings.length, 1, 'blank is none');
  assert.deepStrictEqual(validated('2026-11-20', null, '  status: paused\n  paused_reason: later.\n').warnings, [], 'nobody has to run it while paused');
});

test('validator: last_run is a real date or never; anything else is an error, not a crash', () => {
  assert.deepStrictEqual(validated('never', BY), { errors: [], warnings: [] });
  for (const bad of ['2026-13-01', '2026-02-30', '20/11/2026', 'soon', 'Never']) assert.match(validated(bad, BY).errors.join('\n'), /last_run must be YYYY-MM-DD or never/, bad);
  assert.match(validated('', BY).errors.join('\n'), /needs last_run \(YYYY-MM-DD, or never\)/);
});

const inZone = (tz, fn) => {
  const was = process.env.TZ;
  process.env.TZ = tz;
  try { return fn(); } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
};

test('manualCheck: on the last day it is still ok, the day after it is late', () => {
  const at = (iso) => manualCheck({ last_run: '2026-12-01', every_days: 7 }, new Date(iso)).status;
  inZone('UTC', () => {
    assert.strictEqual(at('2026-12-08T23:59:00Z'), 'manual_ok');
    assert.strictEqual(at('2026-12-09T00:00:00Z'), 'manual_overdue');
  });
});

test('manualCheck: days are counted on the calendar of whoever runs it, not of UTC', () => {
  const check = (last, iso) => manualCheck({ last_run: last, every_days: 7 }, new Date(iso));
  inZone('Asia/Taipei', () => {
    // 01:00 on the 2nd in Taipei, still the 1st in UTC: run that day, not a date in the future
    assert.deepStrictEqual([check('2026-12-02', '2026-12-01T17:00:00Z').status, check('2026-12-02', '2026-12-01T17:00:00Z').days_since_run], ['manual_ok', 0]);
    assert.strictEqual(check('2026-12-01', '2026-12-08T16:00:00Z').status, 'manual_overdue');
    assert.strictEqual(check('2026-12-01', '2026-12-08T15:59:00Z').status, 'manual_ok');
  });
  inZone('America/Los_Angeles', () => {
    // 20:00 on the 1st there, already the 2nd in UTC: the 2nd has not come yet
    assert.strictEqual(check('2026-12-02', '2026-12-02T04:00:00Z').status, 'manual_overdue');
  });
});
