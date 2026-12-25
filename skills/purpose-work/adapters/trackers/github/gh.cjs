'use strict';
// gh.cjs — reads a gh command as a new issue: gh issue create, with the flags of gh v2.90.
const path = require('path');
const { spawnSync } = require('child_process');
const { UNKNOWN } = require(path.join(__dirname, '..', 'shell.cjs'));
const { repoAt } = require(path.join(__dirname, 'api.cjs'));

const SHORT = { a: 'assignee', b: 'body', F: 'body-file', l: 'label', m: 'milestone', p: 'project', T: 'template', t: 'title', R: 'repo', e: 'editor', w: 'web', h: 'help' };
const SWITCH = new Set(['editor', 'web', 'help']); // these take no value

// → { rest: the words that are no flags, flags: { <long name>: [values] } }
function flagsOf(args) {
  const rest = [];
  const flags = {};
  const put = (name, value) => { (flags[name] = flags[name] || []).push(value); };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { rest.push(...args.slice(i + 1)); break; }
    const long = /^--([\w-]+)(?:=([\s\S]*))?$/.exec(a);
    if (long) {
      const known = long[1] === 'recover' || Object.values(SHORT).includes(long[1]);
      if (long[2] !== undefined) put(long[1], long[2]);
      else put(long[1], known && !SWITCH.has(long[1]) ? args[++i] || '' : 'true');
    } else if (/^-[^-]/.test(a)) {
      for (let k = 1; k < a.length; k++) { // -wl name, -lname, -l=name
        const name = SHORT[a[k]];
        if (!name || SWITCH.has(name)) { put(name || a[k], 'true'); continue; }
        put(name, k + 1 < a.length ? a.slice(k + 1).replace(/^=/, '') : args[++i] || '');
        break;
      }
    } else rest.push(a);
  }
  return { rest, flags };
}

// The repository gh takes in this folder when none is named: the one of `gh repo set-default`, else the first remote,
// by the order gh has. null = there is none.
function repoIn(cwd) {
  const git = (...args) => String(spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 5000 }).stdout || '').split('\n').filter(Boolean);
  const found = git('remote', '-v').map((l) => /^(\S+)\t(\S+) \(fetch\)/.exec(l)).filter(Boolean).map(([, name, url]) => ({ name, url }));
  const onGitHub = found.filter((r) => /github/i.test(r.url));
  const rank = (r) => ['origin', 'github', 'upstream'].indexOf(r.name.toLowerCase());
  const remotes = (onGitHub.length ? onGitHub : found).sort((a, b) => rank(b) - rank(a));
  const chosen = new Map(git('config', '--get-regexp', '^remote\\..*\\.gh-resolved$').map((l) => /^remote\.(.*)\.gh-resolved (.*)$/.exec(l)).filter(Boolean).map(([, name, to]) => [name, to]));
  const set = remotes.find((r) => chosen.has(r.name));
  if (set && chosen.get(set.name) !== 'base') return repoAt(chosen.get(set.name));
  const [, at] = /[:/]([^:/]+\/[^/]+?)\/?$/.exec((set || remotes[0] || {}).url || '') || []; // any host: ssh can have a name of its own for github.com
  return at ? repoAt(at) : null;
}

// The arguments of gh → the input of createCall, or null when they create no issue: another command, the help, a form
// in the browser (--web), no repository. project: null = the command does not show which one.
function newIssue(args, { cwd, env }) {
  const { rest, flags } = flagsOf(args);
  if (rest[0] !== 'issue' || !['create', 'new'].includes(rest[1]) || flags.help || flags.web) return null;
  const named = (flags.repo || []).at(-1) || env.GH_REPO;
  const shown = named ? !named.includes(UNKNOWN) : cwd !== null;
  const project = !shown ? null : named ? repoAt(named) : repoIn(cwd);
  if (shown && !project) return null;
  // gh reads each --label as a line of CSV
  return { project, title: (flags.title || []).at(-1), labels: (flags.label || []).flatMap((l) => l.split(',')).map((l) => l.trim().replace(/^"(.*)"$/, '$1')) };
}

module.exports = { newIssue };
