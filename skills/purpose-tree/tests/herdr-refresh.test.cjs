'use strict';
// Herdr kills a script job that runs too long, and nothing can catch that. A loop that waits and calls itself then never comes
// back, and a lock released in `finally` stays taken. The panel refreshes on a fixed period and its locks expire.
const test = require('node:test');
const assert = require('node:assert');
const { open } = require('./panel.cjs');

const tree = (purpose) => JSON.stringify({ sources: {}, nodes: [{ id: 'root', parent: null, purpose }] });
const host = () => ({ spaces: [{ id: 's1', name: 's1', active: true, tabs: [] }], files: { 'shop.json': tree('before') }, store: {}, calls: [] });
const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((res) => setImmediate(res)); };
const purpose = (p) => p.docs.shop.doc.nodes.get('root').purpose;

async function run(body) {
  const real = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const h = host(), p = await open(h);
    await flush();
    const pass = async (ms) => { now += ms; h.every.forEach((f) => f()); await flush(); };
    await body({ h, p, pass });
  } finally { Date.now = real; }
}

test('refresh: changed files are read again without the folder watch, also after runs that never happened', () => run(async ({ h, p, pass }) => {
  assert.strictEqual(purpose(p), 'before');
  h.files['shop.json'] = tree('after');
  await pass(60000);
  assert.strictEqual(purpose(p), 'after');
  h.files['shop.json'] = tree('later');
  await pass(60000);
  assert.strictEqual(purpose(p), 'later');
}));

test('lock: a key whose work never finished is free again after a few minutes, not before', () => run(async ({ h, p, pass }) => {
  p.during('k', h.cx, () => new Promise(() => {}));
  await pass(60000);
  assert.ok(p.busy.k, 'still working');
  await pass(300000);
  assert.deepStrictEqual(p.busy, {});
}));

test('lock: a press that wakes up after its lock expired records nothing and frees nothing', () => run(async ({ h, p, pass }) => {
  const wakes = [];
  p.recordFor = () => new Promise((res) => wakes.push(() => res({ decide: ['/x/decide.cjs'], repo: '/r' })));
  p.runProgram = async (cmd) => { h.calls.push(cmd); return null; };
  p.rewrite = async () => '';
  const card = { key: 'k', id: 'D1', rev: '1', project: 'shop', buttons: [{ label: 'yes' }] };
  p.answer(card, { index: 0 }, h.cx);
  await pass(360000);
  p.answer(card, { index: 0 }, h.cx);
  wakes[0]();
  await flush();
  assert.strictEqual(h.calls.length, 0, 'the old press records nothing');
  assert.ok(p.busy.k, 'and leaves the new lock alone');
  wakes[1]();
  await flush();
  assert.strictEqual(h.calls.length, 1);
}));
