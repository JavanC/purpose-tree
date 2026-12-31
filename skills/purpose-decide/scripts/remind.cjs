#!/usr/bin/env node
'use strict';
// remind.cjs — Claude Code's SessionStart hook: as an agent starts in this repo, say which answers no agent has taken.
// What it prints is added to what the agent knows. Numbers only (see reminder() in decisions.cjs). It says nothing
// when there is nothing to take, no tree, or something is wrong: a start must not fail over a reminder. Exit 0 always.
//   plan({root, home}) → the change to .claude/settings.json that adds the hook; reads only. /pt-plant shows it, then writes it.
// Zero dependencies.
const fs = require('fs');
const path = require('path');

const SKILLS = path.join(__dirname, '..', '..');
const OURS = '/purpose-decide/scripts/remind.cjs';

// → { state: 'already' | 'change' | 'yours', file, why?, add?, text? }. Throws, naming the file, when the settings cannot be read.
function plan({ root, home }) {
  const gate = require(path.join(SKILLS, 'purpose-work', 'adapters', 'gates', 'claude-code', 'install.cjs'));
  const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const read = (f) => {
    try {
      const s = gate.readSettings(f);
      const groups = s.doc.hooks && s.doc.hooks.SessionStart;
      if (groups !== undefined && !(Array.isArray(groups) && groups.every((g) => obj(g) && Array.isArray(g.hooks) && g.hooks.every(obj)))) throw new Error('"hooks.SessionStart" is not a list of {hooks: […]}');
      return { file: f, ...s };
    } catch (e) { throw new Error(`${path.relative(root, f)} ${e.message}; nothing was changed in it. Fix it, then run the setup again`); }
  };
  const mine = ['settings.json', 'settings.local.json'].map((f) => read(path.join(root, '.claude', f)));
  let user = { file: path.join(home, '.claude', 'settings.json'), doc: {} };
  try { user = read(user.file); } catch { /* the human's own file, not ours to judge here */ }
  const off = [...mine, user].find((s) => s.doc.disableAllHooks === true);
  if (off) return { state: 'yours', file: off.file, why: `"disableAllHooks" is on in ${off.file}, so no hook runs; turn it off, then run the setup again` };

  const command = gate.commandFor(__filename, { root, home });
  const at = { root, home };
  for (const s of [...mine, user]) {
    for (const g of (s.doc.hooks && s.doc.hooks.SessionStart) || []) for (const h of g.hooks) {
      const script = typeof h.command === 'string' ? gate.words(h.command, at).map((w) => w.value).find((w) => w.endsWith(OURS)) : null;
      if (!script) continue;
      if (fs.existsSync(path.resolve(root, script))) return { state: 'already', file: s.file };
      if (s === user) return { state: 'yours', file: s.file, why: `the reminder hook in ${s.file} names a script that is not there any more; that file is for all your projects, so change it yourself: command ${JSON.stringify(command)}` };
      h.command = command;
      return { state: 'change', file: s.file, why: 'replaces the reminder hook that is there: its script is not there any more', add: { hooks: [h] }, text: gate.render(s.doc, s.text) };
    }
  }
  const { doc, text, file } = mine[0];
  const add = { hooks: [{ type: 'command', command }] };
  doc.hooks = { ...doc.hooks, SessionStart: [...((doc.hooks && doc.hooks.SessionStart) || []), add] };
  return { state: 'change', file, why: null, add, text: gate.render(doc, text) };
}

function main() {
  try {
    const { locate } = require(path.join(SKILLS, 'purpose-tree', 'scripts', 'locate.cjs'));
    const { reminder } = require(path.join(SKILLS, 'purpose-tree', 'scripts', 'decisions.cjs'));
    const loc = locate(process.env.CLAUDE_PROJECT_DIR || process.cwd());
    const line = loc.code === 0 ? reminder(loc.root) : null;
    if (line) console.log(line);
  } catch { /* said above */ }
}

if (require.main === module) main();
module.exports = { plan };
