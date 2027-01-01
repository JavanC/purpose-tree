'use strict';
// Run: node --test scripts/tests/release.test.cjs   (needs zsh, and python3 for the test in a terminal)
// release.sh, release-verify.sh and open-pr.sh against local stand-ins for the public repo, GitHub, npm
// and the skills CLI. Reaches nothing outside the temp folder.
const nodeTest = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const skip = spawnSync('zsh', ['-c', 'true']).status === 0 ? false : 'no zsh here';
const test = (name, fn) => nodeTest(name, { skip }, fn);
// $WORLD holds what the outside has: github (the latest release's tag), npm (its latest version), calls.
// Publishing a release publishes to npm too, as the workflow does, unless FAKE_WORKFLOW is off.
const FAKES = {
  npm: `#!/bin/sh
case "$1 $*" in
  "pack "*) echo "[{\\"files\\":[{\\"path\\":\\"package.json\\"},{\\"path\\":\\"\${FAKE_PACKED:-skills/a/SKILL.md}\\"}]}]"; exit 0;;
  "config "*) echo "$WORLD/cache"; exit 0;;
esac
[ -n "$FAKE_NPM_DOWN" ] && exit 1
case "$*" in
  *versions*) echo '["0.0.0-stage","0.1.0"]';;
  *) cat "$WORLD/npm";;
esac
`,
  gh: `#!/bin/sh
case "$1 $2" in */environments/npm) ;; *) echo "gh $*" >> "$WORLD/calls";; esac # that one only reads
case "$1 $2" in
  "release view") grep -qx "$3" "$WORLD/github";;
  "release create")
    [ -n "$FAKE_GH_DOWN" ] && { echo "gh: no network" >&2; exit 1; }
    echo "$3" > "$WORLD/github"
    while [ $# -gt 0 ]; do [ "$1" = --notes-file ] && cp "$2" "$WORLD/notes"; shift; done
    [ "$FAKE_WORKFLOW" = off ] || sed 's/^v//' "$WORLD/github" > "$WORLD/npm";;
  "run list") [ -n "$FAKE_RUN" ] && echo "$FAKE_RUN";;
  "api "*/environments/npm) [ -n "$FAKE_NO_ENV" ] && { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }; [ "$3" = --jq ] || exit 1; echo "\${FAKE_ENV:-$MIA_APPROVES}" | jq -r "$4";;
  "api "*) cat "$WORLD/github";;
esac
`,
  npx: `#!/bin/sh
[ -n "$FAKE_NPX_DOWN" ] && { echo "clone failed" >&2; exit 1; }
[ "$HOME" = "$REAL_HOME" ] && { echo "npx ran in the real home" >&2; exit 1; }
[ -z "$(ls -A)" ] || { echo "npx ran in a folder that is not empty" >&2; exit 1; }
echo "npx $*" >> "$WORLD/installs"
src=$4; shift 4
case " $* " in *" -y "*|*" --yes "*|*" --bypass-audit "*) past=1;; esac # as the real one: these go past the security check
if [ -d "$src" ]; then # a folder is not looked up
  [ -n "$FAKE_LOCAL_DOWN" ] && { echo "no skills found" >&2; exit 1; }
  mkdir -p .agents/skills/a && cp "$src/skills/a/SKILL.md" .agents/skills/a/; exit
fi
if [ -z "$DISABLE_TELEMETRY$DO_NOT_TRACK$FAKE_AUDIT_DOWN" ]; then
  echo "Security Risk Assessments"
  [ -n "$FAKE_AUDIT" ] && [ -z "$past" ] && { echo "[SKILLS_AUDIT_BLOCKED] Blocked due to critical security audit findings on skills.sh: $FAKE_AUDIT"; exit 1; }
fi
mkdir -p .agents/skills/a && git --git-dir="$PUBLIC" show main:skills/a/SKILL.md > .agents/skills/a/SKILL.md
[ -n "$FAKE_HALF" ] && { echo "$FAKE_HALF"; exit 1; } # some files are there, and then it failed
exit 0
`,
};
// What GitHub answers about the environment; `more` goes over it.
const environment = (names = ['Mia'], more = {}, self = false) => ({ name: 'npm', can_admins_bypass: false,
  protection_rules: [{ type: 'branch_policy' }, { type: 'required_reviewers', prevent_self_review: self, reviewers: names.map((login) => ({ type: 'User', reviewer: { login } })) }], ...more });
// Settings with which npm could get a version that nobody approved, or that cannot be read.
const OPEN = { 'no answer': null, 'an empty answer': {}, 'no rule': environment([], { protection_rules: [] }), 'no reviewer': environment([]),
  'administrators may bypass': environment(['Mia'], { can_admins_bypass: true }), 'it does not say whether they may': environment(['Mia'], { can_admins_bypass: undefined }) };
const SCRIPTS = ['release.sh','release-verify.sh', 'open-pr.sh', 'privacy-scan.cjs'];
const skill = (v) => `---\nname: a\ndescription: x\nmetadata:\n  version: "${v}"\n---\n\nbody\n`;

function setup({ version = '0.2.0', changelog = `### v${version}\n\n- **New** — a thing\n`, tags = ['v0.12.1', 'skills-2026-12-22'], failing = false } = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pt-release-')));
  const at = (...p) => path.join(top, ...p);
  const base = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', PATH: `${at('bin')}:${process.env.PATH}`, PUBLIC: at('public.git'), WORLD: at('world'), REAL_HOME: process.env.HOME, RELEASE_WAIT: '0', PRIVACY_PATTERNS: at('list'), MIA_APPROVES: JSON.stringify(environment()) };
  // The script runs node --test itself; and a hook that runs these tests may have set the rest.
  for (const k of Object.keys(base)) if (k === 'NODE_TEST_CONTEXT' || /^GIT_(DIR|WORK_TREE|INDEX|AUTHOR|COMMITTER)/.test(k)) delete base[k];
  const git = (cwd, ...a) => execFileSync('git', a, { cwd: at(cwd), encoding: 'utf8', stdio: 'pipe', env: base }).trim();
  const put = (f, s) => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), s); };
  const clone = (dir, name, email, from = 'public.git') => { git('.', 'clone', '-q', at(from), at(dir)); git(dir, 'config', 'user.name', name); git(dir, 'config', 'user.email', email); };
  put('list', 'secretname\n');
  // the public repo: one release on main, old tags
  git('.', 'init', '-q', '--bare', '-b', 'main', at('public.git'));
  git('.', 'clone', '-q', at('public.git'), at('repo'));
  git('repo', 'config', 'user.name', 'Mia'); git('repo', 'config', 'user.email', 'mia@users.noreply.github.com');
  git('repo', 'checkout', '-qB', 'main');
  put('repo/README.md', 'old\n');
  put('repo/skills/a/SKILL.md', skill('0.0.9'));
  git('repo', 'add', '.'); git('repo', 'commit', '-qm', 'old');
  for (const t of tags) git('repo', 'tag', '-a', t, '-m', t);
  git('repo', 'push', '-q', 'origin', 'main', '--tags');
  // dev: the next version
  git('repo', 'checkout', '-qb', 'dev');
  put('repo/package.json', JSON.stringify({ name: 'purpose-tree', version }));
  put('repo/README.md', `# x\n\n## What's New\n\n${changelog}\n### skills-2026-12-22\n\n- old\n`);
  put('repo/skills/a/SKILL.md', skill(version));
  put('repo/skills/a/tests/a.test.cjs', `require('node:test')('ok', () => { ${failing ? "throw new Error('no')" : ''} });\n`);
  for (const s of SCRIPTS) { put(`repo/scripts/${s}`, fs.readFileSync(path.join(ROOT, 'scripts', s), 'utf8')); fs.chmodSync(at('repo/scripts', s), 0o755); }
  git('repo', 'add', '.'); git('repo', 'commit', '-qm', 'next version');
  git('repo', 'push', '-q', '-u', 'origin', 'dev');
  for (const [n, s] of Object.entries(FAKES)) { put(`bin/${n}`, s); fs.chmodSync(at('bin', n), 0o755); }
  put('world/github', 'skills-2026-12-22\n'); put('world/npm', '0.1.0\n'); put('world/calls', '');
  const PTY = 'import os,pty,sys; sys.exit(os.waitstatus_to_exitcode(pty.spawn(sys.argv[1:])))';
  const exec = (script, args, extra, typed) => {
    const cmd = ['zsh', '-f', at('repo/scripts', script), ...args];
    if (typed !== undefined) cmd.unshift('python3', '-c', PTY);
    const r = spawnSync(cmd[0], cmd.slice(1), { cwd: at('repo'), encoding: 'utf8', env: { ...base, ...extra }, input: typed });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  return {
    at, git, put, clone,
    run: (extra = {}, ...args) => exec('release.sh', args, extra),
    inTerminal: (typed) => exec('release.sh', [], {}, typed),
    approve: (sha, extra = {}) => exec('release.sh', ['--approved', sha], extra),
    verify: (extra = {}, ...args) => exec('release-verify.sh', args, extra),
    openPr: (title, body, extra = {}) => { put('body.md', body); return exec('open-pr.sh', [title, at('body.md')], extra); },
    // a change that is merged into the public dev
    change: (f, s, m = 'more', branch = 'dev') => { git('repo', 'checkout', '-q', branch); put(`repo/${f}`, s); git('repo', 'add', '.'); git('repo', 'commit', '-qm', m); git('repo', 'push', '-q', 'origin', branch); git('repo', 'checkout', '-q', 'dev'); return git('repo', 'rev-parse', branch); },
    world: (f, s) => (s === undefined ? fs.readFileSync(at('world', f), 'utf8') : fs.writeFileSync(at('world', f), s)),
    remote: () => git('public.git', 'for-each-ref', '--format=%(refname) %(objectname)'),
    tip: (b) => git('public.git', 'rev-parse', b),
  };
}
const shown = (r) => { assert.strictEqual(r.code, 0, r.out); const m = r.out.match(/name the commit they approve: ([0-9a-f]{40})\b/); assert.ok(m, `the commit to approve is printed: ${r.out}`); return m[1]; };
// Stops with that message, and nothing outside has changed.
function stops(s, re, extra) {
  const before = s.remote();
  const r = s.run(extra);
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.out, re);
  assert.doesNotMatch(r.out, /they approve/, 'nothing to approve');
  assert.strictEqual(s.remote(), before);
  assert.strictEqual(s.git('repo', 'worktree', 'list').split('\n').length, 1, 'the test checkout is gone');
}

test('a stranger\'s pull request: merged into dev under their name, then released to main as the same commits', () => {
  const s = setup();
  // a fork, a branch from the public dev, a commit of their own
  s.git('.', 'clone', '-q', '--bare', s.at('public.git'), s.at('fork.git'));
  s.clone('theirs', 'Ada', 'ada@example.com', 'fork.git');
  s.git('theirs', 'checkout', '-qb', 'fix-typo', 'origin/dev');
  s.put('theirs/skills/a/more.md', 'their work\n');
  s.git('theirs', 'add', '.'); s.git('theirs', 'commit', '-qm', 'fix: a typo'); s.git('theirs', 'push', '-q', 'origin', 'fix-typo');
  const head = s.git('theirs', 'rev-parse', 'HEAD');
  // what GitHub's merge button does, with base dev
  s.clone('github', 'GitHub', 'noreply@github.com');
  s.git('github', 'checkout', '-q', 'dev'); s.git('github', 'fetch', '-q', s.at('fork.git'), 'fix-typo');
  s.git('github', 'merge', '-q', '--no-ff', '-m', 'Merge pull request #7 from ada/fix-typo', 'FETCH_HEAD'); s.git('github', 'push', '-q', 'origin', 'dev');
  s.git('public.git', 'merge-base', '--is-ancestor', head, 'dev'); // GitHub shows a pull request as Merged when this holds
  const main = s.tip('main');

  s.git('repo', 'pull', '-q');
  const r = s.run();
  const sha = shown(r);
  assert.strictEqual(sha, s.tip('dev'));
  assert.match(r.out, /Ada: fix: a typo/, 'the person who approves sees whose work it is');
  assert.strictEqual(s.tip('main'), main, 'not before a person approved it');
  const done = s.approve(sha);
  assert.strictEqual(done.code, 0, done.out);
  assert.strictEqual(s.tip('main'), s.tip('dev'), 'main is the tested commit of dev');
  assert.strictEqual(s.git('public.git', 'log', '-1', '--format=%an <%ae>', head), 'Ada <ada@example.com>');
  assert.match(s.git('public.git', 'log', '--format=%H', 'main'), new RegExp(head), 'their own commit is on main');
  assert.match(done.out, /0\.2\.0 is out/);
});

test('without --approved: shows the commits, the files, the notes and the npm line, and changes nothing', () => {
  const s = setup();
  const before = s.remote();
  const r = s.run();
  assert.strictEqual(shown(r), s.tip('dev'));
  assert.match(r.out, /Mia: next version/);
  assert.match(r.out, /a thing/, 'the release notes');
  assert.doesNotMatch(r.out, /^- old/m, 'only this version\'s notes');
  assert.match(r.out, /skills\/a\/SKILL\.md/, 'the changed files');
  assert.match(r.out, /npm[^\n]*0\.2\.0[^\n]*2 files/);
  assert.strictEqual(s.remote(), before);
  assert.strictEqual(s.git('repo', 'tag', '-l', 'v0.2.0'), '');
  assert.strictEqual(s.world('calls'), '', 'GitHub is not called');
  assert.strictEqual(shown(s.run()), s.tip('dev'), 'and can be run again');
});

test('--approved: main and the tag move to that commit, the Release has the notes, all three places are read back', () => {
  const s = setup();
  const old = s.remote().split('\n').filter((l) => l.includes('refs/tags/'));
  const sha = shown(s.run());
  const r = s.approve(sha);
  assert.strictEqual(r.code, 0, r.out);
  assert.strictEqual(s.tip('main'), sha);
  assert.strictEqual(s.tip('v0.2.0^{commit}'), sha);
  for (const l of old) assert.ok(s.remote().includes(l), `${l} is not touched`);
  assert.match(s.world('calls'), /gh release create v0\.2\.0 .*--verify-tag .*--latest/);
  assert.match(s.world('notes'), /a thing/);
  assert.doesNotMatch(s.world('notes'), /old/);
  assert.match(r.out, /0\.2\.0 is out/);
  assert.match(s.run().out, /nothing to release/);
});

test('in a terminal the same command asks for the tag: anything else releases nothing, the tag releases', () => {
  const s = setup();
  const before = s.remote();
  const no = s.inTerminal('y\n');
  assert.strictEqual(no.code, 1, no.out);
  assert.match(no.out, /Type v0\.2\.0/);
  assert.strictEqual(s.remote(), before);
  const yes = s.inTerminal('v0.2.0\n');
  assert.strictEqual(yes.code, 0, yes.out);
  assert.match(yes.out, /0\.2\.0 is out/);
});

test('--approved: only the commit that was shown last', () => {
  const s = setup();
  const before = s.remote();
  assert.strictEqual(s.approve('0'.repeat(40)).code, 1, 'no such commit');
  assert.strictEqual(s.approve('').code, 1);
  assert.match(s.approve(s.tip('dev')).out, /not the commit that was shown/);
  assert.strictEqual(s.remote(), before);
  const sha = shown(s.run());
  s.change('skills/a/more.md', 'more\n');
  const between = s.remote();
  const next = shown(s.run());
  assert.notStrictEqual(next, sha);
  assert.strictEqual(s.approve(sha).code, 1);
  assert.strictEqual(s.remote(), between);
  assert.strictEqual(s.approve(next).code, 0, 'control: the one that was shown goes out');
});

test('--approved: work merged into dev after the yes stays on dev', () => {
  const s = setup();
  const sha = shown(s.run());
  const later = s.change('skills/a/more.md', 'more\n');
  assert.strictEqual(s.approve(sha).code, 0);
  assert.strictEqual(s.tip('main'), sha);
  assert.strictEqual(s.tip('dev'), later);
});

test('--approved after a cut: pushed but no Release → the same command goes on, also when dev has the next version', () => {
  const s = setup();
  const sha = shown(s.run());
  const cut = s.approve(sha, { FAKE_GH_DOWN: '1' });
  assert.strictEqual(cut.code, 1, cut.out);
  assert.ok(cut.out.includes(`--approved ${sha}`), 'says what to run');
  assert.strictEqual(s.tip('main'), sha);
  s.put('repo/package.json', JSON.stringify({ name: 'purpose-tree', version: '0.3.0' }));
  s.change('README.md', "# x\n\n### v0.3.0\n\n- next\n\n### v0.2.0\n\n- **New** — a thing\n\n### skills-2026-12-22\n");
  shown(s.run());
  const r = s.approve(sha);
  assert.strictEqual(r.code, 0, r.out);
  assert.strictEqual(s.world('github').trim(), 'v0.2.0');
  assert.match(s.world('notes'), /a thing/);
  assert.strictEqual(s.tip('main'), sha, 'the next one is not released with it');
  assert.strictEqual(s.approve(sha).code, 0, 'and once more changes nothing');
  assert.strictEqual(s.world('calls').match(/release create/g).length, 2, 'the failed one and the good one');
});

test('with no terminal, running it again and again never releases, and prints no line to run as it is', () => {
  const s = setup();
  const before = s.remote();
  for (let i = 0; i < 3; i++) { const r = s.run(); shown(r); assert.doesNotMatch(r.out, /--approved [0-9a-f]{7}/); }
  assert.strictEqual(s.remote(), before);
  assert.strictEqual(s.world('calls'), '');
});

test('--approved: main moved since the person looked, even to a commit of dev → nothing is pushed', () => {
  const s = setup();
  s.change('skills/a/more.md', 'more\n');
  const sha = shown(s.run());
  s.git('public.git', 'update-ref', 'refs/heads/main', `${sha}~1`);
  const before = s.remote();
  const r = s.approve(sha);
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.out, /main has moved since/);
  assert.strictEqual(s.remote(), before);
  assert.strictEqual(s.approve(shown(s.run())).code, 0, 'shown again, it goes out');
});

test('--approved: main moved on meanwhile → nothing is pushed, not even the tag', () => {
  const s = setup();
  const sha = shown(s.run());
  s.change('x.md', 'x\n', 'theirs', 'main');
  const before = s.remote();
  const r = s.approve(sha);
  assert.strictEqual(r.code, 1, r.out);
  assert.strictEqual(s.remote(), before);
  assert.strictEqual(s.git('repo', 'tag', '-l', 'v0.2.0'), '');
  assert.strictEqual(s.world('calls'), '');
});

test('--approved: the commit was taken off dev after the yes → nothing is pushed', () => {
  const s = setup();
  s.change('skills/a/more.md', 'a mistake\n');
  const sha = shown(s.run());
  s.git('public.git', 'update-ref', 'refs/heads/dev', `${sha}~1`);
  const before = s.remote();
  const r = s.approve(sha);
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.out, /not on the public dev/);
  assert.strictEqual(s.remote(), before);
});

test('main has a commit that dev does not (a pull request to the wrong branch): stops and names it; goes on once it is in dev', () => {
  const s = setup();
  const theirs = s.change('x.md', 'x\n', 'to the wrong branch', 'main');
  stops(s, new RegExp(`${theirs} Mia: to the wrong branch`));
  s.git('repo', 'merge', '-q', '-m', 'main into dev', 'main'); s.git('repo', 'push', '-q', 'origin', 'dev');
  const sha = shown(s.run());
  assert.strictEqual(s.approve(sha).code, 0);
  assert.strictEqual(s.tip('main'), sha);
});

test('npm did not follow: fails and says npm is what is missing, with the failed workflow run', () => {
  const s = setup();
  const r = s.approve(shown(s.run()), { FAKE_WORKFLOW: 'off', FAKE_RUN: 'failure https://github.com/x/runs/7' });
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.out, /missing: npm\b/);
  assert.match(r.out, /0\.1\.0/, 'what npm has');
  assert.match(r.out, /https:\/\/github\.com\/x\/runs\/7/);
  s.world('npm', '0.2.0\n');
  assert.strictEqual(s.verify().code, 0, 'run on its own once npm has it');
});

// GitHub makes a missing environment by itself when the workflow runs, with nobody to approve: npm would publish at once.
test('nobody has to approve the npm publish: stops before anything is out, also when the setting went away after the yes', () => {
  for (const [why, answer] of Object.entries(OPEN)) {
    const extra = answer ? { FAKE_ENV: JSON.stringify(answer) } : { FAKE_NO_ENV: '1' };
    stops(setup(), /environment "npm"[\s\S]*Required reviewers[\s\S]*Allow administrators to bypass/, extra);
    const s = setup(), sha = shown(s.run()), before = s.remote();
    const r = s.approve(sha, extra);
    assert.strictEqual(r.code, 1, `${why}: ${r.out}`);
    assert.match(r.out, /environment "npm"/);
    assert.strictEqual(s.remote(), before);
    assert.doesNotMatch(s.world('calls'), /release create/);
  }
  assert.match(setup().run().out, /after Mia approves it on GitHub/);
  const out = setup(), sha = shown(out.run());
  assert.strictEqual(out.approve(sha).code, 0);
  const again = out.approve(sha, { FAKE_NO_ENV: '1' });
  assert.strictEqual(again.code, 0, `the Release is out: only looked at, nothing to stop: ${again.out}`);
});

test('Prevent self-review with one approver: says that the publish can get stuck; not with two, or with it off', () => {
  const said = (...a) => { const r = setup().run({ FAKE_ENV: JSON.stringify(environment(...a)) }); shown(r); return /Prevent self-review[^\n]*Mia/.test(r.out); };
  assert.deepStrictEqual([said(['Mia'], {}, true), said(['Mia', 'Ada'], {}, true), said(['Mia'])], [true, false, false]);
});

// A Release made on the website does not pass release.sh, so the workflow looks for itself.
test('the npm workflow: publishes only after its own look found a reviewer', () => {
  const y = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'npm-publish.yml'), 'utf8');
  assert.match(y, /^ {2}publish:\n {4}needs: reviewer$/m);
  const script = y.match(/^ {2}reviewer:\n[\s\S]*?run: \|\n((?: {10}.*\n)+)/m)[1].replace(/^ {10}/gm, '');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-reviewer-'));
  const run = (answer, first = '') => {
    fs.writeFileSync(path.join(dir, 'curl'), `#!/bin/sh\n${first}\n${answer === null ? 'exit 22' : `cat <<'E'\n${JSON.stringify(answer)}\nE`}\n`, { mode: 0o755 });
    return spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'a/b', AUTH: 'x' } });
  };
  const ok = run(environment());
  assert.strictEqual(ok.status, 0, ok.stderr);
  for (const [why, answer] of Object.entries(OPEN)) assert.notStrictEqual(run(answer).status, 0, why);
  // Without a key GitHub answers only so often: then the job's own token asks. Reading an environment needs "actions".
  const asked = run(environment(), 'case "$*" in *"Authorization: Bearer x"*) ;; *) exit 22;; esac');
  assert.strictEqual(asked.status, 0, asked.stdout);
  assert.match(y, /^ {2}reviewer:\n(?: {4}.*\n)*? {4}permissions:\n {6}actions: read\n {4}steps:/m);
  assert.match(run(null).stdout, /could not be read/, 'not only that the setting is wrong');
});

test('the npm workflow is the only one that publishes, once, in the job that waits for the approval', () => {
  const dir = path.join(ROOT, '.github', 'workflows');
  const found = [];
  for (const f of fs.readdirSync(dir)) {
    let job = null;
    for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split(/^jobs:\n/m)[1].split('\n')) {
      job = (line.match(/^ {2}([\w-]+):/) || [null, job])[1];
      if (/\b(npm|pnpm|yarn|npx)\b.*\bpublish\b/.test(line.replace(/(^|\s)#.*/, ''))) found.push([f, job, line.trim()]);
    }
  }
  assert.deepStrictEqual(found, [['npm-publish.yml', 'publish', '- run: npm publish']]);
  const job = fs.readFileSync(path.join(dir, 'npm-publish.yml'), 'utf8').match(/^ {2}publish:\n((?: {4}.*\n)+)/m)[1];
  assert.match(job, /^ {4}environment: npm$/m);
  assert.match(job, /- run: npm publish$/m);
});

test('the release skill: an agent stops at the approval and asks the person, and it says that this is a rule only', () => {
  const s = fs.readFileSync(path.join(ROOT, '.claude/skills/release/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(s, /An agent stops here/);
  assert.match(s, /pending_deployments/);
  assert.match(s, /only a rule/);
});

test('npm waits for the approval: says so with the page to approve on, not that something is broken', () => {
  const s = setup();
  const r = s.approve(shown(s.run()), { FAKE_WORKFLOW: 'off', FAKE_RUN: 'waiting https://github.com/x/runs/7' });
  assert.strictEqual(r.code, 1, r.out);
  assert.match(r.out, /MISSING +npm: .*approve[^\n]*https:\/\/github\.com\/x\/runs\/7/i);
  assert.doesNotMatch(r.out, /Fix it/);
});

test('verify: each place on its own is named when it is behind or cannot be read', () => {
  const s = setup();
  assert.strictEqual(s.approve(shown(s.run())).code, 0);
  assert.strictEqual(s.verify().code, 0, 'control');
  s.world('github', 'skills-2026-12-22\n');
  assert.match(s.verify().out, /missing: GitHub\n/);
  s.world('github', 'v0.2.0\n');
  assert.match(s.verify({ FAKE_NPM_DOWN: '1' }).out, /missing: npm\n/);
  const none = s.verify({ FAKE_NPX_DOWN: '1' });
  assert.match(none.out, /missing: skills\n/);
  assert.match(none.out, /clone failed/);
  const all = s.verify({}, '0.3.0');
  assert.strictEqual(all.code, 1);
  assert.match(all.out, /missing: GitHub, npm, skills\n/);
});

test('verify: installs as a stranger would, so a block by the security check is seen', () => {
  const s = setup();
  assert.strictEqual(s.approve(shown(s.run())).code, 0);
  s.world('installs', '');
  assert.strictEqual(s.verify({ DISABLE_TELEMETRY: '1', DO_NOT_TRACK: '1' }).code, 0, 'settings of this machine that turn the check off are not passed on');
  assert.strictEqual(s.world('installs'), 'npx -y skills@latest add JavanC/purpose-tree\n', 'the newest CLI, and no flag that goes past the check');
  const blocked = s.verify({ FAKE_AUDIT: 'purpose-tree' });
  assert.strictEqual(blocked.code, 1);
  assert.match(blocked.out, /missing: skills\n/);
  assert.match(blocked.out, /BLOCKED.*purpose-tree/);
  const unseen = s.verify({ FAKE_AUDIT_DOWN: '1' });
  assert.match(unseen.out, /missing: security check\n/, 'installed without having been checked is not a pass');
});

test('verify: an install that stopped halfway, or left a skill out, is not a pass', () => {
  const s = setup();
  assert.strictEqual(s.approve(shown(s.run())).code, 0);
  assert.strictEqual(s.verify().code, 0, 'control');
  for (const last of ['no space left', '[SKILLS_AUDIT_BLOCKED] critical: purpose-tree']) {
    const r = s.verify({ FAKE_HALF: last });
    assert.strictEqual(r.code, 1, last);
    assert.match(r.out, /missing: skills\n/);
    assert.ok(r.out.includes(last), r.out);
  }
  fs.mkdirSync(s.at('repo/skills/b'));
  fs.writeFileSync(s.at('repo/skills/b/SKILL.md'), skill('0.2.0'));
  const r = s.verify();
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /not installed: b\b[\s\S]*missing: skills\n/);
});

test('the release is installed from the commit, in a home and a folder of its own, before anybody is asked', () => {
  const s = setup();
  s.world('installs', '');
  shown(s.run());
  assert.match(s.world('installs'), /^npx -y skills@latest add \/\S+\n$/);
  stops(setup(), /could not be installed[\s\S]*no skills found/, { FAKE_LOCAL_DOWN: '1' });
});

test('a version that is out already, or is not x.y.z: stops', () => {
  stops(setup({ version: '0.12.1' }), /v0\.12\.1 .*already[\s\S]*package\.json/);
  shown(setup({ version: '0.12.1', tags: ['v0.12.10'] }).run()); // a longer number is another version
  stops(setup({ version: '0.1.0' }), /npm.*0\.1\.0/);
  stops(setup({ version: '1.0' }), /x\.y\.z/);
  const down = setup().run({ FAKE_NPM_DOWN: '1' });
  shown(down);
  assert.match(down.out, /could not ask npm/);
});

test('no changelog section for the version, an empty one, a failing test, or npm packing more than skills/: stops', () => {
  for (const changelog of ['', '### v0.2.0\n\n']) stops(setup({ changelog }), /### v0\.2\.0/);
  stops(setup({ failing: true }), /tests failed: .*a\.test\.cjs/);
  stops(setup(), /docs\/notes\.md/, { FAKE_PACKED: 'docs/notes.md' });
});

test('something private in what was merged, no list, or an address that is not noreply: stops', () => {
  const s = setup();
  s.change('skills/a/x.md', 'for SecretName\n');
  s.change('skills/a/x.md', 'gone again\n');
  stops(s, /x\.md:1: for SecretName/);
  stops(setup(), /could not run/, { PRIVACY_PATTERNS: '/nowhere' });
  const t = setup();
  t.git('repo', 'config', 'user.email', 'mia@laptop.local');
  stops(t, /noreply/);
});

test('scripts that are not those of dev: stops, so an old copy does not release', () => {
  const s = setup();
  fs.appendFileSync(s.at('repo/scripts/release.sh'), '# edited\n');
  stops(s, /not those of origin\/dev/);
});

test('open-pr: scans the title, the text and the branch name, needs the hook, and opens into dev', () => {
  const s = setup();
  s.git('repo', 'checkout', '-qb', 'a-fix');
  s.git('repo', 'commit', '-q', '--allow-empty', '-m', 'fix');
  const before = s.remote();
  const no = (r, re) => { assert.notStrictEqual(r.code, 0, r.out); assert.match(r.out, re); assert.strictEqual(s.remote(), before); assert.strictEqual(s.world('calls'), ''); };
  no(s.openPr('a fix', 'text\n'), /not scanned/);
  s.git('repo', 'config', 'privacy.patterns', s.at('list'));
  execFileSync('node', [s.at('repo/scripts/privacy-scan.cjs'), '--install', s.at('list')], { cwd: s.at('repo'), env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } });
  no(s.openPr('for secretname', 'text\n'), /secretname/);
  no(s.openPr('a fix', 'text\nfor secretname\n'), /secretname/);
  s.git('repo', 'checkout', '-qb', 'secretname-fix');
  no(s.openPr('a fix', 'text\n'), /secretname/);
  s.git('repo', 'checkout', '-q', 'dev');
  no(s.openPr('a fix', 'text\n'), /you are on dev/);
  s.git('repo', 'checkout', '-q', 'a-fix');
  const r = s.openPr('a fix', 'text\n');
  assert.strictEqual(r.code, 0, r.out);
  assert.match(s.world('calls'), /gh pr create .*--base dev --head a-fix --title a fix/);
  assert.match(s.remote(), /refs\/heads\/a-fix/);
});

// It runs a stranger's code: see the note in the file.
test('the tests workflow: pull requests and pushes of dev and main, in this repo only, reads only, no secret, the documented command', () => {
  const y = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'tests.yml'), 'utf8');
  assert.strictEqual(y.match(/^on:\n((?: .*\n|\n)*)/m)[1].trimEnd(), '  pull_request:\n    branches: [dev, main]\n  push:\n    branches: [dev, main]', 'the only triggers');
  assert.match(y, /^permissions:\n {2}contents: read\n\n/m, 'the only right');
  assert.strictEqual(y.match(/permissions:/g).length, 1, 'no job asks for more');
  assert.match(y, /^ {4}if: github\.repository == 'JavanC\/purpose-tree'$/m);
  assert.doesNotMatch(y, /secrets\.|TOKEN/);
  for (const m of y.matchAll(/uses: (\S+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, `${m[1]} is pinned to a commit`);
  const command = y.match(/- run: (node --test .*)$/m)[1];
  assert.ok(fs.readFileSync(path.join(ROOT, 'CONTRIBUTING.md'), 'utf8').includes(`\n${command}\n`), 'CONTRIBUTING gives the same command');
});

// npm matches the workflow's file name and the repository in package.json against its trusted publisher.
test('the npm workflow: runs on a published Release in the public repo only, by OIDC, with no stored token', () => {
  const y = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'npm-publish.yml'), 'utf8');
  assert.match(y, /^on:\n {2}release:\n {4}types: \[published\]$/m);
  assert.match(y, /^ {2}id-token: write/m);
  const environment = y.match(/^ {4}environment: (\S+)$/m)[1]; // where a person approves
  assert.ok(fs.readFileSync(path.join(ROOT, '.claude/skills/release/SKILL.md'), 'utf8').includes(`environment name \`${environment}\``), 'npm is told the same name');
  assert.ok(fs.readFileSync(path.join(ROOT, 'scripts/release.sh'), 'utf8').includes(`/environments/${environment}"`), 'release.sh looks at the same one');
  assert.match(y, /^ {4}if: github\.repository == 'JavanC\/purpose-tree'$/m);
  assert.doesNotMatch(y, /secrets\.|TOKEN/);
  for (const m of y.matchAll(/uses: (\S+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, `${m[1]} is pinned to a commit`);
  assert.match(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).repository.url, /github\.com\/JavanC\/purpose-tree\.git$/);
});

// The skills CLI installs what it finds under .claude/skills too, unless the skill says it is internal.
test('the release skill is for maintainers: marked internal, so that users do not get it', () => {
  assert.match(fs.readFileSync(path.join(ROOT, '.claude/skills/release/SKILL.md'), 'utf8').split(/^---$/m)[1], /^metadata:\n {2}internal: true$/m);
});
