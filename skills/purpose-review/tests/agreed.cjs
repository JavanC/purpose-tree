'use strict';
// For tests about what a health check finds, not about asking: a home of its own, where the person already agreed to
// every check in the tree of `dir`. approve.test.cjs has the tests about asking.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { remember } = require('../scripts/approve.cjs');
const { parseYaml } = require('../../purpose-tree/scripts/validate.cjs');
const { collectNodes } = require('../../purpose-tree/scripts/tree.cjs');

process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'purpose-home-'));
module.exports = function agreed(dir) {
  let doc;
  try { doc = parseYaml(fs.readFileSync(path.join(dir, 'purpose-tree.yaml'), 'utf8')); } catch { return; }
  if (!doc || !doc.root) return;
  const checks = collectNodes(doc.root).map((n) => n.node.health_check).filter((c) => c && c.command && typeof c.fails_when === 'string');
  remember(dir, checks.map((c) => ({ command: String(c.command), fails_when: c.fails_when })));
};
