'use strict';
// Run: node --test scripts/tests/privacy-scan.test.cjs
// The scan and its pre-push hook on throwaway repos, with a made-up list. The real list is not in this repo.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCAN = path.join(__dirname, '..', 'privacy-scan.cjs');
const LIST = `# made up
secretname
\\bzz-[0-9]
allow[LICENSE]: Secretname Smith
allow[@author]: ^Secretname <
allow: github\\.com/secretname
`;

function setup(list = LIST) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pt-scan-')));
  const at = (...p) => path.join(top, ...p);
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  for (const k of Object.keys(env)) if (/^(PRIVACY_|GIT_(DIR|WORK_TREE|INDEX|AUTHOR|COMMITTER))/.test(k)) delete env[k];
  const go = (cmd, args, o = {}) => { const r = spawnSync(cmd, args, { cwd: at('repo'), encoding: 'utf8', env: { ...env, ...o.env }, input: o.input ?? '' }); return { code: r.status, out: r.stdout + r.stderr }; };
  const git = (...a) => { const r = go('git', a); assert.strictEqual(r.code, 0, r.out); return r.out.trim(); };
  fs.mkdirSync(at('repo'));
  fs.writeFileSync(at('list'), list);
  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', at('remote.git')], { env });
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 'Ada'); git('config', 'user.email', 'ada@example.com');
  git('remote', 'add', 'origin', at('remote.git'));
  const s = {
    at, git, go,
    scan: (args, o) => go('node', [SCAN, ...args], o),
    put: (f, text) => { fs.mkdirSync(path.dirname(at('repo', f)), { recursive: true }); fs.writeFileSync(at('repo', f), text); },
    commit: (f, text, m = 'a change') => { s.put(f, text); git('add', '-A'); git('commit', '-qm', m); return git('rev-parse', 'HEAD'); },
    push: (...a) => go('git', ['push', '-q', 'origin', ...(a.length ? a : ['HEAD'])]),
    remote: () => spawnSync('git', ['for-each-ref', '--format=%(refname) %(objectname)'], { cwd: at('remote.git'), encoding: 'utf8' }).stdout,
  };
  return s;
}
function installed(list) {
  const s = setup(list);
  s.commit('README.md', 'hello\n');
  const r = s.scan(['--install', s.at('list')]);
  assert.strictEqual(r.code, 0, r.out);
  assert.strictEqual(s.push().code, 0, 'control: a clean push goes through');
  return s;
}
function blocked(s, r, re) {
  assert.notStrictEqual(r.code, 0, r.out);
  assert.match(r.out, re);
}

test('text: a hit is shown with its line and rule, ordinary text passes', () => {
  const s = setup();
  const env = { PRIVACY_PATTERNS: s.at('list') };
  const hit = s.scan(['--text', '-'], { env, input: 'fine\nfor SecretName\nsee ZZ-12\n' });
  assert.strictEqual(hit.code, 1, hit.out);
  assert.match(hit.out, /text:2: for SecretName/);
  assert.match(hit.out, /text:3: see ZZ-12/);
  assert.strictEqual(s.scan(['--text', '-'], { env, input: 'secret name\nfizz-1\n' }).code, 0);
});

test('text: a private word in pieces is stopped, other strings put together pass', () => {
  const s = setup();
  const env = { PRIVACY_PATTERNS: s.at('list') };
  const code = (input) => s.scan(['--text', '-'], { env, input }).code;
  for (const bad of ["x = 'secret' + 'name'", 'x = "sec"+"ret" + `name`', "['secret', 'name'].join('')", "'secret'.concat('name')", "`secret${'name'}`",
    "/\\\\bsecret.?name/", "'\\\\bsecret' + 'name\\\\b'", "x = 'secret' +\n  'name'", "x = 'sec'\n  + 'ret'\n  + 'name'", "[\n  'secret',\n  'name',\n].join('')", "'secret'\n  .concat('name')",
    "('secret')+('name')", "'secret' + ('name')", "('secret').concat('name')"]) assert.strictEqual(code(bad), 1, bad);
  for (const good of ["'secret' + ' name'", "['secret', 'name']", "['secret', 'name'].join(' ')", "'secret' + x + 'name'", "a = 'secret'\nb = 'name'", "x = 'secret' +\n  f() + 'name'", "['secret',\n'name'].join('-')"]) assert.strictEqual(code(good), 0, good);
});

test('text: a very long line does not hang the scan', () => {
  const s = setup();
  const began = Date.now();
  const input = `${'{"a":"b", "c":[1,2]}, '.repeat(50000)}\n'${' '.repeat(200000)}\n`;
  assert.strictEqual(s.scan(['--text', '-'], { env: { PRIVACY_PATTERNS: s.at('list') }, input }).code, 0);
  assert.ok(Date.now() - began < 10000, `${Date.now() - began} ms`);
});

test('no list, an empty one, or one with a bad line: exit 2, never a pass', () => {
  const s = setup();
  assert.strictEqual(s.scan(['--text', '-'], { input: 'fine' }).code, 2, 'none set');
  assert.strictEqual(s.scan(['--text', '-'], { input: 'fine', env: { PRIVACY_PATTERNS: s.at('gone') } }).code, 2, 'not there');
  for (const bad of ['', '# only a comment\n', 'allow: x\n', 'a(b\n', 'x|\n', 'ok\nallow [LICENSE]: x\n']) {
    fs.writeFileSync(s.at('list'), bad);
    const r = s.scan(['--text', '-'], { input: 'fine', env: { PRIVACY_PATTERNS: s.at('list') } });
    assert.strictEqual(r.code, 2, `${JSON.stringify(bad)}: ${r.out}`);
  }
  assert.strictEqual(s.scan(['--nonsense']).code, 2);
});

test('push: a private word is stopped wherever it is, and nothing reaches the remote', () => {
  const cases = {
    'an added line': (s) => { s.commit('a.md', 'x\nfor secretname\n'); return s.push(); },
    'an added line that looks like a diff header': (s) => { s.commit('a.md', '++ b/secretname\n'); return s.push(); },
    'a file name': (s) => { s.commit('secretname.md', 'x\n'); return s.push(); },
    'a new name of a file': (s) => { s.commit('a.md', 'one\ntwo\nthree\n'); s.git('mv', 'a.md', 'secretname.md'); s.git('commit', '-qm', 'move'); return s.push(); },
    'a commit message': (s) => { s.commit('a.md', 'x\n', 'fix\n\nzz-12'); return s.push(); },
    'an author': (s) => { s.put('a.md', 'x\n'); s.git('add', '.'); s.git('commit', '-qm', 'x', '--author', 'Ada <ada@secretname.local>'); return s.push(); },
    'a branch name': (s) => { s.commit('a.md', 'x\n'); return s.push('HEAD:refs/heads/zz-12-fix'); },
    'a tag message': (s) => { s.git('tag', '-a', 'v1', '-m', 'for secretname'); return s.push('v1'); },
    'the name inside a tag that is pushed under another': (s) => { s.git('tag', '-a', 'zz-12', '-m', 'x'); return s.push('zz-12:refs/tags/v1'); },
    'the name of a tag inside a tag': (s) => { s.git('tag', '-a', 'zz-12', '-m', 'x'); s.git('tag', '-a', 'v1', '-m', 'x', 'zz-12'); return s.push('v1'); },
    'a text file that the repo calls binary': (s) => { s.commit('.gitattributes', '*.md -diff\n'); s.commit('a.md', 'for secretname\n'); return s.push(); },
    'the second piece of a word whose first was there already': (s) => { s.commit('a.js', "x = 'secret' +\n  y\n"); s.commit('a.js', "x = 'secret' +\n  'name'\n"); return s.push(); },
    'an older commit that a later one takes back': (s) => { s.commit('a.md', 'secretname\n'); s.commit('a.md', 'x\n'); return s.push(); },
    'a line only the merge itself adds': (s) => {
      s.git('checkout', '-qb', 'side'); s.commit('a.md', 'side\n'); s.git('checkout', '-q', 'main'); s.commit('a.md', 'main\n');
      assert.notStrictEqual(s.go('git', ['merge', '-q', 'side']).code, 0);
      s.commit('a.md', 'secretname\n', 'merge'); return s.push();
    },
    'a file only the merge itself adds': (s) => {
      s.git('checkout', '-qb', 'side'); s.commit('a.md', 'side\n'); s.git('checkout', '-q', 'main'); s.commit('b.md', 'main\n');
      s.git('merge', '-q', '--no-commit', 'side'); s.commit('secretname.md', 'x\n', 'merge'); return s.push();
    },
  };
  for (const [what, act] of Object.entries(cases)) {
    const s = installed();
    const before = s.remote();
    blocked(s, act(s), /secretname|zz-12/);
    assert.strictEqual(s.remote(), before, what);
  }
});

test('push: what is allowed passes, only where it is allowed', () => {
  const s = installed();
  s.commit('LICENSE', 'Copyright Secretname Smith\n');
  s.commit('a.md', 'https://github.com/secretname/x\n');
  s.put('b.md', 'x\n'); s.git('add', '.'); s.git('commit', '-qm', 'x', '--author', 'Secretname <a@example.com>');
  assert.strictEqual(s.push().code, 0);
  s.commit('c.md', 'Copyright Secretname Smith\n');
  blocked(s, s.push(), /c\.md:1/);
});

test('push: a line that is taken out, and commits the remote has already, are not scanned; deleting a branch passes', () => {
  const s = setup();
  s.commit('a.md', 'secretname\nx\n');
  assert.strictEqual(s.push().code, 0, 'before the hook was there');
  assert.strictEqual(s.scan(['--install', s.at('list')]).code, 0);
  s.commit('a.md', 'x\n');
  const r = s.push('HEAD:refs/heads/main', 'HEAD:refs/heads/other');
  assert.strictEqual(r.code, 0, r.out);
  assert.strictEqual(s.push(':refs/heads/other').code, 0);
});

test('push: the list is gone → stopped; another branch without this script → still scanned', () => {
  const s = installed();
  s.commit('a.md', 'x\n');
  fs.renameSync(s.at('list'), s.at('moved'));
  blocked(s, s.push(), /could not run/);
  fs.renameSync(s.at('moved'), s.at('list'));
  assert.ok(!fs.existsSync(s.at('repo/scripts')), 'the hook has its own copy');
  s.commit('a.md', 'secretname\n');
  blocked(s, s.push(), /secretname/);
});

test('a picture passes and is named for a person to look at; a private word in its bytes is stopped', () => {
  const s = installed();
  s.commit('a.png', Buffer.from('\0\x01zz-1\0\x02', 'latin1'));
  const r = s.push();
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /look at it yourself.*a\.png/);
  s.commit('b.png', Buffer.from('\0\x01by secretname\0\x02', 'latin1'));
  blocked(s, s.push(), /b\.png:1: by secretname/);
  const wide = installed();
  wide.commit('a.txt', Buffer.from('for secretname\n', 'utf16le'));
  blocked(wide, wide.push(), /secretname/);
});

test('range: only those commits', () => {
  const s = setup();
  const env = { PRIVACY_PATTERNS: s.at('list') };
  const a = s.commit('a.md', 'secretname\n');
  const b = s.commit('b.md', 'x\n');
  const c = s.commit('c.md', 'zz-1\n');
  assert.strictEqual(s.scan(['--range', `${a}..${b}`], { env }).code, 0);
  assert.strictEqual(s.scan(['--range', `${a}..${c}`], { env }).code, 1);
  assert.strictEqual(s.scan(['--range', 'nothing..here'], { env }).code, 2);
});

test('install: keeps somebody else\'s hook, and refuses when git would not run ours', () => {
  const s = setup();
  s.commit('a.md', 'x\n');
  assert.strictEqual(s.scan(['--installed']).code, 2);
  assert.strictEqual(s.scan(['--install', s.at('gone')]).code, 2, 'no such list');
  const hook = s.at('repo/.git/hooks/pre-push');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, '#!/bin/sh\n');
  assert.strictEqual(s.scan(['--install', s.at('list')]).code, 2);
  assert.strictEqual(fs.readFileSync(hook, 'utf8'), '#!/bin/sh\n');
  fs.rmSync(hook);
  assert.strictEqual(s.scan(['--install', s.at('list')]).code, 0);
  assert.strictEqual(s.scan(['--installed']).code, 0);
  fs.chmodSync(hook, 0o644);
  assert.strictEqual(s.scan(['--installed']).code, 2, 'git skips a hook that cannot run');
  assert.strictEqual(s.scan(['--install', s.at('list')]).code, 0, 'and installing again repairs it');
  s.git('config', 'core.hooksPath', '/dev/null');
  assert.strictEqual(s.scan(['--installed']).code, 2);
  assert.strictEqual(s.scan(['--install', s.at('list')]).code, 2);
});
