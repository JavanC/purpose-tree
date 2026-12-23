'use strict';
// Run: node --test skills/purpose-tree/tests/herdr-details.test.cjs
// A card's Details row in the herdr panel: props.details (screenshots) only sets how it starts; a click always flips it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const PANEL = path.join(__dirname, '..', 'adapters', 'views', 'herdr', 'mods', 'purpose-tree');
const logic = () => import(path.join(PANEL, 'logic.js'));

test('details: props.details opens it at the start, and a click still closes it', async () => {
  const { detailsOpen } = await logic();
  let state = {};
  assert.strictEqual(detailsOpen(state, 'D-1', true), true, 'starts open');
  state = { ...state, 'D-1': !detailsOpen(state, 'D-1', true) };
  assert.strictEqual(detailsOpen(state, 'D-1', true), false, 'closed after one click');
  state = { ...state, 'D-1': !detailsOpen(state, 'D-1', true) };
  assert.strictEqual(detailsOpen(state, 'D-1', true), true, 'open again after a second click');
});

test('details: without props.details it starts closed; cards are independent', async () => {
  const { detailsOpen } = await logic();
  assert.strictEqual(detailsOpen({}, 'D-1', false), false);
  assert.strictEqual(detailsOpen({ 'D-2': true }, 'D-1', false), false);
  assert.strictEqual(detailsOpen({ 'D-2': true }, 'D-2', false), true);
});

test('details: main.js decides open only through detailsOpen (no props override left in the render)', () => {
  const src = fs.readFileSync(path.join(PANEL, 'main.js'), 'utf8');
  assert.match(src, /const open = detailsOpen\(this\.detailOpen, c\.key, props\(\)\?\.details\)/);
  assert.doesNotMatch(src, /Boolean\(props\(\)\?\.details\) \|\|/);
});
