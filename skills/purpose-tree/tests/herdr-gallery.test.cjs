'use strict';
// Run: node --test skills/purpose-tree/tests/herdr-gallery.test.cjs
// herdr.dev/mods lists a folder that holds RECIPE.md, preview.png and mods/<name>/. Someone who adds the
// panel from there gets only mods/purpose-tree/, with no project data and none of the skills.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HERDR = path.join(__dirname, '..', 'adapters', 'views', 'herdr');
const PANEL = path.join(HERDR, 'mods', 'purpose-tree');
const { FILES, copyMod, checkMod } = require(path.join(HERDR, 'install.cjs'));
const { planPanel } = require(path.join(HERDR, 'setup.cjs'));
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');

test('the folder has the shape the Gallery lists, and the panel is in it once', () => {
  assert.deepStrictEqual(fs.readdirSync(path.join(HERDR, 'mods')).filter((f) => !f.startsWith('.')), ['purpose-tree']);
  for (const f of FILES) {
    assert.ok(fs.existsSync(path.join(PANEL, f)), `${f} is in the mod folder`);
    assert.ok(!fs.existsSync(path.join(HERDR, f)), `${f} has no second copy`);
  }
  assert.strictEqual(fs.readFileSync(path.join(HERDR, 'preview.png')).subarray(1, 4).toString(), 'PNG');
  assert.ok(!fs.existsSync(path.join(HERDR, 'layouts')), 'a mod has no layouts folder');
});

test('RECIPE.md has the official sections in order, and names every program and herdr function the panel uses', () => {
  const md = read(HERDR, 'RECIPE.md');
  assert.match(md, /^# Purpose tree\n\n[^\n#]/);
  assert.match(md, /!\[Purpose tree\]\(preview\.png\)/);
  assert.deepStrictEqual([...md.matchAll(/^## (.+)$/gm)].map((m) => m[1]), ['What you see', 'How it behaves', 'Built from', 'Watch out', 'Done when']);
  const src = read(PANEL, 'main.js');
  const used = src.match(/import \{([^}]+)\} from "herdr"/)[1].split(',').map((s) => s.trim());
  const programs = [...new Set([...src.matchAll(/exec\("([\w-]+)"/g)].map((m) => m[1]))];
  assert.ok(used.length > 5 && programs.length, 'control: imports and programs found');
  for (const w of [...used, ...programs]) assert.ok(md.includes(`\`${w}`), `RECIPE.md names ${w}`);
});

test('a panel added from the Gallery is taken over by the installer, someone else\'s mod of that name is not', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-gallery-'));
  const app = path.join(home, 'app');
  const dest = path.join(app, 'mods', 'purpose-tree');
  fs.mkdirSync(path.join(app, 'layouts'), { recursive: true });
  fs.writeFileSync(path.join(app, 'layouts', 'main.json'), JSON.stringify({ id: 'root', children: [{ id: 'purpose-tree', type: 'block', content: { mod: 'purpose-tree' } }] }));
  fs.cpSync(PANEL, dest, { recursive: true });
  fs.appendFileSync(path.join(dest, 'words.js'), '// an older version\n');
  const env = { HOME: home, HERDR_APP_HOME: app, PATH: '' };
  assert.strictEqual(planPanel({ env }).state, 'update');
  copyMod(app);
  assert.strictEqual(planPanel({ env }).state, 'already');

  fs.rmSync(dest, { recursive: true });
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'package.json'), '{"type":"module"}');
  assert.strictEqual(planPanel({ env }).state, 'foreign');
  assert.throws(() => checkMod(app), /not installed by this script/);
});

test('with no project data the panel says what to do next, in both languages', async () => {
  const { WORDS } = await import(path.join(PANEL, 'words.js'));
  const install = read(__dirname, '..', '..', '..', 'README.md').match(/npx skills add \S+/)[0];
  for (const [lang, w] of Object.entries(WORDS)) {
    const said = w.noProjects.join('\n');
    assert.ok(said.includes(install), `${lang}: how to get the skills`);
    assert.match(said, /\/pt-plant/, `${lang}: what to run`);
  }
  assert.match(read(PANEL, 'main.js'), /this\.projects\.length \? \[\] : W\.noProjects/);
});
