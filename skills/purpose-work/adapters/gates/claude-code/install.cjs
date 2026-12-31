'use strict';
// install.cjs — put the gate hook into a project's .claude/settings.json without touching the rest of it.
// plan() reads only and returns the new text; the caller shows it, then writes it. Zero dependencies.
// Usage: node install.cjs [tracker]   prints the hook, to add by hand; writes nothing. A tracker whose tasks a command
//                                     creates needs a second one; without the name it is the tracker of the project here
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { KINDS, createTools, createCommands, loadConfig } = require(path.join(__dirname, '..', '..', 'trackers', 'common.cjs'));

const GATE = path.join(__dirname, 'gate.cjs');
// The tools that create a task, by tracker, under a made-up server name: what a hook's matcher must cover.
const TOOLS = Object.fromEntries(KINDS.map((k) => [k, createTools(k).map((t) => `mcp__${k}__${t}`)]).filter(([, tools]) => tools.length));
const MATCHER = `mcp__.*__(${[...new Set(KINDS.flatMap(createTools))].join('|')})`;
const OURS = '/adapters/gates/claude-code/gate.cjs';
// The hooks a tracker needs: one for its MCP tools, and one for each program that creates its tasks from a shell.
// That one is its own, so that `if` starts it for the program only, and not at every command an agent runs.
const hooksFor = (tracker) => [{ matcher: MATCHER, tools: TOOLS[tracker] || [] }, // no tracker yet: any hook of ours whose script is there will do
  ...Object.keys(createCommands(tracker)).map((program) => ({ matcher: 'Bash', tools: ['Bash'], program, if: `Bash(${program} *)` }))];

// The words of a shell command, each with the text it stands for. Of the variables only home and project are filled in.
function words(command, { root, home }) {
  const vars = { HOME: home, CLAUDE_PROJECT_DIR: root };
  const out = [];
  let w = null, quote = null;
  const end = (i) => { if (w) out.push({ ...w, end: i }); w = null; };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (!quote && /[\s;|&()<>]/.test(c)) { end(i); continue; }
    if (!w) w = { start: i, value: '' };
    if (c === quote) { quote = null; continue; }
    if (!quote && (c === '"' || c === "'")) { quote = c; continue; }
    if (quote !== "'") {
      const name = /^\$(?:\{(\w+)\}|(\w+))/.exec(command.slice(i));
      const v = name && vars[name[1] || name[2]];
      if (v) { w.value += v; i += name[0].length - 1; continue; }
      if (c === '\\' && i + 1 < command.length && (!quote || /["\\$`]/.test(command[i + 1]))) { w.value += command[++i]; continue; }
      if (c === '~' && !quote && i === w.start && command[i + 1] === '/') { w.value += home; continue; }
    }
    w.value += c;
  }
  end(command.length);
  return out;
}

// Settings are often committed: name the skill from the project or the home folder, not by a user's path.
function pathFor(gate, { root, home }) {
  const under = (dir) => gate.startsWith(dir.replace(/\/$/, '') + '/');
  const plain = (s) => s.replace(/["\\$`]/g, '\\$&');
  const at = under(root) ? `$CLAUDE_PROJECT_DIR${plain(gate.slice(root.length))}` : under(home) ? `$HOME${plain(gate.slice(home.length))}` : plain(gate);
  return `"${at}"`;
}
const commandFor = (gate, at) => `node ${pathFor(gate, at)}`;
// An old hook's command with what is wrong in it put right: the script when it is gone, nothing else.
const repaired = (x, at) => (x.gone ? x.hook.command.slice(0, x.word.start) + pathFor(GATE, at) + x.hook.command.slice(x.word.end) : x.hook.command);

// The settings and the PreToolUse groups; throws when the file is not what Claude Code reads.
function readSettings(file) {
  if (!fs.existsSync(file)) return { text: null, doc: {} };
  const text = fs.readFileSync(file, 'utf8');
  let doc;
  try { doc = JSON.parse(text); } catch (e) { throw new Error(`does not parse (${e.message.split('\n')[0]})`); }
  const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  if (!obj(doc)) throw new Error('is not a JSON object');
  if (doc.hooks !== undefined && !obj(doc.hooks)) throw new Error('"hooks" is not an object');
  const groups = doc.hooks && doc.hooks.PreToolUse;
  if (groups !== undefined && !(Array.isArray(groups) && groups.every((g) => obj(g) && Array.isArray(g.hooks) && g.hooks.every(obj)))) throw new Error('"hooks.PreToolUse" is not a list of {matcher, hooks: […]}');
  return { text, doc };
}

function covers(matcher, tools) {
  if (matcher === undefined || matcher === '' || matcher === '*') return true;
  try { const re = new RegExp(`^(?:${matcher})$`); return tools.every((t) => re.test(t)); } catch { return false; }
}

// Is this hook of ours one for `need`, right or wrong? One for a command is no old one for the MCP tools, nor the other way round.
function isFor(need, matcher, hook) {
  const shell = typeof hook.if === 'string' && /^Bash\(/.test(hook.if);
  if (!need.program) return !shell;
  return covers(matcher, ['Bash']) && (!shell || hook.if.startsWith(`Bash(${need.program} `));
}

// Our hooks for `need` in one settings file, each with what is wrong with it (null = works).
function find(doc, need, { root, home }) {
  const out = [];
  for (const g of (doc.hooks && doc.hooks.PreToolUse) || []) for (const h of g.hooks) {
    const word = typeof h.command === 'string' && words(h.command, { root, home }).find((w) => `/${w.value}`.endsWith(OURS));
    if (!word || !isFor(need, g.matcher, h)) continue;
    const gone = !fs.existsSync(path.resolve(root, word.value));
    const wrong = gone ? 'its script is not there any more' : !covers(g.matcher, need.tools) ? 'its matcher misses a tool that creates tasks' : null;
    out.push({ group: g, hook: h, word, gone, wrong });
  }
  return out;
}

// JSON in the style the file has: indent, line ending, newline at the end.
function render(doc, old) {
  if (old === null) return JSON.stringify(doc, null, 2) + '\n';
  const indent = (/^[{[]\r?\n([ \t]+)/.exec(old) || [])[1];
  let text = JSON.stringify(doc, null, indent || (/\n/.test(old.trim()) ? 2 : 0));
  if (/\r\n/.test(old)) text = text.replace(/\n/g, '\r\n');
  return text + (/\s*$/.exec(old)[0]);
}

// → { state: 'already' | 'change' | 'yours', file, why?, add?, text? }. Throws, naming the file, when the
// project's settings cannot be read.
function plan({ root, home, tracker }) {
  const files = ['settings.json', 'settings.local.json'].map((f) => path.join(root, '.claude', f));
  const user = path.join(home, '.claude', 'settings.json');
  const read = (f) => { try { return readSettings(f); } catch (e) { throw new Error(`${path.relative(root, f)} ${e.message}; nothing was changed in it. Fix it, then run the setup again`); } };
  const mine = files.map((f) => ({ file: f, ...read(f) }));
  let shared = { doc: {} };
  try { shared = readSettings(user); } catch { /* the human's own file, not ours to judge here */ }

  const off = [...mine, { file: user, ...shared }].find((s) => s.doc.disableAllHooks === true);
  if (off) return { state: 'yours', file: off.file, why: `"disableAllHooks" is on in ${off.file}, so no hook runs; turn it off, then run the setup again` };
  let main; // the file of the hook for the MCP tools, and its command
  let target; // the file that changes: one at a time, and what another one needs is seen by the next plan
  const add = [], why = [];
  for (const need of hooksFor(tracker)) {
    for (const s of mine) s.found = find(s.doc, need, { root, home });
    const inUser = find(shared.doc, need, { root, home });
    const at = mine.find((s) => s.found.some((x) => !x.wrong));
    const works = [...(at ? at.found : []), ...inUser].find((x) => !x.wrong);
    if (works) { main = main || { file: at ? at.file : user, command: works.hook.command }; continue; }
    const holder = mine.find((s) => s.found.length);
    if (inUser.length && !holder) return { state: 'yours', file: user, why: `the gate hook in ${user} is out of date (${inUser[0].wrong}); that file is for all your projects, so change it yourself: matcher ${JSON.stringify(need.matcher)}, command ${JSON.stringify(repaired(inUser[0], { root, home }))}` };

    // Replace our hook where it is, else add it to the project's settings.json. Other hooks are not touched.
    if (target && holder && holder !== target) continue;
    target = holder || target || mine[0];
    const { doc, found } = target;
    const old = found[0];
    const hook = old ? { ...old.hook, command: repaired(old, { root, home }) } : { type: 'command', command: main ? main.command : commandFor(GATE, { root, home }) };
    const group = { matcher: need.matcher, hooks: [need.program && !old ? { type: hook.type, if: need.if, command: hook.command } : hook] };
    for (const x of found) x.group.hooks = x.group.hooks.filter((h) => h !== x.hook);
    const groups = ((doc.hooks && doc.hooks.PreToolUse) || []).filter((g) => g.hooks.length || !found.some((x) => x.group === g));
    doc.hooks = { ...doc.hooks, PreToolUse: [...groups, group] };
    if (old) why.push(`replaces the gate hook that is there: ${old.wrong}`);
    else if (main && !add.length) why.push(`the gate hook that is there does not see the command ${need.program}`);
    main = main || { file: target.file, command: hook.command };
    add.push(group);
  }
  if (!add.length) return { state: 'already', file: main.file };
  return { state: 'change', file: target.file, why: why.join('; ') || null, add: add.length > 1 ? add : add[0], text: render(target.doc, target.text) };
}

// Run the hook the way Claude Code does, on one call it must block and one it must let through.
// Nothing is created: the gate only reads the call.
function check({ root, home, file, env, blocked, allowed }) {
  const { doc } = readSettings(file);
  const [hit] = Object.values(TOOLS).flatMap((tools) => find(doc, { tools }, { root, home })).filter((x) => !x.wrong);
  if (!hit) return { ok: false, ran: `looked for the hook in ${file}`, result: 'the hook is not there' };
  // The hook for a program runs the same script, so the same two calls show that it starts and finds the tree.
  const forPrograms = KINDS.flatMap(hooksFor).filter((need) => need.program).flatMap((need) => find(doc, need, { root, home }));
  const run = (command, call) => spawnSync('sh', ['-c', command], { cwd: root, encoding: 'utf8', timeout: 30000, env: { ...env, HOME: home, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ cwd: root, hook_event_name: 'PreToolUse', ...call }) });
  let no, yes, ok = true;
  for (const command of new Set([hit, ...forPrograms].map((x) => x.hook.command))) {
    if (!ok) break;
    no = run(command, blocked);
    yes = run(command, allowed);
    ok = no.status === 2 && yes.status === 0;
  }
  return { ok, ran: 'the hook, on two made-up calls',
    result: ok ? 'a new task with no purpose was blocked, one with a purpose was let through' : `expected exit 2 and 0, got ${no.status} and ${yes.status}: ${`${no.stderr}${yes.stderr}`.trim().split('\n')[0]}` };
}

function print(tracker) {
  const command = commandFor(GATE, { root: process.cwd(), home: os.homedir() });
  let here = null;
  try { here = (loadConfig(process.cwd()) || {}).tracker; } catch { /* the gate itself says what is wrong with it */ }
  const PreToolUse = hooksFor(tracker || here).map((need) => ({ matcher: need.matcher, hooks: [{ type: 'command', ...(need.if ? { if: need.if } : {}), command }] }));
  console.log(JSON.stringify({ hooks: { PreToolUse } }, null, 2));
}

if (require.main === module) print(process.argv[2]);
module.exports = { plan, check, commandFor, readSettings, render, words, MATCHER };
