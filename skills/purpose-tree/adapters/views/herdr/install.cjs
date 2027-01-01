#!/usr/bin/env node
'use strict';
// install.cjs — put the purpose-tree panel into a running Herdr. Zero dependencies.
// Usage: node install.cjs [--layout NAME] [--lang en|zh-TW] [--demo en|zh-TW]
//   1. copies the mod to <herdr app folder>/mods/purpose-tree (refuses to replace a purpose-tree mod it did not install)
//   2. adds the panel to the layout's side panel (stack "panel-body", next to Files and Changes);
//      Herdr's own layouts are read-only, so a shipped one is cloned first as <name>-purpose-tree and switched to
//   3. makes the data folder <herdr app folder>/purpose-tree; --demo fills it with the demo projects
// The app folder is $HERDR_APP_HOME, else ~/.config/herdr-app. Herdr must be running (the clone and switch go through herdr-app).
// Exit 0 = installed, 1 = refused (checked before any write) or failed (a layout copy made by this run is removed).
// It never replaces a mod, a layout or a data file it did not write.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const HERE = __dirname;
const FROM = path.join(HERE, 'mods', 'purpose-tree'); // the folder shape herdr.dev/mods lists: RECIPE.md, preview.png, mods/<name>/
const FILES = ['main.js', 'logic.js', 'view-data.js', 'words.js', 'today.js', 'plugins.js', 'talk.js', 'mod.json', 'package.json', 'ring.svg', 'link.svg'];
const MARK = '.purpose-tree-install';
const MOD = 'purpose-tree';
const STACK = 'panel-body';
const LANGS = ['en', 'zh-TW'];

class Refused extends Error {}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, '');
    if (!['layout', 'lang', 'demo'].includes(k) || !argv[i].startsWith('--')) throw new Refused(`unknown argument ${argv[i]}`);
    if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Refused(`--${k} needs a value`);
    o[k] = argv[++i];
  }
  for (const k of ['lang', 'demo']) if (o[k] !== undefined && !LANGS.includes(o[k])) throw new Refused(`--${k} must be one of ${LANGS.join(', ')}`);
  return o;
}

// The block that shows the panel; props carry the language when it is not English.
const block = (lang) => ({ id: MOD, type: 'block', content: { mod: MOD, props: lang && lang !== 'en' ? { lang } : {} } });

const kids = (x) => (x && Array.isArray(x.children) ? x.children : []);
const isPanel = (x) => Boolean(x && x.id === MOD && x.content && x.content.mod === MOD);
const findPanel = (tree) => (isPanel(tree) ? tree : kids(tree).reduce((hit, c) => hit || findPanel(c), null));

// Add the panel to the layout tree's panel-body stack, or update it where it is. Returns the new tree, or throws when there is neither.
function addToLayout(tree, lang) {
  let found = false;
  const update = (x) => kids(x).forEach((c, i) => { if (isPanel(c)) { found = true; x.children[i] = block(lang); } else update(c); });
  const add = (x) => { if (x && x.id === STACK && Array.isArray(x.children)) { found = true; x.children.push(block(lang)); } else kids(x).forEach(add); };
  const out = JSON.parse(JSON.stringify(tree));
  update(out);
  if (!found) add(out);
  if (!found) throw new Refused(`the layout has no "${STACK}" stack (the side panel with Files and Changes); add {"id":"${MOD}","type":"block","content":{"mod":"${MOD}"}} where you want it`);
  return out;
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
// A mod folder that holds this panel: put there by this script, or copied from the Gallery (which leaves no mark).
function isOurs(dest) {
  if (fs.existsSync(path.join(dest, MARK))) return true;
  try { return readJson(path.join(dest, 'package.json')).name === readJson(path.join(FROM, 'package.json')).name; } catch { return false; }
}
// Refuse to overwrite someone else's purpose-tree mod.
function checkMod(app) {
  const dest = path.join(app, 'mods', MOD);
  if (fs.existsSync(dest) && !isOurs(dest)) throw new Refused(`${dest} exists and was not installed by this script; move it away first`);
  return dest;
}
function copyMod(app) {
  const dest = checkMod(app);
  fs.mkdirSync(dest, { recursive: true });
  for (const f of FILES) fs.copyFileSync(path.join(FROM, f), path.join(dest, f));
  fs.writeFileSync(path.join(dest, MARK), 'installed by purpose-tree adapters/views/herdr/install.cjs\n');
  return dest;
}

const appEnv = (app) => ({ ...process.env, HERDR_APP_HOME: app });
// The layout on the screen; asks the running Herdr.
function shownLayout(app, env = appEnv(app)) {
  try { return JSON.parse(execFileSync('herdr-app', ['status'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env, timeout: 20000 })).layout; } catch (e) { throw new Refused(`cannot ask Herdr (${String(e.message).split('\n')[0]}); is it running?`); }
}

// The file of a layout. Only a plain name, and only a file that is in the layouts folder: the install writes to it.
function layoutFile(app, name) {
  if (typeof name !== 'string' || !/^[^\p{C}/\\.-][^\p{C}/\\]*$/u.test(name)) throw new Refused(`${JSON.stringify(name)} is not a layout name: write it as in Herdr's layout picker, with no / or \\ and no . or - in front`);
  const dir = path.join(app, 'layouts'), file = path.join(dir, `${name}.json`);
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) return file;
  let to = null;
  try { to = fs.realpathSync(file); } catch { /* a link to nothing */ }
  if (!to || path.dirname(to) !== fs.realpathSync(dir)) throw new Refused(`the layout ${name} is a link to a file outside ${dir}; put the file itself there first`);
  return file;
}

// Which layout file gets the panel, and what it holds afterwards. Reads only, and throws Refused when it cannot be done.
// Herdr's own layouts are read-only: target is then a copy of `current` (clone: still to be made).
function planLayout(app, current, lang) {
  const file = (name) => layoutFile(app, name);
  if (!fs.existsSync(file(current))) throw new Refused(`no layout ${current} in ${app}/layouts`);
  const installedFile = path.join(app, 'installed.json');
  const installed = fs.existsSync(installedFile) ? readJson(installedFile) : {};
  const shipped = Boolean(installed[`layout:${current}`]) && !readJson(file(current)).cloned_from;
  const target = shipped ? `${current}-purpose-tree` : current;
  const reuse = shipped && fs.existsSync(file(target));
  if (reuse && readJson(file(target)).cloned_from?.name !== current) throw new Refused(`layout ${target} exists and is not a copy of ${current}; rename it first`);
  return { current, target, shipped, clone: shipped && !reuse, file: file(target), next: addToLayout(readJson(file(reuse || !shipped ? target : current)), lang) };
}

function main() {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
  const app = process.env.HERDR_APP_HOME || path.join(os.homedir(), '.config', 'herdr-app');
  const herdr = (...args) => execFileSync('herdr-app', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: appEnv(app) });
  try {
    if (!fs.existsSync(path.join(app, 'layouts'))) throw new Refused(`${app} is not a Herdr app folder (no layouts/); start Herdr once first`);
    checkMod(app);
    const shown = shownLayout(app);
    const lang = o.lang || o.demo;
    // Every check before the first write: the layout to edit, the copy it would replace, the data it would overwrite
    const { current, target, shipped, clone: cloned, file } = planLayout(app, o.layout ?? shown, lang);
    const data = path.join(app, MOD);
    const demo = o.demo ? fs.readdirSync(path.join(HERE, 'demo', o.demo)).filter((f) => f.endsWith('.json')) : [];
    for (const f of demo) {
      const there = path.join(data, f);
      if (fs.existsSync(there) && fs.readFileSync(there, 'utf8') !== fs.readFileSync(path.join(HERE, 'demo', o.demo, f), 'utf8')) throw new Refused(`${there} exists and is not the demo's; move it, or leave out --demo`);
    }

    if (cloned) herdr('do', 'layout.clone', JSON.stringify({ name: current, as: target }));
    try {
      const next = addToLayout(readJson(file), lang);
      copyMod(app);
      fs.mkdirSync(data, { recursive: true });
      for (const f of demo) fs.copyFileSync(path.join(HERE, 'demo', o.demo, f), path.join(data, f));
      fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
      if (target !== shown) herdr('do', 'layout.switch', JSON.stringify({ name: target }));
    } catch (e) {
      if (cloned) fs.rmSync(file, { force: true }); // the copy this run made, unused
      throw e;
    }
    const dest = path.join(app, 'mods', MOD);
    // Show it; a layout without these ids still has the panel, so a failure here is not an install failure.
    try { herdr('do', 'layout.show', JSON.stringify({ id: 'panel' })); herdr('do', 'layout.select', JSON.stringify({ stack: STACK, child: MOD })); } catch {}
    console.log(`mod: ${dest}\nlayout: ${target}${shipped ? ` (a copy of ${current}; switch back with the layout picker)` : ''}\ndata: ${data}${o.demo ? ` (demo, ${o.demo})` : ' (empty: write one view.cjs --json --all file per project)'}`);
  } catch (e) {
    console.error(e instanceof Refused ? e.message : `failed: ${String(e.message).split('\n')[0]}`);
    process.exit(1);
  }
}

if (require.main === module) main();
module.exports = { addToLayout, findPanel, planLayout, shownLayout, checkMod, copyMod, isOurs, MOD, STACK, FILES, FROM };
