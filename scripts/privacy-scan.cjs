#!/usr/bin/env node
'use strict';
// privacy-scan.cjs — keep the maintainers' private words out of this public repo. The words are in a file outside
// it; without that file nothing passes. Contributors do not need this: it runs only where it was installed.
//   privacy-scan.cjs --install LIST     use that list in this clone, and scan before every push (a pre-push hook)
//   privacy-scan.cjs --installed        is the hook there, and the same as this file?
//   privacy-scan.cjs --range A..B       the commits: added lines, file names, messages, authors
//   privacy-scan.cjs --text FILE        a text, such as the title and description of a pull request (- = stdin)
//   privacy-scan.cjs --push REMOTE      what the pre-push hook runs, with git's lines on stdin
// The list, one rule per line (JavaScript regex, any case; # starts a comment):
//   some regex              no scanned line may match
//   allow: regex            text that is fine: taken out of a line before the rules are tried
//   allow[LICENSE]: regex   the same, in that file only; allow[@author]: in the names and addresses of commits
// Exit 0 = clean, 1 = something private, 2 = could not scan. Zero dependencies.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const KEY = 'privacy.patterns'; // git config of the clone: where the list is
const NONE = /^0+$/;
class CannotScan extends Error {}

const git = (...args) => execFileSync('git', ['-c', 'core.quotepath=off', ...args], { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] });
const tryGit = (...args) => { try { return git(...args).trim(); } catch { return ''; } };

function readList(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { throw new CannotScan(`the list of private words is not at ${file}`); }
  const rules = [], allow = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || line.startsWith('#')) return;
    const a = /^allow(?:\[(.+?)\])?: (.+)$/.exec(line);
    if (!a && /^allow\b.*:/.test(line)) throw new CannotScan(`${file}:${i + 1}: write it as "allow: regex" or "allow[file]: regex"`);
    let re;
    try { re = new RegExp(a ? a[2] : line, a ? 'gi' : 'i'); } catch (e) { throw new CannotScan(`${file}:${i + 1}: ${e.message}`); }
    if (re.test('')) throw new CannotScan(`${file}:${i + 1}: this matches every line`);
    re.lastIndex = 0;
    if (a) allow.push({ where: a[1] || null, re }); else rules.push(re);
  });
  if (!rules.length) throw new CannotScan(`${file} has no rule in it`);
  return { rules, allow };
}

function findList() {
  const file = process.env.PRIVACY_PATTERNS || tryGit('config', '--get', KEY);
  if (!file) throw new CannotScan('no list of private words is set: node scripts/privacy-scan.cjs --install <the list>');
  return readList(file);
}

// `where` is a file of the repo, "@author", or a name for the human; `at` is what is printed.
function judge(list, items) {
  const hits = [];
  for (const { where, at, text, whole } of items) {
    const rest = text.split('\n').map((l) => list.allow.reduce((s, a) => (a.where === null || a.where === where ? s.replace(a.re, ' ') : s), l));
    const one = (re) => rest.some((l) => re.test(l) || re.test(joined(l)));
    // Of a whole text, only what no line shows by itself: its lines are items of their own when they are new.
    const all = whole && joined(rest.join('\n'));
    const rule = list.rules.find((re) => (whole ? re.test(all) && !one(re) : one(re)));
    if (rule) hits.push(`${at}: ${whole ? 'in pieces, over several lines' : text.trim().slice(0, 160)}   [${rule.source}]`);
  }
  return hits;
}

// The words a text makes when it runs: a private word in pieces ('ab' + 'cd'), or written as a regex, is one still.
function joined(text) {
  return text.replace(/["'`]\s*(?:\)\s*)?(?:\+|\.concat\()\s*(?:\(\s*)?["'`]/g, '').replace(/["'`]?\$\{\s*["'`]|["'`]\s*\}/g, '')
    .replace(/\[([^[\]]*)\]\s*\.join\(\s*(?:''|""|``)\s*\)/g, (_, list) => list.replace(/["'`]\s*,\s*["'`]/g, ''))
    .replace(/\\+b?|\.[?*+]|[()?*+]/g, '');
}

const lines = (where, at, text) => [...text.split(/\r?\n/).map((l, i) => ({ where, at: `${at}:${i + 1}`, text: l })), { where, at, text, whole: true }];

// The lines one commit adds. Of a merge, only what is in none of its parents: the rest is scanned in its own commit.
function added(sha) {
  const names = [], files = new Map();
  const parents = git('rev-list', '--parents', '-n', '1', sha).trim().split(' ').length - 1;
  const short = sha.slice(0, 9);
  // --text: also what an attribute of the repo, or a zero byte, makes git call binary.
  const diff = git('diff-tree', '--root', '--no-commit-id', '-r', '-p', '-U0', '--text', '--no-ext-diff', '--no-textconv', '--no-color', ...(parents > 1 ? ['--cc'] : ['-M']), sha);
  let file = null, columns = 0, line = 0;
  for (const l of diff.split('\n')) {
    if (/^diff --(git|cc|combined) /.test(l)) { file = null; columns = 0; continue; }
    if (!columns && /^\+\+\+ /.test(l)) { file = l.slice(4).replace(/\t$/, '').replace(/^b\//, ''); continue; }
    const h = /^(@@+) .*\+(\d+)(?:,\d+)? @@/.exec(l);
    if (h) { columns = h[1].length - 1; line = Number(h[2]); continue; }
    if (!columns) continue;
    const mark = l.slice(0, columns);
    if (mark.includes('-') || !mark.includes('+')) continue;
    if (!files.has(file)) files.set(file, []);
    files.get(file).push({ where: file, at: `${short} ${file}:${line}`, text: l.slice(columns) });
    line++;
  }
  const out = names, binary = [];
  for (const [f, items] of files) {
    if (!items.some((i) => i.text.includes('\0'))) { for (const i of items) out.push(i); continue; }
    // An image or the like: the readable pieces of it. Short ones are chance, and what a picture shows is for a person.
    binary.push(`${short} ${f}`);
    for (const i of items) for (const text of i.text.replace(/\0/g, '').match(/[ -~]{6,}/g) || []) out.push({ ...i, text });
  }
  for (const f of git('diff-tree', '--root', '--no-commit-id', '-r', '--name-only', '--diff-filter=AR', '-z', '-M', ...(parents > 1 ? ['--cc'] : []), sha).split('\0').filter(Boolean)) {
    names.push({ where: '@name', at: `${short} file name`, text: f });
  }
  // The files as they are now: a new line can complete a word whose other piece was there already.
  const blobs = new Map(git('ls-tree', '-r', '-z', sha).split('\0').filter(Boolean).map((l) => { const [, type, id, f] = /^\d+ (\w+) (\w+)\t([^]*)$/.exec(l); return [f, type === 'blob' && id]; }));
  for (const f of git('diff-tree', '--root', '--no-commit-id', '-r', '--name-only', '--diff-filter=d', '-z', ...(parents > 1 ? ['--cc'] : []), sha).split('\0').filter(Boolean)) {
    const text = blobs.get(f) ? git('cat-file', 'blob', blobs.get(f)) : '';
    if (!text.includes('\0')) out.push({ where: f, at: `${short} ${f}`, text, whole: true });
  }
  return { out, binary };
}

function commits(shas) {
  const items = [], binary = [];
  for (const sha of shas) {
    const a = added(sha);
    items.push(...a.out); binary.push(...a.binary);
    const short = sha.slice(0, 9);
    items.push(...lines('@message', `${short} message`, git('log', '-1', '--format=%B', sha)));
    items.push(...lines('@author', `${short} author`, git('log', '-1', '--format=%an <%ae>%n%cn <%ce>', sha)));
  }
  return { items, binary };
}

function pushed(remote, stdin) {
  const items = [], shas = new Set();
  for (const l of stdin.split('\n').filter(Boolean)) {
    let [, sha, ref] = l.split(' ');
    if (!sha || !ref) throw new CannotScan(`git gave a line this does not know: ${l}`);
    if (NONE.test(sha)) continue; // a branch that is deleted
    items.push({ where: '@name', at: 'branch or tag name', text: ref });
    let type = git('cat-file', '-t', sha).trim();
    while (type === 'tag') { // the name inside can differ from the ref, and a tag can hold a tag
      const [head, ...body] = git('cat-file', 'tag', sha).split('\n\n');
      const field = (k) => (new RegExp(`^${k} (.*)$`, 'm').exec(head) || [])[1] || '';
      items.push({ where: '@name', at: `${ref} tag name`, text: field('tag') }, { where: '@author', at: `${ref} tagger`, text: field('tagger') }, ...lines('@message', `${ref} message`, body.join('\n\n')));
      sha = field('object'); type = field('type');
    }
    if (type !== 'commit') throw new CannotScan(`${ref} is a ${type}, not a commit`);
    for (const c of git('rev-list', sha, '--not', `--remotes=${remote}`).split('\n').filter(Boolean)) shas.add(c);
  }
  const c = commits([...shas]);
  return { items: [...items, ...c.items], binary: c.binary };
}

// ---- the hook ----------------------------------------------------------------------------------
// It runs a copy kept inside .git: a branch from before this script, or somebody else's, must not switch the scan off.
const hooks = () => path.resolve(git('rev-parse', '--git-path', 'hooks').trim());
const HOOK = `#!/bin/sh
# Installed by scripts/privacy-scan.cjs --install
exec node "$(dirname "$0")/privacy-scan.cjs" --push "$1"
`;
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };

function install(list) {
  if (!list) throw new CannotScan('--install needs the path of the list');
  readList(path.resolve(list));
  if (tryGit('config', '--get', 'core.hooksPath')) throw new CannotScan('core.hooksPath is set, so git does not read the hooks of this clone; unset it here first');
  const dir = hooks(), hook = path.join(dir, 'pre-push');
  if (read(hook) !== null && !read(hook).includes('privacy-scan.cjs')) throw new CannotScan(`${hook} is another hook; call this script from it, or move it away`);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(__filename, path.join(dir, 'privacy-scan.cjs'));
  fs.writeFileSync(hook, HOOK, { mode: 0o755 });
  fs.chmodSync(hook, 0o755);
  git('config', KEY, path.resolve(list));
  console.log(`every push from this clone is scanned now, with the list ${path.resolve(list)}`);
}

function installed() {
  findList();
  const again = 'node scripts/privacy-scan.cjs --install <the list>';
  if (tryGit('config', '--get', 'core.hooksPath')) throw new CannotScan('core.hooksPath is set, so git does not run the pre-push hook of this clone');
  let runs = true;
  try { fs.accessSync(path.join(hooks(), 'pre-push'), fs.constants.X_OK); } catch { runs = false; }
  if (!runs || read(path.join(hooks(), 'pre-push')) !== HOOK) throw new CannotScan(`pushes from this clone are not scanned: ${again}`);
  if (read(path.join(hooks(), 'privacy-scan.cjs')) !== read(__filename)) throw new CannotScan(`the installed scan is not this version of it: ${again}`);
}

function main([cmd, arg]) {
  if (cmd === '--install') return install(arg);
  if (cmd === '--installed') return installed();
  if (!['--range', '--text', '--push'].includes(cmd) || !arg) throw new CannotScan('usage: privacy-scan.cjs --install LIST | --installed | --range A..B | --text FILE | --push REMOTE');
  const list = findList();
  const { items, binary = [] } = cmd === '--range' ? commits(git('rev-list', '--end-of-options', arg).split('\n').filter(Boolean))
    : cmd === '--push' ? pushed(arg, fs.readFileSync(0, 'utf8'))
      : { items: lines('@text', arg === '-' ? 'text' : path.basename(arg), fs.readFileSync(arg === '-' ? 0 : arg, 'utf8')) };
  for (const b of binary) console.error(`only the readable text in it is scanned, look at it yourself: ${b}`);
  const hits = judge(list, items);
  if (!hits.length) return;
  console.error(`privacy scan: ${hits.length} line(s) hold something private; nothing was sent.\n${hits.map((h) => `  ${h}`).join('\n')}`);
  process.exitCode = 1;
}

if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (e) {
    console.error(`privacy scan could not run, so this is stopped: ${(e.stderr || e.message).toString().trim()}`);
    process.exitCode = 2;
  }
}
module.exports = { readList, judge };
