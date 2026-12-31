'use strict';
// setup.cjs — what the panel needs for one project: the mod (install.cjs) and a job that runs refresh.cjs
// every 15 minutes. On macOS the job is a LaunchAgent of its own; elsewhere the caller gives the human the
// cron line. planPanel() and planFeed() read only. Zero dependencies.
// A record in ~/.config/purpose-tree/panel/<name>.json says which repo a data file belongs to, so a file
// another program writes, or another repo's, is never replaced. It also says where the skills are: that is how the
// panel finds the program that records an answer, without believing a data file about what to run.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { createHash } = require('crypto');
const { FILES, FROM, MOD, isOurs, addToLayout, findPanel, planLayout, shownLayout, copyMod } = require('./install.cjs');

const SKILLS = path.join(__dirname, '..', '..', '..', '..');
const EVERY_MINUTES = 15;
const DAY = 24 * 60 * 60 * 1000;
const appOf = (env) => env.HERDR_APP_HOME || path.join(env.HOME, '.config', 'herdr-app');
const recordsOf = (env) => path.join(env.HOME, '.config', 'purpose-tree', 'panel');
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const hash = (s) => createHash('sha256').update(s).digest('hex');
const listJson =(d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.json')) : []);

// → { state: 'no_herdr' | 'foreign' | 'blocked' | 'already' | 'install' | 'update', dest, what?, text?, … }.
// what = the change in words, text = what else must be the same for a consent to hold.
// Installed once, an update replaces the panel's own files; a layout is changed only to get the panel or its language.
function planPanel({ env, lang }) {
  const app = appOf(env);
  const dest = path.join(app, 'mods', MOD);
  if (!fs.existsSync(path.join(app, 'layouts'))) return { state: 'no_herdr', dest };
  if (fs.existsSync(dest) && !isOurs(dest)) return { state: 'foreign', dest };
  const inWords = lang === 'zh-TW' ? ', in Traditional Chinese' : lang ? ', in English' : '';
  const shown = () => shownLayout(app, { ...env, HERDR_APP_HOME: app });

  const has = listJson(path.join(app, 'layouts')).map((f) => ({ name: f.slice(0, -5), file: path.join(app, 'layouts', f), tree: readJson(path.join(app, 'layouts', f)) }))
    .map((l) => ({ ...l, panel: findPanel(l.tree) })).filter((l) => l.panel);
  if (!has.length) {
    let l;
    try { l = planLayout(app, shown(), lang); } catch (e) { return { state: 'blocked', dest, why: `${e.message}. Start Herdr if it is not running, then run the setup again` }; }
    const where = !l.shipped ? `add it to your layout ${l.current} (one block in its side panel; the rest stays)`
      : `${l.clone ? 'make' : 'use'} ${l.target}, a copy of the layout ${l.current} with the panel in it, and switch to it (${l.current} stays as it is)`;
    return { state: 'install', dest, layout: l.current, lang, what: `install the panel in ${dest}${inWords}; ${where}`, text: JSON.stringify(l.next) };
  }
  const names = has.map((l) => l.name);
  const files = FILES.every((f) => fs.existsSync(path.join(dest, f)) && fs.readFileSync(path.join(dest, f)).equals(fs.readFileSync(path.join(FROM, f))));
  const relang = has.filter((l) => lang && ((l.panel.content.props && l.panel.content.props.lang) || 'en') !== lang);
  if (files && !relang.length) {
    let now = null;
    try { now = shown(); } catch { /* not running: which layout is shown does not matter then */ }
    return { state: 'already', dest, detail: `${dest}: the files are this version's, and the panel is in the Herdr layout ${names.join(', ')}${now && !names.includes(now) ? `. You are in the layout ${now}, which does not have it: change with Herdr's layout picker` : ''}` };
  }
  return { state: 'update', dest, lang, relang, what: [files ? null : `update the panel's files in ${dest}`, relang.length ? `set its language in the layout ${relang.map((l) => l.name).join(', ')}${inWords}` : null].filter(Boolean).join('; '), text: JSON.stringify(relang.map((l) => l.tree)) };
}

function applyPanel(p, env) {
  if (p.state === 'update') {
    copyMod(appOf(env));
    for (const l of p.relang) fs.writeFileSync(l.file, JSON.stringify(addToLayout(l.tree, p.lang), null, 2) + '\n');
    return { ok: true };
  }
  const r = spawnSync(process.execPath, [path.join(__dirname, 'install.cjs'), '--layout', p.layout, ...(p.lang ? ['--lang', p.lang] : [])], { env, encoding: 'utf8' });
  return { ok: r.status === 0, said: (r.status === 0 ? r.stdout : r.stderr).trim() };
}

function recordFor(root, env) {
  const dir = recordsOf(env);
  const f = listJson(dir).filter((x) => !x.endsWith('.tasks.json')).find((x) => (readJson(path.join(dir, x)) || {}).repo === root);
  return f ? f.slice(0, -5) : null;
}

// A data file of this tree that something else keeps (a job set up by hand): it holds mostly the same nodes, and no record names it.
function fedByOther({ env, nodes = [] }) {
  const dir = path.join(appOf(env), MOD);
  if (nodes.length < 2) return null;
  for (const f of listJson(dir)) {
    if (readJson(path.join(recordsOf(env), f))) continue;
    const doc = readJson(path.join(dir, f));
    const ids = doc && Array.isArray(doc.nodes) ? doc.nodes.map((n) => n && n.id) : [];
    if (ids.filter((id) => nodes.includes(id)).length * 2 > Math.max(ids.length, nodes.length)) return path.join(dir, f);
  }
  return null;
}

// The node the job already uses while it is there, so that another shell plans the same job. Else the first on PATH,
// not process.execPath: that one is the versioned path behind a link, gone after an upgrade. fnm's per-shell
// folder is gone sooner still.
function nodeFor(env, kept) {
  if (kept && fs.existsSync(kept)) return kept;
  for (const d of String(env.PATH || '').split(path.delimiter)) if (path.isAbsolute(d) && !d.includes('fnm_multishells') && fs.existsSync(path.join(d, 'node'))) return path.join(d, 'node');
  return process.execPath;
}
// A login shell, so the job reads the key from the human's own shell profile and it is written nowhere else.
const loginShell = (env) => (/\/(zsh|bash|sh)$/.test(env.SHELL || '') ? env.SHELL : '/bin/sh');
const profileFor = (env) => ({ zsh: '~/.zshenv', bash: '~/.bash_profile', sh: '~/.profile' })[path.basename(loginShell(env))];

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function plist(label, args, log) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${xml(label)}</string>
  <key>ProgramArguments</key>
  <array>
${args.map((a) => `    <string>${xml(a)}</string>`).join('\n')}
  </array>
  <key>StartInterval</key><integer>${EVERY_MINUTES * 60}</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`;
}
const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

const NAME = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u;
const validName = (n) => NAME.test(n) && n !== 'projects' && !n.endsWith('.tasks'); // projects.json is the panel's own config

// The data file of one project and the job that keeps it fresh.
// → { state: 'already' | 'change' | 'blocked' | 'manual' | 'other', name, out, mine, … }; manual = no LaunchAgents here,
// `cron` is the line; other = something else writes this project's file; mine = this setup made it.
function planFeed({ root, env, name, nodes, platform = process.platform }) {
  const recorded = recordFor(root, env);
  const other = !name && !recorded && fedByOther({ env, nodes });
  if (other) {
    const at = fs.statSync(other).mtime;
    return { state: 'other', name: path.basename(other, '.json'), out: other, old: Date.now() - at > DAY, written: at.toISOString() };
  }
  const n = name || recorded || path.basename(root).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[._-]+/, '');
  if (!validName(n)) return { state: 'blocked', name: n, why: `"${n}" cannot name the project's data file; pass --name <name>` };
  const out = path.join(appOf(env), MOD, `${n}.json`);
  const record = path.join(recordsOf(env), `${n}.json`);
  const tasks = path.join(recordsOf(env), `${n}.tasks.json`);
  const known = readJson(record) || {};
  const owner = known.repo;
  if (owner && owner !== root && fs.existsSync(owner)) return { state: 'blocked', name: n, out, why: `the panel already shows another project as "${n}" (${owner}); pass --name <other name>` };
  if (!owner && fs.existsSync(out)) return { state: 'blocked', name: n, out, why: `${out} is there and was not written by this setup. If something else keeps it fresh, nothing is left to do; else move it away, or pass --name <other name>` };
  const node = nodeFor(env, owner === root && known.node);
  const args = [loginShell(env), '-lc', 'exec "$0" "$@"', node, path.join(__dirname, 'refresh.cjs'), '--repo', root, '--out', out, '--tasks', tasks];
  const base = { name: n, out, record, args, root, node, mine: owner === root, recorded: owner === root && known.skills === SKILLS };
  // cron reads a bare % as the end of the command, inside quotes too.
  if (platform !== 'darwin') return { ...base, state: 'manual', cron: `*/${EVERY_MINUTES} * * * * ${args.map(quote).join(' ').replace(/%/g, '\\%')}` };
  const label = `${MOD}.${n}`;
  const file = path.join(env.HOME, 'Library', 'LaunchAgents', `${label}.plist`);
  const text = plist(label, args, path.join(recordsOf(env), `${n}.log`));
  const target = `gui/${process.getuid()}/${label}`;
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (old !== null && old !== text && !(owner === root && known.job === hash(old))) return { ...base, state: 'blocked', why: `${file} is there and is not the job this setup wrote, or was changed since; it was left as it is. Move it away, or pass --name <other name>` };
  const loaded = spawnSync('launchctl', ['print', target], { env, stdio: 'ignore' }).status === 0;
  const kept = old === text && loaded && fs.existsSync(out); // the job is as it should be
  return { ...base, state: kept && base.recorded ? 'already' : 'change', kept, label, file, text, old, loaded, target };
}

// One run with the bare environment a background job gets, not this shell's: it shows whether the job sees the key.
function runOnce(p, env) {
  const bare = { HOME: env.HOME, USER: env.USER || '', LOGNAME: env.USER || '', SHELL: loginShell(env), PATH: '/usr/bin:/bin:/usr/sbin:/sbin', ...(env.TMPDIR ? { TMPDIR: env.TMPDIR } : {}) };
  const r = spawnSync(p.args[0], p.args.slice(1), { env: bare, encoding: 'utf8', timeout: 120000 });
  return { code: r.status, error: String(r.stderr || (r.error && r.error.message) || '').trim().split('\n').pop().replace(/^\d{4}-\S+Z /, '') };
}

// The record is written last: it says the job is there.
function applyFeed(p, env) {
  fs.mkdirSync(path.dirname(p.out), { recursive: true });
  fs.mkdirSync(path.dirname(p.record), { recursive: true });
  const done = () => { fs.writeFileSync(p.record, JSON.stringify({ repo: p.root, node: p.node, skills: SKILLS, ...(p.text ? { job: hash(p.text) } : {}) }) + '\n'); return { ok: true }; };
  if (p.state === 'manual' || p.kept) return done();
  const ctl = (...a) => spawnSync('launchctl', a, { env, encoding: 'utf8' });
  const load = () => {
    let r;
    // bootout returns before a running job has ended, and until then bootstrap is refused.
    for (let i = 0; i < (p.loaded ? 5 : 1); i++) {
      if (i) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
      r = ctl('bootstrap', p.target.split('/').slice(0, 2).join('/'), p.file);
      if (r.status === 0) break;
    }
    return r;
  };
  fs.mkdirSync(path.dirname(p.file), { recursive: true });
  if (p.loaded) ctl('bootout', p.target);
  fs.writeFileSync(p.file, p.text);
  const r = load();
  if (r.status === 0) return done();
  if (p.old === null) fs.rmSync(p.file); // not a job file that starts at the next login unseen
  else { fs.writeFileSync(p.file, p.old); if (p.loaded) load(); }
  return { ok: false, said: `launchctl could not load the job (exit ${r.status}${r.stderr ? `: ${r.stderr.trim().split('\n')[0]}` : ''})` };
}

module.exports = { planPanel, applyPanel, planFeed, applyFeed, runOnce, nodeFor, validName, profileFor, EVERY_MINUTES };
