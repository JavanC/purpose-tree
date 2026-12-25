'use strict';
// The set-up half of the Asana tracker: the project's purpose field and its options, and their ids in the config.
// The field is made in the one project (a "local" field: a custom_field object given to addCustomFieldSetting).
// A field the whole workspace shares is read, never changed: that would change it in every project.
// Contract (purpose-tree/references/contract.md, "Adding an adapter"): plan() reads only; apply() does what
// plan() listed. The key comes from the environment only.
const path = require('path');
const { labelNode, token, getJson, MAX_PAGES } = require(path.join(__dirname, '..', 'common.cjs'));
const { planEdits, inOrder, mapAfter, mapWithout, describeEdit } = require(path.join(__dirname, '..', 'edits.cjs'));

const API = 'https://app.asana.com/api/1.0';
const KEY_ENV = 'ASANA_TOKEN';
const MAX_OPTIONS = 500; // Asana's limit for one field; options switched off count too
const FIELDS = ['gid', 'name', 'resource_subtype', 'is_global_to_workspace', 'enum_options.gid', 'enum_options.name', 'enum_options.enabled'].map((f) => `custom_field.${f}`).join(',');

const keyEnv = (config) => (config && config.asana && config.asana.token_env) || KEY_ENV;

// A gid, or a link to the project: app.asana.com/0/<gid>/… or app.asana.com/1/<workspace>/project/<gid>/…
function projectGid(s) {
  const m = /^(\d+)$/.exec(String(s).trim()) || /app\.asana\.com\/1\/\d+\/project\/(\d+)/.exec(s) || /app\.asana\.com\/0\/(\d+)/.exec(s);
  if (!m) throw new Error(`"${s}" is not an Asana project: pass the link of the project, or its gid`);
  return m[1];
}

function client(config, env, fetch) {
  const headers = { Authorization: `Bearer ${token(env, config && config.asana, KEY_ENV)}`, Accept: 'application/json' };
  const read = async (where, query) => {
    const out = [];
    let offset = null;
    for (let i = 0; i < MAX_PAGES; i++) {
      const q = new URLSearchParams({ ...query, limit: '100', ...(offset ? { offset } : {}) });
      const d = await getJson(fetch, `${API}${where}?${q}`, { headers }, 'Asana');
      if (!d || !Array.isArray(d.data)) throw new Error('Asana: the answer has no data');
      out.push(...d.data);
      if (!d.next_page || !d.next_page.offset) return out;
      offset = d.next_page.offset;
    }
    throw new Error(`Asana: more than ${MAX_PAGES} pages; stopped`);
  };
  const write = (method, where, data) => getJson(fetch, `${API}${where}`, { method, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ data }) }, 'Asana');
  const fields = async (project) => (await read(`/projects/${project}/custom_field_settings`, { opt_fields: FIELDS })).map((x) => x && x.custom_field).filter(Boolean);
  return { read, write, fields };
}

const local = (f) => f.is_global_to_workspace === false;
const UNSAID = 'Asana: the answer does not say whether the field is for the whole workspace';
function optionsOf(f) {
  // Not the same as a field with no options: every option would be made a second time.
  if (!Array.isArray(f.enum_options)) throw new Error(`Asana: the answer does not list the options of the field "${f.name}"`);
  return f.enum_options.map((o) => ({ id: o.gid, name: o.name, node: labelNode(o.name), on: o.enabled !== false }));
}
const idsOf = (items, nodes) => Object.fromEntries(items.filter((i) => nodes.includes(i.node)).map((i) => [i.id, i.node]));

// What is left to do by hand, in Asana's words.
function byHand(field, create, edit = []) {
  const names = create.filter((c) => c.node).map((c) => c.name).join(', ');
  const todo = create.some((c) => c.field) ? [`add a single-select field "${field}" to the project, with these options: ${names}`]
    : names ? [`add (or switch on again) these options to the field "${field}": ${names}`] : [];
  for (const e of edit) todo.push(e.op === 'remove' ? `switch off the option "${e.name}" of the field "${field}"` : `${describeEdit(e)} in the field "${field}"`);
  return `in Asana, ${todo.join('; ')}. Then run the setup again`;
}
const NO_PLAN = 'the plan of this Asana workspace has no custom fields for the project (HTTP 402), so the setup cannot make them';
const NO_RIGHT = 'this key is not allowed to change the field in Asana (HTTP 403: it may need edit rights on the project, or the field is locked)';
const refusal = (e) => (e.status === 402 ? NO_PLAN : e.status === 403 ? NO_RIGHT : null);

// → { config, create: [{name, field?, node?, on?}], edit, leftover, where, yours? }. Throws when the human must choose or fix something.
async function plan({ config, opts = {}, nodes, env, fetch }) {
  const old = (config && config.asana) || {};
  if (!opts.project && !old.project) throw new Error('which Asana project? pass --project "<link of the project>"');
  const project = opts.project ? projectGid(opts.project) : String(old.project);
  let field = opts.labelGroup || old.field || 'Purpose';
  const section = { ...old, project, field };
  const moved = old.project && String(old.project) !== project;
  if (moved || (old.field && old.field !== field)) for (const k of ['field_gid', 'options']) delete section[k]; // another field's ids
  if (moved) delete section.started_sections;
  const next = { ...config, tracker: 'asana', asana: section };
  const nothing = { config: next, create: [], edit: [], leftover: [] };
  const fresh = [{ name: field, field: true }, ...nodes.map((node) => ({ name: node, node }))];
  if (!env[keyEnv(config)]) {
    const known = new Set(Object.values(section.options || {}));
    const missing = nodes.filter((n) => !known.has(n));
    return { ...nothing, where: null, yours: missing.length
      ? `options in the Asana field "${field}" for: ${missing.join(', ')}. The setup makes them once it has a key that may write`
      : 'the config lists an option for every purpose; whether they are still in Asana was not checked' };
  }

  const api = client(config, env, fetch);
  const where = `Asana, project ${project}`;
  let fields;
  try { fields = await api.fields(project); } catch (e) {
    if (e.status === 402) return { ...nothing, where, yours: `${NO_PLAN}. If you can: ${byHand(field, fresh)}` };
    throw e;
  }
  // The field the config knows, whatever it is called now; its name only when there is none.
  const ours = fields.find((x) => section.field_gid && x.gid === String(section.field_gid));
  const named = ours ? [ours] : fields.filter((x) => x.name === field);
  const f = named.find((x) => x.resource_subtype === 'enum');
  if (ours) field = ours.name;
  if (!opts.labelGroup) section.field = field; // with --label-group, the name in the config stays the one that was asked for
  if (!f && named.length) throw new Error(`the project has a field "${field}" that is not a single-select; pick another name with --label-group`);
  if (!f) {
    if (nodes.length > MAX_OPTIONS) throw new Error(`${nodes.length} purposes, and an Asana field holds ${MAX_OPTIONS} options`);
    await planEdits({ opts, nodes, items: [] }); // nothing to rename here: it says so
    return { ...nothing, create: fresh, where };
  }

  const all = optionsOf(f);
  const live = all.filter((i) => i.on);
  const known = section.options || {};
  section.field_gid = f.gid;
  if (typeof f.is_global_to_workspace !== 'boolean') throw new Error(UNSAID);
  if (!local(f)) {
    const why = `the field "${field}" is shared by the whole workspace, so the setup does not change it: that would change it in every project`;
    if ((opts.rename || []).length || (opts.remove || []).length) throw new Error(why);
    section.options = { ...known, ...idsOf(live, nodes) };
    const missing = nodes.filter((n) => !live.some((i) => i.node === n)).map((node) => ({ name: node, node }));
    return { ...nothing, where, ...(missing.length ? { yours: `${why}. Either ${byHand(field, missing)}; or use --label-group "<another name>" to get a field of this project alone` } : {}) };
  }

  let tasks = null; // read once, and only when an option is about to change
  const tasksOf = async (i) => {
    // completed_since long ago: the finished tasks too
    tasks = tasks || await api.read('/tasks', { project, completed_since: '1970-01-01T00:00:00.000Z', opt_fields: 'name,custom_fields.gid,custom_fields.enum_value.gid' });
    return tasks.filter((t) => (t.custom_fields || []).some((c) => c && c.gid === f.gid && c.enum_value && c.enum_value.gid === i.id)).map((t) => ({ name: t.name || t.gid }));
  };
  const e = await planEdits({ opts, nodes, items: live, known, tasksOf, newName: (i, node) => node });
  const create = nodes.filter((n) => !e.items.some((i) => i.node === n)).map((node) => {
    const off = all.find((i) => !i.on && i.node === node);
    return off ? { name: off.name, node, on: off.id } : { name: node, node };
  });
  if (all.length + create.filter((c) => !c.on).length > MAX_OPTIONS) throw new Error(`the field "${field}" would have more than ${MAX_OPTIONS} options (those switched off count too)`);
  section.options = { ...mapAfter(known, e.edit), ...idsOf(e.items, nodes) };
  return { config: next, create, edit: e.edit, leftover: e.leftover, unlisted: e.unlisted, fieldGid: f.gid, where };
}

// Makes what plan() listed, then reads the field back: the ids in the config are the ones that are there.
// A failure keeps what was made: a later plan() finds it. → { config, created, error? | yours? }
// yours: Asana said no (the plan, or the rights), and what is left is for the human. config null: write none. That is
// so for a new field until Asana has said is_global_to_workspace: false.
async function apply({ plan: p, env, fetch }) {
  const api = client(p.config, env, fetch);
  const config = JSON.parse(JSON.stringify(p.config));
  const { project, field } = config.asana;
  const nodes = p.create.filter((c) => c.node).map((c) => c.node);
  const done = new Set();
  const result = (more) => ({ config, created: [...done].map((x) => x.name), ...more });
  const LOOK = `Look in Asana: open the project and the settings of its field "${field}"; a field that is in the field library is for the whole workspace. If it is there and no other project has a use for it, delete it before you run the setup again`;
  const unsure = (why) => result({ config: null, error: `${why}. No config was written. ${LOOK}` });
  const shared = () => unsure(`Asana made the field "${field}" for the whole workspace, not for this project alone`);
  const making = p.create.some((c) => c.field);
  let fieldGid = p.fieldGid, stop = null, ours = !making; // ours: Asana said that the field is this project's alone
  try {
    if (making) {
      const d = await api.write('POST', `/projects/${project}/addCustomFieldSetting?opt_fields=${FIELDS}`, { custom_field: { name: field, resource_subtype: 'enum', enum_options: nodes.map((name) => ({ name })) } });
      for (const c of p.create) done.add(c);
      const made = d && d.data && d.data.custom_field;
      if (!made || !made.gid) throw new Error('Asana: the answer does not say which field was made');
      if (made.is_global_to_workspace === true) return shared();
      fieldGid = made.gid;
      ours = local(made);
      if (ours) Object.assign(config.asana, { field_gid: fieldGid, options: idsOf(optionsOf(made), nodes) }); // holds when it cannot be read back
    } else for (const x of inOrder(p)) {
      if (x.op) await api.write('PUT', `/enum_options/${x.id}`, x.op === 'remove' ? { enabled: false } : { name: x.to });
      else if (x.on) await api.write('PUT', `/enum_options/${x.on}`, { enabled: true });
      else await api.write('POST', `/custom_fields/${fieldGid}/enum_options`, { name: x.name });
      done.add(x);
    }
  } catch (e) { stop = e; }
  const left = { create: p.create.filter((c) => !done.has(c)), edit: p.edit.filter((e) => !done.has(e)) };
  config.asana.options = mapWithout(config.asana.options, left.edit);

  if (fieldGid && done.size) {
    try {
      const f = (await api.fields(project)).find((x) => x.gid === fieldGid);
      if (!f) throw new Error(`Asana: the field "${field}" is not in the project when read back`);
      if (f.is_global_to_workspace === true) return shared();
      if (!local(f)) throw new Error(UNSAID);
      ours = true;
      const live = optionsOf(f).filter((i) => i.on);
      config.asana.field_gid = fieldGid;
      Object.assign(config.asana.options, idsOf(live, nodes));
      const wrong = [...done].filter((x) => (x.op === 'remove' ? live.some((i) => i.id === x.id)
        : x.op ? !live.some((i) => i.id === x.id && i.name === x.to)
          : x.node && !live.some((i) => i.node === x.node)));
      if (wrong.length) throw new Error(`Asana: not there when read back: ${wrong.map((x) => (x.op ? describeEdit(x) : x.name)).join(', ')}`);
    } catch (e) { stop = stop || e; }
  }
  if (!Object.keys(config.asana.options).length) delete config.asana.options;
  if (!stop) return result();
  const todo = left.create.length || left.edit.length;
  if (todo && refusal(stop)) return result({ yours: `${refusal(stop)}. By hand: ${byHand(field, left.create, left.edit)}` });
  if (ours) return result({ error: stop.message });
  // 4xx to the write itself: the field was not made. Anything else, a 4xx to the read after it too: nobody knows.
  if (!done.size && stop.status >= 400 && stop.status < 500) return result({ config: null, error: `${stop.message}. The field "${field}" was not made, and no config was written${stop.status === 400 ? '. If the workspace has a field of that name, pick another with --label-group' : ''}` });
  return unsure(`${stop.message}. The field "${field}" may have been made all the same, and Asana did not say that it is for this project alone: it may be for the whole workspace`);
}

const describe = (c) => (c.field ? `${c.name} (single-select field, in this project only)` : c.on ? `${c.name} (switched on again)` : c.name);

function sample(config, node) {
  const c = config.asana;
  return { tool_name: 'mcp__asana__create_tasks', tool_input: { tasks: [{ name: 'gate check', project_id: String(c.project), custom_fields: JSON.stringify(node ? { [c.field_gid || c.field || 'Purpose']: node } : {}) }] } };
}

module.exports = { plan, apply, describe, sample, keyEnv, projectGid };
