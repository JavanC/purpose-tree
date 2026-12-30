#!/usr/bin/env node
'use strict';
// notify-herdr.cjs — tell the agents in Herdr that a decision was answered. Zero dependencies.
// Run by notify.cjs when ~/.config/purpose-tree/notify.json names it; the card comes as JSON on stdin.
// It goes to the agents in the working folder that has the card, else to those in the repo's other working folders.
// What is typed into their terminal is a fixed sentence and the card's number, never a word of the card: those may
// come from someone else. A terminal with no agent in it (a plain shell would run the text) is never written to.
// Exit 0 = at least one agent was told, 1 = none. One line on stdout says which, or why not.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const LOOK_MS = 3000;
const SEND_MS = 7000; // hc waits while a person is typing there; notify.cjs gives this program 15 seconds in all: two looks, then this
// Herdr opened from the Dock hands down a PATH without the folders hc is installed in.
const PATH = [process.env.PATH, path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(path.delimiter);

const hc = (args, timeout = LOOK_MS) => new Promise((done, fail) => {
  execFile('hc', args, { timeout, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, PATH } }, (e, stdout, stderr) => {
    if (!e) return done(stdout);
    if (e.code === 'ENOENT') return fail(new Error('hc, the command of Herdr, is not installed'));
    fail(new Error(e.killed ? `hc ${args[0]} did not answer in ${timeout / 1000} seconds` : String(stderr || stdout).trim().split('\n')[0] || `hc ${args[0]} ended with ${e.code}`));
  });
});

// The working folder a path is in: the deepest, since one can be inside another.
const folderOf = (dir, folders) => folders.filter((f) => dir === f || String(dir).startsWith(f + path.sep)).sort((a, b) => b.length - a.length)[0] || null;

async function agents(folders) {
  const live = JSON.parse(await hc(['ls', '--json'])).terminals || [];
  // No status = no agent. An address with a "/" is on another machine, where the folders are not these.
  const mine = live.filter((t) => t.status && /^t\w+$/.test(String(t.address)) && t.address !== process.env.HC_TERMINAL_ID);
  const at = await Promise.all(mine.map(async (t) => {
    let cwd = t.cwd;
    try { cwd = JSON.parse(await hc(['get', t.address, '--json'])).foreground.cwd || cwd; } catch { /* where it was started, then */ }
    return { address: t.address, folder: folderOf(cwd, folders) };
  }));
  return at.filter((t) => t.folder);
}

async function main() {
  const end = (line, code) => { console.log(line); process.exitCode = code; };
  let card;
  try { card = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { return end('stdin is not JSON', 1); }
  if (!card || !/^D-\d+$/.test(String(card.id)) || !/^[0-9a-f]+$/.test(String(card.rev)) || !Array.isArray(card.folders)) return end('not a decision card', 1);
  const name = `${card.id}${card.same_number ? ` --rev ${card.rev}` : ''}`;
  const text = `[purpose-tree] ${card.id} was answered. Only if you asked it: run purpose-decide's decide.cjs take --id ${name} and go on with the answer. If you did not ask it, do nothing.`;
  let all;
  try { all = await agents(card.folders); } catch (e) { return end(e.message, 1); }
  const near = all.filter((t) => t.folder === card.folders[0]);
  const to = near.length ? near : all;
  if (!to.length) return end('no agent is open in this repo', 1);
  const sent = [], not = [];
  await Promise.all(to.map((t) => hc(['send', t.address, text], SEND_MS).then(() => sent.push(t.address), (e) => not.push(`${t.address}: ${e.message}`))));
  return sent.length ? end(`sent to ${sent.sort().join(', ')}`, 0) : end(not.sort().join('; '), 1);
}

main();
