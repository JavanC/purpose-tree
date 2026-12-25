'use strict';
// Asana tracker: open tasks of one project → a task snapshot (purpose-tree/references/contract.md).
// Config (purpose-tree.tracker.json): {"tracker": "asana", "asana": {"project": "<project gid>",
//   "field": "Purpose", "field_gid": "<custom field gid>", "options": {"<option gid>": "<node id>"},
//   "started_sections": ["Doing"], "waiting_tag": "needs-decision", "token_env": "ASANA_TOKEN"}}
// The purpose is a single-select custom field whose option names are node ids. field_gid and
// options are only for the gate: a create call carries option gids, not names.
const path = require('path');
const { ConfigError, labelNode, token, getJson, MAX_PAGES } = require(path.join(__dirname, '..', 'common.cjs'));

const API = 'https://app.asana.com/api/1.0';
const FIELDS = 'name,completed,due_on,permalink_url,memberships.project.gid,memberships.section.name,tags.name,custom_fields.gid,custom_fields.name,custom_fields.enum_value.name';

function settings(config) {
  const c = (config && config.asana) || {};
  if (!c.project) throw new ConfigError('asana.project (the project gid) is required');
  return { project: String(c.project), field: c.field || 'Purpose', fieldGid: c.field_gid ? String(c.field_gid) : null, options: c.options || {},
    started: c.started_sections || [], waiting: c.waiting_tag || null, section: c };
}

function toTask(t, s) {
  const fields = (t.custom_fields || []).filter(Boolean);
  const f = fields.find((x) => s.fieldGid && x.gid === s.fieldGid) || fields.find((x) => x.name === s.field);
  const sectionName = ((t.memberships || []).find((m) => m.project && m.project.gid === s.project) || {}).section;
  const waiting = s.waiting && (t.tags || []).some((x) => x && x.name === s.waiting);
  const state = t.completed ? 'done' : waiting ? 'waiting' : sectionName && s.started.includes(sectionName.name) ? 'active' : 'idle';
  return { id: String(t.gid), title: t.name || '', node: f && f.enum_value ? labelNode(f.enum_value.name) : null, state, due: t.due_on || null, url: t.permalink_url || null };
}

async function snapshot({ config, fetch = globalThis.fetch, env = process.env, now = new Date() }) {
  const s = settings(config);
  const auth = token(env, s.section, 'ASANA_TOKEN');
  const tasks = [];
  let offset = null;
  for (let i = 0; i < MAX_PAGES; i++) {
    // completed_since=now: open tasks only, the same as the Linear tracker.
    const q = new URLSearchParams({ project: s.project, completed_since: 'now', limit: '100', opt_fields: FIELDS });
    if (offset) q.set('offset', offset);
    const d = await getJson(fetch, `${API}/tasks?${q}`, { headers: { Authorization: `Bearer ${auth}`, Accept: 'application/json' } }, 'Asana');
    if (!d || !Array.isArray(d.data)) throw new Error('Asana: the answer has no data');
    for (const t of d.data) tasks.push(toTask(t, s));
    if (!d.next_page || !d.next_page.offset) return { updated: now.toISOString(), source: 'asana', tasks };
    offset = d.next_page.offset;
  }
  throw new Error(`Asana: more than ${MAX_PAGES} pages; stopped`);
}

const createTools = ['create_tasks', 'create_task']; // by Asana MCP server version

// custom_fields of a create call: an object, or that object as a JSON string (what the Asana MCP server's
// create_tasks takes). Anything else sets no field.
function customFields(given) {
  let v = given;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return {}; }
    if (Array.isArray(v)) return {};
  }
  return v && typeof v === 'object' ? v : {};
}

// For the gate: a call of one of createTools that creates tasks in the configured project → per task, the value
// of the purpose field mapped to a node name (option gid via `options`, or the option name itself).
// Anything else → null.
function createCall(toolName, input, config) {
  const s = settings(config);
  if (!input || typeof input !== 'object') return null;
  const list = Array.isArray(input.tasks) ? input.tasks : [input];
  const out = [];
  for (const [task, t] of list.entries()) { // task: which of the call's tasks this is
    if (!t || typeof t !== 'object') continue;
    const project = String(t.project_id || t.project || input.default_project || input.project_id || input.project || '');
    if (project !== s.project) continue;
    const cf = customFields(t.custom_fields);
    const raw = (s.fieldGid && cf[s.fieldGid] != null) ? cf[s.fieldGid] : cf[s.field]; // keyed by gid or by name
    const labels = raw == null ? [] : [s.options[String(raw)] || String(raw)];
    out.push({ task, labels, where: `Asana project ${s.project}`, how: `set the ${s.field} field`, name: t.name || '' });
  }
  return out.length ? out : null;
}

module.exports = { snapshot, createTools, createCall };
