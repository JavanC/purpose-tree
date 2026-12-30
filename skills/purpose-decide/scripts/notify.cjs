'use strict';
// notify.cjs — run the program that tells an agent its decision was answered. Zero dependencies.
// It is set in ~/.config/purpose-tree/notify.json: { "run": ["node", "/…/notify-herdr.cjs"] }. Only there: a repo
// someone else wrote must not say what runs on this machine, so nothing in a repo is read for it.
// The program gets the card as JSON on stdin (contract.md, "Telling the agent"), exits 0 when the message was
// delivered, and prints one line for the person. No shell is involved.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const WAIT_MS = 15000;
const configFile = (env = process.env) => path.join(env.HOME || os.homedir(), '.config', 'purpose-tree', 'notify.json');

// → { run: [program, …args] } or null (none set). Throws, naming the file, when it cannot be used.
function readConfig(file = configFile()) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw new Error(`${file}: ${e.message}`); }
  let doc;
  try { doc = JSON.parse(text); } catch (e) { throw new Error(`${file} does not parse (${e.message.split('\n')[0]})`); }
  const run = doc && doc.run;
  if (!Array.isArray(run) || !run.length || !run.every((x) => typeof x === 'string') || !run[0]) throw new Error(`${file}: "run" must be a list, the program and then its arguments`);
  return { run };
}

// → { state: 'none' | 'sent' | 'failed' | 'unsure', said }
function notify(card, file = configFile()) {
  let config;
  try { config = readConfig(file); } catch (e) { return { state: 'failed', said: e.message }; }
  if (!config) return { state: 'none', said: null };
  // Started from the home folder: a relative path in the config must not find a file of the repo.
  const r = spawnSync(config.run[0], config.run.slice(1), { cwd: os.homedir(), input: JSON.stringify(card), encoding: 'utf8', timeout: WAIT_MS });
  if (r.error && r.error.code === 'ETIMEDOUT') return { state: 'unsure', said: `no answer in ${WAIT_MS / 1000} seconds` };
  const line = `${r.stdout || ''}\n${r.stderr || ''}`.split('\n').map((l) => l.trim()).find(Boolean) || null;
  if (r.status === 0) return { state: 'sent', said: line };
  const gone = config.run.slice(0, 2).find((x) => path.isAbsolute(x) && !fs.existsSync(x)); // the program, or the script it runs
  if (gone) return { state: 'failed', said: `${gone} is not there any more: run /pt-plant again` };
  return { state: 'failed', said: line || (r.error ? r.error.message : `the program ended with ${r.status === null ? r.signal : r.status}`) };
}

module.exports = { configFile, readConfig, notify };
