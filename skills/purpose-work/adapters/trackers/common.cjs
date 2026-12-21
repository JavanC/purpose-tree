'use strict';
// common.cjs — what every tracker shares: the config file, purpose labels, tokens, HTTP.
// Contract: purpose-tree/references/contract.md. Zero dependencies.
const fs = require('fs');
const path = require('path');

const CONFIG_FILE = 'purpose-tree.tracker.json';
const LABEL_SEP = '·';

// null = this project has no tracker config. A config that does not parse throws.
function loadConfig(root) {
  const f = path.join(root, CONFIG_FILE);
  if (!fs.existsSync(f)) return null;
  const c = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!c || typeof c.tracker !== 'string') throw new Error(`${CONFIG_FILE}: "tracker" must name a tracker (local, linear, asana)`);
  return c;
}

// A purpose label is the node id, optionally with a suffix after "·" (Linear wants label names
// unique across a team, so two trees can use search_works·shop and search_works·blog).
const labelNode = (name) => String(name || '').split(LABEL_SEP)[0].trim() || null;

function token(env, section, fallback) {
  const name = (section && section.token_env) || fallback;
  const v = env && env[name];
  if (!v) throw new Error(`set ${name} to read the tracker (a read-only token is enough)`);
  return v;
}

// JSON over HTTP with fetch (Node 18+). Errors carry the status only: a response body can echo
// the request, and the request carries the token.
async function getJson(fetch, url, opts, what) {
  let res;
  try { res = await fetch(url, opts); } catch (e) { throw new Error(`${what}: request failed (${e.code || e.name || 'network'})`); }
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status}`);
  try { return await res.json(); } catch { throw new Error(`${what}: the answer is not JSON`); }
}

const MAX_PAGES = 50;

module.exports = { CONFIG_FILE, LABEL_SEP, loadConfig, labelNode, token, getJson, MAX_PAGES };
