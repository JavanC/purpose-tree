'use strict';
// The set-up half of the GitHub tracker: which labels are missing, create them, fill the config.
// Contract (purpose-tree/references/contract.md, "Adding an adapter"): plan() reads only; apply() does what
// plan() listed; sample() is a create call for checking the gate. The key comes from the environment only.
const path = require('path');
const { LABEL_SEP, labelNode } = require(path.join(__dirname, '..', 'common.cjs'));
const { planEdits, inOrder, mapAfter, mapWithout, describeEdit } = require(path.join(__dirname, '..', 'edits.cjs'));
const { KEY_ENV, same, repoName, client } = require(path.join(__dirname, 'api.cjs'));

const COLOR = '1f7a4d';
const DESCRIPTION = 'A purpose in the purpose tree of this repository';

const keyEnv = (config) => (config && config.github && config.github.token_env) || KEY_ENV;

// "<owner>/<repo>", from that or from an address of the repository, as the browser or git gives it.
function projectName(given) {
  const bare = String(given).trim().replace(/^(https?:\/\/|ssh:\/\/)?(git@)?(www\.)?github\.com[/:]/i, '').replace(/[?#].*$/, '');
  const name = repoName(bare.split('/').slice(0, 2).join('/').replace(/\.git$/, ''));
  if (!name) throw new Error(`"${given}" is not a GitHub repository; pass --project <owner>/<repo>, or its link`);
  return name;
}

// → { config, create: [{name, node, on?, use?}] (on: the id of an archived label, to take out of the archive; use: the
// id of one that is there and not in the config), edit, leftover, unlisted, where, yours? }
async function plan({ config, opts = {}, nodes, env, fetch }) {
  const old = (config && config.github) || {};
  const given = opts.project || old.project;
  if (!given) throw new Error('which GitHub repository? pass --project <owner>/<repo>, or its link');
  const name = projectName(given);
  const section = { ...old, project: name };
  const next = { ...config, tracker: 'github', github: section };
  const forget = () => { delete section.labels; delete section.aliases; }; // another repository's
  const moved = (to) => old.project && !same(old.project, to);
  if (!env[keyEnv(config)]) {
    // A new name, or another repository? Only GitHub can say, and the gate needs the old name in the first case.
    if (moved(name)) throw new Error(`the config names ${old.project}, not ${name}. To see whether that is a new name or another repository, the setup needs the key: set ${keyEnv(config)}, then run it again`);
    const known = new Set(Object.values(section.labels || {}));
    const missing = nodes.filter((n) => !known.has(n));
    return { config: next, create: [], edit: [], leftover: [], where: null, yours: missing.length
      ? `labels in ${name} for: ${missing.join(', ')}. The setup makes them once it has a key that may write`
      : 'the config lists a label for every purpose; whether they are still on GitHub was not checked' };
  }

  const at = (project) => client({ config, env, fetch, project });
  // GitHub answers for a repository that was renamed or moved under its old name too, and says the new one.
  const nameNow = async (project) => {
    const r = await at(project).ask('GET', '');
    if (!r || !repoName(r.full_name)) throw new Error('GitHub: the answer does not say which repository it is');
    if (r.has_issues === false) throw new Error(`issues are turned off in ${r.full_name}; turn them on in its settings, then run the setup again`);
    return r.full_name;
  };
  section.project = await nameNow(name);
  if (moved(section.project)) {
    const before = same(old.project, name) ? section.project : await nameNow(old.project).catch(() => null);
    if (!before || !same(before, section.project)) forget();
    // An agent may go on using the old name, and GitHub takes it: the gate has to know it.
    else if (!(old.aliases || []).some((a) => same(a, old.project))) section.aliases = [...(old.aliases || []), old.project];
  }

  const api = at(section.project);
  const labels = (await api.all('/labels', {}, 'labels')).map((l) => ({ id: String(l.id), name: l.name, node: labelNode(l.name), archived: Boolean(l.archived_at) }));
  const known = section.labels || {};
  const listed = (l) => Object.hasOwn(known, l.id);
  const asked = [...nodes, ...(opts.rename || []).map(([from]) => from), ...(opts.remove || [])];
  const live = labels.filter((l) => !l.archived && (listed(l) || (l.name === l.node && asked.includes(l.node))));
  const e = await planEdits({
    opts, nodes, known, items: live,
    // Closed issues and pull requests too: they have a purpose as well.
    tasksOf: async (i) => (await api.all('/issues', { state: 'all', labels: i.name }, 'issues')).map((n) => ({ name: `${n.pull_request ? 'pull request ' : ''}#${n.number} ${n.title}` })),
    newName: (i, node) => {
      const to = `${node}${i.name.slice(i.node.length)}`; // what comes after the "·" stays
      const taken = labels.find((l) => l.id !== i.id && same(l.name, to));
      if (taken) throw new Error(`${section.project} already has a label "${taken.name}"${taken.archived ? ', in the archive' : ''}, so "${i.name}" cannot get that name. Rename or delete that one first`);
      return to;
    },
  });
  const create = [];
  for (const node of nodes) {
    const mine = e.items.filter((i) => i.node === node);
    if (mine.some(listed)) continue;
    const there = mine[0] || labels.find((l) => l.archived && listed(l) && l.node === node) || labels.find((l) => same(l.name, node));
    // The gate and the snapshot compare ids as they are written.
    if (there && there.node !== node) throw new Error(`${section.project} has a label "${there.name}", and GitHub does not tell it apart from "${node}". Rename that label to "${node}", or to something else, then run the setup again`);
    create.push(!there ? { name: node, node } : there.archived ? { name: there.name, node, on: there.id } : { name: there.name, node, use: there.id });
  }
  const ids = Object.fromEntries(e.items.filter((i) => listed(i) && nodes.includes(i.node)).map((i) => [i.id, i.node]));
  section.labels = { ...mapAfter(known, e.edit), ...ids };
  return { config: next, create, edit: e.edit, leftover: e.leftover, unlisted: e.unlisted, where: `the GitHub repository ${section.project}` };
}

const doing = (c) => (c.op === 'remove' ? `archive "${c.name}"` : c.op ? describeEdit(c) : c.on ? `take "${c.name}" out of the archive` : `create "${c.name}"`);

// Does what plan() listed, in order. A failure keeps what was done: a later plan() finds it there.
async function apply({ plan: p, env, fetch }) {
  const config = JSON.parse(JSON.stringify(p.config));
  const api = client({ config, env, fetch, project: config.github.project });
  const created = [], done = new Set();
  const change = (name, body) => api.ask('PATCH', `/labels/${encodeURIComponent(name)}`, body);
  const steps = inOrder(p);
  for (const c of steps) {
    try {
      if (c.op === 'rename') await change(c.name, { new_name: c.to });
      else if (c.op || c.on) {
        // Archived, not deleted: it can be undone, and an issue this key cannot see keeps its label.
        const l = await change(c.name, { archived: Boolean(c.op) });
        if (!l || Boolean(l.archived_at) !== Boolean(c.op)) throw new Error('GitHub: not done: the answer shows the label as it was');
      } else if (!c.use) {
        const l = await api.ask('POST', '/labels', { name: c.name, color: COLOR, description: DESCRIPTION });
        if (!l || !l.id) throw new Error('GitHub: the answer does not say which label was made; run the setup again, it finds the label');
        c.made = String(l.id);
      }
      if (!c.op) config.github.labels[c.on || c.use || c.made] = c.node;
    } catch (e) {
      config.github.labels = mapWithout(config.github.labels, p.edit.filter((x) => !done.has(x)));
      const left = steps.filter((x) => !done.has(x));
      if (e.status === 403 || e.status === 404) return { config, created, yours: `${e.message}. To write labels the key needs "Issues: read and write" for this repository, and its owner write access. Or by hand, then run the setup again: ${left.filter((x) => !x.use).map(doing).join('; ')}` };
      return { config, created, error: `${e.message} (${doing(c)})` };
    }
    done.add(c);
    created.push(c.name);
  }
  return { config, created };
}

const describe = (c) => (c.use ? `${c.name} (a label that is there already: issues that have it count for this purpose)` : c.on ? `${c.name} (taken out of the archive)` : c.name);

// A call that creates an issue in the configured repository, with the label of `node` or with none.
function sample(config, node) {
  const [owner, repo] = config.github.project.split('/');
  return { tool_name: 'mcp__github__issue_write', tool_input: { method: 'create', owner, repo, title: 'gate check', labels: node ? [node] : [] } };
}

module.exports = { plan, apply, describe, sample, keyEnv, projectName };
