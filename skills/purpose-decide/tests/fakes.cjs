'use strict';
// A repo with a tree and a home folder of its own, in temp folders, and a stand-in for Herdr's `hc`. Nothing here
// reaches the real home (its notify.json would run) or a real terminal.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const SK = path.join(__dirname, '..', '..');
const DECIDE = path.join(SK, 'purpose-decide', 'scripts', 'decide.cjs');
const { parseYaml } = require(path.join(SK, 'purpose-tree', 'scripts', 'validate.cjs'));

const TREE = `version: "3.0"
root:
  id: root
  purpose: Work is done well.
  realized_by:
    - id: login_works
      purpose: Users can log in.
      realized_by:
        - id: retry_ok
          purpose: A failed login is retried safely.
    - id: errors_visible
      purpose: Errors are seen.
`;
const OPTS = [
  { label: 'Retry only network errors', cost: 'misses server-side flakiness' },
  { label: 'Retry every error', cost: 'can hide the real failure' },
];
const CARD = { node: 'retry_ok', question: 'Which errors does login retry?', options: OPTS };

// hc: `ls` and `get` answer from terminals.json, `send` adds to sent.jsonl or refuses (a terminal with "refuses").
const HC = (top) => `#!${process.execPath}
const fs = require('fs'), a = process.argv.slice(2);
const all = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(top, 'terminals.json'))}, 'utf8'));
const one = all.find((t) => t.address === a[1]);
if (a[0] === 'ls') console.log(JSON.stringify({ terminals: all.map(({ now, refuses, ...t }) => t) }));
else if (a[0] === 'get') console.log(JSON.stringify({ ...one, foreground: { cwd: one.now || one.cwd } }));
else if (a[0] === 'send' && one.refuses) { console.error('blocked: it waits for an answer'); process.exit(1); }
else if (a[0] === 'send') fs.appendFileSync(${JSON.stringify(path.join(top, 'sent.jsonl'))}, JSON.stringify({ to: a[1], text: a[2], more: a.slice(3) }) + '\\n');
`;

function repo({ tree = TREE, work, terminals = [] } = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-decide-')));
  const dir = path.join(top, 'repo'), home = path.join(top, 'home'), bin = path.join(top, 'bin');
  for (const d of [dir, home, bin]) fs.mkdirSync(d);
  const git = (args, cwd = dir) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, stdio: 'pipe', encoding: 'utf8' });
  git(['init', '-q', '-b', 'main']);
  if (tree !== null) fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), tree);
  if (work !== undefined) fs.writeFileSync(path.join(dir, 'purpose-tree.work.yaml'), work);
  fs.writeFileSync(path.join(bin, 'hc'), HC(top), { mode: 0o755 });
  const terminalsAre = (list) => fs.writeFileSync(path.join(top, 'terminals.json'), JSON.stringify(list));
  terminalsAre(terminals);
  const env = { ...process.env, HOME: home, PATH: [bin, path.dirname(process.execPath), '/usr/bin', '/bin'].join(path.delimiter) };
  for (const k of ['HC_TERMINAL_ID', 'CLAUDE_PROJECT_DIR']) delete env[k];
  const exec = (script, args, input, { cwd = dir, extra = {} } = {}) => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd, env: { ...env, ...extra }, input: input === undefined ? '' : JSON.stringify(input), encoding: 'utf8' });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  const at = (d) => ({ dir: d, file: path.join(d, 'purpose-tree.work.yaml'), old: path.join(d, 'purpose-tree.decisions.yaml'), outbox: path.join(d, 'purpose-tree.decisions.outbox.jsonl'),
    run: (args, input, o) => exec(DECIDE, args, input, { cwd: d, ...o }), read: () => parseYaml(fs.readFileSync(path.join(d, 'purpose-tree.work.yaml'), 'utf8')).decisions });
  return { ...at(dir), top, home, exec, git, terminalsAre,
    // Another working folder of the repo, on a branch of its own.
    worktree: (branch, p = path.join(top, branch)) => { git(['worktree', 'add', '-q', '-b', branch, p]); return at(p); },
    commit: (d = dir, message = 'work') => { git(['add', '-A'], d); git(['commit', '-qm', message], d); },
    notifyWith: (run) => { const f = path.join(home, '.config', 'purpose-tree', 'notify.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof run === 'string' ? run : JSON.stringify({ run })); },
    sent: () => { const f = path.join(top, 'sent.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []; } };
}

module.exports = { repo, SK, DECIDE, TREE, OPTS, CARD };
