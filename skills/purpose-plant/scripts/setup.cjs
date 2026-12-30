#!/usr/bin/env node
'use strict';
// setup.cjs — what comes after the tree: the task tracker, the gate against tasks with no purpose, the panel.
// Usage: setup.cjs status                         what is set up here; reads local files only
//        setup.cjs projects --tracker linear      the project names the key can see
//        setup.cjs plan  [options]                every change it would make; writes nothing
//        setup.cjs apply [options] --plan ID      makes the changes of that plan, then checks each part
//   --tracker X      where the tasks are: one of the `trackers` status lists, or none (left out: what the project has)
//   --project X      Linear: the project's name; Asana: its link; another tracker: what its README says
//   --team KEY       Linear, a project in several teams: whose labels (or "workspace")
//   --label-group X  Linear: the label group, Asana: the field (left out: Purpose)
//   --rename old=new a purpose has a new id in the tree: its label is renamed, and its tasks keep it (may be repeated)
//   --remove id      a purpose left the tree: its label is removed, if no task has it (may be repeated)
//   --gate           block a new task that names no purpose (Claude Code)
//   --remind         tell an agent that starts which answers no agent has taken yet (Claude Code)
//   --panel          the Herdr panel, kept fresh, and the agents in Herdr told when a decision is answered;
//                    --lang en|zh-TW, --name X (the project's name in it)
//   --no-gate, --no-remind, --no-panel   leave that part as it is, also when it is out of date (left out: it is repaired)
// Same options for plan and apply. apply refuses when the changes are no longer the ones plan showed.
// Run again at any time: what is set up is left alone and reported as `already`.
// Never touches the tree. A key is read from the environment only, and never printed or written.
// Exit 0 = done, 1 = bad input, or a part asked for is blocked or failed (the report says which), 2 = no tree, 4 = tree unparseable.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHash } = require('crypto');

const SKILLS = path.join(__dirname, '..', '..');
for (const s of ['purpose-tree', 'purpose-work', 'purpose-decide']) {
  if (!fs.existsSync(path.join(SKILLS, s, 'SKILL.md'))) { console.error(`${s} skill not found next to purpose-plant. Install it: npx skills add JavanC/purpose-tree`); process.exit(1); }
}
const lib = path.join(SKILLS, 'purpose-tree', 'scripts');
const { locate } = require(path.join(lib, 'locate.cjs'));
const { parseYaml } = require(path.join(lib, 'validate.cjs'));
const { collectNodes } = require(path.join(lib, 'tree.cjs'));
const TRACKERS = path.join(SKILLS, 'purpose-work', 'adapters', 'trackers');
const { CONFIG_FILE, KINDS, createTools, loadConfig } = require(path.join(TRACKERS, 'common.cjs'));
const gate = require(path.join(SKILLS, 'purpose-work', 'adapters', 'gates', 'claude-code', 'install.cjs'));
const panel = require(path.join(SKILLS, 'purpose-tree', 'adapters', 'views', 'herdr', 'setup.cjs'));

const reminder = require(path.join(SKILLS, 'purpose-decide', 'scripts', 'remind.cjs'));
const notifier = require(path.join(SKILLS, 'purpose-decide', 'scripts', 'notify.cjs'));
const NOTIFY_HERDR = path.join(SKILLS, 'purpose-decide', 'scripts', 'notify-herdr.cjs');

const setupOf = (kind) => { const f = path.join(TRACKERS, kind, 'setup.cjs'); return fs.existsSync(f) ? require(f) : null; };
const VALUES = { tracker: 'tracker', project: 'project', team: 'team', 'label-group': 'labelGroup', lang: 'lang', name: 'name', plan: 'plan' };
const EDITS = ['rename', 'remove'];
const FLAGS = ['gate', 'remind', 'panel'];
const VIEW = path.join(SKILLS, 'purpose-tree', 'adapters', 'views', 'cli', 'view.cjs');

class BadInput extends Error {}
function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].startsWith('--') ? argv[i].slice(2) : null;
    if (FLAGS.includes(k)) { o[k] = true; continue; }
    if (k && k.startsWith('no-') && FLAGS.includes(k.slice(3))) { o[k.slice(3)] = false; continue; }
    if (!k || !(Object.hasOwn(VALUES, k) || EDITS.includes(k))) throw new BadInput(`unknown argument ${argv[i]}`);
    if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new BadInput(`--${k} needs a value`);
    const v = argv[++i];
    if (!EDITS.includes(k)) { o[VALUES[k]] = v; continue; }
    if (k === 'rename' && !/^[^=]+=[^=]+$/.test(v)) throw new BadInput('--rename takes old=new, two purpose ids');
    (o[k] = o[k] || []).push(k === 'rename' ? v.split('=') : v);
  }
  if (o.tracker && ![...KINDS, 'none'].includes(o.tracker)) throw new BadInput(`--tracker must be one of ${KINDS.join(', ')}, none`);
  if (o.lang && !['en', 'zh-TW'].includes(o.lang)) throw new BadInput('--lang must be en or zh-TW');
  if (o.name && !panel.validName(o.name)) throw new BadInput('--name takes letters, digits, ".", "_" and "-", and not "projects"');
  return o;
}

const version = () => (fs.readFileSync(path.join(__dirname, '..', 'SKILL.md'), 'utf8').split(/^---$/m)[1].match(/^ {2}version: "(.+)"$/m) || [])[1] || 'unknown';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keyHelp = (name, env, why) => `${why}: set ${name} yourself, not in this chat. Add the line  export ${name}=…  to ${panel.profileFor(env)} (a background job reads that file too), open a new terminal, and run /pt-plant again`;

// A label of a purpose that is no longer in the tree. Only the human knows what became of the purpose.
function leftoverHelp({ name, node, tasks }) {
  const n = tasks && tasks.length;
  const on = tasks === null ? 'its tasks could not be read' : !n ? 'no task has it' : `${n} task${n === 1 ? '' : 's'}: ${tasks.slice(0, 20).join('; ')}${n > 20 ? `; and ${n - 20} more` : ''}`;
  return `"${name}" is for a purpose that is not in the tree (${on}). Renamed there: run plan with --rename ${node}=<new id>. Gone: ${n ? 'give those tasks another purpose, then ' : ''}--remove ${node}. Or leave it`;
}

// Everything about this project, and what would change. Reads only (Linear and Asana too).
async function look(ctx, o) {
  const { root, env, nodes } = ctx;
  const home = env.HOME;
  const steps = []; // {step, state, detail?, change?, ...}; state: change | already | not_set_up | yours_to_do | blocked
  const file = path.join(root, CONFIG_FILE);

  // --- the tracker: its labels, then the config
  let config = null, configError = null;
  try { config = loadConfig(root); } catch (e) { configError = `${CONFIG_FILE}: ${e.message}. Nothing was changed in it; fix it or move it away, then run the setup again`; }
  const kind = o.tracker || (config && config.tracker) || null;
  const edits = Boolean(o.rename || o.remove);
  if (edits && !configError && (!kind || kind === 'none')) steps.push({ step: 'labels', state: 'blocked', detail: '--rename and --remove change labels in a task tracker, and there is none here' });
  let tracker = null; // { kind, module, plan }
  if (configError) steps.push({ step: 'tracker', state: 'blocked', detail: configError });
  else if (!kind || kind === 'none') steps.push({ step: 'tracker', state: 'not_set_up', detail: config ? `${CONFIG_FILE} (${config.tracker}) is there and was left as it is` : 'no task tool; /pt-grow keeps the tasks in purpose-tree.work.yaml' });
  else if (!KINDS.includes(kind)) steps.push({ step: 'tracker', state: 'blocked', detail: `${CONFIG_FILE} names an unknown tracker "${kind}" (${KINDS.join(', ')})` });
  else {
    const mod = setupOf(kind);
    try {
      const p = { edit: [], leftover: [], unlisted: [], ...(mod ? await mod.plan({ config: config || {}, opts: o, nodes, env, fetch: globalThis.fetch }) : { config: { ...config, tracker: kind }, create: [] }) };
      tracker = { kind, mod, plan: p };
      if (mod) {
        const keyName = mod.keyEnv(config || {});
        const what = 'labels'; // in every tracker: apply() does what this step lists
        const renames = p.edit.filter((e) => e.op === 'rename'), removes = p.edit.filter((e) => e.op === 'remove');
        const verbs = [p.create.length && 'create', renames.length && 'rename', removes.length && 'remove'].filter(Boolean);
        if (verbs.length) steps.push({ step: what, state: 'change', change: { what: `${verbs.join(', ')} in ${p.where}`,
          ...(p.create.length ? { create: p.create.map((c) => (mod.describe ? mod.describe(c) : c.name)) } : {}),
          ...(renames.length ? { rename: renames.map((e) => ({ from: e.name, to: e.to, tasks: e.tasks })) } : {}),
          ...(removes.length ? { remove: removes.map((e) => e.name) } : {}) } });
        else if (!env[keyName]) steps.push({ step: what, state: 'yours_to_do', detail: `${edits ? 'Nothing was renamed or removed. ' : ''}${p.yours ? `${p.yours}. ` : ''}${keyHelp(keyName, env, 'No key in this shell')}` });
        else if (p.yours) steps.push({ step: what, state: 'yours_to_do', detail: p.yours });
        else steps.push({ step: what, state: 'already', detail: `one for each of the ${nodes.length} purposes` });
        if (p.leftover.length) steps.push({ step: 'old_labels', state: 'yours_to_do', detail: p.leftover.map(leftoverHelp).join('. ') });
        if (p.unlisted.length) steps.push({ step: 'unlisted_labels', state: 'yours_to_do', detail: `${CONFIG_FILE} does not list ${p.unlisted.map((n) => `"${n}"`).join(', ')}, so it was left as it is. If it is this project's, change it in the tracker; if not, there is nothing to do` });
      } else if (edits) steps.push({ step: 'labels', state: 'blocked', detail: `--rename and --remove do nothing with ${kind}: the setup does not keep its labels` });
      // The ids of labels still to be made are not known yet: they are added when the labels are there.
      const grows = p.create.some((c) => c.node);
      if (same(p.config, config) && !grows) steps.push({ step: 'tracker', state: 'already', detail: `${CONFIG_FILE}: ${kind}` });
      else steps.push({ step: 'tracker', state: 'change', change: { what: `${fs.existsSync(file) ? 'change' : 'write'} ${CONFIG_FILE}${grows ? ', and add the ids of the new labels to it' : ''}`, file, before: config, after: p.config } });
    } catch (e) { steps.push({ step: 'tracker', state: 'blocked', detail: e.message }); }
  }

  // --- the gate
  const now = tracker || (!configError && config && KINDS.includes(config.tracker) && kind !== 'none' ? { kind: config.tracker } : null);
  if (o.gate === false) steps.push({ step: 'gate', state: 'not_set_up', detail: LEFT });
  else if (!o.gate && !now) steps.push({ step: 'gate', state: configError && o.gate ? 'blocked' : 'not_set_up' });
  else if (configError || (kind && kind !== 'none' && !tracker)) steps.push({ step: 'gate', state: o.gate ? 'blocked' : 'not_set_up', detail: 'it reads the tracker config, which is blocked' });
  else if (!now || !createTools(now.kind).length) steps.push({ step: 'gate', state: 'not_set_up', detail: 'it guards the tools that create a task in a tracker; there are none here' });
  else {
    try {
      const g = gate.plan({ root, home, tracker: now.kind });
      if (g.state === 'already') steps.push({ step: 'gate', state: 'already', detail: g.file, file: g.file });
      else if (!o.gate && !g.why) steps.push({ step: 'gate', state: 'not_set_up' });
      else if (g.state === 'yours') steps.push({ step: 'gate', state: 'yours_to_do', detail: g.why });
      else steps.push({ step: 'gate', state: 'change', file: g.file, text: g.text, change: { what: `add ${Array.isArray(g.add) ? `${g.add.length} hooks` : 'one hook'} to ${path.relative(root, g.file)}; the rest of the file stays${g.why ? ` (${g.why})` : ''}`, file: g.file, add: g.add } });
    } catch (e) { steps.push({ step: 'gate', state: o.gate ? 'blocked' : 'not_set_up', detail: e.message }); }
  }

  // --- the reminder
  if (o.remind === false) steps.push({ step: 'reminder', state: 'not_set_up', detail: LEFT });
  else {
    try {
      const r = reminder.plan({ root, home });
      if (r.state === 'already') steps.push({ step: 'reminder', state: 'already', detail: r.file });
      else if (!o.remind && !r.why) steps.push({ step: 'reminder', state: 'not_set_up' });
      else if (r.state === 'yours') steps.push({ step: 'reminder', state: o.remind ? 'yours_to_do' : 'not_set_up', detail: r.why });
      else steps.push({ step: 'reminder', state: 'change', text: r.text, change: { what: `add one hook to ${path.relative(root, r.file)}; the rest of the file stays${r.why ? ` (${r.why})` : ''}`, file: r.file, add: r.add } });
    } catch (e) { steps.push({ step: 'reminder', state: o.remind ? 'blocked' : 'not_set_up', detail: e.message }); }
  }

  // --- the panel, and the job that feeds it
  const feed = panel.planFeed({ root, env, name: o.name, nodes });
  if (o.panel === false) steps.push({ step: 'panel', state: 'not_set_up', detail: LEFT });
  else if (!o.panel && !feed.mine && feed.state !== 'other') steps.push({ step: 'panel', state: 'not_set_up' });
  else {
    const p = panel.planPanel({ env, lang: o.lang });
    if (p.state === 'blocked') steps.push({ step: 'panel', state: 'blocked', detail: p.why });
    else if (p.state === 'no_herdr') steps.push({ step: 'panel', state: 'yours_to_do', detail: `the Herdr app is not on this machine (start it once if it is). The same tree in a terminal: node ${VIEW}` });
    else if (p.state === 'foreign') steps.push({ step: 'panel', state: 'blocked', detail: `${p.dest} is there and was not installed from this skill; it was left as it is. Move it away to use this one` });
    else {
      if (p.state === 'already') steps.push({ step: 'panel', state: 'already', detail: p.detail });
      else steps.push({ step: 'panel', state: 'change', panel: p, text: p.text, change: { what: p.what } });
      if (feed.state === 'other') steps.push({ step: 'refresh', state: feed.old ? 'yours_to_do' : 'already', detail: `${feed.out} has this project's data; something else writes it, last at ${feed.written}${feed.old ? '. Look at what should write it; or move that file away and run the setup again, for a job of its own' : ''}` });
      else if (feed.state === 'blocked') steps.push({ step: 'refresh', state: 'blocked', detail: feed.why });
      else if (feed.state === 'already') steps.push({ step: 'refresh', state: 'already', feed, detail: `${feed.file}, every ${panel.EVERY_MINUTES} minutes` });
      else if (feed.state === 'manual' && fs.existsSync(feed.out) && feed.recorded) steps.push({ step: 'refresh', state: 'yours_to_do', feed, detail: cronHelp(feed) });
      else steps.push({ step: 'refresh', state: 'change', feed, text: feed.text, change: { what: feed.kept ? `note in ${feed.record} where the skills are, so that an answer can be given on the panel` : `write ${feed.out}${feed.file ? `, and again every ${panel.EVERY_MINUTES} minutes with a background job of its own` : ''}`, ...(feed.file && !feed.kept ? { file: feed.file, runs: feed.args } : {}) } });
      steps.push(planNotify(env));
    }
  }
  return { steps, tracker, config };
}
const LEFT = 'left as it is, as asked';

// Tell the agents in Herdr when a decision is answered. The file is for all the human's projects, and may name a program
// of their own: that one stays.
function planNotify(env) {
  const file = notifier.configFile(env);
  let now;
  try { now = notifier.readConfig(file); } catch (e) { return { step: 'notify', state: 'blocked', detail: `${e.message}. Fix it or move it away, then run the setup again` }; }
  const script = now && now.run.find((x) => x.endsWith('/purpose-decide/scripts/notify-herdr.cjs'));
  if (now && !script) return { step: 'notify', state: 'already', detail: `${file} names a program of your own; it was left as it is` };
  if (script && fs.existsSync(script) && (!path.isAbsolute(now.run[0]) || fs.existsSync(now.run[0]))) return { step: 'notify', state: 'already', detail: file };
  const text = JSON.stringify({ run: [panel.nodeFor(env), NOTIFY_HERDR] }, null, 2) + '\n';
  return { step: 'notify', state: 'change', file, text, change: { what: `${now ? 'repair' : 'write'} ${file}: when a decision is answered, the agents Herdr has open in that repo get one line with its number`, file, after: JSON.parse(text) } };
}
// How each part was looked at after the writing.
const LOOKED = { labels: 'asked the tracker for its labels again', tracker: 'read the config again, against the plan', panel: 'compared the installed files, and looked for the panel in the Herdr layouts', refresh: 'read the data file', reminder: 'looked for the hook in the settings', notify: 'read the file again' };
const cronHelp =(feed) => `keep it fresh with cron (crontab -e, add the line):  ${feed.cron}`;

const changesOf = (steps) => steps.filter((s) => s.state === 'change').map((s) => ({ step: s.step, ...s.change }));
// The whole new text counts too: a settings file the human edited after the plan makes another plan.
const idOf = (steps) => createHash('sha256').update(JSON.stringify([changesOf(steps), steps.filter((s) => s.state === 'change').map((s) => s.text || null)])).digest('hex').slice(0, 12);
const pick = (steps, state) => steps.filter((s) => s.state === state).map((s) => ({ step: s.step, ...(s.detail ? { [state === 'blocked' ? 'why' : 'detail']: s.detail } : {}) }));

function showPlan(ctx, { steps }) {
  return { version: version(), id: idOf(steps), tree: ctx.tree, changes: changesOf(steps), already: pick(steps, 'already'), yours_to_do: pick(steps, 'yours_to_do'), blocked: pick(steps, 'blocked'), not_set_up: pick(steps, 'not_set_up') };
}

// Write next to the file, then rename, keeping the file's mode; a link is followed, not replaced.
function writeFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const real = fs.existsSync(file) ? fs.realpathSync(file) : file;
  const tmp = `${real}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, fs.existsSync(real) ? { mode: fs.statSync(real).mode } : {});
  fs.renameSync(tmp, real);
}

async function apply(ctx, o, seen) {
  const { root, env, nodes } = ctx;
  const errors = {}; // step → what went wrong while writing
  const did = new Set();
  const at = (step) => seen.steps.find((s) => s.step === step && s.state === 'change');
  const attempt = async (step, fn) => { if (!at(step)) return; did.add(step); try { await fn(at(step)); } catch (e) { errors[step] = e.message; } };

  let config = seen.tracker && seen.tracker.plan.config;
  let refused = null; // the tracker said no: what is left for the human, and why
  const needsConfig = () => { if (seen.tracker && config === null) throw new Error('not written: see labels'); };
  await attempt('labels', async () => {
    const p = seen.tracker.plan;
    const r = await seen.tracker.mod.apply({ plan: p, env, fetch: globalThis.fetch });
    config = r.config;
    const count = `${r.created.length} of ${p.create.length + p.edit.length} done`;
    if (r.error) throw new Error(`${count}, then: ${r.error}`);
    if (r.yours) refused = `${count}: ${r.yours}`;
  });
  await attempt('tracker', () => {
    needsConfig();
    const file = path.join(root, CONFIG_FILE);
    writeFile(file, gate.render(config, fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null));
  });
  await attempt('gate', (s) => { needsConfig(); writeFile(s.file, s.text); });
  await attempt('panel', (s) => { const r = panel.applyPanel(s.panel, env); if (!r.ok) throw new Error(r.said); });
  // Planned again: the gate may just have written the same file.
  await attempt('reminder', () => { const r = reminder.plan({ root, home: env.HOME }); if (r.state === 'change') writeFile(r.file, r.text); });
  await attempt('notify', (s) => writeFile(s.file, s.text));
  let once = null;
  if (errors.panel && at('refresh')) { did.add('refresh'); errors.refresh = 'the panel is not installed'; }
  else await attempt('refresh', (s) => { const r = panel.applyFeed(s.feed, env); if (!r.ok) throw new Error(r.said); once = panel.runOnce(s.feed, env); });

  // Look again: what each part says now, not what the writing said.
  const after = await look(ctx, o);
  const report = [{ step: 'tree', state: 'already', detail: ctx.tree.file, check: { ran: 'read the tree', result: `parses, ${nodes.length} purposes` } }];
  // A step that was done, and that looking again no longer has (the tracker did not answer): what happened is still said.
  for (const step of did) if (!after.steps.some((s) => s.step === step)) report.push({ step, state: refused && step === 'labels' && !errors[step] ? 'yours_to_do' : 'failed',
    detail: errors[step] || (step === 'labels' && refused) || 'it was done, but could not be looked at again. Run the setup again',
    check: { ran: 'looked at it again', result: 'no answer about it' } });
  for (const s of after.steps) {
    const row = { step: s.step, state: s.state === 'already' && did.has(s.step) ? 'set_up' : s.state, ...(s.detail ? { detail: s.detail } : {}) };
    if (errors[s.step]) Object.assign(row, { state: 'failed', detail: errors[s.step] });
    else if (refused && s.step === 'labels') Object.assign(row, { state: 'yours_to_do', detail: refused });
    // What the tracker refused is still to come; the config is complete for what is there now.
    else if (refused && s.step === 'tracker' && same(after.config, config)) Object.assign(row, { state: 'set_up', detail: `${CONFIG_FILE}, without the labels that are not there yet` });
    else if (s.state === 'change') Object.assign(row, { state: 'failed', detail: `still to do after the setup: ${s.change.what}` });
    const working = ['set_up', 'already'].includes(row.state);
    row.check = { ran: (working && LOOKED[s.step]) || 'looked at it again', result: s.change ? s.change.what : s.detail || 'not there' };
    if (s.step === 'gate' && working) {
      const c = after.config;
      const { sample } = setupOf(c.tracker) || {};
      const r = sample ? gate.check({ root, home: env.HOME, file: s.file, env, blocked: sample(c, null), allowed: sample(c, nodes[0]) })
        : { ok: true, ran: `looked for the hook in ${s.file}`, result: `the hook is there, not tried: ${c.tracker} gives no made-up call; create a task with no purpose and see it blocked` };
      row.check = { ran: r.ran, result: r.result };
      if (!r.ok) Object.assign(row, { state: 'failed', detail: r.result });
    }
    if (s.step === 'refresh' && s.feed && !errors.refresh) {
      const r = once || panel.runOnce(s.feed, env);
      const v = fs.existsSync(s.feed.out) ? JSON.parse(fs.readFileSync(s.feed.out, 'utf8')) : null;
      row.check = { ran: 'one run of the job, with the environment a background job gets', result: r.code === 1 || !v ? `not written: ${r.error}` : `${s.feed.out}: ${v.nodes.length} purposes, ${v.nodes.reduce((n, x) => n + x.tasks.length, v.unbound.length)} open tasks${r.code ? `; the tasks could not be read: ${r.error}` : ''}` };
      if (r.code === 1 || !v || r.code === null) Object.assign(row, { state: 'failed', detail: r.error });
      else if (r.code !== 0) {
        const name = after.config && setupOf(after.config.tracker) && setupOf(after.config.tracker).keyEnv(after.config);
        Object.assign(row, { state: 'yours_to_do', detail: name && r.error.includes(`set ${name}`) ? keyHelp(name, env, 'The job runs, and shows the tree without tasks: a background job does not see the key') : `the job runs, but could not read the tasks: ${r.error}` });
      }
    }
    report.push(row);
  }
  return { version: version(), report };
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const fail = (m, code = 1) => { if (m) console.error(m); process.exitCode = code; };
  const print = (x) => process.stdout.write(JSON.stringify(x, null, 2) + '\n');
  if (!['status', 'projects', 'plan', 'apply'].includes(cmd)) return fail('Usage: setup.cjs status | projects --tracker linear | plan [options] | apply [options] --plan ID');
  let o;
  try { o = parseArgs(rest); } catch (e) { return fail(e.message); }
  const env = { ...process.env, HOME: process.env.HOME || os.homedir() };

  const loc = locate(process.cwd());
  if (loc.code === 2) return fail('No purpose tree here. Plant one first (/pt-plant).', 2);
  if (loc.code === 4) return fail(`${path.basename(loc.file)}: ${loc.error}. Fix it first (validate.cjs).`, 4);
  const nodes = [...new Set(collectNodes(parseYaml(fs.readFileSync(loc.file, 'utf8')).root).map((n) => n.id).filter(Boolean))];
  const ctx = { root: loc.root, env, nodes, tree: { file: loc.file, nodes: nodes.length } };

  if (cmd === 'projects') {
    const mod = o.tracker && o.tracker !== 'none' && setupOf(o.tracker);
    if (!mod || !mod.projects) return fail(`projects works with --tracker ${KINDS.filter((k) => (setupOf(k) || {}).projects).join(' or ')}`);
    let config = null;
    try { config = loadConfig(ctx.root); } catch { /* only its token_env would be used */ }
    try { return print({ projects: await mod.projects({ config: config || {}, env, fetch: globalThis.fetch }) }); } catch (e) { return fail(e.message); }
  }
  if (cmd === 'status') {
    let config = null, error = null;
    try { config = loadConfig(ctx.root); } catch (e) { error = e.message; }
    const keys = Object.fromEntries(KINDS.filter(setupOf).map((k) => { const name = setupOf(k).keyEnv(config || {}); return [k, { env: name, set: Boolean(env[name]) }]; }));
    let g = { state: 'not_set_up' };
    try { const x = gate.plan({ root: ctx.root, home: env.HOME, tracker: config && config.tracker }); if (x.state === 'already') g = { state: 'set_up', file: x.file }; else if (x.why) g = { state: 'out_of_date', why: x.why }; } catch (e) { g = { state: 'broken', why: e.message }; }
    let r = { state: 'not_set_up' };
    try { const x = reminder.plan({ root: ctx.root, home: env.HOME }); if (x.state === 'already') r = { state: 'set_up', file: x.file }; else if (x.why) r = { state: 'out_of_date', why: x.why }; } catch (e) { r = { state: 'broken', why: e.message }; }
    const p = panel.planPanel({ env });
    const feed = panel.planFeed({ root: ctx.root, env, name: o.name, nodes });
    const fresh = feed.state === 'already' || (feed.state === 'other' && !feed.old) || (feed.state === 'manual' && fs.existsSync(feed.out) && feed.recorded);
    const state = p.state === 'no_herdr' ? 'no_herdr' : p.state === 'foreign' ? 'not_from_this_skill' : !feed.mine && feed.state !== 'other' ? 'not_set_up' : p.state === 'already' && fresh ? 'set_up' : 'out_of_date';
    return print({ version: version(), tree: ctx.tree, trackers: KINDS, keys, tracker: error ? { state: 'broken', why: error } : config ? { state: 'set_up', kind: config.tracker } : { state: 'not_set_up' }, gate: g, reminder: r, panel: { state } });
  }
  const seen = await look(ctx, o);
  const plan = showPlan(ctx, seen);
  if (cmd === 'plan') return print(plan);
  if (!o.plan) return fail('apply needs --plan <the id plan printed>, after the human agreed to that plan');
  if (o.plan !== plan.id) return fail('Something changed since that plan was shown, so nothing was written. Run plan again, show the new one, and ask again.');
  const r = await apply(ctx, o, seen);
  print(r);
  if (r.report.some((x) => ['failed', 'blocked'].includes(x.state))) process.exitCode = 1;
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exitCode = 1; });
