#!/usr/bin/env node
'use strict';
// workfile.cjs — read and trim purpose-tree.work.yaml (the work record written by purpose-work). Zero dependencies.
// Shared by purpose-review (clears `awaiting_check`) and purpose-reconcile (clears `done`).
// Writing new entries is purpose-work's job; this file only removes entries and never rewrites the kept ones.

const fs = require('fs');
const { parseYaml } = require('./validate.cjs');

const WORK_FILE = 'purpose-tree.work.yaml';
const SECTIONS = ['intake', 'done', 'awaiting_check'];

// null when the file is missing. Throws when it does not parse or a section is not a list.
function readWork(file = WORK_FILE) {
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8');
  const doc = text.trim() ? parseYaml(text) : {};
  const out = {};
  for (const s of SECTIONS) {
    const v = doc[s];
    if (v !== undefined && v !== null && !Array.isArray(v)) throw new Error(`${file}: ${s} must be a list`);
    out[s] = v || [];
  }
  return out;
}

// Remove the entries of `section` for which pred(entry) is true. Surviving entries and other
// sections stay byte for byte. An emptied section loses its header; an empty file is deleted.
// Returns how many entries were removed.
function dropEntries(file, section, pred) {
  const text = fs.readFileSync(file, 'utf8');
  const items = readWork(file)[section];
  const drop = items.map((e) => !!pred(e));
  if (!drop.some(Boolean)) return 0;
  const lines = text.split('\n');
  const head = lines.findIndex((l) => new RegExp(`^${section}:\\s*(#[^\\n]*)?$`).test(l));
  if (head === -1) throw new Error(`${file}: ${section} must be a plain block list to be trimmed`);
  let end = head + 1;
  while (end < lines.length && (/^\s*$/.test(lines[end]) || /^\s/.test(lines[end]) || /^-\s/.test(lines[end]) || /^#/.test(lines[end]))) end++;
  while (end > head + 1 && /^(\s*|#[^\n]*)$/.test(lines[end - 1])) end--;
  const body = lines.slice(head + 1, end);
  const indent = (body.find((l) => /^\s*- /.test(l)) || '').match(/^\s*/)[0];
  const starts = body.map((l, i) => (l.startsWith(`${indent}- `) ? i : -1)).filter((i) => i >= 0);
  if (starts.length !== items.length) throw new Error(`${file}: cannot trim ${section}; write it as a plain block list`);
  // A comment line right above an item (not the first) belongs to that item, not to the one before it; comments above the first stay with the section.
  const lead = starts.map((s, j) => { if (j === 0) return s; let k = s; while (k > starts[j - 1] + 1 && /^\s*#/.test(body[k - 1]) && body[k - 1].match(/^\s*/)[0].length <= indent.length) k--; return k; });
  const kept = starts.flatMap((s, j) => (drop[j] ? [] : body.slice(lead[j], lead[j + 1] === undefined ? body.length : lead[j + 1])));
  const prefix = body.slice(0, lead[0]);
  const next = [...lines.slice(0, head), ...(kept.length ? [lines[head], ...prefix, ...kept] : []), ...lines.slice(end)];
  const out = next.join('\n');
  if (!out.trim()) fs.unlinkSync(file); else fs.writeFileSync(file, out);
  return drop.filter(Boolean).length;
}

module.exports = { WORK_FILE, readWork, dropEntries };
