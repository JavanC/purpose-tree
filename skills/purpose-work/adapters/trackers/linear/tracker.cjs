'use strict';
// Linear tracker: open issues of one project → a task snapshot (purpose-tree/references/contract.md).
// Config (purpose-tree.tracker.json): {"tracker": "linear", "linear": {"project": "<project name>",
//   "project_id": "<optional: the project's id, for the gate>", "label_group": "Purpose",
//   "waiting_label": "needs-decision", "token_env": "LINEAR_API_KEY",
//   "milestones": ["<optional: only issues in these milestones (names or ids) belong to the tree>"],
//   "aliases": ["<optional, for the gate: more ids or names of the project>"],
//   "labels": {"<optional, for the gate: label id>": "<node id>"}}}
// The purpose is a label in the label_group group: "<node id>" or "<node id>·<anything>".
// The snapshot checks the group; the gate sees only label names. Linear keeps label names unique
// within a team, so a purpose label's name is not also the name of a label outside the group.
const path = require('path');
const { labelNode, token, getJson, MAX_PAGES } = require(path.join(__dirname, '..', 'common.cjs'));

const API = 'https://api.linear.app/graphql';
const QUERY = `query($project:String!, $after:String){ issues(first:100, after:$after, filter:{
  project:{name:{eqIgnoreCase:$project}}, state:{type:{nin:["completed","canceled","duplicate"]}} }) {
  nodes { identifier title url dueDate state{type} labels{nodes{name parent{name}}} projectMilestone{id name} }
  pageInfo{hasNextPage endCursor} } }`;
const BY_TYPE = { started: 'active', unstarted: 'idle', backlog: 'idle', triage: 'idle', completed: 'done', canceled: 'done', duplicate: 'done' };

function settings(config) {
  const c = (config && config.linear) || {};
  if (!c.project) throw new Error('purpose-tree.tracker.json: linear.project is required');
  const keep = (c.milestones || []).map((m) => String(m).toLowerCase());
  const inTree = (...milestone) => !keep.length || milestone.some((m) => m && keep.includes(m.toLowerCase()));
  return { project: c.project, group: c.label_group || 'Purpose', waiting: c.waiting_label || null, inTree, section: c };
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
    for (const n of d.data.issues.nodes) {
      const m = n.projectMilestone || {};
      if (s.inTree(m.id, m.name)) tasks.push(toTask(n, s));
    }
    if (!d.data.issues.pageInfo.hasNextPage) return { updated: now.toISOString(), source: 'linear', tasks };
    after = d.data.issues.pageInfo.endCursor;
  }
  throw new Error(`Linear: more than ${MAX_PAGES} pages; stopped`);
}

// A Linear MCP names a project or label with a string, or with {id} or {name}, by server version.
const ref = (v) => {
  const x = v && typeof v === 'object' ? v.id || v.name : v;
  return typeof x === 'string' ? x.trim() : '';
};
const slug = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

// For the gate: a tool call that creates an issue in the configured project → the labels it
// carries; anything else → null. Linear MCP servers name the tool save_issue, create_issue or CreateIssue.
function createCall(toolName, input, config) {
  const s = settings(config); // first: an incomplete config is reported, whatever the tool
  if (!/^mcp__.+__(save_issue|create_issue|CreateIssue)$/.test(toolName || '')) return null;
  if (!input || input.id) return null; // an update
  const project = ref(input.project).replace(/\/+$/, '').toLowerCase();
  // By name, URL or id; an id is matched when it is in linear.project_id or linear.aliases.
  const want = [s.project, s.section.project_id, ...(s.section.aliases || [])].filter(Boolean).map((p) => String(p).toLowerCase());
  // A URL counts by the segment after /project/ only: the workspace segment may share the name.
  const parts = project.split('/');
  const at = parts.indexOf('project');
  const name = at >= 0 && at < parts.length - 1 ? parts[at + 1] : project;
  // Linear's own URL ends in the project's 12-digit short id: "<slug of the name>-0a1b2c3d4e5f".
  const [, named] = /^(.+)-[0-9a-f]{12}$/.exec(name) || [];
  if (!name || !(want.includes(name) || (named && want.map(slug).includes(named)))) return null;
  if (!s.inTree(ref(input.milestone))) return null;
  const nodeOf = s.section.labels || {}; // label id → node id
  const given = [...(input.labels || []), ...(input.addLabels || [])].map(ref).filter(Boolean);
  // A name may come with its group in front: "Purpose › search_works".
  const labels = given.map((l) => nodeOf[l] || l.split('› ').pop());
  return [{ task: 0, labels, where: `Linear project ${s.project}`,
    how: `add a label from the ${s.group} group (by name; by id only when linear.labels in the config maps it)` }];
}

module.exports = { snapshot, createCall };
