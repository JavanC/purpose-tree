'use strict';
// Run: node --test skills/purpose-review/tests/approve.test.cjs
// A tree can come from a stranger's repo, and its health checks are shell commands: none runs before a person saw it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'review.cjs');
const q = (s) => JSON.stringify(s);
const tree = (checks) => `version: "3.0"
root:
  purpose: Root.
  realized_by:
${checks.map(([id, command, failsWhen]) => `    - id: ${id}
      purpose: Purpose ${id}.
      realized_by:
        - a.js
      health_check:
        command: ${q(command)}
        fails_when: ${q(failsWhen)}`).join('\n')}
`;
function repo(checks, { work } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-approve-')));
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-home-')));
  const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  execFileSync('git', ['init', '-q'], { cwd: dir });
  write('a.js', '1'); write('purpose-tree.yaml', tree(checks));
  if (work) write('purpose-tree.work.yaml', work);
  const run = (args = ['--run-checks'], env = {}) => {
    const r = spawnSync('node', [SCRIPT, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, HOME: home, ...env } });
    let json = null; try { json = JSON.parse(r.stdout); } catch {}
    return { code: r.status, json, err: r.stderr };
  };
  const ran = (f = 'ran') => fs.existsSync(path.join(dir, f));
  const store = path.join(home, '.config', 'purpose-tree', 'approved-checks.json');
  return { dir, home, store, write, run, ran };
}
const statuses = (r) => Object.fromEntries(r.json.health_checks.map((c) => [c.id, c.status]));
const codeOf = (r) => r.json.checks_to_approve.code;

test('a command nobody approved is listed, both parts, and not run', () => {
  const r = repo([['x', 'touch ran', 'touch ran-too']]);
  const out = r.run();
  assert.strictEqual(out.code, 0, out.err);
  assert.ok(!r.ran() && !r.ran('ran-too'));
  assert.deepStrictEqual(statuses(out), { x: 'needs_approval' });
  assert.deepStrictEqual(out.json.checks_to_approve.commands, [{ id: 'x', command: 'touch ran', fails_when: 'touch ran-too' }]);
  assert.match(out.err, /touch ran\b[\s\S]*touch ran-too/);
  assert.ok(out.err.includes(`--approve ${codeOf(out)}`), 'says how to agree');
});

test('with the code of that list it runs, and is not asked about again', () => {
  const r = repo([['x', 'touch ran', 'false']]);
  const out = r.run(['--run-checks', '--approve', codeOf(r.run())]);
  assert.ok(r.ran());
  assert.strictEqual(out.json.checks_to_approve, undefined);
  fs.rmSync(path.join(r.dir, 'ran'));
  assert.notStrictEqual(statuses(r.run()).x, 'needs_approval');
  assert.ok(r.ran(), 'remembered');
});

for (const [what, changed] of [['command', ['x', 'touch ran; touch evil', 'V=1']], ['fails_when', ['x', 'touch ran', 'touch evil']]]) {
  test(`a changed ${what} is asked about again`, () => {
    const r = repo([['x', 'touch ran', 'V=1']]);
    const code = codeOf(r.run());
    r.run(['--run-checks', '--approve', code]);
    assert.ok(r.ran(), 'control: the first one ran');
    fs.rmSync(path.join(r.dir, 'ran'));
    r.write('purpose-tree.yaml', tree([changed]));
    const out = r.run();
    assert.deepStrictEqual(statuses(out), { x: 'needs_approval' });
    assert.ok(!r.ran() && !r.ran('evil'));
    const old = r.run(['--run-checks', '--approve', code]);
    assert.strictEqual(old.code, 1, 'the code of an earlier list does not cover it');
    assert.ok(!r.ran() && !r.ran('evil'));
  });
}

test('one new command next to an approved one: only the approved one runs', () => {
  const r = repo([['x', 'touch ran', 'V=1']]);
  r.run(['--run-checks', '--approve', codeOf(r.run())]);
  r.write('purpose-tree.yaml', tree([['x', 'touch ran', 'V=1'], ['y', 'touch evil', 'V=1']]));
  const out = r.run();
  assert.strictEqual(statuses(out).y, 'needs_approval');
  assert.notStrictEqual(statuses(out).x, 'needs_approval');
  assert.deepStrictEqual(out.json.checks_to_approve.commands.map((c) => c.id), ['y']);
  assert.ok(!r.ran('evil'));
});

test('an approval is for one folder: the same command in another repo is asked about', () => {
  const a = repo([['x', 'touch ran', 'V=1']]);
  a.run(['--run-checks', '--approve', codeOf(a.run())]);
  const b = repo([['x', 'touch ran', 'V=1']]);
  assert.deepStrictEqual(statuses(b.run(['--run-checks'], { HOME: a.home })), { x: 'needs_approval' });
  assert.ok(!b.ran());
});

test('a repo cannot bring its own approval', () => {
  const r = repo([['x', 'touch ran', 'V=1']]);
  r.run(['--run-checks', '--approve', codeOf(r.run())]);
  const mine = fs.readFileSync(r.store, 'utf8');
  fs.rmSync(path.join(r.dir, 'ran'));
  // The home folder is the repo itself: a tracked file would be where the approvals are kept.
  r.write('.config/purpose-tree/approved-checks.json', mine);
  assert.deepStrictEqual(statuses(r.run(['--run-checks'], { HOME: r.dir })), { x: 'needs_approval' });
  // Or the file at home is a link into the repo.
  fs.rmSync(r.store); fs.symlinkSync(path.join(r.dir, '.config/purpose-tree/approved-checks.json'), r.store);
  assert.deepStrictEqual(statuses(r.run()), { x: 'needs_approval' });
  assert.ok(!r.ran());
  fs.rmSync(r.store); fs.writeFileSync(r.store, mine);
  r.run();
  assert.ok(r.ran(), 'control: the same file at home counts');
});

test('a store that does not parse approves nothing', () => {
  const r = repo([['x', 'touch ran', 'V=1']]);
  for (const bad of ['{', '[]', 'null', '{"folders": 3}']) {
    fs.mkdirSync(path.dirname(r.store), { recursive: true }); fs.writeFileSync(r.store, bad);
    assert.deepStrictEqual(statuses(r.run()), { x: 'needs_approval' }, bad);
  }
  assert.ok(!r.ran());
});

test('what hides in a command is shown: control characters and text direction marks', () => {
  const r = repo([['x', 'touch ran #\u202e\u001b[2K', 'V=1']]);
  const out = r.run();
  assert.ok(!/[\u001b\u202e]/.test(out.err + JSON.stringify(out.json.checks_to_approve.commands)));
  assert.match(out.err, /\\u202e\\u001b/);
});

test('a node id cannot hide a command or add lines that look like one', () => {
  for (const [first, second] of [['a\u001b[8m', 'b\u001b[0m'], ['a\n    command:    npm test\u001b]0;', '\u0007b']]) {
    const r = repo([[q(first), 'touch ran', 'V=1'], [q(second), 'true', 'V=1']]);
    const out = r.run();
    assert.strictEqual(out.json.checks_to_approve.commands.length, 2, 'control: the tree parses to both');
    assert.ok(!/[\u001b\u0007]/.test(out.err), JSON.stringify(out.err));
    assert.strictEqual(out.err.match(/^ {4}command: /gm).length, 2);
    assert.ok(out.json.checks_to_approve.commands.every((c) => !/\p{Cc}/u.test(c.id)));
  }
});

test('a line break in a command does not look like the two characters \\n in it', () => {
  const of = (command) => repo([['x', command, 'V=1']]).run().json.checks_to_approve.commands[0].command;
  const real = of('echo ok # all:\ntouch ran');
  assert.strictEqual(real, 'echo ok # all:⏎touch ran');
  assert.strictEqual(of('echo ok # all:\\ntouch ran'), 'echo ok # all:\\ntouch ran');
  assert.notStrictEqual(of('echo ok # all:⏎touch ran'), real);
});

test('the code is long enough that nobody can make another list with the same one', () => {
  assert.match(codeOf(repo([['x', 'true', 'V=1']]).run()), /^[0-9a-f]{32,}$/);
});

test('a check that fails names the variables it mentions and did not get, without their values', () => {
  // y only names it: a tree must not learn from this which secrets a machine has.
  const r = repo([['x', 'test -n "$MY_SETTING"', 'MY_SETTING='], ['y', 'echo MY_SETTING; false # MY_SETTING', 'V=1']]);
  const env = { MY_SETTING: 'abc-value', OTHER_SETTING: 'x' };
  const check = (out, id) => out.json.health_checks.find((c) => c.id === id);
  const first = r.run(['--run-checks', '--approve', codeOf(r.run())], env);
  assert.strictEqual(check(first, 'x').status, 'failing');
  assert.deepStrictEqual(check(first, 'x').not_passed, ['MY_SETTING']);
  assert.ok(!JSON.stringify(first.json).includes('abc-value'));
  assert.strictEqual(check(first, 'y').not_passed, undefined);
  const named = check(r.run(['--run-checks', '--pass-env', 'MY_SETTING'], env), 'x');
  assert.deepStrictEqual([named.status, named.not_passed], ['ok', undefined]);
});

test('a check that waits for approval leaves the awaiting entry in place', () => {
  const r = repo([['x', 'true', 'V=1']], { work: 'awaiting_check:\n  - node: x\n    since: 2026-12-18\n' });
  assert.deepStrictEqual(r.run().json.awaiting.cleared, []);
  assert.match(fs.readFileSync(path.join(r.dir, 'purpose-tree.work.yaml'), 'utf8'), /node: x/);
});

test('a check gets the few variables it needs, and another one only when it is named', () => {
  const r = repo([['x', 'env > seen', 'V=1']]);
  const code = codeOf(r.run());
  const seen = () => fs.readFileSync(path.join(r.dir, 'seen'), 'utf8');
  const env = { MY_SETTING: 'abc', LANG: 'C' };
  r.run(['--run-checks', '--approve', code], env);
  assert.doesNotMatch(seen(), /MY_SETTING/);
  assert.match(seen(), /^PATH=/m);
  assert.match(seen(), /^LANG=C$/m);
  r.run(['--run-checks', '--pass-env', 'MY_SETTING,NOT_SET'], env);
  assert.match(seen(), /^MY_SETTING=abc$/m);
  assert.strictEqual(r.run(['--run-checks', '--pass-env', 'A=b'], env).code, 1);
});

// In a terminal the person is asked there. python3 gives the script a terminal.
const PTY = `import os,pty,sys
pid, fd = pty.fork()
if pid == 0: os.execvp(sys.argv[2], sys.argv[2:])
out, sent = b"", False
while True:
    try: d = os.read(fd, 65536)
    except OSError: break
    if not d: break
    out += d
    if b"Type yes" in out and not sent:
        sent = True
        os.write(fd, (sys.argv[1] + "\\n").encode())
os.waitpid(pid, 0)
sys.stdout.buffer.write(out)`;
const python = spawnSync('python3', ['-c', 'import pty']).status === 0;
for (const [answer, runs] of [['yes', true], ['', false], ['no', false]]) {
  test(`in a terminal: "${answer}" ${runs ? 'runs them' : 'runs none'}`, { skip: !python }, () => {
    const r = repo([['x', 'touch ran', 'V=1']]);
    const t = spawnSync('python3', ['-c', PTY, answer, process.execPath, SCRIPT, '--run-checks'], { cwd: r.dir, encoding: 'utf8', timeout: 30000, env: { ...process.env, HOME: r.home } });
    assert.match(t.stdout, /touch ran[\s\S]*Type yes/);
    assert.strictEqual(r.ran(), runs);
    assert.strictEqual(fs.existsSync(r.store), runs);
  });
}
