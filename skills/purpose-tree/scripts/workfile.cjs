#!/usr/bin/env node
'use strict';
// workfile.cjs — read and change purpose-tree.work.yaml (the work record). Zero dependencies.
// Every program that writes the file goes through editWork() or withLock() here: one that reads, then writes on
// its own, drops what another wrote in between. What is written belongs to its skill: intakes and tasks to
// purpose-work, decision cards to purpose-decide.

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { parseYaml } = require('./validate.cjs');

const WORK_FILE = 'purpose-tree.work.yaml';
const SECTIONS = ['intake', 'done', 'awaiting_check'];
const LOCK_WAIT_MS = 2000;
const LOCK_STALE_MS = 30000; // a program holds the lock for milliseconds: one this old was left by a crash
const TRIES = 5;

const readOr = (f, missing) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return missing; throw e; } };
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const indentOf = (l) => l.match(/^\s*/)[0].length;

// Throws when the text does not parse or a section is not a list.
function parseWork(text, file = WORK_FILE) {
  const doc = text.trim() ? parseYaml(text) : {};
  const out = {};
  for (const s of SECTIONS) {
    const v = doc[s];
    if (v !== undefined && v !== null && !Array.isArray(v)) throw new Error(`${file}: ${s} must be a list`);
    out[s] = v || [];
  }
  return out;
}

// null when the file is missing.
function readWork(file = WORK_FILE) {
  const text = readOr(file, null);
  return text === null ? null : parseWork(text, file);
}

// ---- one writer at a time --------------------------------------------------------------------
// A link is followed, so that two paths to one file share a lock and the link stays a link.
const realFile = (file) => { try { return fs.realpathSync(file); } catch { return path.resolve(file); } };

// Take a crashed program's lock away. It is moved aside first: of two programs that do this at once, one gets it.
// If what was moved turns out to be a lock taken a moment ago, it goes back.
function clearStale(lock) {
  const old = (f) => { try { return Date.now() - fs.statSync(f).mtimeMs > LOCK_STALE_MS; } catch { return null; } };
  if (!old(lock)) return;
  const aside = `${lock}.${randomUUID()}`;
  try { fs.renameSync(lock, aside); } catch { return; }
  if (old(aside) === false) { try { fs.linkSync(aside, lock); } catch { /* someone else has it by now */ } }
  fs.rmSync(aside, { force: true });
}

const held = new Set(); // locks this process has: a writer may call another one
function withLock(file, fn) {
  const lock = `${realFile(file)}.lock`;
  if (held.has(lock)) return fn();
  const mine = randomUUID();
  const until = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try { fs.writeFileSync(lock, mine, { flag: 'wx' }); break; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    clearStale(lock);
    if (Date.now() > until) throw new Error(`another program is writing ${path.basename(file)}, or one stopped halfway: try again in 30 seconds`);
    sleep(10 + Math.random() * 30);
  }
  held.add(lock);
  try { return fn(); } finally {
    held.delete(lock);
    if (readOr(lock, '') === mine) fs.rmSync(lock, { force: true });
  }
}

// Change the file: edit(text) gets the newest text (null = no file) and returns the new one ('' = remove the file,
// the same text = nothing to write). It may be called again when an editor that knows no lock changed the file
// meanwhile, so it must not keep anything from an earlier call. The new text replaces the file in one step:
// a write that fails or is cut off leaves the old one.
function editWork(file, edit) {
  const real = realFile(file);
  return withLock(file, () => {
    for (let i = 0; i < TRIES; i++) {
      const before = readOr(real, null);
      const next = edit(before);
      if (next === before || (next === '' && before === null)) return;
      const tmp = `${real}.${randomUUID()}.tmp`;
      try {
        if (next !== '') fs.writeFileSync(tmp, next, before === null ? {} : { mode: fs.statSync(real).mode });
        if (readOr(real, null) !== before) continue;
        if (next === '') fs.unlinkSync(real); else fs.renameSync(tmp, real);
        return;
      } finally { fs.rmSync(tmp, { force: true }); }
    }
    throw new Error(`${path.basename(file)} keeps changing while it is written: try again`);
  });
}

// The same with LF in memory; the file keeps its own line ending.
function editLines(file, edit) {
  return editWork(file, (text) => {
    if (text === null || !text.includes('\r\n')) return edit(text);
    const lf = text.replace(/\r\n/g, '\n');
    const next = edit(lf);
    return next === lf ? text : next.replace(/\n/g, '\r\n');
  });
}

// ---- sections --------------------------------------------------------------------------------
// The items of a block list, each with its own lines: { lines, head, end, prefix, blocks }; null = no such section.
// A comment line right above an item (not the first) belongs to that item, not to the one before it; comments above the first stay with the section.
function splitSection(text, section) {
  const lines = text.split('\n');
  const head = lines.findIndex((l) => new RegExp(`^${section}:\\s*(#[^\\n]*)?$`).test(l));
  if (head === -1) return null;
  let end = head + 1;
  while (end < lines.length && (/^\s*$/.test(lines[end]) || /^\s/.test(lines[end]) || /^-\s/.test(lines[end]) || /^#/.test(lines[end]))) end++;
  while (end > head + 1 && /^(\s*|#[^\n]*)$/.test(lines[end - 1])) end--;
  const body = lines.slice(head + 1, end);
  const indent = (body.find((l) => /^\s*- /.test(l)) || '').match(/^\s*/)[0];
  const starts = body.map((l, i) => (l.startsWith(`${indent}- `) ? i : -1)).filter((i) => i >= 0);
  const lead = starts.map((s, j) => { if (j === 0) return s; let k = s; while (k > starts[j - 1] + 1 && /^\s*#/.test(body[k - 1]) && indentOf(body[k - 1]) <= indent.length) k--; return k; });
  return { lines, head, end, prefix: body.slice(0, lead[0]), blocks: lead.map((s, j) => body.slice(s, lead[j + 1])) };
}

// The text with these blocks in the section instead. With none left the section loses its header.
function joinSection({ lines, head, end, prefix }, blocks) {
  return [...lines.slice(0, head), ...(blocks.length ? [lines[head], ...prefix, ...blocks.flat()] : []), ...lines.slice(end)].join('\n');
}

// Append one block (array of lines, first starts with "  - ") to a top-level list section.
function appendToSection(text, section, block) {
  const lines = text.split('\n');
  const re = new RegExp(`^${section}:\\s*(\\[\\])?\\s*(#.*)?$`);
  const head = lines.findIndex((l) => re.test(l));
  if (head === -1) return `${text === '' || text.endsWith('\n') ? text : text + '\n'}${section}:\n${block.join('\n')}\n`;
  let end = head + 1;
  while (end < lines.length && (lines[end] === '' || /^\s/.test(lines[end]) || /^-\s/.test(lines[end]))) end++;
  while (end > head + 1 && lines[end - 1] === '') end--;
  lines[head] = lines[head].replace(/\s*\[\]/, '');
  lines.splice(end, 0, ...block);
  const out = lines.join('\n');
  return out.endsWith('\n') ? out : out + '\n';
}

// The text without the entries of `section` for which pred(entry) is true, and how many those were. Surviving
// entries and other sections stay byte for byte.
function dropFrom(text, section, pred, file = WORK_FILE) {
  const drop = parseWork(text, file)[section].map((e) => !!pred(e));
  if (!drop.some(Boolean)) return { text, dropped: 0 };
  const parts = splitSection(text, section);
  if (!parts) throw new Error(`${file}: ${section} must be a plain block list to be trimmed`);
  if (parts.blocks.length !== drop.length) throw new Error(`${file}: cannot trim ${section}; write it as a plain block list`);
  const out = joinSection(parts, parts.blocks.filter((_, j) => !drop[j]));
  return { text: out.trim() ? out : '', dropped: drop.filter(Boolean).length };
}

// The same, on the file. An empty file is deleted. Returns how many entries were removed.
function dropEntries(file, section, pred) {
  let dropped = 0;
  editWork(file, (text) => {
    const r = dropFrom(text || '', section, pred, file);
    dropped = r.dropped;
    return dropped ? r.text : text;
  });
  return dropped;
}

module.exports = { WORK_FILE, LOCK_STALE_MS, parseWork, readWork, readOr, withLock, editWork, editLines, splitSection, joinSection, appendToSection, dropFrom, dropEntries };
