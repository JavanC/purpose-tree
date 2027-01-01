'use strict';
// approve.cjs — a tree's health checks are shell commands, and the tree can come from someone else's repo. So a command
// runs only after a person saw it and agreed. Used by review.cjs --run-checks. Zero dependencies.
// What was agreed to is kept at home, in ~/.config/purpose-tree/approved-checks.json, for one folder and the exact text
// of command + fails_when: a changed one is new. It covers that text, not what a script it starts contains.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHash, randomUUID } = require('crypto');

const storeFile = () => path.join(os.homedir(), '.config', 'purpose-tree', 'approved-checks.json');
const sha = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const keyOf = (c) => sha([c.command, c.fails_when]);
// The code of a list: who passes it agreed to these commands and no others. Not cut short: for a short one, a harmless
// list and another one with the same code are found in seconds.
const codeOf = (list) => sha(list.map((c) => [c.id, c.command, c.fails_when]));

// The path with its links followed, also when the last parts are not there yet.
function real(p) {
  try { return fs.realpathSync(p); } catch { const up = path.dirname(p); return up === p ? p : path.join(real(up), path.basename(p)); }
}
// A file inside the repo can be the repo's own, so it says nothing about what the person agreed to.
function isInside(file, root) {
  const rel = path.relative(real(root), real(file));
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

const isMap = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
function read(file) {
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); return isMap(d) && isMap(d.folders) ? d.folders : {}; } catch { return {}; }
}
function approvedIn(root) {
  const file = storeFile();
  const folders = isInside(file, root) ? {} : read(file);
  const mine = Object.hasOwn(folders, real(root)) ? folders[real(root)] : {};
  return (c) => isMap(mine) && Object.hasOwn(mine, keyOf(c));
}
// false = not kept: the file would be inside the repo.
function remember(root, list) {
  const file = storeFile();
  if (isInside(file, root)) return false;
  const folders = read(file), at = real(root);
  const on = new Date().toISOString();
  const mine = Object.hasOwn(folders, at) && isMap(folders[at]) ? folders[at] : {};
  folders[at] = { ...mine, ...Object.fromEntries(list.map((c) => [keyOf(c), { on, command: c.command, fails_when: c.fails_when }])) };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ folders }, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
  return true;
}

// Characters that a terminal or a chat does not draw, or that move the others around, written out: what the person
// reads is then what runs. A line break is ⏎ and not \n, which a command can have as two characters that break no line;
// a real ⏎ is written out. The id comes from the tree too.
const visible = (s) => String(s).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}⏎]/gu, (c) => (c === '\n' ? '⏎' : `\\u${c.codePointAt(0).toString(16).padStart(4, '0')}`));
const shown = (list) => list.map((c) => ({ id: visible(c.id), command: visible(c.command), fails_when: visible(c.fails_when) }));
const listing =(list) => shown(list).map((c) => `  ${c.id}\n    command:    ${c.command}\n    fails_when: ${c.fails_when}`).join('\n');

// The answer typed in the terminal, or null when there is none to ask in.
function ask(question) {
  if (!process.stdin.isTTY || !process.stderr.isTTY) return null;
  let fd;
  try { fd = fs.openSync('/dev/tty', 'r'); } catch { return null; }
  try {
    process.stderr.write(question);
    const b = Buffer.alloc(1);
    let line = '';
    while (fs.readSync(fd, b, 0, 1, null) === 1 && b[0] !== 10) line += String.fromCharCode(b[0]);
    return line.trim();
  } finally { fs.closeSync(fd); }
}

// list: the checks that would run, [{id, command, fails_when}]. code: what --approve was given, or null.
// → { may: (check) → run it?, waiting: the ones nobody agreed to, code: of that list }. Throws when `code` is not theirs.
function settle(root, list, code) {
  const known = approvedIn(root);
  const open = list.filter((c) => !known(c));
  const now = codeOf(open);
  if (!open.length) return { may: known, waiting: [], code: null };
  const where = `the health checks of this project are commands, and ${open.length} of them ${open.length === 1 ? 'is' : 'are'} new or changed here:\n${listing(open)}\n`;
  let yes = code === now;
  if (code !== null && !yes) throw new Error(`--approve ${code} is for another list. Nothing was run. Now ${where}Read them; to agree: --run-checks --approve ${now}`);
  if (!yes) {
    const said = ask(`${where}Type yes to run them, now and next time: `);
    if (said === null) console.error(`Not run: ${where}They run once a person has read them and agreed: --run-checks --approve ${now}`);
    yes = said === 'yes';
  }
  if (!yes) return { may: known, waiting: open, code: now };
  if (!remember(root, open)) console.error('Run this once, not remembered: ~/.config is inside this repo, where the repo could write its own approval.');
  return { may: () => true, waiting: [], code: null };
}

// A check gets what a command needs to start, not every key in the environment. `names`: more, given by the person.
const KEEP = /^(PATH|HOME|USER|LOGNAME|SHELL|TERM|TMPDIR|TZ|LANG|LC_[A-Z_]+)$/;
const environment = (names = []) => Object.fromEntries(Object.entries(process.env).filter(([k]) => KEEP.test(k) || names.includes(k)));
// The variables that a command uses ($NAME, ${NAME}), that are set here, and that it did not get: a likely reason why it fails.
const notPassed = (command, env) => [...new Set([...command.matchAll(/\$\{?([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]))].filter((k) => !Object.hasOwn(env, k) && Object.hasOwn(process.env, k)).sort();

module.exports = { settle, remember, shown, environment, notPassed };
