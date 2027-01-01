'use strict';
// A machine to set up on, all of it in temp folders: a home, a repo, and stand-ins for Linear, Asana and GitHub
// (fetch, replaced by a preload), herdr-app and launchctl (on PATH). Nothing here reaches the network, the
// real home, a real panel or a real schedule.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const SETUP = path.join(__dirname, '..', 'scripts', 'setup.cjs');
const TREE = `version: "3.0"
root:
  id: root
  purpose: Readers find books.
  realized_by:
    - id: search_works
      purpose: Search finds the book.
      realized_by:
        - src/search.js
    - id: reading_list
      purpose: The list is the same everywhere.
      realized_by:
        - src/list.js
`;

// The part of Linear's API the setup and the snapshot use, over a JSON state file. The key must be KEY.
const KEY = ['lin', 'api', 'FAKE_do_not_print'].join('_');
const PRELOAD = (state) => `'use strict';
const fs = require('fs');
const STATE = ${JSON.stringify(state)};
const load = () => JSON.parse(fs.readFileSync(STATE, 'utf8'));
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
globalThis.fetch = async (url, opts = {}) => {
  const s = load();
  const save = () => fs.writeFileSync(STATE, JSON.stringify(s));
  const u = new URL(url), method = opts.method || 'GET';
  if (u.host === 'app.asana.com') {
    const a = s.asana, p = u.pathname.replace('/api/1.0', '');
    if (opts.headers.Authorization !== ${JSON.stringify(`Bearer ${KEY}`)}) return reply(401, {});
    if (method === 'GET' && a.breaks && a.writes.length) return reply(500, {}); // breaks: no read works after the first write
    if (method === 'GET' && p === '/tasks') return reply(200, { data: a.tasks.map((t) => ({ name: t.name, custom_fields: [{ gid: 'f1', enum_value: { gid: t.option } }] })) });
    if (method === 'GET') return reply(200, { data: a.fields.map((f) => ({ custom_field: f })) });
    const body = JSON.parse(opts.body).data;
    a.writes.push([method, p]); save();
    if (a.refuse) return reply(a.refuse, {});
    if (/addCustomFieldSetting$/.test(p)) {
      const f = { gid: 'f1', ...body.custom_field, is_global_to_workspace: Boolean(a.global), enum_options: body.custom_field.enum_options.map((x, i) => ({ gid: 'o' + (i + 1), name: x.name, enabled: true })) };
      a.fields.push(f); save();
      return reply(200, { data: { custom_field: f } });
    }
    const options = a.fields[0].enum_options;
    if (method === 'PUT') Object.assign(options.find((x) => x.gid === p.split('/').pop()), body);
    else options.push({ gid: 'o' + (options.length + 1), name: body.name, enabled: true });
    save();
    return reply(200, { data: {} });
  }
  if (u.host === 'api.github.com') {
    const g = s.github, p = u.pathname.replace('/repos/acme/shelf', '');
    if (opts.headers.Authorization !== ${JSON.stringify(`Bearer ${KEY}`)}) return reply(401, {});
    if (method === 'GET' && !p) return reply(200, { full_name: 'acme/shelf', has_issues: true });
    if (method === 'GET') return reply(200, u.searchParams.get('page') === '1' ? g[p.slice(1)] : []);
    const l = { id: g.labels.length + 1, archived_at: null, ...JSON.parse(opts.body) };
    g.labels.push(l); save();
    return reply(201, l);
  }
  if (url !== 'https://api.linear.app/graphql') throw new Error('unexpected url ' + url);
  if (opts.headers.Authorization !== ${JSON.stringify(KEY)}) return reply(401, {});
  const { query, variables: v } = JSON.parse(opts.body);
  const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
  if (/issueLabelCreate/.test(query)) {
    if (s.readonly) return reply(400, { errors: [{ message: 'no write', extensions: { code: 'FORBIDDEN' } }] });
    const i = v.input;
    if (s.labels.some((l) => l.name.toLowerCase() === i.name.toLowerCase())) return reply(400, { errors: [{ message: 'duplicate label name' }] });
    const parent = i.parentId ? s.labels.find((l) => l.id === i.parentId) : null;
    const l = { id: 'l' + (s.labels.length + 1), name: i.name, isGroup: Boolean(i.isGroup), parent: parent && { id: parent.id, name: parent.name }, team: i.teamId ? { id: i.teamId } : null };
    s.labels.push(l); save();
    return reply(200, { data: { issueLabelCreate: { success: true, issueLabel: { id: l.id, name: l.name } } } });
  }
  if (/issueLabelUpdate/.test(query)) { s.labels.find((l) => l.id === v.id).name = v.input.name; save(); return reply(200, { data: { issueLabelUpdate: { success: true } } }); }
  const turn = /issueLabel(Retire|Restore)\\(/.exec(query);
  if (turn) { s.labels.find((l) => l.id === v.id).retiredAt = turn[1] === 'Retire' ? '2026-01-01T00:00:00.000Z' : null; save(); return reply(200, { data: { ['issueLabel' + turn[1]]: { success: true } } }); }
  if (/issues\\(/.test(query) && v.id) return reply(200, { data: { issues: page(s.issues.filter((i) => i.label === v.id)) } });
  if (/issueLabels\\(/.test(query)) return reply(200, { data: { issueLabels: page(s.labels) } });
  if (/projects\\(/.test(query)) return reply(200, { data: { projects: page(s.projects.filter((p) => !v.name || p.name.toLowerCase() === v.name.toLowerCase()).map((p) => ({ ...p, teams: { nodes: p.teams } }))) } });
  if (/issues\\(/.test(query)) return reply(200, { data: { issues: page(s.issues) } });
  throw new Error('unexpected query');
};
`;

const LAYOUT = { id: 'root', type: 'row', children: [{ id: 'panel-body', type: 'stack', children: [{ id: 'files', type: 'block', content: { mod: 'files' } }] }] };
const HERDR_APP = `#!/usr/bin/env node
const fs = require('fs'), path = require('path');
const app = process.env.HERDR_APP_HOME, a = process.argv.slice(2), state = path.join(app, 'current-layout');
if (a[0] === 'status') { console.log(JSON.stringify({ layout: fs.existsSync(state) ? fs.readFileSync(state, 'utf8') : 'main' })); process.exit(0); }
const arg = JSON.parse(a[2] || '{}');
if (a[1] === 'layout.clone') fs.writeFileSync(path.join(app, 'layouts', arg.as + '.json'), JSON.stringify({ cloned_from: { name: arg.name }, ...JSON.parse(fs.readFileSync(path.join(app, 'layouts', arg.name + '.json'), 'utf8')) }));
if (a[1] === 'layout.switch') fs.writeFileSync(state, arg.name);
`;
const LAUNCHCTL = (log) => `#!/usr/bin/env node
const fs = require('fs'), LOG = ${JSON.stringify(log)};
const a = process.argv.slice(2), s = fs.existsSync(LOG) ? JSON.parse(fs.readFileSync(LOG, 'utf8')) : { loaded: [], calls: [] };
s.calls.push(a[0]);
const label = a[0] === 'bootstrap' ? require('path').basename(a[2], '.plist') : a[1].split('/').pop();
let code = 0;
const refused = process.env.FAKE_LAUNCHCTL_FAIL; // text of the job files it cannot load
if (a[0] === 'bootstrap') { if ((refused && fs.readFileSync(a[2], 'utf8').includes(refused)) || s.loaded.includes(label)) code = 5; else s.loaded.push(label); }
if (a[0] === 'bootout') s.loaded = s.loaded.filter((l) => l !== label);
if (a[0] === 'print' && !s.loaded.includes(label)) code = 113;
fs.writeFileSync(LOG, JSON.stringify(s));
process.exit(code);
`;

function machine({ tree = TREE, herdr = true, key = true, jobKey = key, name = 'bookshelf', linear = {}, asana = null, github = null, setup = SETUP } = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pt-setup-')));
  const at = (...p) => path.join(top, ...p);
  const dir = at(name), home = at('home'), bin = at('bin');
  for (const d of [dir, home, bin]) fs.mkdirSync(d);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  if (tree) fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), tree);
  const state = at('linear.json');
  fs.writeFileSync(state, JSON.stringify({ projects: [{ id: 'p1', name: 'Bookshelf', teams: [{ id: 't1', key: 'BK' }] }], labels: [], issues: [], ...linear, ...(asana ? { asana: { fields: [], tasks: [], writes: [], ...asana } } : {}), ...(github ? { github: { labels: [], issues: [], ...github } } : {}) }));
  fs.writeFileSync(at('preload.cjs'), PRELOAD(state));
  const node = `--require ${at('preload.cjs')}`;
  // What a login shell of a background job reads; the shell the human works in has its own environment (env).
  fs.writeFileSync(path.join(home, '.profile'), `export NODE_OPTIONS='${node}'\n${jobKey ? `export LINEAR_API_KEY='${KEY}'\n` : ''}`);
  fs.writeFileSync(path.join(bin, 'herdr-app'), HERDR_APP, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'launchctl'), LAUNCHCTL(at('launchctl.json')), { mode: 0o755 });
  const app = path.join(home, '.config', 'herdr-app');
  if (herdr) {
    fs.mkdirSync(path.join(app, 'layouts'), { recursive: true });
    fs.writeFileSync(path.join(app, 'layouts', 'main.json'), JSON.stringify(LAYOUT));
    fs.writeFileSync(path.join(app, 'installed.json'), JSON.stringify({ 'layout:main': {} }));
  }
  const env = { HOME: home, USER: 'x', SHELL: '/bin/sh', NODE_OPTIONS: node, PATH: [bin, path.dirname(process.execPath), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(path.delimiter) };
  if (key) env[github ? 'PURPOSE_TREE_GITHUB_TOKEN' : asana ? 'ASANA_TOKEN' : 'LINEAR_API_KEY'] = KEY;
  const outputs = [];
  const run = (args, { extra = {}, cwd = dir } = {}) => {
    const r = spawnSync(process.execPath, [setup, ...args], { cwd, env: { ...env, ...extra }, encoding: 'utf8' });
    outputs.push(r.stdout + r.stderr);
    let json = null;
    try { json = JSON.parse(r.stdout); } catch { /* an error on stderr */ }
    return { code: r.status, json, err: r.stderr, out: r.stdout };
  };
  const readJson = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);
  return { top, dir, home, app, env, run, outputs, file: (f) => path.join(dir, f),
    write: (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); },
    read: (f) => fs.readFileSync(path.join(dir, f), 'utf8'), json: (f) => readJson(path.join(dir, f)),
    linear: () => readJson(state), asana: () => readJson(state).asana,
    launchctl: () => readJson(at('launchctl.json')) || { loaded: [], calls: [] },
    // plan, then apply what was shown
    both: (args, o) => { const p = run(['plan', ...args], o); return { plan: p, apply: run(['apply', ...args, '--plan', p.json ? p.json.id : 'none'], o) }; } };
}
// Every file under a folder with its content, to show that a run changed nothing.
function files(dir) {
  const out = {};
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.name === '.git') continue; if (e.isDirectory()) walk(p); else out[path.relative(dir, p)] = fs.readFileSync(p, 'utf8'); } };
  walk(dir);
  return out;
}

module.exports = { machine, files, KEY, TREE, SETUP };
