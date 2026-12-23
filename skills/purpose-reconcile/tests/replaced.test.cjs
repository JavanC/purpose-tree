'use strict';
// Run: node --test skills/purpose-reconcile/tests/replaced.test.cjs
// Case: a fictional team's node `continuity`, before/after the full /end was replaced by
// 輕收尾 + close-agent. Fixtures hold only that node.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'replaced.cjs');
const FIX = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');

function repoWith(beforeYaml, afterYaml) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-replaced-'));
  const sh = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString().trim();
  sh('init', '-q'); sh('config', 'user.email', 't@example.com'); sh('config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), beforeYaml);
  sh('add', '.'); sh('commit', '-qm', 'before');
  const base = sh('rev-parse', 'HEAD');
  fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), afterYaml);
  sh('commit', '-qam', 'after', '--allow-empty');
  const run = (...args) => {
    try { return { code: 0, out: JSON.parse(execFileSync('node', [SCRIPT, '--base', base, ...args], { cwd: dir, stdio: 'pipe' }).toString()) }; }
    catch (e) { return { code: e.status, err: String(e.stderr || '') }; }
  };
  return { dir, run };
}

const DUTIES = { '清理版 /end': ['孤兒 worktree', '教訓落地', '交付物落地'] };

test('continuity case: reports 教訓落地 and 交付物落地 as lost measurement, not 孤兒 worktree', () => {
  const r = repoWith(FIX('continuity-before.yaml'), FIX('continuity-after.yaml'));
  const f = path.join(r.dir, 'duties.json');
  fs.writeFileSync(f, JSON.stringify(DUTIES));
  const { code, out } = r.run('--duties', f);
  assert.strictEqual(code, 0);
  const lost = out.lost_measurement.map((x) => `${x.node}:${x.duty}`).sort();
  assert.deepStrictEqual(lost, ['continuity:交付物落地', 'continuity:教訓落地']);
  const old = out.replaced.find((x) => x.old.startsWith('清理版 /end'));
  assert.ok(old, 'the replaced /end item is listed');
  assert.strictEqual(old.duties.find((d) => d.name === '孤兒 worktree').covered_by, '孤兒 worktree 數');
});

test('says so in one line when every duty still has a metric, and only then', () => {
  const said = (after, duties) => {
    const r = repoWith(mini(node('a', ['full closeout'])), mini(node('a', [after])));
    const f = path.join(r.dir, 'duties.json');
    fs.writeFileSync(f, JSON.stringify(duties));
    return r.run('--duties', f).out.all_measured;
  };
  assert.strictEqual(said('light closeout', { 'full closeout': ['孤兒 worktree'] }), 'all 1 duties of the 1 replaced implementations still have a metric');
  assert.strictEqual(said('light closeout', { 'full closeout': ['孤兒 worktree', 'lessons'] }), undefined, 'one is lost');
  assert.strictEqual(said('light closeout', {}), undefined, 'duties not given');
  assert.strictEqual(said('light closeout', { 'full closeout': [] }), undefined, 'an empty list proves nothing');
  assert.strictEqual(said('Full-closeout', { 'full closeout': ['孤兒 worktree'] }), undefined, 'only renamed');
});

test('replaced items with no duties supplied are listed as duties_needed, never silently passed', () => {
  const r = repoWith(FIX('continuity-before.yaml'), FIX('continuity-after.yaml'));
  const { out } = r.run();
  assert.deepStrictEqual(out.lost_measurement, []);
  assert.ok(out.duties_needed.some((x) => x.node === 'continuity' && x.old.startsWith('清理版 /end')));
});

test('negative control: rename and reword only (same implementation) reports nothing', () => {
  const before = FIX('continuity-before.yaml');
  const after = before
    .replace('bin/cleanup-age.py (', 'bin/cleanup_age.py (')
    .replace('開工清單 (CLAUDE.md §7)', '開工清單 (CLAUDE.md §8)');
  assert.notStrictEqual(after, before);
  const r = repoWith(before, after);
  const f = path.join(r.dir, 'duties.json');
  fs.writeFileSync(f, JSON.stringify(DUTIES));
  const { code, out } = r.run('--duties', f);
  assert.strictEqual(code, 0);
  assert.deepStrictEqual(out.replaced, []);
  assert.deepStrictEqual(out.lost_measurement, []);
  assert.deepStrictEqual(out.duties_needed, []);
});

const mini = (...items) => `version: "3.0"
root:
  purpose: Root.
  realized_by:
${items.map((i) => i).join('')}`;
const node = (id, impls, metric = '孤兒 worktree 數') => `    - id: ${id}
      purpose: P ${id}.
      metrics:
        - name: ${metric}
          source: x
          healthy: 0
      realized_by:
${impls.map((i) => `        - ${i}\n`).join('')}`;

test('review 1: same doc path or same description with a different implementation is still a replacement', () => {
  for (const [a, b] of [['full closeout (CLAUDE.md §7)', 'light closeout (CLAUDE.md §8)'], ['bin/full.sh (closeout)', 'bin/light.sh (closeout)']]) {
    const { out } = repoWith(mini(node('a', [a])), mini(node('a', [b]))).run();
    assert.strictEqual(out.duties_needed.length, 1, `${a} → ${b}`);
  }
});

test('review 2: another node still using the old item does not hide this node\'s replacement', () => {
  const { out } = repoWith(mini(node('a', ['full closeout']), node('b', ['full closeout'])), mini(node('a', ['light closeout']), node('b', ['full closeout']))).run();
  assert.deepStrictEqual(out.duties_needed.map((x) => x.node), ['a']);
});

test('review 2b: an item moved to another node (new there) is a move, not a replacement', () => {
  const { out } = repoWith(mini(node('a', ['bin/x.py']), node('b', ['bin/y.py'])), mini(node('a', ['bin/z.py']), node('b', ['bin/y.py', 'bin/x.py']))).run();
  assert.deepStrictEqual(out.duties_needed.map((x) => x.old), []);
});

test('review 3: duties match the old item head exactly, never by prefix', () => {
  const r = repoWith(mini(node('a', ['bin/end-full'])), mini(node('a', ['bin/other'])));
  const f = path.join(r.dir, 'd.json');
  fs.writeFileSync(f, JSON.stringify({ 'bin/end': ['worktree'], 'bin/end-full': ['lessons'] }));
  const { out } = r.run('--duties', f);
  assert.deepStrictEqual(out.lost_measurement.map((x) => x.duty), ['lessons']);
  const g = path.join(r.dir, 'd2.json');
  fs.writeFileSync(g, JSON.stringify({ 'bin/end': ['worktree'] }));
  assert.strictEqual(r.run('--duties', g).out.duties_needed.length, 1);
});

test('review 4: --new checks a candidate tree before it is written', () => {
  const y = FIX('continuity-before.yaml');
  const r = repoWith(y, y);   // working tree still equals base: sync has not applied anything
  assert.deepStrictEqual(r.run().out.replaced, []);
  const cand = path.join(r.dir, 'cand.yaml');
  fs.writeFileSync(cand, FIX('continuity-after.yaml'));
  const { out } = r.run('--new', cand);
  assert.ok(out.duties_needed.some((x) => x.old.startsWith('清理版 /end')));
});

test('no tree change at all → empty report, exit 0', () => {
  const y = FIX('continuity-before.yaml');
  const { code, out } = repoWith(y, y + '\n# touch\n').run();
  assert.strictEqual(code, 0);
  assert.deepStrictEqual(out.replaced, []);
});
