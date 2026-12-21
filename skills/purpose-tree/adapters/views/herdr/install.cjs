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
const FILES = ['main.js', 'logic.js', 'view-data.js', 'words.js', 'today.js', 'plugins.js', 'mod.json', 'package.json', 'ring.svg', 'link.svg'];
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

// Add (or update) the panel in the layout tree's panel-body stack. Returns the new tree, or throws when there is no such stack.
function addToLayout(tree, lang) {
  let found = false;
  const walk = (x) => {
    if (!x || typeof x !== 'object') return;
    if (x.id === STACK && Array.isArray(x.children)) {
      found = true;
      const i = x.children.findIndex((c) => c && c.id === MOD);
      if (i >= 0) x.children[i] = block(lang); else x.children.push(block(lang));
      return;
    }
    for (const c of Array.isArray(x.children) ? x.children : []) walk(c);
  };
  const out = JSON.parse(JSON.stringify(tree));
  walk(out);
  if (!found) throw new Refused(`the layout has no "${STACK}" stack (the side panel with Files and Changes); add {"id":"${MOD}","type":"block","content":{"mod":"${MOD}"}} where you want it`);
  return out;
}

// Refuse to overwrite a purpose-tree mod this script did not put there.
function checkMod(app) {
  const dest = path.join(app, 'mods', MOD);
  if (fs.existsSync(dest) && !fs.existsSync(path.join(dest, MARK))) throw new Refused(`${dest} exists and was not installed by this script; move it away first`);
  return dest;
}
function copyMod(app) {
  const dest = checkMod(app);
  fs.mkdirSync(dest, { recursive: true });
  for (const f of FILES) fs.copyFileSync(path.join(HERE, f), path.join(dest, f));
  fs.writeFileSync(path.join(dest, MARK), 'installed by purpose-tree adapters/views/herdr/install.cjs\n');
  return dest;
}

function main() {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
  const app = process.env.HERDR_APP_HOME || path.join(os.homedir(), '.config', 'herdr-app');
  const herdr = (...args) => execFileSync('herdr-app', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HERDR_APP_HOME: app } });
  try {
    if (!fs.existsSync(path.join(app, 'layouts'))) throw new Refused(`${app} is not a Herdr app folder (no layouts/); start Herdr once first`);
    checkMod(app);
    let status;
    try { status = JSON.parse(herdr('status')); } catch (e) { throw new Refused(`cannot ask Herdr (${String(e.message).split('\n')[0]}); is it running?`); }
    const current = o.layout || status.layout;
    const file = (name) => path.join(app, 'layouts', `${name}.json`);
    if (!fs.existsSync(file(current))) throw new Refused(`no layout ${current} in ${app}/layouts`);
    const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
    const installedFile = path.join(app, 'installed.json');
    const installed = fs.existsSync(installedFile) ? readJson(installedFile) : {};
    const shipped = Boolean(installed[`layout:${current}`]) && !readJson(file(current)).cloned_from;
    const target = shipped ? `${current}-purpose-tree` : current;
    const lang = o.lang || o.demo;
    // Every check before the first write: the layout to edit, the copy it would replace, the data it would overwrite
    const reuse = shipped && fs.existsSync(file(target));
    if (reuse && readJson(file(target)).cloned_from?.name !== current) throw new Refused(`layout ${target} exists and is not a copy of ${current}; rename it first`);
    addToLayout(readJson(file(reuse || !shipped ? target : current)), lang);
    const data = path.join(app, MOD);
    const demo = o.demo ? fs.readdirSync(path.join(HERE, 'demo', o.demo)).filter((f) => f.endsWith('.json')) : [];
    for (const f of demo) {
      const there = path.join(data, f);
      if (fs.existsSync(there) && fs.readFileSync(there, 'utf8') !== fs.readFileSync(path.join(HERE, 'demo', o.demo, f), 'utf8')) throw new Refused(`${there} exists and is not the demo's; move it, or leave out --demo`);
    }

    const cloned = shipped && !reuse;
    if (cloned) herdr('do', 'layout.clone', JSON.stringify({ name: current, as: target }));
    try {
      const next = addToLayout(readJson(file(target)), lang);
      copyMod(app);
      fs.mkdirSync(data, { recursive: true });
      for (const f of demo) fs.copyFileSync(path.join(HERE, 'demo', o.demo, f), path.join(data, f));
      fs.writeFileSync(file(target), JSON.stringify(next, null, 2) + '\n');
      if (target !== status.layout) herdr('do', 'layout.switch', JSON.stringify({ name: target }));
    } catch (e) {
      if (cloned) fs.rmSync(file(target), { force: true }); // the copy this run made, unused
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
module.exports = { addToLayout, checkMod, copyMod, MOD, STACK, FILES };
