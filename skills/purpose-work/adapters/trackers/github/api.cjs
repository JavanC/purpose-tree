'use strict';
// What the GitHub tracker and its setup share: the settings, the key, a request, a list of many pages.
const path = require('path');
const { ConfigError, token, getJson, MAX_PAGES } = require(path.join(__dirname, '..', 'common.cjs'));

const API = 'https://api.github.com';
// Not GITHUB_TOKEN: gh uses that one before its own login, so a read-only key under that name would break gh.
const KEY_ENV = 'PURPOSE_TREE_GITHUB_TOKEN';
const VERSION = '2026-03-10';

// GitHub does not tell names of labels, owners and repositories apart by case.
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

// "<owner>/<repo>", or null.
function repoName(text) {
  const [, owner, repo] = /^([\w-]+)\/([\w.-]+)$/.exec(typeof text === 'string' ? text : '') || [];
  return owner && !/^\.+$/.test(repo) ? `${owner}/${repo}` : null;
}

// The same, also from an address of the repository, as the browser, git or gh gives it.
function repoAt(text) {
  const bare = String(text).trim().replace(/^(https?:\/\/|ssh:\/\/)?(git@)?(www\.)?github\.com[/:]/i, '').replace(/[?#].*$/, '');
  return repoName(bare.split('/').slice(0, 2).join('/').replace(/\.git$/, ''));
}

function settings(config) {
  const c = (config && config.github) || {};
  const project = repoName(c.project);
  if (!project) throw new ConfigError('github.project must be the repository, as "<owner>/<repo>"');
  return { project, aliases: c.aliases || [], waiting: c.waiting_label || null, started: c.started_labels || [], section: c };
}

// What a status means here, where the shared words do not fit. GitHub answers 403 for the rate limit too, and 404
// for what a key may not see or change.
const SAYS = {
  403: (p) => `the key has no right to do this in ${p}, or the rate limit is reached: check the key, or run again later`,
  404: (p) => `there is no repository ${p}, or the key cannot see it or may not change it`,
  410: (p) => `issues are turned off in ${p}`,
  422: () => 'GitHub does not take this value: the name may be too long, or in use',
  429: () => 'the rate limit is reached; run again later',
};

// project: the "<owner>/<repo>" the paths are in.
function client({ config, env, fetch, project }) {
  const headers = { Authorization: `Bearer ${token(env, config && config.github, KEY_ENV)}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': VERSION, 'User-Agent': 'purpose-tree' };
  const ask = async (method, at, body) => {
    try {
      return await getJson(fetch, `${API}/repos/${project}${at}`, { method, headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers, ...(body ? { body: JSON.stringify(body) } : {}) }, 'GitHub');
    } catch (e) {
      throw SAYS[e.status] ? Object.assign(new Error(`GitHub: HTTP ${e.status} (${SAYS[e.status](project)})`), { status: e.status }) : e;
    }
  };
  // Every page, until one is empty: GitHub does not promise that a page that is not full is the last.
  const all = async (at, query, what) => {
    const out = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const list = await ask('GET', `${at}?${new URLSearchParams({ ...query, per_page: '100', page: String(page) })}`);
      if (!Array.isArray(list)) throw new Error(`GitHub: the answer is not a list of ${what}`);
      if (!list.length) return out;
      out.push(...list);
    }
    throw new Error(`GitHub: more than ${MAX_PAGES} pages of ${what}; stopped`);
  };
  return { ask, all };
}

module.exports = { KEY_ENV, same, repoAt, settings, client };
