'use strict';
// The set-up half of the Linear tracker: which labels are missing, create them, fill the config.
// Contract (purpose-tree/references/contract.md, "Adding an adapter"): plan() reads only; apply() does what
// plan() listed; sample() is a create call for checking the gate. The key comes from the environment only.
const path = require('path');
const { CONFIG_FILE, LABEL_SEP, labelNode, token, getJson, refusal, MAX_PAGES } = require(path.join(__dirname, '..', 'common.cjs'));
const { planEdits, inOrder, mapAfter, mapWithout, describeEdit } = require(path.join(__dirname, '..', 'edits.cjs'));

const API = 'https://api.linear.app/graphql';
const KEY_ENV = 'LINEAR_API_KEY';
const PROJECTS = `query($after:String){ projects(first:100, after:$after){ nodes{id name} pageInfo{hasNextPage endCursor} } }`;
const PROJECT = `query($name:String!, $after:String){ projects(first:50, after:$after, filter:{name:{eqIgnoreCase:$name}}){
  nodes{id name teams{nodes{id key}}} pageInfo{hasNextPage endCursor} } }`;
const LABELS = `query($teams:[ID!], $after:String){ issueLabels(first:250, after:$after, filter:{or:[{team:{null:true}},{team:{id:{in:$teams}}}]}){
  nodes{id name isGroup retiredAt parent{id} team{id}} pageInfo{hasNextPage endCursor} } }`; // retiredAt: Linear answers it, though its public schema does not list it
const CREATE = `mutation($input:IssueLabelCreateInput!){ issueLabelCreate(input:$input){ success issueLabel{id name} } }`;
const RENAME = `mutation($id:String!, $input:IssueLabelUpdateInput!){ issueLabelUpdate(id:$id, input:$input){ success } }`;
// Retired, not deleted: it can be undone, and an issue this key cannot see keeps its label.
const RETIRE = `mutation($id:String!){ issueLabelRetire(id:$id){ success } }`;
const RESTORE = `mutation($id:String!){ issueLabelRestore(id:$id){ success } }`;
// Archived issues too: they have a purpose as well.
const ISSUES = `query($id:ID!, $after:String){ issues(first:100, after:$after, includeArchived: true, filter:{labels:{some:{id:{eq:$id}}}}){
  nodes{identifier title project{id name}} pageInfo{hasNextPage endCursor} } }`;

const keyEnv = (config) => (config && config.linear && config.linear.token_env) || KEY_ENV;

function client(config, env, fetch) {
  const auth = token(env, config && config.linear, KEY_ENV);
  const ask = async (query, variables) => {
    const d = await getJson(fetch, API, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }) }, 'Linear');
    if (!d || d.errors || !d.data) throw refusal('Linear: the answer has errors', 200, d);
    return d.data;
  };
  const all = async (field, query, variables) => {
    const out = [];
    let after = null;
    for (let i = 0; i < MAX_PAGES; i++) {
      const page = (await ask(query, { ...variables, after }))[field];
      if (!page) throw new Error(`Linear: the answer has no ${field}`);
      out.push(...page.nodes);
      if (!page.pageInfo.hasNextPage) return out;
      after = page.pageInfo.endCursor;
    }
    throw new Error(`Linear: more than ${MAX_PAGES} pages of ${field}; stopped`);
  };
  return { ask, all };
}

const projects = async ({ config, env, fetch }) => (await client(config, env, fetch).all('projects', PROJECTS, {})).map((p) => p.name).sort();

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
const suffixOf = (label) => (label.includes(LABEL_SEP) ? label.slice(label.indexOf(LABEL_SEP) + LABEL_SEP.length).trim() : null);

// → { config, create: [{name, group?, node?, on?, teamId}] (on: the id of a retired label, to restore), edit, leftover, where, yours? }. Throws when the human must choose or fix something.
async function plan({ config, opts = {}, nodes, env, fetch }) {
  const old = (config && config.linear) || {};
  const name = opts.project || old.project;
  if (!name) throw new Error('which Linear project? pass --project "<name>" (`projects` lists them)');
  const group = opts.labelGroup || old.label_group || 'Purpose';
  const section = { ...old, project: name, label_group: group };
  const renamed = old.project && !same(old.project, name);
  const forget = () => { for (const k of ['project_id', 'aliases', 'labels']) delete section[k]; }; // another project's ids
  const next = { ...config, tracker: 'linear', linear: section };
  if (!env[keyEnv(config)]) {
    if (renamed) forget();
    const known = new Set(Object.values(section.labels || {}));
    const missing = nodes.filter((n) => !known.has(n));
    return { config: next, create: [], edit: [], leftover: [], where: null, yours: missing.length
      ? `labels in the group "${group}" for: ${missing.join(', ')}. The setup makes them once it has a key that may write`
      : 'the config lists a label for every purpose; whether they are still in Linear was not checked' };
  }

  const api = client(config, env, fetch);
  let found = await api.all('projects', PROJECT, { name });
  if (found.length > 1 && found.some((p) => p.id === section.project_id)) found = found.filter((p) => p.id === section.project_id);
  if (!found.length) throw new Error(`Linear has no project named "${name}" that this key can see (\`projects\` lists them)${section.project_id && !renamed ? '. If it was renamed, pass --project "<its new name>": it keeps its labels' : ''}`);
  if (found.length > 1) throw new Error(`Linear has ${found.length} projects named "${name}"; put the id of the right one in linear.project_id in ${CONFIG_FILE}, or rename one`);
  const project = found[0];
  const teams = project.teams.nodes;
  // Another name: the same project, by its id, or another one. The old name is on its labels, so it is kept.
  if (renamed && old.project_id !== project.id) forget();
  else if (renamed && !(old.aliases || []).some((a) => same(a, old.project))) section.aliases = [...(old.aliases || []), old.project];
  Object.assign(section, { project: project.name, project_id: project.id });

  const labels = await api.all('issueLabels', LABELS, { teams: teams.map((t) => t.id) });
  const teamOf = (l) => (l.team ? l.team.id : null);
  const named = labels.filter((l) => same(l.name, group));
  const groups = named.filter((l) => l.isGroup && !l.retiredAt);
  let teamId;
  if (opts.team && same(opts.team, 'workspace')) teamId = null;
  else if (opts.team) {
    const t = teams.find((x) => same(x.key, opts.team));
    if (!t) throw new Error(`the project is not in a team "${opts.team}" (${teams.map((x) => x.key).join(', ')}, or workspace)`);
    teamId = t.id;
  }
  // The group that is there decides where its labels live. A workspace group serves every team.
  const parent = groups.find((g) => teamOf(g) === teamId) || groups.find((g) => teamOf(g) === null) || (teamId === undefined && groups.length === 1 ? groups[0] : null);
  if (parent) teamId = teamOf(parent);
  if (teamId === undefined) {
    if (teams.length !== 1) throw new Error(`the project is in several teams (${teams.map((t) => t.key).join(', ')}); pass --team <key>, or --team workspace for labels every team can use`);
    teamId = teams[0].id;
  }
  const visible = (l) => teamOf(l) === null || teamId === null || teamOf(l) === teamId;
  // Restoring a group restores every label in it, also the ones someone retired on purpose: not for the setup to do.
  if (!parent && named.some((l) => visible(l) && l.isGroup)) throw new Error(`the label group "${group}" is retired in Linear; restore it there, or pick another name with --label-group`);
  if (!parent && named.some(visible)) throw new Error(`Linear already has a label "${group}" that is not a group; pick another name with --label-group`);

  const create = parent ? [] : [{ name: group, group: true, teamId }];
  const inGroup = parent ? labels.filter((l) => l.parent && l.parent.id === parent.id) : [];
  // Whose label it is: the name after the "·" is this project's (now, or before: aliases), or another one's. Another
  // one's is not ours to list, rename, retire or restore. A plain one is ours, unless there is one with our name on it.
  const names = new Set([project.name, ...(section.aliases || [])].map((n) => slug(String(n))).filter(Boolean));
  const ours = inGroup.filter((l) => suffixOf(l.name) === null || names.has(slug(suffixOf(l.name))));
  const known = section.labels || {};
  const own = ours.filter((l) => !l.retiredAt), retired = ours.filter((l) => l.retiredAt);
  const beside = (l) => suffixOf(l.name) === null && own.find((x) => suffixOf(x.name) !== null && labelNode(x.name) === labelNode(l.name));
  const live = own.filter((l) => !beside(l));
  // Listed in the config all the same: an earlier name of this project, or taken in by mistake. Only the human knows.
  const listed = inGroup.filter((l) => Object.hasOwn(known, l.id));
  const show = (l) => `"${l.name}" (${l.id})`;
  const strange = listed.filter((l) => !ours.includes(l)), double = listed.filter((l) => own.includes(l) && beside(l));
  if (strange.length || double.length) throw new Error([
    ...(strange.length ? [`linear.labels in ${CONFIG_FILE} lists ${strange.map(show).join(', ')}, with a name after the "${LABEL_SEP}" that is not this project's ("${slug(project.name)}"). Ask the human whose it is. An earlier name of this project: add that name to linear.aliases. Another project's label: take its id out of linear.labels`] : []),
    ...double.map((l) => `linear.labels in ${CONFIG_FILE} lists ${show(l)}, and there is ${show(beside(l))} with this project's name on it. A purpose has one label here, and that is the second one. Ask the human whether another project uses the first; then take its id out of linear.labels (issues that have it keep it)`),
    'Then run the setup again; until then nothing is changed'].join('. '));
  // Two projects can have one name after the "·" ("Shop" and "Shop!", or our old name taken by a new project).
  const unsure = ours.filter((l) => suffixOf(l.name) !== null && !Object.hasOwn(known, l.id));
  const others = unsure.length ? (await api.all('projects', PROJECTS, {})).filter((p) => p.id !== project.id) : [];
  for (const l of unsure) {
    const other = others.find((p) => slug(p.name) === slug(suffixOf(l.name)));
    if (other) throw new Error(`the label ${show(l)} can be this project's or that of the project "${other.name}": both names give "${slug(other.name)}". Ask the human whose it is. This project's: add "${l.id}": "${labelNode(l.name)}" to linear.labels in ${CONFIG_FILE}. The other one's: give this project a group of its own with --label-group. Then run the setup again; until then nothing is changed`);
  }
  const taken = (n) => labels.some((l) => visible(l) && same(l.name, n));
  const suffixed = (node) => `${node}${LABEL_SEP}${slug(project.name)}`;
  const free = (node, wanted = [node, suffixed(node)]) => {
    const label = wanted.find((n) => !taken(n));
    if (!label) throw new Error(`Linear already has labels named ${wanted.map((n) => `"${n}"`).join(' and ')} (retired ones count too); rename one, or pick another group with --label-group`);
    return label;
  };
  const e = await planEdits({
    opts, nodes, known,
    items: live.map((l) => ({ id: l.id, name: l.name, node: labelNode(l.name) })),
    tasksOf: async (i) => (await api.all('issues', ISSUES, { id: i.id })).map((x) => ({
      name: `${x.identifier} ${x.title}`,
      ...(x.project && x.project.id === project.id ? {} : { elsewhere: x.project ? x.project.name : 'no project' }),
    })),
    // The suffix says whose label it is: it stays.
    newName: (i, node) => (i.name === i.node ? free(node) : free(node, [`${node}${i.name.slice(i.node.length)}`])),
  });
  // A purpose that is back gets the label it had: the one in the config, else one with our name on it, else a plain one.
  const had = (node) => {
    const all = retired.filter((l) => labelNode(l.name) === node);
    return all.find((l) => known[l.id] === node) || all.find((l) => suffixOf(l.name) !== null) || all[0];
  };
  for (const node of nodes) if (!e.items.some((i) => i.node === node)) {
    const old = had(node);
    create.push(old ? { name: old.name, node, on: old.id, teamId } : { name: free(node), node, teamId });
  }
  const ids = Object.fromEntries(e.items.filter((i) => nodes.includes(i.node)).map((i) => [i.id, i.node]));
  section.labels = { ...mapAfter(known, e.edit), ...ids };
  const key = teams.find((t) => t.id === teamId);
  return { config: next, create, edit: e.edit, leftover: e.leftover, unlisted: e.unlisted, parentId: parent ? parent.id : null, where: `Linear, ${teamId === null ? 'the whole workspace' : `team ${key ? key.key : teamId}`}`, group };
}

// Does what plan() listed, in order. A failure keeps what was done: a later plan() finds it there.
async function apply({ plan: p, env, fetch }) {
  const api = client(p.config, env, fetch);
  const config = JSON.parse(JSON.stringify(p.config));
  const created = [], done = new Set();
  let parentId = p.parentId;
  const write = async (field, query, variables) => {
    const made = (await api.ask(query, variables))[field];
    if (!made || !made.success) throw new Error('Linear: not done');
    return made;
  };
  for (const c of inOrder(p)) {
    try {
      if (c.op === 'rename') await write('issueLabelUpdate', RENAME, { id: c.id, input: { name: c.to } });
      else if (c.op) await write('issueLabelRetire', RETIRE, { id: c.id });
      else if (c.on) {
        await write('issueLabelRestore', RESTORE, { id: c.on });
        config.linear.labels[c.on] = c.node;
      } else {
        const input = { name: c.name, ...(c.teamId ? { teamId: c.teamId } : {}), ...(c.group ? { isGroup: true } : { parentId }) };
        const { issueLabel } = await write('issueLabelCreate', CREATE, { input });
        if (!issueLabel || !issueLabel.id) throw new Error('Linear: the answer does not say which label was made; run the setup again, it finds the label');
        if (c.group) parentId = issueLabel.id;
        else config.linear.labels[issueLabel.id] = c.node;
      }
    } catch (e) {
      config.linear.labels = mapWithout(config.linear.labels, p.edit.filter((x) => !done.has(x)));
      return { config, created, error: `${e.message} (${c.op ? describeEdit(c) : `${c.on ? 'restoring' : 'creating'} "${c.name}"`})` };
    }
    done.add(c);
    created.push(c.name);
  }
  return { config, created };
}

const describe = (c) => (c.group ? `${c.name} (label group)` : c.on ? `${c.name} (restored${suffixOf(c.name) === null ? '; it has no project name on it, so other projects may use it too' : ''})` : c.name);

// A call that creates an issue in the configured project, with the label of `node` or with none.
function sample(config, node) {
  const c = config.linear;
  return { tool_name: 'mcp__linear__create_issue', tool_input: { title: 'gate check', project: c.project, ...(c.milestones && c.milestones.length ? { milestone: c.milestones[0] } : {}), labels: node ? [node] : [] } };
}

module.exports = { plan, apply, describe, sample, projects, keyEnv };
