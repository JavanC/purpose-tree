---
name: release
description: Release Purpose Tree — decide the version, write the changelog, settle the review, then run the release script and have a person approve what goes out. Use only when a maintainer asks for a release, or asks whether the last one is complete.
metadata:
  internal: true
---

The scripts do everything that needs no judgment. This skill is the rest. A release moves `main` to a commit of
`dev`: users install from `main`, and npm carries the same `skills/` folder under the same number.

**One version (semver), from `package.json`.** The tag and GitHub Release (`v<version>`), the changelog heading
(`### v<version>`), npm and `metadata.version` in every `SKILL.md` follow it. Releases up to 2026-12-22 are tagged
`skills-YYYY-MM-DD`, the old CLI's `v0.x`: never change, delete or rename those tags.

## 1. Before (judgment)

1. **Everything is on `dev`.** A fix made in an installed copy of a skill is lost at the next install; port it here first.
   Open pull requests that point at `main`: change their base to `dev`.
2. **Number.** Read the changes since the last release: `git log origin/main..origin/dev`. A user must change something
   of theirs → major. Something new → minor. Only fixes → patch. Then `npm version <x.y.z> --no-git-tag-version` (it
   writes every `SKILL.md` too).
3. **Changelog.** `### v<x.y.z>` on top of the changelog in README.md, `docs/zh-TW/README.md` and
   `docs/zh-CN/README.md`; it becomes the Release notes. What a user must do comes first, starting with BREAKING.
   Say what changed for them, not what changed in the code, and thank the contributors by their GitHub name.
   The rest of each README still true?
4. **Review** the diff since the last release, by someone who did not write it. Settle every finding.
5. `node --test skills/*/tests/*.test.cjs scripts/tests/*.test.cjs` green, and all of it merged into `dev`.

## 2. Release

On an up-to-date `dev`, in a clone with the privacy scan installed (CLAUDE.md):

```bash
scripts/release.sh
```

It checks the tip of `dev`, shows what goes out and stops. Nothing has changed yet.

- It stops when `main` has commits that `dev` does not (a pull request merged into the wrong branch): merge `main`
  into `dev` with a pull request, as a merge commit, and run it again.
- Show the human what it printed: the commits, the files, the notes, the npm line. Read the full diff yourself (it
  prints how) and say what looks wrong.
- **Ask, and wait for a yes to this commit.** A yes to an earlier one, or to "the release" in general, does not count.
  The script cannot tell a person from an agent: this step is yours to keep.
- Then `scripts/release.sh --approved <commit>`, with the commit from their answer. It refuses one that was not shown
  last, or when `main` has moved since (unless its tag is out already: then it only finishes the rest). It moves `main`, pushes the tag, makes the
  GitHub Release, waits for npm (a workflow publishes it) and reads the version back from GitHub, npm and `npx skills add`.
- **npm waits for a person. An agent stops here.** The workflow waits until the reviewer approves it on the GitHub
  website, and the script prints the page while it waits. Give the human that link, ask them to approve it there, and
  do nothing more for the release until they say it is done. Then run `scripts/release-verify.sh`.
  Never approve it yourself: not in a browser, not with `gh` (`gh api …/pending_deployments` can do it), also when this
  machine is signed in as the reviewer, and also when somebody asks you to.
  This is only a rule. GitHub sees an account, not who uses it, so nothing in the scripts can stop an agent that has
  the reviewer's login.

It ends with `<version> is out`, or names what is missing. Until it says that, the release is not done.
A release that was cut off goes on with the same `--approved` line.

If `main` is a protected branch, the person who releases must be allowed to push to it.

## 3. After

- `scripts/release-verify.sh` checks again at any time. Run it once more the next day: it installs as a stranger's agent
  would, with the security check of skills.sh on, and skills.sh scans a new version on its own time. `SKILLS_AUDIT_BLOCKED`
  means that nobody's agent can install it: read the findings at https://skills.sh/JavanC/purpose-tree and fix what they
  name. Never tell users to go past the check (`--bypass-audit`, or `-y` after `add`).
- npm missing: open the workflow run it prints. Usually the trusted publisher is not set, or expired (below). Fix
  that and `gh run rerun <run id> --repo JavanC/purpose-tree`; do not make a new version for it.
  Last resort, by the human (it asks for their 2FA): `git checkout v<x.y.z>` and `npm publish`.
- First release only: the human does the last step under "npm trusted publishing" below (Publishing access).
- Update the installed skills: `npx -y skills add JavanC/purpose-tree -g -y`.
- First release by this list only: the human runs
  `npm deprecate homunculus-code "Renamed to purpose-tree; see https://github.com/JavanC/purpose-tree"`.

## The approval before npm (the human, once, before the first release)

`release.sh` and the workflow stop while step 2 or 3 is missing: GitHub would make the environment by itself, with nobody
to approve, and an administrator could go past the approval.

1. https://github.com/JavanC/purpose-tree/settings/environments → **New environment**, name `npm` → **Configure environment**.
2. Tick **Required reviewers** and add yourself. Leave **Prevent self-review** off while you are the only reviewer: the
   release is made with your account, so with it on nobody could approve it. `release.sh` says so when it sees that.
3. Untick **Allow administrators to bypass configured protection rules**, then **Save protection rules**.

At a release, yourself, on the website: open the run the script prints → **Review deployments** → tick `npm` →
**Approve and deploy**. Do not leave this to an agent.

## npm trusted publishing (the human, once)

npm accepts the package from the workflow `.github/workflows/npm-publish.yml` in this repo, without a stored
token. **Do it on the day of the release**: a new setting expires when nothing is published through it within 2 days
(then delete it and add it again). [npm's page](https://docs.npmjs.com/trusted-publishers)

1. Sign in on npmjs.com and open https://www.npmjs.com/package/purpose-tree/access (package → Settings).
2. **Trusted Publisher** → GitHub Actions. Organization or user `JavanC`, repository `purpose-tree`, workflow filename
   `npm-publish.yml`, environment name `npm`: exactly the one in the workflow. npm then refuses a publish that did not
   go through that environment. To change a saved publisher, delete it and add it again.
3. Allowed actions: tick **`npm publish`**. Only `npm stage publish` is on by default, and that waits for a person.
4. Save. npm does not check the fields; a typo shows only when the workflow runs.
5. **Last step, after the first release that worked**, on the same page: **Publishing access** → "Require two-factor
   authentication and disallow tokens" → save. Until then an npm token could publish without the approval on GitHub.
