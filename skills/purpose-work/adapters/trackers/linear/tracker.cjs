'use strict';
// Linear tracker: open issues of one project → a task snapshot (purpose-tree/references/contract.md).
// Config (purpose-tree.tracker.json): {"tracker": "linear", "linear": {"project": "<project name>",
//   "project_id": "<optional: the project's id, for the gate>", "label_group": "Purpose",
//   "waiting_label": "needs-decision", "token_env": "LINEAR_API_KEY"}}
// The purpose is a label in the label_group group: "<node id>" or "<node id>·<anything>".
// The snapshot checks the group; the gate sees only label names. Linear keeps label names unique
// within a team, so a purpose label's name is not also the name of a label outside the group.
const path = require('path');
const { labelNode, token, getJson, MAX_PAGES } = require(path.join(__dirname, '..', 'common.cjs'));

const API = 'https://api.linear.app/graphql';
const QUERY = `query($project:String!, $after:String){ issues(first:100, after:$after, filter:{
  project:{name:{eqIgnoreCase:$project}}, state:{type:{nin:["completed","canceled","duplicate"]}} }) {
  nodes { identifier title url dueDate state{type} labels{nodes{name parent{name}}} }
  pageInfo{hasNextPage endCursor} } }`;
const BY_TYPE = { started: 'active', unstarted: 'idle', backlog: 'idle', triage: 'idle', completed: 'done', canceled: 'done', duplicate: 'done' };

function settings(config) {
  const c = (config && config.linear) || {};
  if (!c.project) throw new Error('purpose-tree.tracker.json: linear.project is required');
  return { project: c.project, group: c.label_group || 'Purpose', waiting: c.waiting_label || null, section: c };
}

function toTask(n, s) {
  const labels = ((n.labels && n.labels.nodes) || []).filter(Boolean);
  const purpose = labels.find((l) => l.parent && l.parent.name === s.group);
  const state = BY_TYPE[n.state && n.state.type];
  if (!state) throw new Error(`issue ${n.identifier}: unknown state type ${JSON.stringify(n.state && n.state.type)}`);
  const waiting = s.waiting && labels.some((l) => !l.parent && l.name === s.waiting);
  return { id: n.identifier, title: n.title || '', node: purpose ? labelNode(purpose.name) : null,
    state: state !== 'done' && waiting ? 'waiting' : state, due: n.dueDate || null, url: n.url || null };
}

async function snapshot({ config, fetch = globalThis.fetch, env = process.env, now = new Date() }) {
  const s = settings(config);
  const auth = token(env, s.section, 'LINEAR_API_KEY');
  const tasks = [];
  let after = null;
  for (let i = 0; i < MAX_PAGES; i++) {
    const d = await getJson(fetch, API, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: QUERY, variables: { project: s.project, after } }) }, 'Linear');
    if (d.errors || !d.data || !d.data.issues) throw new Error('Linear: the answer has errors or no issues');
    for (const n of d.data.issues.nodes) tasks.push(toTask(n, s));
    if (!d.data.issues.pageInfo.hasNextPage) return { updated: now.toISOString(), source: 'linear', tasks };
    after = d.data.issues.pageInfo.endCursor;
  }
  throw new Error(`Linear: more than ${MAX_PAGES} pages; stopped`);
}

// For the gate: a tool call that creates an issue in the configured project → the labels it
// carries; anything else → null. Linear MCP servers name the tool save_issue or create_issue.
function createCall(toolName, input, config) {
  const s = settings(config); // first: an incomplete config is reported, whatever the tool
  if (!/^mcp__.+__(save_issue|create_issue)$/.test(toolName || '')) return null;
  if (!input || input.id) return null; // an update
  const project = typeof input.project === 'string' ? input.project.trim().replace(/\/+$/, '').toLowerCase() : '';
  // A Linear MCP takes the project by name, URL or id; the id is matched when linear.project_id is set.
  const want = [s.project, s.section.project_id].filter(Boolean).map((p) => String(p).toLowerCase());
  // A URL counts by the segment after /project/ only: the workspace segment may share the name.
  const parts = project.split('/');
  const at = parts.indexOf('project');
  const name = at >= 0 && at < parts.length - 1 ? parts[at + 1] : project;
  if (!name || !want.includes(name)) return null;
  const labels = [...(input.labels || []), ...(input.addLabels || [])].filter((x) => typeof x === 'string');
  return [{ labels, where: `Linear project ${s.project}`, how: `add a label from the ${s.group} group` }];
}

module.exports = { snapshot, createCall };
