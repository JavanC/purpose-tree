'use strict';
// GitHub Issues tracker: open issues of one repository → a task snapshot (purpose-tree/references/contract.md).
// Config (purpose-tree.tracker.json): {"tracker": "github", "github": {"project": "<owner>/<repo>",
//   "waiting_label": "needs-decision", "started_labels": ["in progress"], "token_env": "PURPOSE_TREE_GITHUB_TOKEN",
//   "aliases": ["<optional, for the gate: earlier names of the repository>"],
//   "labels": {"<label id>": "<node id>"}}}   labels: written and read by the setup only
// The purpose is a label named "<node id>" or "<node id>·<anything>". GitHub has no groups of labels: a label is a
// purpose when the id in its name is in the tree.
const path = require('path');
const { labelNode, NO_PURPOSE } = require(path.join(__dirname, '..', 'common.cjs'));
const { UNKNOWN } = require(path.join(__dirname, '..', 'shell.cjs'));
const { same, settings, client } = require(path.join(__dirname, 'api.cjs'));
const { newIssue } = require(path.join(__dirname, 'gh.cjs'));

const nameOf = (l) => String((l && typeof l === 'object' ? l.name : l) || '');

function toTask(n, s, nodes) {
  const labels = (n.labels || []).map(nameOf).filter(Boolean);
  const has = (name) => labels.some((l) => same(l, name));
  // Statuses are in public preview: a repository without them answers null, and started_labels does the same work.
  const started = (n.status && n.status.category === 'started') || s.started.some(has);
  const state = n.state === 'closed' ? 'done' : s.waiting && has(s.waiting) ? 'waiting' : started ? 'active' : 'idle';
  const named = labels.map(labelNode);
  // GitHub links "GH-12" as it does "#12", which a shell takes for a comment. Without the repository's name: that can
  // change, and decision cards and the work file keep the id.
  return { id: `GH-${n.number}`, title: n.title || '', node: named.find((id) => nodes.includes(id)) || named.find((id) => id === NO_PURPOSE) || null, state,
    due: n.milestone && n.milestone.due_on ? String(n.milestone.due_on).slice(0, 10) : null, url: n.html_url || null };
}

async function snapshot({ config, nodes = [], fetch = globalThis.fetch, env = process.env, now = new Date() }) {
  const s = settings(config);
  // Oldest first: an issue opened while we read goes to the end and moves no other.
  const list = await client({ config, env, fetch, project: s.project }).all('/issues', { state: 'open', sort: 'created', direction: 'asc' }, 'issues');
  // The API lists pull requests as issues. By number: one issue can be on two pages when another changes in between.
  const tasks = new Map(list.filter((n) => !n.pull_request).map((n) => [n.number, toTask(n, s, nodes)]));
  return { updated: now.toISOString(), source: 'github', tasks: [...tasks.values()] };
}

// github-mcp-server: issue_write from v0.20.0 (it updates too), create_issue before that. With its flag
// issues_granular on, a newer server has a create_issue again, one that takes no labels.
const createTools = ['issue_write', 'create_issue'];
const createCommands = { gh: newIssue };

// For the gate: a call of one of createTools, or what newIssue read in a gh command, that creates an issue in the
// configured repository → the labels it carries; anything else → null.
function createCall(toolName, input, config) {
  const s = settings(config);
  if (!input || typeof input !== 'object' || input.method === 'update') return null;
  const ours = (project) => [s.project, ...s.aliases].some((p) => same(p, project));
  const where = `GitHub repository ${s.project}`;
  if (toolName === 'gh') {
    if (input.project && !ours(input.project)) return null;
    const how = `${input.project ? '' : 'If the issue is for another repository, name that one with --repo. If not: '}${input.labels.some((l) => l.includes(UNKNOWN)) ? 'Write the label out in the command, not as a variable or the output of another command: ' : ''}Add --label`;
    return [{ task: 0, name: input.title && input.title.replaceAll(UNKNOWN, '…'), labels: input.labels, where, how, ...(input.project ? {} : { unsure: true }) }];
  }
  if (!ours(`${input.owner}/${input.repo}`)) return null;
  const given = typeof input.labels === 'string' ? input.labels.split(',') : input.labels || []; // the first servers took "a,b"
  const bare = toolName.endsWith('__create_issue') && input.labels === undefined;
  return [{ task: 0, name: nameOf(input.title), labels: [...given].map((l) => nameOf(l).trim()).filter(Boolean), where,
    how: `${bare ? 'If this tool takes no labels, turn off issues_granular in the GitHub MCP server, which then has issue_write. ' : ''}Put a label in "labels"` }];
}

module.exports = { snapshot, createTools, createCommands, createCall };
