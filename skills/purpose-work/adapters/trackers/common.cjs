'use strict';
// common.cjs — what every tracker shares: which trackers there are, the config file, purpose labels, tokens, HTTP.
// Contract: purpose-tree/references/contract.md. Zero dependencies.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { commandsIn } = require(path.join(__dirname, 'shell.cjs'));
const { NO_PURPOSE } = require(path.join(__dirname, '..', '..', '..', 'purpose-tree', 'scripts', 'contract.cjs'));

const CONFIG_FILE = 'purpose-tree.tracker.json';
const LABEL_SEP = '·';

// The project's config is wrong, not the program: whoever catches it names the file and says to fix it.
class ConfigError extends Error {}

// The trackers there are: each folder here named with a-z, 0-9 and "-" that holds a tracker.cjs.
const KINDS = fs.readdirSync(__dirname).filter((d) => /^[a-z0-9-]+$/.test(d) && fs.existsSync(path.join(__dirname, d, 'tracker.cjs'))).sort();
function loadTracker(kind) {
  if (!KINDS.includes(kind)) throw new ConfigError(`unknown tracker "${kind}" (${KINDS.join(', ')})`);
  return require(path.join(__dirname, kind, 'tracker.cjs'));
}
const loads = (kind) => { try { return Boolean(loadTracker(kind)); } catch { return false; } };
// The MCP tools that create a task there, without the mcp__<server>__ in front. The gate and its hook read
// them here. One tracker that does not load must not stop the others: it has none, and the gate asks loads().
const createTools = (kind) => (loads(kind) && loadTracker(kind).createTools) || [];
const isCreateTool = (toolName, kind) => createTools(kind).some((t) => /^mcp__.+/.test(toolName.slice(0, -`__${t}`.length)) && toolName.endsWith(`__${t}`));
// The programs that create a task there from a shell: { <program>: (args, {cwd, env}) → createCall's input, or null }.
const createCommands = (kind) => (loads(kind) && loadTracker(kind).createCommands) || {};
// What a tool call would create there, as [name, input] for createCall: one for an MCP tool, one for each command in
// a shell command. [] = nothing. No config is needed to say so: a broken one must not stop an agent's other commands.
function createsOf(toolName, input, kind, { cwd, env = process.env } = {}) {
  if (toolName !== 'Bash') return isCreateTool(toolName, kind) ? [[toolName, input]] : [];
  const programs = createCommands(kind);
  const text = input && input.command;
  if (typeof text !== 'string' || !Object.keys(programs).some((p) => text.includes(p))) return [];
  return commandsIn(text, { cwd, env, home: env.HOME || os.homedir() }).flatMap(({ words: [name, ...args], ...at }) => {
    const program = path.basename(name);
    const made = Object.hasOwn(programs, program) && programs[program](args, at);
    return made ? [[program, made]] : [];
  });
}

// null = this project has no tracker config.
function loadConfig(root) {
  const f = path.join(root, CONFIG_FILE);
  if (!fs.existsSync(f)) return null;
  let c;
  try { c = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { throw new ConfigError(`does not parse (${e.message.split('\n')[0]})`); }
  if (!c || typeof c.tracker !== 'string') throw new ConfigError(`"tracker" must name a tracker (${KINDS.join(', ')})`);
  return c;
}

// A purpose label is the node id, optionally with a suffix after "·" (Linear wants label names
// unique across a team, so two trees can use search_works·shop and search_works·blog).
const labelNode = (name) => String(name || '').split(LABEL_SEP)[0].trim() || null;

function token(env, section, fallback) {
  const name = (section && section.token_env) || fallback;
  const v = env && env[name];
  if (!v) throw new Error(`set ${name} to read the tracker (a read-only token is enough)`);
  // fetch would refuse the header and say no more than TypeError
  if (/[^\x21-\x7e]/.test(v)) throw new Error(`${name} has a space, a line break or another character that no key has; set it again`);
  return v;
}

// Why a tracker said no. GraphQL can say it in a code, with another HTTP status or with 200.
const REFUSED = { 401: 'the key is not accepted: it expired, was revoked, or was copied wrong', 403: 'the key is good, but it has no right to do this; a read-only key cannot write' };
const CODES = { AUTHENTICATION_ERROR: 401, FORBIDDEN: 403 };
function refusal(said, status, body) {
  const code = body && Array.isArray(body.errors) && body.errors[0] && body.errors[0].extensions && body.errors[0].extensions.code;
  const s = CODES[code] || status;
  return Object.assign(new Error(REFUSED[s] ? `${said} (${REFUSED[s]})` : said), { status: s });
}

// JSON over HTTP with fetch (Node 18+). Of a response that is an error, only the status and a known code are
// used: its body can echo the request, and the request carries the token.
// A GET that got no answer is tried again. Anything else is not: it may have arrived. Nor is one that took the whole
// time limit: the human is waiting. error.unanswered = nobody knows whether the request was carried out.
const TIME_LIMIT = 30000; // ms, the reading of the answer included
async function getJson(fetch, url, opts, what, { limit = TIME_LIMIT } = {}) {
  const tries = ((opts && opts.method) || 'GET') === 'GET' ? 3 : 1;
  for (let i = 1; ; i++) {
    let res, body;
    try {
      res = await fetch(url, { ...opts, signal: AbortSignal.timeout(limit) });
      body = await res.json();
    } catch (e) {
      if (res && res.ok && e instanceof SyntaxError) throw Object.assign(new Error(`${what}: the answer is not JSON`), { unanswered: true });
      if (!res || res.ok) {
        const late = e.name === 'TimeoutError';
        if (!late && i < tries) { await new Promise((r) => setTimeout(r, 300 * i)); continue; }
        // fetch says only "fetch failed"; what happened is in its cause
        const why = late ? `no answer in ${limit / 1000} s` : (e.cause && e.cause.code) || e.code || e.name || 'network';
        throw Object.assign(new Error(`${what}: request failed (${why}); check the connection, then run the same again`), { unanswered: true });
      }
    }
    if (!res.ok) throw refusal(`${what}: HTTP ${res.status}`, res.status, body);
    return body;
  }
}

const MAX_PAGES = 50;

module.exports = { CONFIG_FILE, LABEL_SEP, NO_PURPOSE, ConfigError, KINDS, loadTracker, loads, createTools, isCreateTool, createCommands, createsOf, loadConfig, labelNode, token, getJson, refusal, MAX_PAGES };
