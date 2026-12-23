'use strict';
// install.cjs — put the gate hook into a project's .claude/settings.json without touching the rest of it.
// plan() reads only and returns the new text; the caller shows it, then writes it. Zero dependencies.
// Usage: node install.cjs   prints the hook, to add by hand; writes nothing
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { KINDS, createTools } = require(path.join(__dirname, '..', '..', 'trackers', 'common.cjs'));

const GATE = path.join(__dirname, 'gate.cjs');
// The tools that create a task, by tracker, under a made-up server name: what a hook's matcher must cover.
const TOOLS = Object.fromEntries(KINDS.map((k) => [k, createTools(k).map((t) => `mcp__${k}__${t}`)]).filter(([, tools]) => tools.length));
const MATCHER = `mcp__.*__(${[...new Set(KINDS.flatMap(createTools))].join('|')})`;
const OURS = '/adapters/gates/claude-code/gate.cjs';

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

// Our hooks in one settings file, each with what is wrong with it (null = works).
function find(doc, tools, { root, home }) {
  const out = [];
  for (const g of (doc.hooks && doc.hooks.PreToolUse) || []) for (const h of g.hooks) {
    const word = typeof h.command === 'string' && words(h.command, { root, home }).find((w) => `/${w.value}`.endsWith(OURS));
    if (!word) continue;
    const gone = !fs.existsSync(path.resolve(root, word.value));
    const wrong = gone ? 'its script is not there any more' : !covers(g.matcher, tools) ? 'its matcher misses a tool that creates tasks' : null;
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
  const tools = TOOLS[tracker] || []; // no tracker yet: any hook of ours whose script is there will do
  const read = (f) => { try { return readSettings(f); } catch (e) { throw new Error(`${path.relative(root, f)} ${e.message}; nothing was changed in it. Fix it, then run the setup again`); } };
  const mine = files.map((f) => ({ file: f, ...read(f) }));
  let shared = { doc: {} };
  try { shared = readSettings(user); } catch { /* the human's own file, not ours to judge here */ }

  const off = [...mine, { file: user, ...shared }].find((s) => s.doc.disableAllHooks === true);
  if (off) return { state: 'yours', file: off.file, why: `"disableAllHooks" is on in ${off.file}, so no hook runs; turn it off, then run the setup again` };
  for (const s of mine) s.found = find(s.doc, tools, { root, home });
  const inUser = find(shared.doc, tools, { root, home });
  if ([...mine.flatMap((s) => s.found), ...inUser].some((x) => !x.wrong)) {
    const at = mine.find((s) => s.found.some((x) => !x.wrong));
    return { state: 'already', file: at ? at.file : user };
  }
  if (inUser.length && !mine.some((s) => s.found.length)) return { state: 'yours', file: user, why: `the gate hook in ${user} is out of date (${inUser[0].wrong}); that file is for all your projects, so change it yourself: matcher ${JSON.stringify(MATCHER)}, command ${JSON.stringify(repaired(inUser[0], { root, home }))}` };

  // Replace our hook where it is, else add it to the project's settings.json. Other hooks are not touched.
  const target = mine.find((s) => s.found.length) || mine[0];
  const doc = target.doc;
  const old = target.found[0];
  const add = { matcher: MATCHER, hooks: [old ? { ...old.hook, command: repaired(old, { root, home }) } : { type: 'command', command: commandFor(GATE, { root, home }) }] };
  for (const x of target.found) x.group.hooks = x.group.hooks.filter((h) => h !== x.hook);
  const groups = ((doc.hooks && doc.hooks.PreToolUse) || []).filter((g) => g.hooks.length || !target.found.some((x) => x.group === g));
  doc.hooks = { ...doc.hooks, PreToolUse: [...groups, add] };
  return { state: 'change', file: target.file, why: old ? `replaces the gate hook that is there: ${old.wrong}` : null, add, text: render(doc, target.text) };
}

// Run the hook the way Claude Code does, on one call it must block and one it must let through.
// Nothing is created: the gate only reads the call.
function check({ root, home, file, env, blocked, allowed }) {
  const { doc } = readSettings(file);
  const [hit] = Object.keys(TOOLS).flatMap((t) => find(doc, TOOLS[t], { root, home })).filter((x) => !x.wrong);
  if (!hit) return { ok: false, ran: `looked for the hook in ${file}`, result: 'the hook is not there' };
  const run = (call) => spawnSync('sh', ['-c', hit.hook.command], { cwd: root, encoding: 'utf8', timeout: 30000, env: { ...env, HOME: home, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ cwd: root, hook_event_name: 'PreToolUse', ...call }) });
  const no = run(blocked), yes = run(allowed);
  const ok = no.status === 2 && yes.status === 0;
  return { ok, ran: 'the hook, on two made-up calls',
    result: ok ? 'a new task with no purpose was blocked, one with a purpose was let through' : `expected exit 2 and 0, got ${no.status} and ${yes.status}: ${`${no.stderr}${yes.stderr}`.trim().split('\n')[0]}` };
}

const entry = (at) => ({ matcher: MATCHER, hooks: [{ type: 'command', command: commandFor(GATE, at) }] });

if (require.main === module) console.log(JSON.stringify({ hooks: { PreToolUse: [entry({ root: process.cwd(), home: os.homedir() })] } }, null, 2));
module.exports = { plan, check, commandFor, readSettings, render, MATCHER };
