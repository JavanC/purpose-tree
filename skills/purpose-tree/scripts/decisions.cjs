'use strict';
// decisions.cjs — the decision cards: the `decisions` section of purpose-tree.work.yaml, in every working folder
// of the repo (git worktree). purpose-decide writes them through write(); the views and the reminder read them.
// Zero dependencies.
//
// The same number, question and options in several folders are copies of one card. One copy counts, its home:
// where the card's branch is checked out, else the main working folder. Only the home is written: the same change in
// two folders would make git refuse to merge them.
// Earlier versions kept the cards in a file of their own, with answers it could not save in a second one. Both are
// read as if they were in the work file, and moved into it by the first write.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { createHash } = require('crypto');
const { parseYaml } = require('./validate.cjs');
const { WORK_FILE, readOr, withLock, editLines, splitSection, joinSection, appendToSection } = require('./workfile.cjs');

const SECTION = 'decisions';
const OLD_FILE = 'purpose-tree.decisions.yaml';
const OLD_OUTBOX = 'purpose-tree.decisions.outbox.jsonl';

const q = (s) => JSON.stringify(String(s));
const lf = (t) => t.replace(/\r\n/g, '\n');
const letter = (i) => String.fromCharCode(65 + i);

function cardsOf(text, file = WORK_FILE) {
  const list = text.trim() ? (parseYaml(text) || {})[SECTION] : null;
  if (list !== undefined && list !== null && !Array.isArray(list)) throw new Error(`${file}: ${SECTION} must be a list`);
  return (list || []).filter((d) => d && typeof d === 'object');
}
const optionsOf = (d) => (Array.isArray(d.options) ? d.options : []).filter((o) => o && o.label != null);
// Changes whenever what the person is asked changes: an answer to an older text is not an answer to this one.
const revOf = (d) => createHash('sha256').update(JSON.stringify([String(d.question), optionsOf(d).map((o) => [String(o.label), String(o.cost)])])).digest('hex').slice(0, 8);
const isCard = (d, id, rev) => String(d.id) === String(id) && revOf(d) === rev;
// By pattern, so that a file that does not parse still keeps its numbers.
const highest = (text) => [...text.matchAll(/^\s*(?:- )?id:\s*["']?D-(\d+)/gm)].reduce((m, x) => Math.max(m, Number(x[1])), 0);

// ---- text ------------------------------------------------------------------------------------
const layout = () => new Error(`${WORK_FILE}: cannot edit this layout; write ${SECTION} as a plain block list`);

// Set single-line fields of one item, or remove them (undefined). Its other lines stay as they are.
function setFields(block, fields) {
  const at = block.findIndex((l) => /^\s*- /.test(l));
  const dash = block[at].match(/^\s*-\s+/)[0];
  const key = ' '.repeat(dash.length);
  const body = [key + block[at].slice(dash.length), ...block.slice(at + 1)];
  for (const [name, v] of Object.entries(fields)) {
    const line = v === undefined ? [] : [`${key}${name}: ${v === true ? 'true' : q(v)}`];
    let i = body.findIndex((l) => l.startsWith(`${key}${name}:`));
    let end = i + 1;
    if (i === -1) { i = body.length; while (i > 0 && !body[i - 1].trim()) i--; end = i; }
    else while (end < body.length && body[end].trim() && body[end].match(/^\s*/)[0].length > key.length) end++;
    body.splice(i, end - i, ...line);
  }
  return [...block.slice(0, at), dash + body[0].slice(key.length), ...body.slice(1)];
}

function changeCard(text, id, rev, fields) {
  const list = cardsOf(text), parts = splitSection(text, SECTION);
  const i = list.findIndex((d) => isCard(d, id, rev));
  if (!parts || parts.blocks.length !== list.length || i === -1) throw layout();
  const next = joinSection(parts, parts.blocks.map((b, j) => (j === i ? setFields(b, fields) : b)));
  const back = cardsOf(next);
  const asMeant = back.length === list.length && back.every((d, j) => (j === i ? Object.entries(fields).every(([k, v]) => (v === undefined ? d[k] === undefined : String(d[k]) === String(v))) : JSON.stringify(d) === JSON.stringify(list[j])));
  if (!asMeant) throw layout();
  return next;
}

function addCard(text, d) {
  const block = [`  - id: ${q(d.id)}`, ...['node', 'task', 'branch', 'asked', 'question'].filter((k) => d[k]).map((k) => `    ${k}: ${q(d[k])}`), '    options:',
    ...d.options.flatMap((o) => [`      - label: ${q(o.label)}`, `        cost: ${q(o.cost)}`])];
  return addBlock(text, block);
}
function addBlock(text, block) {
  const n = cardsOf(text).length;
  const next = appendToSection(text, SECTION, block);
  let back;
  try { back = cardsOf(next); } catch { throw layout(); }
  if (back.length !== n + 1) throw layout();
  return next;
}

const answerFields = (d) => ({ answer: d.answer, choice: d.choice, answered: d.answered, to_take: d.to_take === true ? true : undefined });

// ---- the files of earlier versions -----------------------------------------------------------
const readOld = (root) => ({ cards: readOr(path.join(root, OLD_FILE), null), outbox: readOr(path.join(root, OLD_OUTBOX), null) });

// The work file's text with the old files' cards and answers in it. Done twice it adds nothing: a card that is there is
// not added again. `held` = answers with no card to put them on; they stay in the old file.
function withOld(text, old, floor) {
  const out = { text, moved: 0, renumbered: [], held: [] };
  const newId = new Map();
  if (old.cards !== null) {
    const oldText = lf(old.cards);
    const list = cardsOf(oldText, OLD_FILE), parts = splitSection(oldText, SECTION);
    if (list.length && (!parts || parts.blocks.length !== list.length)) throw new Error(`${OLD_FILE}: write ${SECTION} as a plain block list`);
    let top = Math.max(floor, highest(text), highest(oldText));
    list.forEach((d, i) => {
      const rev = revOf(d), cards = cardsOf(out.text);
      const used = d.id != null && cards.some((c) => String(c.id) === String(d.id));
      // Under another number: moved by an earlier run that could not remove the old file.
      const there = cards.find((c) => isCard(c, d.id, rev))
        || (used && cards.find((c) => revOf(c) === rev && ['node', 'task', 'asked'].every((k) => c[k] === d[k]) && !list.some((x) => String(x.id) === String(c.id))));
      if (there) {
        if (String(there.id) !== String(d.id)) newId.set(String(d.id), String(there.id));
        if (there.answer === undefined && d.answer !== undefined) out.text = changeCard(out.text, there.id, rev, answerFields(d));
        return;
      }
      const shift = parts.blocks[i].find((l) => /^\s*- /.test(l)).match(/^\s*/)[0].length;
      let block = parts.blocks[i].map((l) => (l.trim() ? '  ' + l.slice(Math.min(shift, l.match(/^\s*/)[0].length)) : l));
      if (used) { const id = `D-${++top}`; block = setFields(block, { id }); newId.set(String(d.id), id); out.renumbered.push([String(d.id), id]); }
      out.text = addBlock(out.text, block);
      out.moved++;
    });
  }
  for (const line of (old.outbox || '').split('\n').filter((l) => l.trim())) {
    let r = null;
    try { r = JSON.parse(line); } catch { /* kept as it is */ }
    const id = r && (newId.get(String(r.id)) || String(r.id));
    const card = r && cardsOf(out.text).find((c) => String(c.id) === id);
    const option = card && r.choice !== undefined ? optionsOf(card)[String(r.choice).trim().toUpperCase().charCodeAt(0) - 65] : null;
    const answer = r && (r.choice !== undefined ? option && String(option.label) : r.text);
    if (!card || typeof answer !== 'string' || (card.answer !== undefined && card.answer !== answer)) { out.held.push(line); continue; }
    if (card.answer === undefined) out.text = changeCard(out.text, id, revOf(card), { answer, choice: r.choice === undefined ? undefined : String(r.choice).trim().toUpperCase(), answered: String(r.on), to_take: true });
  }
  return out;
}
// A file of an earlier version that cannot be read blocks nothing: it stays, and `why` says so.
function mergeOld(text, old, floor) {
  if (old.cards === null && old.outbox === null) return { text };
  try { return withOld(text, old, floor); } catch (e) { return { text, why: e.message }; }
}

// After the write: remove the old files, once what they had can be read back. Returns the lines to tell the person.
function clearOld(root, old, merged) {
  const names = [old.cards !== null && OLD_FILE, old.outbox !== null && OLD_OUTBOX].filter(Boolean);
  if (!names.length) return [];
  const stay = (why) => [`${names.join(' and ')}: left as it is, and tried again at the next write (${why})`];
  if (merged.why) return stay(merged.why);
  const now = readOld(root);
  if (now.cards !== old.cards || now.outbox !== old.outbox) return stay('it changed meanwhile');
  const said = [];
  try {
    const have = new Set(cardsOf(lf(readOr(path.join(root, WORK_FILE), ''))).map(revOf));
    if (old.cards !== null) {
      const list = cardsOf(lf(old.cards), OLD_FILE);
      if (!list.every((d) => have.has(revOf(d)))) return stay('its cards could not be read back');
      fs.unlinkSync(path.join(root, OLD_FILE));
      said.push(`${OLD_FILE} is now part of ${WORK_FILE} (${list.length} card${list.length === 1 ? '' : 's'}); commit both changes`);
    }
    for (const [a, b] of merged.renumbered) said.push(`${a} of the old file is now ${b}: another card had that number`);
    if (old.outbox !== null) {
      if (merged.held.length) {
        fs.writeFileSync(path.join(root, OLD_OUTBOX), merged.held.join('\n') + '\n');
        said.push(`${OLD_OUTBOX} still has ${merged.held.length} answer(s) that fit no open card; look at them, then delete the file`);
      } else fs.unlinkSync(path.join(root, OLD_OUTBOX));
    }
  } catch (e) { return [...said, ...stay(e.message)]; }
  return said;
}

// ---- the working folders ---------------------------------------------------------------------
// [{ root, branch, main, here }], the main one first. A folder that is no git repo stands alone.
function worktrees(root) {
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  let text = '';
  try { text = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { /* no git */ }
  const list = text.split('\n\n').filter((x) => x.trim()).map((x, i) => {
    const get = (k) => (x.match(new RegExp(`^${k} (.*)$`, 'm')) || [])[1];
    const dir = get('worktree');
    return { root: dir, branch: (get('branch') || '').replace(/^refs\/heads\//, '') || null, main: i === 0, here: real(dir) === real(root), bare: /^bare$/m.test(x) };
  }).filter((t) => !t.bare && fs.existsSync(t.root)).map(({ bare, ...t }) => t);
  return list.some((t) => t.here) ? list : [{ root, branch: null, main: true, here: true }];
}

function homeOf(copies, trees) {
  const branch = copies[0].card.branch;
  const own = branch && trees.find((t) => t.branch === String(branch));
  // Its own folder cannot be read: it may hold a newer answer, so no other copy is written in its place.
  if (own && own.error) return own;
  const has = (t) => t && copies.some((c) => c.tree === t);
  return has(own) ? own : has(trees.find((t) => t.main)) ? trees.find((t) => t.main) : copies[0].tree;
}

// Every card of the repo, once: { trees, floor, warnings, cards: [{ id, rev, card, home, copies }] }, in the order of
// their numbers. card = the home copy; while that has no answer, the answer another copy has.
function load(root) {
  const trees = worktrees(root).map((t) => {
    try { return { ...t, text: lf(readOr(path.join(t.root, WORK_FILE), '')), old: readOld(t.root) }; } catch (e) { return { ...t, text: '', old: { cards: null, outbox: null }, error: e.message }; }
  });
  const floor = Math.max(0, ...trees.flatMap((t) => [highest(t.text), highest(t.old.cards || '')]));
  const warnings = [];
  const groups = new Map();
  for (const t of trees) {
    let list = [];
    try {
      const merged = t.error ? { text: '' } : mergeOld(t.text, t.old, floor);
      list = cardsOf(merged.text);
      if (merged.why) warnings.push(`${path.join(t.root, OLD_FILE)} cannot be read, so its cards are left out: ${merged.why}`);
    } catch (e) { t.error = e.message; }
    if (t.error) warnings.push(`${path.join(t.root, WORK_FILE)} cannot be read, so its cards are left out: ${t.error}`);
    list.forEach((card, i) => {
      const key = card.id == null ? `${t.root}\0${i}` : `${card.id}\0${revOf(card)}`;
      groups.set(key, [...(groups.get(key) || []), { tree: t, card }]);
    });
  }
  const cards = [...groups.values()].map((copies) => {
    const home = homeOf(copies, trees);
    const own = (copies.find((c) => c.tree === home) || copies[0]).card;
    const answered = own.answer === undefined && copies.map((c) => c.card).find((c) => c.answer !== undefined);
    return { id: own.id == null ? null : String(own.id), rev: revOf(own), home, copies, card: answered ? { ...own, ...answerFields(answered) } : own };
  });
  const no = (c) => (c.id === null ? Infinity : Number(c.id.replace(/^D-/, '')) || 0);
  cards.sort((a, b) => (no(a) === no(b) ? 0 : no(a) - no(b)));
  return { trees, floor, warnings, cards };
}

// Change the cards of one working folder: fn(text) → the new text, with the old files' cards in it. One lock from the
// first read until the old files are gone. Returns the lines to tell the person.
function write(tree, floor, fn) {
  const file = path.join(tree.root, WORK_FILE);
  return withLock(file, () => {
    let old, merged;
    editLines(file, (text) => {
      old = readOld(tree.root);
      cardsOf(text || ''); // a file that cannot be read is not written
      merged = mergeOld(text || '', old, floor);
      return fn(merged.text);
    });
    return clearOld(tree.root, old, merged);
  });
}

// ---- what is answered and not taken -----------------------------------------------------------
const isWaiting = (c) => c.id !== null && c.card.answer !== undefined && c.card.to_take === true;
const twice = (cards, c) => cards.filter((x) => x.id === c.id).length > 1;
// How to name a card to decide.cjs: with its rev when two cards have the number.
const argsFor = (cards, c) => `--id ${c.id}${twice(cards, c) ? ` --rev ${c.rev}` : ''}`;

// One line for an agent that starts to work in this folder, or null. Numbers only: the words of a card may come from
// someone else, and an agent reads this line as it starts.
function reminder(root) {
  const { cards } = load(root);
  const mine = cards.filter((c) => isWaiting(c) && c.home.here && /^D-\d+$/.test(c.id));
  if (!mine.length) return null;
  return `Answered, and no agent has taken the answer yet: ${mine.map((c) => argsFor(cards, c).slice(5)).join(', ')}. Only if you asked: decide.cjs take --id <id> (purpose-decide).`;
}

module.exports = { WORK_FILE, OLD_FILE, OLD_OUTBOX, cardsOf, optionsOf, revOf, isCard, highest, letter, changeCard, addCard, load, write, isWaiting, twice, argsFor, reminder };
