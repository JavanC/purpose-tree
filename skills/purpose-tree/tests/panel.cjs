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
const STUB = { View: 'class View {}', theme: 'const theme = () => new Proxy({}, { get: (_, k) => (k === "blocked" ? "#ff0000" : "#101010") });', props: 'const props = () => null;', shared: 'const shared = () => undefined;', home: 'const home = () => "/h";', spaces: 'const spaces = () => [];' };
const flat = (el) => [el, ...(el?.kids ?? []).flatMap(flat)];
async function panel(docs, cards) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-panel-'));
  for (const f of fs.readdirSync(PANEL)) if (/\.js$|^package\.json$/.test(f)) fs.copyFileSync(path.join(PANEL, f), path.join(dir, f));
  for (const [, names, from] of main().matchAll(/^import \{([^}]+)\} from "([^."][^"]*)";$/gm)) {
    const at = path.join(dir, 'node_modules', from);
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, 'package.json'), '{"type":"module","main":"index.js"}');
    fs.writeFileSync(path.join(at, 'index.js'), ELEMENT + names.split(',').map((n) => n.trim()).map((n) => `export ${STUB[n] ?? `const ${n} = () => element();`}`).join('\n'));
  }
  const p = new (await import(path.join(dir, 'main.js'))).default();
  const scroll = () => ({ asked: [], scroll_to_item(i) { this.asked.push(i); } });
  Object.assign(p, { listScroll: scroll(), looseScroll: scroll(), panel: { tabNames: {}, personalSpaces: [] }, today: { items: [] }, pending: {}, viewCards: [], taking: [], busy: {}, failed: {}, said: {}, drafts: {}, asking: null, hint: '', spaceMap: {}, colorMap: {}, colorKept: {} });
  return Object.assign(p, { projects: Object.keys(docs), docs: Object.fromEntries(Object.entries(docs).map(([k, d]) => [k, { doc: d }])),
    views: {}, collapsed: {}, hideEmpty: {}, tkOpen: {}, order: {}, tabs: {}, open: '', cur: '', sel: null, looseSel: null,
    names: new Map(), todayById: new Map(), openCards: () => cards, inTab: () => true, projFlag: () => true, save() {} });
}

module.exports = { PANEL, main, flat, panel };
