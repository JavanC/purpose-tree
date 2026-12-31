'use strict';
// Run: node --test skills/purpose-tree/tests/readme.test.cjs
// The READMEs (en, zh-TW, zh-CN) list every skill a user installs, and the changelog says the names changed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const READMES = { en: 'README.md', 'zh-TW': 'docs/zh-TW/README.md', 'zh-CN': 'docs/zh-CN/README.md' };
const BLOCKS = ['purpose-tree', 'purpose-plant', 'purpose-work', 'purpose-decide', 'purpose-reconcile', 'purpose-review'];
const ENTRIES = ['/pt-plant', '/pt-grow', '/pt-tend', '/pt-prune'];
// The 12-18 entry promised the names stay. It is history: it stays as it was.
const OLD_PROMISE = { en: 'Skill names stay `purpose-tree`, `purpose-sync`, `purpose-review`.', 'zh-TW': 'skill 名稱不變：`purpose-tree`、`purpose-sync`、`purpose-review`。', 'zh-CN': 'skill 名称不变：`purpose-tree`、`purpose-sync`、`purpose-review`。' };

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const section = (md, re) => { const m = md.match(new RegExp(`^## ${re.source}\\n([\\s\\S]*?)(?=^## )`, 'm')); assert.ok(m, `has a "## ${re.source}" section`); return m[1]; };
const entries = (md) => [...md.matchAll(/^### (skills-\d{4}-\d{2}-\d{2}(?:-\d+)?)\n([\s\S]*?)(?=^### |^## |^---)/gm)].map((m) => ({ tag: m[1], body: m[2] }));

// Docs must not lead the code: every entry, block and script a README names exists in skills/.
const SKILLS = path.join(ROOT, 'skills');
const filesUnder = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(path.join(dir, e.name)) : [e.name])) : []);
const scripts = () => new Set(fs.readdirSync(SKILLS).flatMap((d) => ['scripts', 'adapters'].flatMap((s) => filesUnder(path.join(SKILLS, d, s)))));

for (const [lang, file] of Object.entries(READMES)) {
  test(`${lang}: every entry, block and script the README names exists`, () => {
    const md = read(file);
    const named = new Set([...md.matchAll(/`\/(pt-[a-z0-9-]+)/g)].map((m) => m[1]));
    assert.ok(named.size >= ENTRIES.length, 'control: the README names the entries');
    for (const e of named) assert.ok(fs.existsSync(path.join(SKILLS, e, 'SKILL.md')), `/${e} is in the README but skills/${e}/ does not exist`);
    for (const b of BLOCKS) assert.ok(fs.existsSync(path.join(SKILLS, b, 'SKILL.md')), `skills/${b}/ exists`);
    const have = scripts();
    for (const m of md.matchAll(/`([a-z][\w-]*\.cjs)\b/g)) assert.ok(have.has(m[1]), `${m[1]} is in the README but not in any skills/*/scripts or skills/*/adapters`);
  });

  test(`${lang}: the Skills section names the 6 blocks and the 4 entries, and nothing that is gone`, () => {
    const s = section(read(file), /Skills/);
    for (const b of BLOCKS) assert.match(s, new RegExp(`\`${b}\``), b);
    for (const e of ENTRIES) assert.match(s, new RegExp(`\`${e}[\` ]`), e);
    assert.doesNotMatch(s, /purpose-sync/);
    assert.match(s, /disable-model-invocation/);
    // Entries at a glance (maintainer, 2026-12-31): command, when to use it, what it does. The block each one
    // calls is named in the block list below.
    const first = s.split(/\n\n/).find((p) => p.startsWith('|')).split('\n').slice(2);
    assert.deepStrictEqual(first.map((l) => (l.match(/`(\/pt-[a-z]+)/) || [])[1]), ENTRIES, 'one row per entry, in order');
    for (const l of first) assert.strictEqual(l.split('|').length, 5, `${l} has three columns`);
    for (const e of ENTRIES) assert.match(s, new RegExp(`^- \\*\\*\`purpose-[a-z]+\`\\*\\*[ ]?[（(]\`${e}\`[）)]`, 'm'), `a block names ${e}`);
    for (const d of fs.readdirSync(path.join(ROOT, 'skills'))) if (fs.existsSync(path.join(ROOT, 'skills', d, 'SKILL.md'))) assert.match(s, new RegExp(`\`/?${d}[\` ]`), `skills/${d} is in the table`);
  });

  test(`${lang}: the 12-21 changelog entry is BREAKING, says the 12-18 promise changed, and how to migrate`, () => {
    const all = entries(read(file));
    const at = all.findIndex((e) => e.tag === 'skills-2026-12-21');
    assert.ok(at >= 0, 'the 12-21 entry is there');
    const [renamed, ...rest] = all.slice(at);
    const first = renamed.body.trim().split('\n')[0];
    assert.match(first, /BREAKING/);
    assert.match(first, /12-18/);
    for (const w of ['purpose-reconcile', 'purpose-plant', 'purpose-work', 'purpose-decide', 'view.cjs', ...ENTRIES, 'purpose-sync:', 'npx skills update']) assert.ok(renamed.body.includes(w), `${lang} 12-21 entry mentions ${w}`);
    const old = rest.find((e) => e.tag === 'skills-2026-12-18');
    assert.ok(old && old.body.includes(OLD_PROMISE[lang]), 'the 12-18 entry is not rewritten');
  });

  // An update adds and changes skills but leaves the folder of one that is gone (skills CLI 1.12.2).
  test(`${lang}: the 1.0.0 entry opens with the removal of purpose-sync and says how to delete the old folder`, () => {
    assert.ok(!fs.existsSync(path.join(SKILLS, 'purpose-sync')), 'skills/purpose-sync is gone');
    const body = (read(file).match(/^### v1\.0\.0\n([\s\S]*?)(?=^### )/m) || [])[1] || '';
    const first = body.trim().split('\n')[0];
    for (const w of ['BREAKING', '`purpose-sync`', '`purpose-reconcile`', 'npx skills remove purpose-sync -g']) assert.ok(first.includes(w), `${lang}: ${w}`);
  });
}

// The front of each README (maintainer,2026-12-19): the tree, why (with an example), then the interface
// (the view, with a worked example whose picture and demo project exist, and the herdr panel), then
// the tasks (tied to purposes, the gate, the trackers). Local links are checked from the README's own folder.
const TREE_SECTION = { en: /The tree/, 'zh-TW': /這棵樹是什麼/, 'zh-CN': /这棵树是什么/ };
const FRONT = {
  en: { tree: TREE_SECTION.en, why: /Why/, view: /See the whole tree/, tasks: /Purposes and implementations/ },
  'zh-TW': { tree: TREE_SECTION['zh-TW'], why: /為什麼需要它/, view: /看整棵樹/, tasks: /目的與實作/ },
  'zh-CN': { tree: TREE_SECTION['zh-CN'], why: /为什么需要它/, view: /看整棵树/, tasks: /目的与实现/ },
};
const LOCAL_FILE = { en: 'local work file', 'zh-TW': '本機工作檔', 'zh-CN': '本地工作文件' };
const rows = (s) => s.split('\n').filter((l) => /^\|/.test(l) && !/^\|[-| ]+\|$/.test(l));
for (const [lang, file] of Object.entries(READMES)) {
  test(`${lang}: the README opens with the tree, why, the view and the tasks, and its local links resolve`, () => {
    const md = read(file);
    const heads = [...md.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    const at = Object.values(FRONT[lang]).map((re) => heads.findIndex((h) => re.test(h)));
    assert.ok(at.every((i) => i >= 0), `${lang} has ${Object.values(FRONT[lang]).map((r) => r.source).join(', ')}: ${heads.join(' | ')}`);
    assert.deepStrictEqual(at, at.map((_, i) => at[0] + i), 'one after another, in that order');
    assert.ok(at[at.length - 1] < heads.findIndex((h) => /Skills/.test(h)), 'before the Skills section');
    // The view: the CLI picture and the herdr panel side by side, in one two-column table.
    const view = rows(section(md, FRONT[lang].view));
    assert.ok(view.length >= 2, 'the view has a table');
    assert.ok(view.every((l) => l.split('|').length === 4), 'two columns');
    assert.match(view[0], /^\|[^|]*view\.cjs[^|]*\|[^|]*herdr[^|]*\|$/, 'CLI on the left, herdr on the right');
    assert.ok(view.some((l) => /^\|\s*!\[[^\]]+\]\([^)]+\.png\)\s*\|/.test(l)), 'the CLI picture is in the left column');
    assert.ok(view.some((l) => /\|\s*!\[[^\]]+\]\([^)]*(?:herdr\/preview|purpose-tree-herdr-[\w-]+)\.png\)\s*\|$/.test(l)), 'the herdr picture is in the right column');
    // Purposes and implementations: /pt-grow, then one table row per tracker, each linking to its README.
    const tasks = section(md, FRONT[lang].tasks);
    assert.ok(tasks.includes('/pt-grow'), 'the section names /pt-grow');
    const trackers = rows(tasks).slice(1).map((l) => (l.split('|')[1].trim().match(/^\[([^\]]+)\]\(/) || [])[1]);
    assert.deepStrictEqual(trackers.slice(0, 3), [LOCAL_FILE[lang], 'Linear', 'Asana']);
    assert.ok(trackers.every(Boolean), 'the name of each is a link');
    assert.strictEqual(trackers.length, adapterDirs().filter((d) => d.startsWith(TRACKERS)).length, 'one row per tracker');
    const links = [...md.matchAll(/\]\(((?!https?:|#)[^)\s]+)\)/g)].map((m) => m[1]);
    assert.ok(links.length >= 3, 'control: local links are found');
    for (const l of links) assert.ok(fs.existsSync(path.join(ROOT, path.dirname(file), l)), `${lang}: ${l} does not exist`);
  });
}

// The text docs/images/view-demo.png is drawn from: the view at DEMO_NOW. No test reads the PNG;
// redraw it when this file changes.
const GOLDEN = 'examples/demo/view.txt';
const DEMO_NOW = new Date('2026-12-01T10:24:00Z');

test('examples/demo/view.txt is the view of the demo at a fixed time; the demo validates', () => {
  const os = require('os');
  const { execFileSync } = require('child_process');
  const demo = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-demo-'));
  fs.cpSync(path.join(ROOT, 'examples', 'demo'), demo, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: demo });
  execFileSync('node', [path.join(SKILLS, 'purpose-tree', 'scripts', 'validate.cjs'), 'purpose-tree.yaml'], { cwd: demo, stdio: 'pipe' });
  const { buildView, render } = require(path.join(SKILLS, 'purpose-tree', 'adapters', 'views', 'cli', 'view.cjs'));
  const text = render(buildView({ root: demo, now: DEMO_NOW, tasksFile: path.join(demo, 'tasks.json'), checksFile: path.join(demo, 'checks.json') }));
  assert.strictEqual(text, read(GOLDEN));
  for (const re of [/^tasks: ok .* · checks: ok /, /T-15 .*waiting/m, /password_reset .*failing/m, /not in the tree: T-30/m]) assert.match(text, re);
});

// Maintainer, 2026-12-19: the top README says what each view and each task source is, in one table row,
// and links to that adapter's own README for setup and use. Adding a view or a source is a folder
// with a README and a row; no steps in the top README.
const CLI_README = 'skills/purpose-tree/adapters/views/cli/README.md';
const VIEWS = 'skills/purpose-tree/adapters/views';
const TRACKERS = 'skills/purpose-work/adapters/trackers';
const adapterDirs = () => [
  ...fs.readdirSync(path.join(ROOT, VIEWS)).map((d) => `${VIEWS}/${d}`),
  ...fs.readdirSync(path.join(ROOT, TRACKERS)).filter((d) => fs.existsSync(path.join(ROOT, TRACKERS, d, 'tracker.cjs'))).map((d) => `${TRACKERS}/${d}`),
].filter((d) => fs.statSync(path.join(ROOT, d)).isDirectory());
test('every view and task source has a README whose local links resolve; herdr is not "planned"', () => {
  const dirs = adapterDirs();
  for (const kind of [VIEWS, TRACKERS]) assert.ok(dirs.filter((d) => d.startsWith(`${kind}/`)).length > 1, `control: the folders in ${kind} are found`);
  for (const d of dirs) {
    const f = `${d}/README.md`;
    assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} exists`);
    for (const m of read(f).matchAll(/\]\(((?!https?:|#)[^)\s]+)\)/g)) assert.ok(fs.existsSync(path.join(ROOT, d, m[1].split('#')[0])), `${f}: ${m[1]} does not exist`);
  }
  assert.doesNotMatch(read(`${VIEWS}/herdr/README.md`), /\(planned\)|not built/i);
});
for (const [lang, file] of Object.entries(READMES)) {
  test(`${lang}: the view and the task sources link to each adapter's README, with no steps on top`, () => {
    const md = read(file);
    const linked = new Set([FRONT[lang].view, FRONT[lang].tasks].flatMap((re) => [...section(md, re).matchAll(/\]\(([^)\s]+)\)/g)])
      .map((m) => path.relative(ROOT, path.join(ROOT, path.dirname(file), m[1]))));
    for (const d of adapterDirs()) {
      const own = `${d}/README.${lang}.md`, f = fs.existsSync(path.join(ROOT, own)) ? own : `${d}/README.md`; // its translation, when there is one
      assert.ok(linked.has(f), `${lang} links ${f}`);
    }
    assert.doesNotMatch(section(md, FRONT[lang].view), /```/, 'no commands in the view section');
  });
}

// The example's commands, run exactly as written from the repo root, give what the cli README says:
// the same tree as the picture, with the sources, counts, check results and tasks marked stale
// (the demo's times are fixed).
{
  test(`cli README: the example's commands run as written on the demo project`, () => {
    const { execFileSync } = require('child_process');
    const block = [...read(CLI_README).matchAll(/^```\w*\n([\s\S]*?)^```$/gm)].map((m) => m[1]).find((b) => /^\$ /m.test(b)) || '';
    const cmds = block.split('\n').filter((l) => l.startsWith('$ ')).map((l) => l.slice(2));
    assert.ok(cmds.length >= 3 && cmds.some((c) => /view\.cjs/.test(c)), 'control: the example has the view command');
    const out = execFileSync('bash', ['-ec', cmds.join('\n')], { cwd: ROOT }).toString();
    const lines = out.split('\n');
    assert.match(lines[0], /^tasks: stale .* · checks: stale /);
    const marked = (re) => lines.filter((l) => re.test(l));
    assert.ok(marked(/- T-\d+/).length === 4 && marked(/- T-\d+/).every((l) => l.endsWith('  stale')), 'every task is marked stale');
    assert.ok(marked(/\[\d+/).length > 0 && marked(/\[\d+/).every((l) => /\[\d+ stale\]/.test(l)), 'every count is marked stale');
    assert.ok(marked(/  (ok|failing)( |$)/).length === 4 && marked(/  (ok|failing)( |$)/).every((l) => /  (ok|failing) stale$/.test(l)), 'every check result is marked stale');
    const unmarked = lines.slice(1).map((l) => l.replace(/ {1,2}stale/g, '').replace('  [0]', ''));
    assert.deepStrictEqual(unmarked, read(GOLDEN).split('\n').slice(1), 'same tree as the picture, less the stale marks');
  });
}

// Maintainer, 2026-12-19: the herdr panel is a feature, not "in progress"; install, daily use and update sit in
// their own section before Skills, which says only what each skill does; privacy is at most two sentences,
// in the use subsection, next to /pt-prune.
const START = {
  en: { head: /Getting started/, subs: ['Install', 'Use', 'Update'], privacy: '**Privacy.**', sentence: /[.!?](\s|$)/g, wip: /\(in progress\)/i },
  'zh-TW': { head: /如何開始/, subs: ['安裝', '使用', '更新'], privacy: '**隱私。**', sentence: /[。！？]/g, wip: /開發中/ },
  'zh-CN': { head: /如何开始/, subs: ['安装', '使用', '更新'], privacy: '**隐私。**', sentence: /[。！？]/g, wip: /开发中/ },
};
for (const [lang, file] of Object.entries(READMES)) {
  test(`${lang}: getting started (install, use, update) comes before Skills; privacy is two sentences in use`, () => {
    const md = read(file);
    const S = START[lang];
    const heads = [...md.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    const tasks = heads.findIndex((h) => FRONT[lang].tasks.test(h));
    assert.strictEqual(heads.findIndex((h) => S.head.test(h)), tasks + 1, `${S.head.source} right after the tasks section: ${heads.join(' | ')}`);
    assert.ok(/Skills/.test(heads[tasks + 2]), 'then Skills');
    const start = section(md, S.head);
    assert.deepStrictEqual([...start.matchAll(/^### (.+)$/gm)].map((m) => m[1]), S.subs, 'install, use, update');
    const sub = (name) => start.split(/^### /m).find((p) => p.startsWith(`${name}\n`));
    assert.match(sub(S.subs[0]), /npx skills add/);
    for (const e of ENTRIES) assert.match(sub(S.subs[1]), new RegExp(`\`${e}`), `use names ${e}`);
    assert.match(sub(S.subs[2]), /npx skills update/);
    const privacy = sub(S.subs[1]).split('\n').find((l) => l.startsWith(S.privacy));
    assert.ok(privacy, 'privacy is in the use subsection');
    assert.match(privacy, /--sessions/);
    const n = (privacy.slice(S.privacy.length).match(S.sentence) || []).length;
    assert.ok(n >= 1 && n <= 2, `at most two sentences, got ${n}: ${privacy}`);
    const skills = section(md, /Skills/);
    for (const w of ['npx skills', S.privacy, '--sessions']) assert.ok(!skills.includes(w), `Skills no longer has ${w}`);
    assert.ok(!md.includes(S.privacy, md.indexOf(privacy) + 1), 'privacy is said once');
    const view = section(md, FRONT[lang].view);
    assert.match(view, /herdr/, 'control: the view names herdr');
    assert.doesNotMatch(view, S.wip, 'herdr is not marked in progress');
  });
}

// "purpose" is 目的 in both Chinese READMEs (目標/目标 is "goal"); a tracker is not 票務 (ticket sales) in Taiwan.
test('zh: the front sections say 目的 for purpose and never 票務 for a tracker', () => {
  const front = (lang) => Object.values(FRONT[lang]).map((re) => section(read(READMES[lang]), re)).join('\n');
  assert.match(front('zh-TW'), /目的/, 'control');
  assert.doesNotMatch(front('zh-TW'), /目標|票務/);
  assert.doesNotMatch(front('zh-CN'), /目标/);
  // Maintainer, 2026-12-19: the tree is read 從上往下, not 從根往下.
  assert.doesNotMatch(front('zh-TW'), /從根往下/);
  assert.doesNotMatch(front('zh-CN'), /从根往下/);
});

// The tagline is the maintainer's wording (2026-12-18), word for word. The README opens with the problem
// (maintainer, 2026-12-31), so the tagline is the second bold line after the language bar.
const TAGLINE = {
  en: 'You define the purpose. Leave the rest to your agents.',
  'zh-TW': '人類負責定義目的，其餘就交給 agent 吧！',
  'zh-CN': '人类负责定义目的，其余就交给 agent 吧！',
};
// Under the tagline: what the tree is (maintainer,2026-12-18) — a small text tree headed by the project's
// name, from the root purpose to the implementations, then three points: leaves change, the whole
// tree is visible, a changed purpose frees what is below it. Why ends with an example on that project.
// The intro keeps its opening words (maintainer,2026-12-19).
const INTRO = { en: 'Purpose Tree is a set of agent skills', 'zh-TW': 'Purpose Tree 是一組 agent skill', 'zh-CN': 'Purpose Tree 是一组 agent skill' };
for (const [lang, file] of Object.entries(READMES)) {
  test(`${lang}: the tree section has a named text tree and its three points; Why ends with an example`, () => {
    const md = read(file);
    const s = section(md, TREE_SECTION[lang]);
    assert.match(s, /```\n📚 BookShelf.*\nroot[\s\S]*├── [\s\S]*└── [\s\S]*```/, 'a text tree under the project name, from the root');
    assert.strictEqual((s.match(/^- \*\*/gm) || []).length, 3, 'three points');
    const why = section(md, FRONT[lang].why).trim().split('\n\n');
    assert.match(why[why.length - 1], /BookShelf/, 'the last paragraph of Why is the BookShelf example');
  });

  test(`${lang}: the badges share one line; Homunculus is named only in the changelog`, () => {
    const md = read(file);
    const badges = md.split('\n').filter((l) => l.includes('img.shields.io'));
    assert.strictEqual(badges.length, 1, 'one line');
    assert.strictEqual((badges[0].match(/\[!\[/g) || []).length, 3, 'License, Node.js, agentskills.io');
    const changelog = md.search(/\n### (v\d|skills-)/);
    assert.ok(changelog > 0 && md.slice(changelog).includes('Homunculus'), 'control: the changelog names it');
    assert.ok(!md.slice(0, changelog).includes('Homunculus'), 'not before the changelog');
  });

  test(`${lang}: the intro under the tagline keeps its opening words`, () => {
    const lines = read(file).split('\n');
    const tag = lines.findIndex((l) => l === `**${TAGLINE[lang]}**`);
    assert.ok(tag >= 0, 'control: the tagline is found');
    assert.ok(lines[tag + 2].startsWith(INTRO[lang]), lines[tag + 2]);
  });

  test(`${lang}: the problem comes first, then the tagline`, () => {
    const md = read(file);
    const bold = md.split('\n').filter((l) => /^\*\*.+\*\*$/.test(l) && !/^\*\*(Language|語言|语言)/.test(l));
    assert.ok(bold.length > 1, 'control: bold lines are found');
    assert.match(bold[0], /agent/, 'the problem line');
    assert.strictEqual(bold[1], `**${TAGLINE[lang]}**`);
    const opening = md.slice(md.indexOf(bold[0]), md.indexOf(bold[1]));
    assert.match(opening, /```\n📚 BookShelf[\s\S]*```/, 'the question shown under its purpose');
  });
}
