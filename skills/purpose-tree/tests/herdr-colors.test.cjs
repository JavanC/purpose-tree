'use strict';
// Run: node --test skills/purpose-tree/tests/herdr-colors.test.cjs
// Project colors in the herdr panel: a project with a same-name space uses that space's color; a project without one
// gets a color the way the Spaces sidebar gives a new space one, and keeps it.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const logic = () => import(path.join(__dirname, '..', 'adapters', 'views', 'herdr', 'mods', 'purpose-tree', 'logic.js'));

// The Spaces sidebar's rule, written out on its own: each new space takes the least-used palette color,
// the first in palette order on a tie; colors already given never move.
const PALETTE = ['ansi6', 'ansi3', 'ansi4', 'ansi5', 'ansi2', 'ansi1'];
const MARK = { ansi6: '#22a99a', ansi3: '#e3814f', ansi4: '#5b8def', ansi5: '#8b7cf6', ansi2: '#3fae6a', ansi1: '#d9649a' };
function spacesRule(names, kept) {
  const out = { ...kept };
  for (const n of names) {
    if (out[n]) continue;
    const uses = (c) => Object.values(out).filter((v) => v === c).length;
    out[n] = PALETTE.reduce((best, c) => (uses(c) < uses(best) ? c : best));
  }
  return out;
}

test('colors: a project with a same-name space uses the space color (spaceColor, unchanged)', async () => {
  const { spaceColor } = await logic();
  const spaces = [{ id: 's1', name: 'Cabin' }];
  assert.strictEqual(spaceColor('cabin', spaces, { s1: 'ansi4' }), MARK.ansi4);
  assert.strictEqual(spaceColor('cabin', spaces, {}), MARK.ansi6, 'a space with no stored color draws ansi6, as the sidebar does');
  assert.strictEqual(spaceColor('drift', spaces, { s1: 'ansi4' }), null, 'no same-name space: no space color');
});

test('colors: projects without a space get the Spaces sidebar rule, in project order', async () => {
  const { fallbackColors } = await logic();
  const projects = ['beacon', 'cabin', 'cinder', 'drift', 'ember', 'fern', 'grove', 'isle'];
  const got = fallbackColors(projects, {}, {});
  assert.deepStrictEqual(got, spacesRule(projects, {}));
  assert.deepStrictEqual(projects.map((p) => got[p]), [...PALETTE, 'ansi6', 'ansi3']);
});

test('colors: space colors count as used, so the other projects avoid them first', async () => {
  const { fallbackColors } = await logic();
  const got = fallbackColors(['beacon', 'cabin', 'cinder'], { cabin: MARK.ansi6 }, {});
  assert.deepStrictEqual(got, { beacon: 'ansi3', cinder: 'ansi4' });
});

test('colors: kept colors never move — a new project, or a new order, does not recolor the others', async () => {
  const { fallbackColors } = await logic();
  const first = fallbackColors(['beacon', 'cabin', 'cinder'], {}, {});
  const later = fallbackColors(['aspen', 'cinder', 'beacon', 'cabin'], {}, first);
  for (const p of ['beacon', 'cabin', 'cinder']) assert.strictEqual(later[p], first[p], `${p} keeps its color`);
  assert.strictEqual(later.aspen, 'ansi5', 'the new one takes the least-used color');
  const again = fallbackColors(['beacon', 'cabin', 'cinder'], {}, later);
  for (const p of ['beacon', 'cabin', 'cinder']) assert.strictEqual(again[p], first[p], `${p}: same name, same color`);
});

test('colors: a project that gains a space drops its kept color; a project missing for now keeps its color', async () => {
  const { fallbackColors } = await logic();
  const got = fallbackColors(['beacon', 'cabin'], { cabin: MARK.ansi2 }, { beacon: 'ansi4', cabin: 'ansi3', away: 'ansi5' });
  assert.deepStrictEqual(got, { beacon: 'ansi4', away: 'ansi5' }, 'away (its file unreadable this round) gets ansi5 back later');
  assert.deepStrictEqual(fallbackColors(['beacon', 'cabin', 'away'], {}, got), { beacon: 'ansi4', cabin: 'ansi6', away: 'ansi5' });
  assert.deepStrictEqual(fallbackColors(['beacon'], {}, { beacon: '#123456' }), { beacon: 'ansi6' }, 'only palette names are kept');
});

test('colors: parseColorMap reads a palette name per project from the projects config; anything else is ignored', async () => {
  const { parseColorMap } = await logic();
  const text = JSON.stringify({ projects: [{ slug: 'cabin', color: 'ansi4' }, { slug: 'drift', color: '#ff0000' }, { slug: 'isle', color: 'red' }, { slug: 'fern' }, { color: 'ansi2' }] });
  assert.deepStrictEqual(parseColorMap(text), { cabin: 'ansi4' });
  for (const bad of [null, '', 'nope', '{}', '{"projects":3}']) assert.deepStrictEqual(parseColorMap(bad), {}, String(bad));
});

test('colors: projectFills — a space color wins, then a color set in the config, then the sidebar rule; set colors count as used', async () => {
  const { projectFills } = await logic();
  const projects = ['beacon', 'cabin', 'cinder'];
  const r = projectFills(projects, { beacon: MARK.ansi5 }, { cabin: 'ansi6', beacon: 'ansi1' }, {});
  assert.deepStrictEqual(r.fills, { beacon: MARK.ansi5, cabin: MARK.ansi6, cinder: MARK.ansi3 });
  assert.deepStrictEqual(r.kept, { cinder: 'ansi3' }, 'only rule-given colors are kept');
});

test('colors: parseKept reads the stored map and treats a broken value as empty', async () => {
  const { parseKept } = await logic();
  assert.deepStrictEqual(parseKept('{"beacon":"ansi4"}'), { beacon: 'ansi4' });
  for (const bad of [null, '', 'nope', '[]', '"x"']) assert.deepStrictEqual(parseKept(bad), {}, String(bad));
});

test('colors: markColor turns a kept palette name into the same hex the sidebar avatars use', async () => {
  const { markColor } = await logic();
  for (const c of PALETTE) assert.strictEqual(markColor(c), MARK[c]);
  assert.strictEqual(markColor('nope'), null);
});
