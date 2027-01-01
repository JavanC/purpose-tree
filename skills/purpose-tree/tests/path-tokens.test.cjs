'use strict';
// Run: node --test skills/purpose-tree/tests/path-tokens.test.cjs
// Which paths in realized_by are reported as missing: a report that is usually wrong is not read.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const { pathTokens, mentions } = require(path.join(__dirname, '..', 'scripts', 'tree.cjs'));

test('full-width punctuation next to a file name is not part of the name', () => {
  const cases = {
    'bin/import.py（讀檔；merge.py 合併→報表、send.sh 都用它）': ['bin/import.py', 'merge.py', 'send.sh'],
    'bin/mail.py (每天一次，tests/test_mail.py , T-3)': ['bin/mail.py', 'tests/test_mail.py'],
    '每週提醒＋notes/rules.md': ['notes/rules.md'],
    '「docs/a.md」、《docs/b.md》。': ['docs/a.md', 'docs/b.md'],
  };
  for (const [impl, want] of Object.entries(cases)) assert.deepStrictEqual(pathTokens(impl), want, impl);
});

test('a file name that really has such a mark in it is kept whole when it is there', () => {
  const files = ['docs/報告（草稿）.md'];
  assert.deepStrictEqual(pathTokens(files[0], null, { exists: (t) => files.includes(t) }), files);
  assert.ok(mentions(files[0], files[0]), 'and a change to it is matched');
  assert.deepStrictEqual(pathTokens(files[0]), files, 'gone: reported by its name, not as ".md"');
  assert.deepStrictEqual(pathTokens(`src/a.js；${files[0]}、b.js`), ['src/a.js', files[0], 'b.js'], 'next to other paths');
});

test('what is written as external is not looked for; what comes before it is', () => {
  for (const mark of ['外部：', '外部: ', 'external: ', 'External: ']) {
    assert.deepStrictEqual(pathTokens(`${mark}manifest repo（schema/source.schema.json ＋ Pages）`), [], mark);
    assert.deepStrictEqual(pathTokens(`src/a.js；${mark}other/b.js`), ['src/a.js'], mark);
  }
  // The next part, after a semicolon or a full stop, is here again.
  for (const [impl, want] of Object.entries({
    'scripts/sync.js; external: infra repo, jobs/sync.yaml; scripts/run.js': ['scripts/sync.js', 'scripts/run.js'],
    '外部：infra repo（jobs/sync.yaml、jobs/b.yaml）；scripts/run.js': ['scripts/run.js'],
    '外部：infra repo jobs/sync.yaml。scripts/run.js': ['scripts/run.js'],
    'external: a/b.js; external: c/d.js; src/e.js': ['src/e.js'],
    'external: a/b.js;external: c/d.js;src/e.js': ['src/e.js'],
  })) assert.deepStrictEqual(pathTokens(impl), want, impl);
  // Only the mark with a colon: the word alone says nothing about where the file is.
  assert.deepStrictEqual(pathTokens('外部來源 src/feeds.js'), ['src/feeds.js']);
  assert.deepStrictEqual(pathTokens('the external API client src/api.js'), ['src/api.js']);
  assert.deepStrictEqual(pathTokens('src/external:x.js src/b.js'), ['src/external:x.js', 'src/b.js']);
});
