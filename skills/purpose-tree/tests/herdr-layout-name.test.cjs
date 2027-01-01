'use strict';
// Run: node --test skills/purpose-tree/tests/herdr-layout-name.test.cjs
// install.cjs --layout names a file in Herdr's layouts folder. It must not reach a file anywhere else.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const INSTALL = path.join(__dirname, '..', 'adapters', 'views', 'herdr', 'install.cjs');
const { planLayout } = require(INSTALL);
const LAYOUT = JSON.stringify({ id: 'x', children: [{ id: 'panel-body', children: [] }] });

function setup() {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-layout-')));
  const app = path.join(top, 'app');
  const at = (n) => path.join(app, 'layouts', `${n}.json`);
  fs.mkdirSync(path.join(app, 'layouts', 'sub'), { recursive: true });
  fs.mkdirSync(path.join(top, 'bin'));
  const victim = path.join(top, 'victim.json');
  for (const f of [victim, at('mine'), at('sub/in'), at('.hid')]) fs.writeFileSync(f, LAYOUT);
  fs.writeFileSync(path.join(top, 'bin', 'herdr-app'), '#!/bin/sh\necho \'{"layout":"mine"}\'\n', { mode: 0o755 });
  const install = (name) => spawnSync(process.execPath, [INSTALL, '--layout', name], { encoding: 'utf8', env: { ...process.env, HERDR_APP_HOME: app, PATH: `${path.join(top, 'bin')}:${process.env.PATH}` } });
  return { top, app, at, victim, install };
}

test('a name with a path in it is refused, and nothing is written', () => {
  const s = setup();
  for (const name of ['../../victim', '../layouts/mine', 'sub/in', path.join(s.top, 'victim'), 'sub\\in', '..', '.', '.hid', '','a\nb']) {
    const r = s.install(name);
    assert.strictEqual(r.status, 1, JSON.stringify(name));
    assert.match(r.stderr, /layout name/, JSON.stringify(name));
  }
  assert.strictEqual(fs.readFileSync(s.victim, 'utf8'), LAYOUT);
  assert.ok(!fs.existsSync(path.join(s.app, 'mods')), 'refused before the first write');
});

test('control: a plain name is taken, also with a space or other letters', () => {
  const s = setup();
  for (const name of ['mine', 'My layout 2', '工作', 'Work (dual)', "Mia's & co"]) {
    fs.writeFileSync(s.at(name), LAYOUT);
    const r = s.install(name);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(fs.readFileSync(s.at(name), 'utf8'), /"mod": "purpose-tree"/);
  }
});

test('a layout that is a link out of the folder is refused; one that stays inside is not', () => {
  const s = setup();
  fs.symlinkSync(s.victim, s.at('out'));
  fs.symlinkSync(path.join(s.top, 'not-there.json'), s.at('dangling'));
  fs.symlinkSync(s.at('mine'), s.at('inside'));
  for (const n of ['out', 'dangling']) {
    const r = s.install(n);
    assert.strictEqual(r.status, 1, n);
    assert.match(r.stderr, /outside/, n);
  }
  assert.strictEqual(s.install('inside').status, 0);
  // the copy of a shipped layout, when a link has its place
  fs.writeFileSync(s.at('main'), LAYOUT);
  fs.symlinkSync(s.victim, s.at('main-purpose-tree'));
  fs.writeFileSync(path.join(s.app, 'installed.json'), JSON.stringify({ 'layout:main': { json: 'x' } }));
  assert.throws(() => planLayout(s.app, 'main', 'en'), /outside/);
  for (const name of ['../../victim', '--help']) assert.throws(() => planLayout(s.app, name, 'en'), /layout name/, 'a name Herdr gives is checked too');
  assert.strictEqual(fs.readFileSync(s.victim, 'utf8'), LAYOUT);
});
