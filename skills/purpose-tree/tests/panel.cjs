'use strict';
// The herdr panel's own methods, run outside Herdr: main.js with stand-ins for Herdr's modules. An element remembers its
// children (`kids`) and the arguments each builder method got (`args`).
const fs = require('fs');
const os = require('os');
const path = require('path');

const PANEL = path.join(__dirname, '..', 'adapters', 'views', 'herdr', 'mods', 'purpose-tree');
const main = () => fs.readFileSync(path.join(PANEL, 'main.js'), 'utf8');

const ELEMENT = `const element = () => { const kids = [], args = {}; const el = new Proxy({}, { get: (_, k) => k === 'kids' ? kids : k === 'args' ? args : typeof k === 'symbol' ? undefined
  : k === 'when' ? (c, f) => (c && f(el), el) : k === 'child' ? (x) => (kids.push(x), el) : k === 'children' ? (xs) => (kids.push(...xs), el) : (...a) => (args[k] = a, el) }); return el; };\n`;
const STUB = { View: 'class View {}', theme: 'const theme = () => new Proxy({}, { get: (_, k) => (k === "blocked" ? "#ff0000" : "#101010") });', props: 'const props = () => globalThis.HERDR?.props ?? null;', shared: 'const shared = () => undefined;', home: 'const home = () => "/h";', spaces: 'const spaces = () => globalThis.HERDR?.spaces ?? [];',
  appHome: 'const appHome = () => "/app";', watchFolder: 'const watchFolder = () => new Promise(() => {});', readTextFile: 'const readTextFile = async (f) => globalThis.HERDR.files[f.split("/").pop()] ?? null;',
  exec: 'const exec = async (command, args) => { if (command === "ls") return { code: 0, stdout: Object.keys(globalThis.HERDR.files).join("\\n"), stderr: "" }; globalThis.HERDR.calls?.push(["exec", command, args]); return globalThis.HERDR.result ?? { code: 0, stdout: "", stderr: "" }; };',
  run: 'const run = (name, args) => { globalThis.HERDR.calls?.push(["run", name, args]); };',
  agents: 'const agents = () => globalThis.HERDR?.agents ?? [];', focused: 'const focused = () => globalThis.HERDR?.focused ?? null;',
  nextCommand: 'const nextCommand = (() => { let asked = false; return async () => { if (!asked && globalThis.HERDR?.command) { asked = true; return globalThis.HERDR.command; } return new Promise(() => {}); }; })();',
  ScrollHandle: 'const ScrollHandle = { new: () => ({ scroll_to_item() {} }) };', InputState: 'const InputState = { new: () => ({ on() {}, value: () => "", set_value() {}, focus() {} }) };' };
const flat = (el) => [el, ...(el?.kids ?? []).flatMap(flat)];
// What an older Herdr does not have; `missing` leaves some of these out of its module
const NEWER = ['agents', 'focused', 'nextCommand'];
async function load(missing = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-panel-'));
  for (const f of fs.readdirSync(PANEL)) if (/\.js$|^package\.json$/.test(f)) fs.copyFileSync(path.join(PANEL, f), path.join(dir, f));
  for (const [, names, from] of main().matchAll(/^import \{([^}]+)\} from "([^."][^"]*)";$/gm)) {
    const at = path.join(dir, 'node_modules', from);
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, 'package.json'), '{"type":"module","main":"index.js"}');
    const given = [...new Set([...names.split(',').map((n) => n.trim()), ...(from === 'herdr' ? NEWER : [])])].filter((n) => !missing.includes(n));
    fs.writeFileSync(path.join(at, 'index.js'), ELEMENT + given.map((n) =>`export ${STUB[n] ?? `const ${n} = () => element();`}`).join('\n'));
  }
  return new (await import(path.join(dir, 'main.js'))).default();
}

// The panel with trees and cards put in by hand.
async function panel(docs, cards, missing) {
  const p = await load(missing);
  const scroll = () => ({ asked: [], scroll_to_item(i) { this.asked.push(i); } });
  Object.assign(p, { listScroll: scroll(), looseScroll: scroll(), panel: { tabNames: {}, personalSpaces: [] }, today: { items: [] }, pending: {}, viewCards: [], taking: [], busy: {}, failed: {}, said: {}, drafts: {}, asking: null, hint: '', spaceMap: {}, colorMap: {}, colorKept: {} });
  return Object.assign(p, { projects: Object.keys(docs), docs: Object.fromEntries(Object.entries(docs).map(([k, d]) => [k, { doc: d }])),
    sid: '', views: {}, order: {}, tabs: {}, open: '', cur: '', sel: null, looseSel: null,
    names: new Map(), todayById: new Map(), openCards: () => cards, inTab: () => true, projFlag: () => true, save() {} });
}

// The panel as Herdr starts it: its own init() and load(). `host` = { spaces, files, store, props }: what Herdr answers, and
// what the panel saved. Opening again with the same host is a restart.
async function open(host) {
  globalThis.HERDR = host;
  globalThis.localStorage = { getItem: (k) => host.store[k] ?? null, setItem: (k, v) => { host.store[k] = String(v); } };
  const p = await load(host.missing);
  await new Promise((drawn) => {
    // Only zero-delay timers run by themselves; a test runs the periodic ones from host.every
    host.every = [];
    host.cx = { notify: drawn, timer: { after(ms, f) { if (ms === 0) f(host.cx); }, every(ms, f) { host.every.push(() => f(host.cx)); } }, spawn: (f) => { f(host.cx); } };
    const cx = host.cx;
    p.init(null, cx);
  });
  return p;
}

module.exports = { PANEL, main, flat, panel, open };
