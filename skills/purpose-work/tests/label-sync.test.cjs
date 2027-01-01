'use strict';
// Run: node --test skills/purpose-work/tests/label-sync.test.cjs
// The labels in the tracker follow the tree: made, used again, renamed, removed. All of it against stand-ins for
// the APIs of Asana and Linear that keep state and record every write; nothing reaches the network.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const path = require('path');

const T = path.join(__dirname, '..', 'adapters', 'trackers');
const asana = require(path.join(T, 'asana', 'setup.cjs'));
const linear = require(path.join(T, 'linear', 'setup.cjs'));

const KEY = 'secret-key-value';
const env = { ASANA_TOKEN: KEY, LINEAR_API_KEY: KEY };
const copy = (x) => JSON.parse(JSON.stringify(x));

// ---- Asana ---------------------------------------------------------------------------------------
// fields: [{gid, name, resource_subtype, is_global_to_workspace, enum_options}]; tasks: [{gid, name, option}]
function asanaApi({ fields = [], tasks = [], refuse = null, makesGlobal = false, loses = null, pageSize = 100 } = {}) {
  const s = { fields: copy(fields), tasks, writes: [], reads: [] };
  let n = 0;
  const answer = (status, data, more) => ({ ok: status < 400, status, json: async () => ({ data, ...more }) });
  const page = (u, list) => {
    const at = Number(u.searchParams.get('offset') || 0);
    return answer(200, copy(list.slice(at, at + pageSize)), { next_page: at + pageSize < list.length ? { offset: String(at + pageSize) } : null });
  };
  s.fetch = async (url, o = {}) => {
    const u = new URL(url), p = u.pathname.replace('/api/1.0', ''), method = o.method || 'GET';
    assert.strictEqual(o.headers.Authorization, `Bearer ${KEY}`);
    if (method === 'GET') {
      s.reads.push(url);
      if (p === '/projects/123/custom_field_settings') return refuse && refuse.GET ? answer(refuse.GET) : page(u, s.fields.map((f) => ({ custom_field: f })));
      if (p === '/tasks') {
        assert.strictEqual(u.searchParams.get('project'), '123');
        assert.match(u.searchParams.get('completed_since'), /^1970/, 'finished tasks are asked for too');
        return page(u, s.tasks.map((t) => ({ gid: t.gid, name: t.name, custom_fields: [{ gid: 'f1', enum_value: t.option ? { gid: t.option } : null }] })));
      }
      throw new Error(`unexpected GET ${p}`);
    }
    const body = JSON.parse(o.body).data;
    s.writes.push([method, p, body]);
    if (refuse && refuse[method]) return answer(refuse[method]);
    const option = (name) => ({ gid: `o${++n}`, name, enabled: true });
    let m;
    if (method === 'POST' && p === '/projects/123/addCustomFieldSetting') {
      const f = { gid: 'f1', ...body.custom_field, is_global_to_workspace: makesGlobal, enum_options: body.custom_field.enum_options.filter((x) => x.name !== loses).map((x) => option(x.name)) };
      s.fields.push(f);
      return answer(200, { custom_field: copy(f) });
    }
    if (method === 'POST' && (m = /^\/custom_fields\/(\w+)\/enum_options$/.exec(p))) {
      const made = option(body.name);
      s.fields.find((f) => f.gid === m[1]).enum_options.push(made);
      return answer(201, copy(made));
    }
    if (method === 'PUT' && (m = /^\/enum_options\/(\w+)$/.exec(p))) {
      const it = s.fields.flatMap((f) => f.enum_options).find((x) => x.gid === m[1]);
      return answer(200, copy(Object.assign(it, body)));
    }
    throw new Error(`unexpected ${method} ${p}`);
  };
  return s;
}
const field = (options, o = {}) => ({ gid: 'f1', name: 'Purpose', resource_subtype: 'enum', is_global_to_workspace: false, enum_options: Object.entries(options).map(([gid, name]) => ({ gid, name: name.replace(/^-/, ''), enabled: !name.startsWith('-') })), ...o });
const asanaConfig = (options) => ({ tracker: 'asana', asana: { project: '123', field: 'Purpose', field_gid: 'f1', options } });
const planA = (s, nodes, opts = {}, config = null) => asana.plan({ config, opts: { project: '123', ...opts }, nodes, env, fetch: s.fetch });
const applyA = (s, plan) => asana.apply({ plan, env, fetch: s.fetch });
const names = (p) => p.create.map(asana.describe);

test('asana: the plan lists the field and one option per purpose, and writes nothing', async () => {
  const s = asanaApi();
  const p = await planA(s, ['root', 'search']);
  assert.deepStrictEqual(names(p), ['Purpose (single-select field, in this project only)', 'root', 'search']);
  assert.strictEqual(p.yours, undefined);
  assert.deepStrictEqual(s.writes, []);
});

test('asana: apply makes the field in the project alone, reads it back, and puts its ids in the config', async () => {
  const s = asanaApi();
  const r = await applyA(s, await planA(s, ['root', 'search']));
  assert.strictEqual(r.error, undefined);
  assert.deepStrictEqual(s.writes, [['POST', '/projects/123/addCustomFieldSetting', { custom_field: { name: 'Purpose', resource_subtype: 'enum', enum_options: [{ name: 'root' }, { name: 'search' }] } }]]);
  assert.strictEqual(s.reads.length, 2, 'the plan, and once more after the writing');
  assert.deepStrictEqual(r.config, asanaConfig({ o1: 'root', o2: 'search' }));
  const again = await planA(s, ['root', 'search'], {}, r.config);
  assert.deepStrictEqual([again.create, again.edit, again.leftover, again.config], [[], [], [], r.config], 'a second run has nothing to do');
});

test('asana: a field that is there is used; only the missing options are added, and one that was switched off is switched on', async () => {
  const s = asanaApi({ fields: [field({ a: 'root', b: '-covers', c: 'mine' })] });
  const p = await planA(s, ['root', 'search', 'covers']);
  assert.deepStrictEqual(names(p), ['search', 'covers (switched on again)']);
  assert.deepStrictEqual(p.leftover, [], 'an option the config never knew is not ours to talk about');
  const r = await applyA(s, p);
  assert.deepStrictEqual(s.writes, [['POST', '/custom_fields/f1/enum_options', { name: 'search' }], ['PUT', '/enum_options/b', { enabled: true }]]);
  assert.deepStrictEqual(r.config.asana.options, { a: 'root', b: 'covers', o1: 'search' });
});

test('asana: the field is found behind the first page of fields, so no second one is made', async () => {
  const s = asanaApi({ fields: [field({ x: 'x' }, { gid: 'f9', name: 'Size' }), field({ a: 'root' })], pageSize: 1 });
  assert.deepStrictEqual((await planA(s, ['root'])).create, []);
});

test('asana: a field of that name that is not a single-select stops', async () => {
  await assert.rejects(planA(asanaApi({ fields: [field({}, { resource_subtype: 'text' })] }), ['root']), /not a single-select[\s\S]*--label-group/);
});

for (const [status, why] of [[402, /plan/], [403, /not allowed/]]) test(`asana: HTTP ${status} on the write: by hand after all, and why`, async () => {
  const s = asanaApi({ refuse: { POST: status } });
  const r = await applyA(s, await planA(s, ['root', 'search']));
  assert.strictEqual(r.error, undefined);
  assert.match(r.yours, why);
  assert.match(r.yours, /single-select field "Purpose"[\s\S]*root, search/);
  assert.strictEqual(s.writes.length, 1);
  assert.ok(!('options' in r.config.asana) || !Object.keys(r.config.asana.options).length);
  const old = asanaApi({ fields: [field({ a: 'root' })], refuse: { POST: status } });
  const more = await applyA(old, await planA(old, ['root', 'search', 'covers']));
  assert.match(more.yours, why);
  assert.match(more.yours, /options to the field "Purpose": search, covers/);
  assert.strictEqual(old.writes.length, 1, 'stops at the first no');
});

test('asana: a plan without custom fields that says so on the read is by hand too; any other failure is an error', async () => {
  const p = await planA(asanaApi({ refuse: { GET: 402 } }), ['root']);
  assert.match(p.yours, /plan[\s\S]*root/);
  assert.deepStrictEqual(p.create, []);
  await assert.rejects(planA(asanaApi({ refuse: { GET: 500 } }), ['root']), /HTTP 500/);
  const s = asanaApi({ refuse: { POST: 500 } });
  const r = await applyA(s, await planA(s, ['root']));
  assert.match(r.error, /HTTP 500/);
  assert.strictEqual(r.yours, undefined);
});

test('asana: a new field that turns out to be for the whole workspace stops: no config, and it says so', async () => {
  const s = asanaApi({ makesGlobal: true });
  const r = await applyA(s, await planA(s, ['root']));
  assert.match(r.error, /whole workspace/);
  assert.strictEqual(r.config, null);
  assert.strictEqual(s.writes.length, 1);
});

test('asana: a field shared by the whole workspace is read, never changed; one that does not say is not used', async () => {
  const s = asanaApi({ fields: [field({ a: 'root', b: 'old' }, { is_global_to_workspace: true })] });
  const p = await planA(s, ['root', 'search']);
  assert.deepStrictEqual(p.create, []);
  assert.match(p.yours, /whole workspace[\s\S]*search[\s\S]*--label-group/);
  assert.deepStrictEqual(p.config.asana.options, { a: 'root' });
  await assert.rejects(planA(s, ['root'], { remove: ['old'] }), /whole workspace/);
  assert.deepStrictEqual(s.writes, []);
  for (const flag of [undefined, null]) await assert.rejects(planA(asanaApi({ fields: [field({ a: 'root' }, { is_global_to_workspace: flag })] }), ['root']), /does not say whether/);
});

test('asana: an option that is missing when read back is an error, not a success', async () => {
  const s = asanaApi({ loses: 'search' });
  const r = await applyA(s, await planA(s, ['root', 'search']));
  assert.match(r.error, /search/);
  assert.deepStrictEqual(r.config.asana.options, { o1: 'root' });
});

test('asana: a purpose that left the tree is reported with its tasks, and nothing is done about it', async () => {
  const s = asanaApi({ fields: [field({ a: 'root', b: 'find' })], tasks: [{ gid: '1', name: 'Typos', option: 'b' }, { gid: '2', name: 'Other', option: 'a' }] });
  const p = await planA(s, ['root'], {}, asanaConfig({ a: 'root', b: 'find' }));
  assert.deepStrictEqual(p.leftover, [{ name: 'find', node: 'find', tasks: ['Typos'] }]);
  assert.deepStrictEqual([p.create, p.edit], [[], []]);
});

test('asana: rename keeps the option, so its tasks keep their purpose; the plan names them', async () => {
  const s = asanaApi({ fields: [field({ a: 'root', b: 'find' })], tasks: [{ gid: '1', name: 'Typos', option: 'b' }] });
  const opts = { rename: [['find', 'search']] };
  const p = await planA(s, ['root', 'search'], opts, asanaConfig({ a: 'root', b: 'find' }));
  assert.deepStrictEqual(p.create, []);
  assert.deepStrictEqual(p.edit.map((e) => [e.op, e.name, e.to, e.tasks]), [['rename', 'find', 'search', ['Typos']]]);
  const r = await applyA(s, p);
  assert.deepStrictEqual(s.writes, [['PUT', '/enum_options/b', { name: 'search' }]]);
  assert.deepStrictEqual(r.config.asana.options, { a: 'root', b: 'search' });
  const again = await planA(s, ['root', 'search'], opts, r.config);
  assert.deepStrictEqual([again.edit, again.create], [[], []], 'the same call again has nothing to do');
});

test('asana: remove switches off an option no task has; one in use, finished tasks included, stays', async () => {
  const fields = [field({ a: 'root', b: 'find' })], config = asanaConfig({ a: 'root', b: 'find' });
  const used = asanaApi({ fields, tasks: [{ gid: '9', name: 'x', option: 'a' }, { gid: '1', name: 'Typos', option: 'b' }], pageSize: 1 });
  await assert.rejects(planA(used, ['root'], { remove: ['find'] }, config), /1 task[\s\S]*Typos/);
  assert.deepStrictEqual(used.writes, []);
  const s = asanaApi({ fields });
  const p = await planA(s, ['root'], { remove: ['find'] }, config);
  assert.deepStrictEqual(p.edit.map((e) => [e.op, e.name]), [['remove', 'find']]);
  const r = await applyA(s, p);
  assert.deepStrictEqual(s.writes, [['PUT', '/enum_options/b', { enabled: false }]]);
  assert.deepStrictEqual(r.config.asana.options, { a: 'root' });
  assert.deepStrictEqual((await planA(s, ['root'], { remove: ['find'] }, r.config)).edit, []);
});

test('asana: rename, then make, then remove: a field is never left without an option', async () => {
  const s = asanaApi({ fields: [field({ a: 'gone', b: 'find' })] });
  const p = await planA(s, ['search', 'covers'], { rename: [['find', 'search']], remove: ['gone'] }, asanaConfig({ a: 'gone', b: 'find' }));
  const r = await applyA(s, p);
  assert.deepStrictEqual(s.writes.map((w) => w[2]), [{ name: 'search' }, { name: 'covers' }, { enabled: false }]);
  assert.deepStrictEqual(r.config.asana.options, { b: 'search', o1: 'covers' });
});

test('asana: a rename the key may not make leaves the config telling the truth', async () => {
  const s = asanaApi({ fields: [field({ a: 'root', b: 'find' })], refuse: { PUT: 403 } });
  const r = await applyA(s, await planA(s, ['root', 'search'], { rename: [['find', 'search']] }, asanaConfig({ a: 'root', b: 'find' })));
  assert.match(r.yours, /rename "find" to "search"/);
  assert.deepStrictEqual(r.config.asana.options, { a: 'root', b: 'find' });
});

test('asana: a read that times out is tried again; a write is not, since the first one may have arrived', async () => {
  const s = asanaApi();
  const flaky = (method, times) => async (url, o = {}) => {
    if ((o.method || 'GET') === method && times-- > 0) { s.tried = (s.tried || 0) + 1; throw Object.assign(new Error('x'), { code: 'ETIMEDOUT' }); }
    return s.fetch(url, o);
  };
  const ask = (fetch) => asana.plan({ config: null, opts: { project: '123' }, nodes: ['root'], env, fetch });
  const p = await ask(flaky('GET', 2));
  assert.strictEqual(p.create.length, 2);
  await assert.rejects(ask(flaky('GET', 9)), /request failed \(ETIMEDOUT\)/);
  s.tried = 0;
  assert.match((await asana.apply({ plan: p, env, fetch: flaky('POST', 9) })).error, /ETIMEDOUT/);
  assert.strictEqual(s.tried, 1);
});

test('asana: no config until Asana has said that the new field is for this project alone', async () => {
  const cut = () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }); };
  const http = (status) => ({ ok: status < 400, status, json: async () => ({}) });
  // what the write and the read after it do; the field is made in every case
  const noFlag = async (res) => { const d = await res.json(); delete d.data.custom_field.is_global_to_workspace; return { ...res, json: async () => d }; };
  for (const [name, write, read, says] of [
    ['the answer to the write is lost', cut, null, /ECONNRESET[\s\S]*may have been made/],
    ['the write says 500', () => http(500), null, /HTTP 500[\s\S]*may have been made/],
    ['the write says nothing about the field', () => http(200), null, /which field was made[\s\S]*may have been made/],
    ['neither says for whom it is', noFlag, () => http(500), /HTTP 500[\s\S]*may have been made/],
    ['neither says for whom it is, though both answer', noFlag, async (res) => { const d = await res.json(); for (const x of d.data) delete x.custom_field.is_global_to_workspace; return { ...res, json: async () => d }; }, /does not say whether[\s\S]*may have been made/],
    // A no to the read is not a no to the write before it.
    ...[401, 402, 403, 404, 429].map((n) => [`made, then the read says ${n}`, noFlag, () => http(n), new RegExp(`HTTP ${n}[\\s\\S]*may have been made`)]),
    ['made for everyone, then no read', null, () => http(500), /made the field "Purpose" for the whole workspace/],
  ]) {
    const s = asanaApi({ makesGlobal: /everyone/.test(name) }), p = await planA(s, ['root']);
    const r = await asana.apply({ plan: p, env, fetch: async (url, o = {}) => {
      if ((o.method || 'GET') === 'GET') return read ? read(await s.fetch(url, o)) : s.fetch(url, o);
      const res = await s.fetch(url, o);
      return write ? write(res) : res;
    } });
    assert.strictEqual(r.config, null, name);
    assert.match(r.error, says, name);
    assert.match(r.error, /whole workspace[\s\S]*Look in Asana: open the project/, name);
    assert.ok(!r.error.includes('was not made'), name);
    assert.ok(!r.error.includes('--label-group'), `${name}: another name is no help here`);
    assert.strictEqual(s.writes.length, 1, name);
    assert.deepStrictEqual((await planA(s, ['root'])).create, [], `${name}: run again, it finds the field`);
  }
  // Said in the read alone is enough.
  const s = asanaApi(), p = await planA(s, ['root']);
  const r = await asana.apply({ plan: p, env, fetch: async (url, o = {}) => ((o.method || 'GET') === 'GET' ? s.fetch(url, o) : noFlag(await s.fetch(url, o))) });
  assert.deepStrictEqual([r.error, r.config], [undefined, { ...asanaConfig({ o1: 'root' }) }]);
});

test('asana: a write that was refused made nothing: no config, and another name only when the name can be the reason', async () => {
  for (const [status, why, rename] of [[400, /HTTP 400/, true], [401, /key is not accepted/, false]]) {
    const s = asanaApi({ refuse: { POST: status } });
    const r = await applyA(s, await planA(s, ['root']));
    assert.strictEqual(r.config, null);
    assert.match(r.error, why);
    assert.match(r.error, /was not made/);
    assert.strictEqual(r.error.includes('--label-group'), rename);
  }
});

test('asana: the field is found by its id first, so one that was given another name is not made twice', async () => {
  const s = asanaApi({ fields: [field({ x: 'root' }, { gid: 'f2' }), field({ a: 'root' }, { name: 'Aim' })] });
  const p = await planA(s, ['root', 'search'], {}, asanaConfig({ a: 'root' }));
  assert.deepStrictEqual(names(p), ['search']);
  assert.strictEqual(p.config.asana.field, 'Aim');
  assert.strictEqual(p.config.asana.field_gid, 'f1');
  const r = await applyA(s, p);
  assert.strictEqual(s.writes[0][1], '/custom_fields/f1/enum_options');
  // --label-group with the old name: the same field, and the same call again has nothing to do.
  const opts = { labelGroup: 'Purpose' };
  const q = await planA(s, ['root', 'search'], opts, { ...r.config, asana: { ...r.config.asana, field: 'Purpose' } });
  assert.deepStrictEqual([q.create, (await planA(s, ['root', 'search'], opts, q.config)).create], [[], []]);
  // An id that is not there any more: by the name.
  assert.strictEqual((await planA(s, ['root'], {}, { tracker: 'asana', asana: { project: '123', field: 'Purpose', field_gid: 'gone' } })).config.asana.field_gid, 'f2');
});

test('asana: the snapshot reads the field with the id in the config, not another one with its old name', async () => {
  const { snapshot } = require(path.join(T, 'asana', 'tracker.cjs'));
  const task = { gid: '1', name: 'x', custom_fields: [{ gid: 'f2', name: 'Purpose', enum_value: { name: 'wrong' } }, { gid: 'f1', name: 'Aim', enum_value: { name: 'root' } }] };
  const fetch = async () => ({ ok: true, status: 200, json: async () => ({ data: [task] }) });
  assert.strictEqual((await snapshot({ config: asanaConfig({}), env, fetch })).tasks[0].node, 'root');
});

test('asana: a field that comes without its list of options is an error, not a field with none', async () => {
  const s = asanaApi({ fields: [field({ a: 'root' }, { enum_options: undefined })] });
  await assert.rejects(planA(s, ['root']), /does not list the options of the field "Purpose"/);
  assert.deepStrictEqual(s.writes, []);
});

test('a refusal says whether the key is bad or has no right; Linear also says it in a code', async () => {
  const says = async (status, body) => {
    const fetch = async () => ({ ok: status < 400, status, json: async () => body });
    const e = await linear.projects({ config: null, env, fetch }).then(() => null, (x) => x);
    return e.message;
  };
  const code = (c) => ({ errors: [{ message: KEY, extensions: { code: c } }] });
  const BAD = /key is not accepted: it expired, was revoked/, RIGHT = /key is good, but it has no right/;
  for (const [m, re] of [[await says(401, {}), BAD], [await says(403, {}), RIGHT], [await says(400, code('AUTHENTICATION_ERROR')), BAD], [await says(400, code('FORBIDDEN')), RIGHT], [await says(200, code('FORBIDDEN')), RIGHT]]) {
    assert.match(m, re);
    assert.ok(!m.includes(KEY));
  }
  for (const m of [await says(500, {}), await says(400, code('OTHER'))]) assert.ok(!/key/.test(m), m);
  for (const [status, re] of [[401, BAD], [403, RIGHT]]) await assert.rejects(planA(asanaApi({ refuse: { GET: status } }), ['root']), re);
});

test('no connection: the real reason, and the advice is to run the same again', async () => {
  const fetch = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); };
  for (const ask of [linear.projects({ config: null, env, fetch }), asana.plan({ config: null, opts: { project: '123' }, nodes: ['root'], env, fetch })]) {
    await assert.rejects(ask, (e) => /request failed \(ECONNREFUSED\)[\s\S]*run the same again/.test(e.message) && !e.message.includes('--label-group'));
  }
});

test('a key with a line break in it: said so, and not shown', async () => {
  for (const bad of [`${KEY}\n`, `${KEY} x`]) {
    const fetch = async () => assert.fail('nothing is sent');
    await assert.rejects(linear.projects({ config: null, env: { LINEAR_API_KEY: bad }, fetch }), (e) => /LINEAR_API_KEY has a space, a line break/.test(e.message) && !e.message.includes(KEY));
  }
});

test('a server that does not answer, or stops half-way, is given up on after the time limit, and asked once', { timeout: 10000 }, async (t) => {
  const { getJson } = require(path.join(T, 'common.cjs'));
  for (const half of [false, true]) {
    let hits = 0;
    const server = http.createServer((q, res) => { hits++; if (half) { res.writeHead(200); res.write('{"data":'); } });
    t.after(() => { server.closeAllConnections(); server.close(); }); // also when there is no limit and the test runs out of time
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    await assert.rejects(getJson(globalThis.fetch, `http://127.0.0.1:${server.address().port}/`, {}, 'Asana', { limit: 200 }), /no answer in 0.2 s/);
    assert.strictEqual(hits, 1);
  }
  // and every request of the two trackers has a limit
  const signals = [];
  const spy = (s) => async (url, o) => { signals.push(o.signal); return s.fetch(url, o); };
  const a = asanaApi(), l = linearApi({ labels: [GROUP] });
  const pa = await asana.plan({ config: null, opts: { project: '123' }, nodes: ['root'], env, fetch: spy(a) });
  await asana.apply({ plan: pa, env, fetch: spy(a) });
  const pl = await linear.plan({ config: null, opts: { project: 'Shelf' }, nodes: ['root'], env, fetch: spy(l) });
  await linear.apply({ plan: pl, env, fetch: spy(l) });
  assert.ok(signals.length >= 6 && signals.every((x) => x instanceof AbortSignal));
});

test('asana: no answer or error ever holds the key', async () => {
  for (const o of [{}, { refuse: { POST: 403 } }, { refuse: { POST: 500 } }, { makesGlobal: true }]) {
    const s = asanaApi(o), p = await planA(s, ['root']);
    assert.ok(!JSON.stringify([p, await applyA(s, p)]).includes(KEY));
  }
});

// ---- Linear --------------------------------------------------------------------------------------
function linearApi({ labels = [], issues = [], refuse = false, project = { id: 'p1', name: 'Shelf' }, others = [] } = {}) {
  const s = { labels: copy(labels), writes: [] };
  s.fetch = async (url, o) => {
    const { query, variables: v } = JSON.parse(o.body);
    const page = (nodes) => ({ nodes: copy(nodes), pageInfo: { hasNextPage: false } });
    const reply = (data) => ({ ok: true, status: 200, json: async () => data });
    if (/^mutation/.test(query)) {
      const op = /(issueLabel\w+)\(/.exec(query)[1];
      s.writes.push([op, v]);
      if (refuse) return reply({ errors: [{ message: 'no' }] });
      if (op === 'issueLabelUpdate') s.labels.find((l) => l.id === v.id).name = v.input.name;
      if (op === 'issueLabelRetire') s.labels.find((l) => l.id === v.id).retiredAt = '2026-01-01T00:00:00.000Z';
      if (op === 'issueLabelRestore') s.labels.find((l) => l.id === v.id).retiredAt = null;
      if (op === 'issueLabelCreate') s.labels.push({ id: `n${s.labels.length}`, name: v.input.name, isGroup: false, parent: { id: v.input.parentId }, team: { id: 't1' } });
      return reply({ data: { [op]: { success: true, issueLabel: { id: s.labels.at(-1).id, name: '' } } } });
    }
    if (/projects\(/.test(query)) return reply({ data: { projects: page([project, ...others].filter((x) => !v.name || x.name.toLowerCase() === v.name.toLowerCase()).map((x) => ({ ...x, teams: { nodes: [{ id: 't1', key: 'BK' }] } }))) } });
    if (/issueLabels\(/.test(query)) assert.match(query, /retiredAt/);
    if (/issueLabels\(/.test(query)) return reply({ data: { issueLabels: page(s.labels) } });
    assert.match(query, /includeArchived:\s*true/);
    return reply({ data: { issues: page(issues.filter((i) => i.label === v.id)) } });
  };
  return s;
}
const label = (id, name, o = {}) => ({ id, name, isGroup: false, parent: { id: 'g' }, team: { id: 't1' }, ...o });
const GROUP = label('g', 'Purpose', { isGroup: true, parent: null });
const issue = (id, on, project = { id: 'p1', name: 'Shelf' }) => ({ identifier: id, title: 'T', label: on, project });
const linearConfig = (labels) => ({ tracker: 'linear', linear: { project: 'Shelf', label_group: 'Purpose', labels } });
const planL = (s, nodes, opts = {}, config = null) => linear.plan({ config, opts: { project: 'Shelf', ...opts }, nodes, env, fetch: s.fetch });
const applyL = (s, plan) => linear.apply({ plan, env, fetch: s.fetch });

test('linear: a purpose that left the tree is reported with its issues; another tree\'s label in the group is not', async () => {
  const s = linearApi({ labels: [GROUP, label('a', 'root'), label('b', 'find'), label('c', 'pay·till')], issues: [issue('BK-1', 'b')] });
  const p = await planL(s, ['root'], {}, linearConfig({ a: 'root', b: 'find' }));
  assert.deepStrictEqual(p.leftover, [{ name: 'find', node: 'find', tasks: ['BK-1 T'] }]);
  assert.deepStrictEqual([p.create, p.edit, s.writes], [[], [], []]);
});

test('a label or option "none" that is there gets into the config, so the gate knows its id; it is not made, and not left over', async () => {
  const l = linearApi({ labels: [GROUP, label('a', 'root'), label('z', 'none·shelf'), label('y', 'none·till')] });
  const p = await planL(l, ['root'], {}, linearConfig({ a: 'root' }));
  assert.deepStrictEqual([p.config.linear.labels, p.create, p.leftover], [{ a: 'root', z: 'none' }, [], []], 'another project\'s is not taken');
  assert.deepStrictEqual((await planL(l, ['root'], {}, p.config)).leftover, []);
  const s = asanaApi({ fields: [field({ a: 'root', z: 'none' })] });
  const q = await planA(s, ['root'], {}, asanaConfig({ a: 'root' }));
  assert.deepStrictEqual([q.config.asana.options, q.create, q.leftover], [{ a: 'root', z: 'none' }, [], []]);
  assert.deepStrictEqual((await planA(s, ['root'], {}, q.config)).leftover, []);
  assert.deepStrictEqual([(await planL(linearApi({ labels: [GROUP, label('a', 'root')] }), ['root'])).create, (await planA(asanaApi({ fields: [field({ a: 'root' })] }), ['root'])).create], [[], []]);
});

test('linear: rename keeps the label and its suffix; the same call again has nothing to do', async () => {
  const s = linearApi({ labels: [GROUP, label('a', 'root'), label('b', 'find·shelf')], issues: [issue('BK-1', 'b')] });
  const opts = { rename: [['find', 'search']] };
  const p = await planL(s, ['root', 'search'], opts, linearConfig({ a: 'root', b: 'find' }));
  assert.deepStrictEqual(p.edit.map((e) => [e.op, e.name, e.to, e.tasks]), [['rename', 'find·shelf', 'search·shelf', ['BK-1 T']]]);
  const r = await applyL(s, p);
  assert.deepStrictEqual(s.writes, [['issueLabelUpdate', { id: 'b', input: { name: 'search·shelf' } }]]);
  assert.deepStrictEqual(r.config.linear.labels, { a: 'root', b: 'search' });
  const again = await planL(s, ['root', 'search'], opts, r.config);
  assert.deepStrictEqual([again.edit, again.create], [[], []]);
});

test('linear: a new name another label has gets the suffix', async () => {
  const s = linearApi({ labels: [GROUP, label('a', 'root'), label('b', 'find'), label('x', 'Search', { parent: null })] });
  assert.strictEqual((await planL(s, ['root', 'search'], { rename: [['find', 'search']] }, linearConfig({ b: 'find' }))).edit[0].to, 'search·shelf');
});

test('linear: remove retires a label no issue has, archived ones included; one in use stays', async () => {
  const labels = [GROUP, label('a', 'root'), label('b', 'find')], config = linearConfig({ a: 'root', b: 'find' });
  const used = linearApi({ labels, issues: [issue('BK-1', 'b')] });
  await assert.rejects(planL(used, ['root'], { remove: ['find'] }, config), /1 task[\s\S]*BK-1/);
  assert.deepStrictEqual(used.writes, []);
  const s = linearApi({ labels });
  const r = await applyL(s, await planL(s, ['root'], { remove: ['find'] }, config));
  assert.deepStrictEqual(s.writes, [['issueLabelRetire', { id: 'b' }]]);
  assert.deepStrictEqual(r.config.linear.labels, { a: 'root' });
  assert.deepStrictEqual((await planL(s, ['root'], { remove: ['find'] }, r.config)).edit, [], 'the same call again has nothing to do');
});

test('linear: a retired label does not count as there; when its purpose is back it is restored, not made again', async () => {
  const off = { retiredAt: '2026-01-01T00:00:00.000Z' };
  const s = linearApi({ labels: [GROUP, label('a', 'root'), label('t', 'find·till', off), label('u', 'find', off), label('b', 'find·shelf', off)] });
  const p = await planL(s, ['root', 'find'], {}, linearConfig({ a: 'root' }));
  assert.deepStrictEqual(p.create.map(linear.describe), ['find·shelf (restored)'], 'not the label of another tree');
  assert.deepStrictEqual(p.config.linear.labels, { a: 'root' });
  const r = await applyL(s, p);
  assert.deepStrictEqual(s.writes, [['issueLabelRestore', { id: 'b' }]]);
  assert.deepStrictEqual(r.config.linear.labels, { a: 'root', b: 'find' });
  assert.deepStrictEqual((await planL(s, ['root', 'find'], {}, r.config)).create, []);
  const plain = linearApi({ labels: [GROUP, label('a', 'root'), label('u', 'find', off)] });
  assert.deepStrictEqual((await planL(plain, ['root', 'find'], {}, linearConfig({ a: 'root' }))).create.map((c) => c.on), ['u']);
  assert.match(linear.describe({ name: 'find', on: 'u' }), /restored; [\s\S]*other projects may use it too/);
});

// Two trees in one group, Shelf and Till: the name after the "·" says whose label it is.
const TWO = [GROUP, label('a', 'root'), label('t', 'find·till'), label('b', 'find·shelf')];
test('linear: a label with another project\'s name on it is not ours: not in the config, not renamed, not removed', async () => {
  const s = linearApi({ labels: TWO });
  const p = await planL(s, ['root', 'find'], {}, linearConfig({ a: 'root', b: 'find' }));
  assert.deepStrictEqual([p.create, p.config.linear.labels], [[], { a: 'root', b: 'find' }]);
  const gone = await planL(s, ['root'], { remove: ['find'] }, p.config);
  assert.deepStrictEqual(gone.edit.map((e) => [e.op, e.id]), [['remove', 'b']]);
  const moved = await planL(s, ['root', 'seek'], { rename: [['find', 'seek']] }, p.config);
  assert.deepStrictEqual(moved.edit.map((e) => [e.id, e.to]), [['b', 'seek·shelf']]);
  // Nothing of ours by that id: nothing to remove or rename.
  const only = linearApi({ labels: TWO.slice(0, 3) });
  assert.deepStrictEqual((await planL(only, ['root'], { remove: ['find'] }, linearConfig({ a: 'root' }))).edit, []);
  await assert.rejects(planL(only, ['root', 'seek'], { rename: [['find', 'seek']] }, linearConfig({ a: 'root' })), /no label for "find"/);
});

test('linear: when only another project has a label for a purpose, this one gets its own', async () => {
  for (const off of [null, '2026-01-01T00:00:00.000Z']) {
    const s = linearApi({ labels: [GROUP, label('a', 'root'), label('t', 'find·till', { retiredAt: off })] });
    const p = await planL(s, ['root', 'find'], {}, linearConfig({ a: 'root' }));
    assert.deepStrictEqual(p.create.map(linear.describe), ['find']);
    const r = await applyL(s, p);
    assert.deepStrictEqual(s.writes.map((w) => w[0]), ['issueLabelCreate']);
    assert.ok(!('t' in r.config.linear.labels));
    assert.deepStrictEqual((await planL(s, ['root', 'find'], {}, r.config)).create, []);
    // The other project does not take the plain one: it has a label with its own name on it.
    if (off) continue;
    const till = linearApi({ labels: s.labels, project: { id: 'p2', name: 'Till' } });
    const q = await linear.plan({ config: { tracker: 'linear', linear: { project: 'Till', project_id: 'p2', labels: { a: 'root', t: 'find' } } }, nodes: ['root', 'find'], env, fetch: till.fetch });
    assert.deepStrictEqual([q.create, q.config.linear.labels], [[], { a: 'root', t: 'find' }]);
  }
});

test('linear: a project that was renamed keeps the labels with its old name on them', async () => {
  const s = linearApi({ labels: [GROUP, label('a', 'root'), label('b', 'find·shelf')], project: { id: 'p1', name: 'Books' } });
  const old = { tracker: 'linear', linear: { project: 'Shelf', project_id: 'p1', label_group: 'Purpose', labels: { a: 'root', b: 'find' } } };
  const p = await planL(s, ['root', 'find'], { project: 'Books' }, old);
  assert.deepStrictEqual([p.create, p.config.linear.labels, p.config.linear.aliases, p.config.linear.project], [[], { a: 'root', b: 'find' }, ['Shelf'], 'Books']);
  const again = await planL(s, ['root'], { project: 'Books', remove: ['find'] }, p.config);
  assert.deepStrictEqual([again.edit.map((e) => e.id), again.config.linear.aliases], [['b'], ['Shelf']]);
  // Restored too.
  s.labels[2].retiredAt = '2026-01-01T00:00:00.000Z';
  assert.deepStrictEqual((await planL(s, ['root', 'find'], { project: 'Books' }, p.config)).create.map((c) => c.on), ['b']);
  // Another project, not a new name: its ids are dropped, as before.
  const other = await planL(s, ['root'], { project: 'Books' }, { ...old, linear: { ...old.linear, project_id: 'p9' } });
  assert.deepStrictEqual([other.config.linear.labels, other.config.linear.aliases], [{ a: 'root' }, undefined]);
  await assert.rejects(planL(s, ['root'], {}, old), /renamed[\s\S]*--project/);
});

test('linear: a name on a label that fits another project too: the setup asks, unless the config lists the label', async () => {
  const others = [{ id: 'p2', name: 'Shelf!' }], aliased = linearConfig({ a: 'root' });
  Object.assign(aliased.linear, { project: 'Books', project_id: 'p1', aliases: ['Shelf'] });
  for (const off of [null, '2026-01-01T00:00:00.000Z']) {
    const labels = [GROUP, label('a', 'root'), label('b', 'find·shelf', { retiredAt: off })];
    const s = linearApi({ labels, others });
    for (const [nodes, opts] of [[['root', 'find'], {}], [['root'], { remove: ['find'] }], [['root', 'seek'], { rename: [['find', 'seek']] }]]) {
      await assert.rejects(planL(s, nodes, opts, linearConfig({ a: 'root' })), /"find·shelf" \(b\)[\s\S]*"Shelf!"[\s\S]*linear\.labels[\s\S]*--label-group/);
    }
    // Our old name, now the name of a new project.
    const reused = linearApi({ labels, project: { id: 'p1', name: 'Books' }, others: [{ id: 'p3', name: 'Shelf' }] });
    await assert.rejects(planL(reused, ['root', 'find'], { project: 'Books' }, aliased), /"find·shelf" \(b\)[\s\S]*"Shelf"/);
    assert.deepStrictEqual((await planL(s, ['root', 'find'], {}, linearConfig({ a: 'root', b: 'find' }))).config.linear.labels.b, 'find');
  }
});

test('linear: a config that lists a label with a strange name on it: the setup asks, and does what the answer says', async () => {
  const both = { a: 'root', t: 'find', b: 'find' };
  for (const [nodes, opts] of [[['root', 'find'], {}], [['root'], { remove: ['find'] }], [['root', 'seek'], { rename: [['find', 'seek']] }]]) {
    for (const off of [null, '2026-01-01T00:00:00.000Z']) {
      const s = linearApi({ labels: TWO.map((l) => (l.id === 't' ? { ...l, retiredAt: off } : l)) });
      await assert.rejects(planL(s, nodes, opts, linearConfig(both)), /"find·till" \(t\)[\s\S]*linear\.aliases[\s\S]*linear\.labels/);
      assert.deepStrictEqual(s.writes, []);
    }
  }
  const s = linearApi({ labels: TWO });
  assert.deepStrictEqual((await planL(s, ['root'], { remove: ['find'] }, linearConfig({ a: 'root', b: 'find' }))).edit.map((e) => e.id), ['b'], 'not ours: id taken out');
  const ours = linearApi({ labels: TWO.slice(0, 3) }), config = linearConfig({ a: 'root', t: 'find' });
  config.linear.aliases = ['Till'];
  assert.deepStrictEqual((await planL(ours, ['root', 'seek'], { rename: [['find', 'seek']] }, config)).edit.map((e) => [e.id, e.to]), [['t', 'seek·till']], 'an earlier name of ours');
  // The plain label next to one with our name on it: whose it is cannot be seen either.
  const plain = linearApi({ labels: [GROUP, label('a', 'root'), label('u', 'find'), label('b', 'find·shelf')] });
  await assert.rejects(planL(plain, ['root', 'find'], {}, linearConfig({ a: 'root', u: 'find', b: 'find' })), /"find" \(u\)[\s\S]*"find·shelf"[\s\S]*linear\.labels/);
  assert.deepStrictEqual((await planL(plain, ['root', 'find'], {}, linearConfig({ a: 'root', b: 'find' }))).config.linear.labels, { a: 'root', b: 'find' });
});

test('linear: a retired group is not used, nor restored with everything in it: the setup asks', async () => {
  const s = linearApi({ labels: [{ ...GROUP, retiredAt: '2026-01-01T00:00:00.000Z' }, label('a', 'root')] });
  await assert.rejects(planL(s, ['root']), /"Purpose" is retired[\s\S]*restore it[\s\S]*--label-group/);
});

test('linear: an answer that does not name the new label says to run again', async () => {
  const s = linearApi({ labels: [GROUP] }), p = await planL(s, ['root']);
  const r = await linear.apply({ plan: p, env, fetch: async () => ({ ok: true, status: 200, json: async () => ({ data: { issueLabelCreate: { success: true, issueLabel: null } } }) }) });
  assert.match(r.error, /does not say which label[\s\S]*run the setup again/);
});

test('linear: a label that issues of another project have too is not renamed', async () => {
  const s = linearApi({ labels: [GROUP, label('b', 'find')], issues: [issue('BK-1', 'b'), issue('TL-2', 'b', { id: 'p2', name: 'Till' })] });
  await assert.rejects(planL(s, ['root', 'search'], { rename: [['find', 'search']] }, linearConfig({ b: 'find' })), /Till/);
});

test('linear: a rename or a removal that fails leaves the config as it was', async () => {
  const labels = [GROUP, label('a', 'root'), label('b', 'find'), label('c', 'gone')];
  const s = linearApi({ labels, refuse: true });
  const r = await applyL(s, await planL(s, ['root', 'search'], { rename: [['find', 'search']], remove: ['gone'] }, linearConfig({ a: 'root', b: 'find', c: 'gone' })));
  assert.match(r.error, /find/);
  assert.deepStrictEqual(r.config.linear.labels, { a: 'root', b: 'find', c: 'gone' });
  assert.strictEqual(s.writes.length, 1);
});

// ---- both ----------------------------------------------------------------------------------------
test('a rename or removal that does not match the tree is refused, in both trackers', async () => {
  const a = asanaApi({ fields: [field({ a: 'root', b: 'find', c: 'search' })] }), l = linearApi({ labels: [GROUP, label('a', 'root'), label('b', 'find'), label('c', 'search')] });
  const ids = { a: 'root', b: 'find', c: 'search' };
  for (const plan of [(o, n = ['root', 'search']) => planA(a, n, o, asanaConfig(ids)), (o, n = ['root', 'search']) => planL(l, n, o, linearConfig(ids))]) {
    await assert.rejects(plan({ rename: [['find', 'nope']] }), /"nope" is not in the tree/);
    await assert.rejects(plan({ rename: [['root', 'search']] }), /"root" is still in the tree/);
    await assert.rejects(plan({ remove: ['root'] }), /"root" is still in the tree/);
    await assert.rejects(plan({ rename: [['find', 'search']] }), /"search" already[\s\S]*--remove find/);
    await assert.rejects(plan({ rename: [['fnid', 'covers']] }, ['root', 'covers']), /"fnid"/);
  }
  assert.deepStrictEqual([a.writes, l.writes], [[], []]);
});

test('a label the config does not list is not renamed or removed, in both trackers; the new purpose gets one of its own', async () => {
  const two = [GROUP, label('a', 'root'), label('b', 'find'), label('c', 'find·shelf')];
  for (const [n, plan, unlisted] of [
    ['asana', (nodes, o) => planA(asanaApi({ fields: [field({ a: 'root', b: 'find' })] }), nodes, o, asanaConfig({ a: 'root' })), ['find']],
    ['linear', (nodes, o) => planL(linearApi({ labels: two.slice(0, 3) }), nodes, o, linearConfig({ a: 'root' })), ['find']],
    ['linear, with its name on it', (nodes, o) => planL(linearApi({ labels: two }), nodes, o, linearConfig({ a: 'root' })), ['find·shelf']]]) {
    const gone = await plan(['root'], { remove: ['find'] });
    assert.deepStrictEqual([gone.edit, gone.create, gone.leftover, gone.unlisted], [[], [], [], unlisted], n);
    const moved = await plan(['root', 'search'], { rename: [['find', 'search']] });
    assert.deepStrictEqual([moved.edit, moved.create.map((c) => c.name), moved.unlisted], [[], ['search'], unlisted], n);
    assert.deepStrictEqual((await plan(['root', 'find'], {})).unlisted, [], n);
  }
});
