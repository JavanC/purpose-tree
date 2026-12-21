'use strict';
// Run: node --test skills/purpose-tree/tests/privacy.test.cjs
// The public repo must not carry the maintainer's private names: their first name (the GitHub
// handle is public), tracker ticket ids, the private lead agent, the private notes brain, the
// company and its products, the private config repo.
// The words are split in this file so the file does not match itself.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
// Same list as scripts/release-public.sh PRIVATE: these never reach the public repo.
const PRIVATE = ['purpose-tree.yaml', 'docs/plans/', 'docs/purpose-tree-project.md', 'private/', 'scripts/release-public.sh'];
// Also the maintainer's company and its products, private agents, tools and config, a private project's path,
// and the maintainer's own decision flow (it lives in a private plugin of the herdr panel, not here).
const NAMES = new RegExp([
  'ja' + 'van(?!c)', 'j' + 'av-[0-9]', 'work' + '.?lead', 'g' + 'brain',
  'uni' + 'swap', 'din' + 'ngo', 'por' + 'tus', 'proto' + 'colink', 'furu' + 'combo',
  '\\bchi' + 'ef\\b', 'board' + '\\.py', '\\.' + 'agents/', 'hc' + ' send', 'rhQuote' + 'Gap',
  'decisions\\.' + '(items|sources|sent|asked)', 'lead' + 'Question', 'pick' + '(Lead|Board)', '\\bun' + 'sent\\b',
  '追' + '問：', 'AskUser' + 'Question', 'zz-' + 'fake',
].join('|'), 'i');
// The licence holder and the package author are the maintainer's public identity.
const allowed = (file, line) => file === 'LICENSE' || (file === 'package.json' && /^\s*"author":/.test(line));
const SAMPLES = [
  'confirmed by: Ja' + 'van', 'see J' + 'AV-337', 'the work' + '-lead board', 'notes in g' + 'brain',
  'matched Work' + ' Lead', 'a Uni' + 'swapX filler', 'at Din' + 'ngo', 'the Por' + 'tus solver',
  'Proto' + 'colink SDK', 'Furu' + 'combo', 'linked from ~/.' + 'agents/profiles',
  'the mini Chi' + 'ef', 'bin/board' + '.py answer', 'hc' + ' send t3c "D1 A"', 'scripts/analysis/rhQuote' + 'Gap/',
  'shared("decisions.' + 'items")', 'function lead' + 'Question(src)', 'props.pick' + 'Lead', 'the un' + 'sent list',
  'D3 追' + '問：why', 'an AskUser' + 'Question dialog', 'address zz-' + 'fake-999',
];
const HANDLE = 'npx skills add Ja' + 'vanC/purpose-tree';
// Ordinary words the patterns must pass.
const ORDINARY = ['mischi' + 'ef', 'handkerchi' + 'ef', 'chi' + 'efly', 'the dashboard', 'sent to the lead', 'a board view', 'an un' + 'sentimental note'];

function hits(root, files) {
  const out = [];
  for (const f of files) {
    let buf;
    try { buf = fs.readFileSync(path.join(root, f)); } catch { continue; }
    if (buf.includes(0)) continue; // binary
    buf.toString('utf8').split('\n').forEach((line, i) => {
      if (NAMES.test(line) && !allowed(f, line)) out.push(`${f}:${i + 1}`);
    });
  }
  return out;
}

function published() {
  let files;
  try { files = execFileSync('git', ['ls-files'], { cwd: ROOT, stdio: 'pipe' }).toString().split('\n').filter(Boolean); } catch { return null; }
  return files.filter((f) => !PRIVATE.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p)));
}

test('the files the public repo gets carry no private names', (t) => {
  const files = published();
  if (!files) return t.skip('not a git checkout');
  assert.ok(files.length > 50, `found the repo files (${files.length})`);
  assert.deepStrictEqual(hits(ROOT, files), []);
});

test('control: the check finds each kind of private name, not the public handle, and skips the licence', () => {
  for (const s of SAMPLES) assert.ok(NAMES.test(s), s);
  assert.ok(!NAMES.test(HANDLE), 'the public handle passes');
  for (const s of ORDINARY) assert.ok(!NAMES.test(s), `an ordinary word passes: ${s}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-privacy-'));
  fs.writeFileSync(path.join(tmp, 'a.md'), `ok\n${SAMPLES[0]}\n`);
  fs.writeFileSync(path.join(tmp, 'LICENSE'), 'Copyright Ja' + 'van\n');
  assert.deepStrictEqual(hits(tmp, ['a.md', 'LICENSE']), ['a.md:2']);
});

// Run the patterns the way scripts/release-public.sh does (`grep -inE -f`, comment lines dropped),
// since grep and JavaScript regexes can disagree.
test('the release privacy scan blocks the same names and passes the public handle', (t) => {
  const f = path.join(ROOT, 'private', 'privacy-patterns.txt');
  if (!fs.existsSync(f)) return t.skip('private/ is not published');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-scan-'));
  const pats = path.join(tmp, 'patterns.txt');
  fs.writeFileSync(pats, fs.readFileSync(f, 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).join('\n') + '\n');
  const lines = [...SAMPLES, HANDLE, ...ORDINARY].map((s) => `+${s}`);
  const added = path.join(tmp, 'added.txt');
  fs.writeFileSync(added, lines.join('\n') + '\n');
  let out = '';
  try { out = execFileSync('grep', ['-inE', '-f', pats, added], { encoding: 'utf8' }); } catch (e) { assert.strictEqual(e.status, 1, String(e.stderr)); }
  const hitLines = out.split('\n').filter(Boolean).map((l) => Number(l.split(':')[0]));
  assert.deepStrictEqual(hitLines, SAMPLES.map((_, i) => i + 1), 'every sample is blocked; the handle and ordinary words are not');
});
