'use strict';
// shell.cjs — the commands in a line of shell, so that a tracker can say which of them create a task.
// commandsIn(text, {cwd, env, home}) → [{ words, cwd, env }], in the order they are written; those inside $( ) too.
// Nothing is run. What cannot be known without running it is UNKNOWN in a word, and a cwd of null.
// Not a whole shell: a script in a file, sh -c "…" and an alias are not looked into. Text that is no shell is read as
// far as it goes, with no error: an agent's other commands must not stop here. Zero dependencies.
const fs = require('fs');
const path = require('path');

const UNKNOWN = '\0';
const RESERVED = new Set(['if', 'then', 'elif', 'else', 'do', 'while', 'until', '!', '{', 'time', 'command', 'exec', 'env', 'nohup', 'sudo']);
const ASSIGN = /^([A-Za-z_]\w*)=([\s\S]*)$/;

// at: { cwd, vars }, what holds where a command starts. One command → what holds after it.
function step(words, at, home, out) {
  const vars = { ...at.vars };
  let i = 0;
  let own = false;
  for (; i < words.length; i++) {
    const a = ASSIGN.exec(words[i]);
    if (a) { vars[a[1]] = a[2]; own = true; } else if (!RESERVED.has(words[i])) break;
  }
  const [name, ...args] = words.slice(i);
  if (name === undefined) return own ? { ...at, vars } : at;
  const set = (list) => { const v = { ...at.vars }; for (const [k, x] of list) v[k] = x; return { ...at, vars: v }; };
  if (['export', 'declare', 'typeset', 'local', 'readonly'].includes(name)) return set(args.map((x) => ASSIGN.exec(x)).filter(Boolean).map((a) => [a[1], a[2]]));
  if (name === 'for') return set([[args[0], UNKNOWN]]);
  if (['read', 'unset'].includes(name)) return set(args.map((x) => [x, UNKNOWN]));
  if (name === 'popd') return { ...at, cwd: null };
  if (name === 'cd' || name === 'pushd') {
    const to = args.find((x) => !/^-./.test(x)) || home;
    if (to === '-' || to.includes(UNKNOWN) || (at.cwd === null && !path.isAbsolute(to))) return { ...at, cwd: null };
    const dir = path.resolve(at.cwd || '/', to);
    return { ...at, cwd: fs.existsSync(dir) ? dir : null }; // not there yet: an earlier command makes it
  }
  out.push({ words: [name, ...args], cwd: at.cwd, env: vars });
  return at;
}

function commandsIn(text, { cwd, env = {}, home = '/' }) {
  const out = [];
  let i = 0;

  // After a "$", or at a "`": the value, with i behind it.
  function expand(at) {
    if (text[i] === '`') { i++; list('`', at); return UNKNOWN; }
    const rest = text.slice(i, i + 200);
    if (rest.startsWith('$((')) { const e = text.indexOf('))', i); i = e < 0 ? text.length : e + 2; return UNKNOWN; }
    if (rest.startsWith('$(')) { i += 2; list(')', at); return UNKNOWN; }
    const name = /^\$(?:\{(\w+)\}|([A-Za-z_]\w*))/.exec(rest);
    if (name) { i += name[0].length; const v = at.vars[name[1] || name[2]]; return typeof v === 'string' ? v : UNKNOWN; }
    if (rest.startsWith('${')) { const e = text.indexOf('}', i); i = e < 0 ? text.length : e + 1; return UNKNOWN; }
    if (/^\$[\d@*#?$!-]/.test(rest)) { i += 2; return UNKNOWN; }
    i++;
    return '$';
  }

  function double(at) {
    let v = '';
    for (i++; i < text.length && text[i] !== '"';) {
      if (text[i] === '\\' && /["\\$`\n]/.test(text[i + 1] || '')) { v += text[i + 1] === '\n' ? '' : text[i + 1]; i += 2; }
      else if (text[i] === '$' || text[i] === '`') v += expand(at);
      else v += text[i++];
    }
    i++;
    return v;
  }

  function single() {
    const e = text.indexOf("'", i + 1);
    const v = text.slice(i + 1, e < 0 ? text.length : e);
    i = e < 0 ? text.length : e + 1;
    return v;
  }

  // The commands up to `close`, which ends a $( ) or a ` `; null = to the end of the text.
  function list(close, from) {
    let at = from;
    const outer = []; // what held before each "(" that is open
    let words = [], w = null, redirect = false;
    let docs = []; // here-documents whose text starts on the next line
    const add = (s) => { w = (w === null ? '' : w) + s; };
    const endWord = () => { if (w === null) return; if (redirect) redirect = false; else words.push(w); w = null; };
    const endCommand = () => { endWord(); redirect = false; if (words.length) at = step(words, at, home, out); words = []; };
    while (i < text.length) {
      const c = text[i];
      if (c === ')' && outer.length) { endCommand(); at = outer.pop(); i++; }
      else if (c === close) { i++; break; }
      else if (c === '\\') { if (text[i + 1] !== '\n') add(text[i + 1] || ''); i += 2; }
      else if (c === "'") add(single());
      else if (c === '"') add(double(at));
      else if (c === '$' && text[i + 1] === "'") { i++; add(single()); }
      else if (c === '$' || c === '`') add(expand(at));
      else if (c === '#' && w === null) { const e = text.indexOf('\n', i); i = e < 0 ? text.length : e; }
      else if (c === '\n') {
        endCommand();
        i++;
        for (const d of docs) for (let more = true; more && i < text.length;) {
          const e = text.indexOf('\n', i);
          const line = text.slice(i, e < 0 ? text.length : e);
          more = (d.tabs ? line.replace(/^\t+/, '') : line) !== d.end;
          i = e < 0 ? text.length : e + 1;
        }
        docs = [];
      }
      else if (c === '<' || c === '>' || (c === '&' && text[i + 1] === '>')) {
        if (w !== null && /^\d+$/.test(w)) w = null; // the 2 of 2>
        endWord();
        const doc = /^<<(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([^\s;|&<>()'"]+))/.exec(text.slice(i, i + 200));
        if (doc && text[i + 2] !== '<') { docs.push({ tabs: Boolean(doc[1]), end: doc[2] || doc[3] || doc[4] || '' }); i += doc[0].length; }
        else if (text[i + 1] === '(') i++; // <( ): the "(" comes next
        else { i += /^(?:&>>?|<<<|[<>][<>&|]?)/.exec(text.slice(i, i + 3))[0].length; redirect = true; }
      }
      else if (c === '(') { endCommand(); outer.push(at); i++; }
      else if (/[;&|)]/.test(c)) { endCommand(); i++; }
      else if (/\s/.test(c)) { endWord(); i++; }
      else if (c === '~' && w === null && /^~(?:[/\s;&|)]|$)/.test(text.slice(i, i + 2))) { add(home); i++; }
      else { add(c); i++; }
    }
    endCommand();
  }

  list(null, { cwd, vars: env });
  return out;
}

module.exports = { UNKNOWN, commandsIn };
