# Purpose Tree 🌳 — Development Guide

## Two repos

- This checkout is the **private dev repo** (the maintainer's private repo, remote `origin`). Work and commit here.
- The public repo (`JavanC/purpose-tree`) is updated only by `scripts/release-public.sh`, which copies
  everything in dev `HEAD` except the private paths, runs the tests and a privacy scan, and commits in a
  separate checkout. Push it by hand after reviewing the diff.
- Private-only paths (never published): `purpose-tree.yaml`, `docs/plans/`, `docs/purpose-tree-project.md`,
  `private/`, `scripts/release-public.sh`.
- The old Homunculus CLI (npm `homunculus-code` v0.12.1) is frozen and no longer in this repo. Its last state is the
  Git tag `legacy-cli-final`.

## Release Checklist

Users install skills from the public repo (`npx skills add JavanC/purpose-tree`), so a pushed public commit
is the release. The npm package `purpose-tree` carries the same `skills/` folder.

1. **Code changes** — fix it here, never only in an installed copy of a skill: a reinstall overwrites the
   installed copy and drops the fix.
2. **Tests** — `node --test skills/*/tests/*.test.cjs` green.
3. **Docs** — if behavior a user sees changed, update README.md and `docs/zh-TW/README.md`, `docs/zh-CN/README.md`,
   including a `### skills-YYYY-MM-DD` changelog entry (the release notes are read from it).
4. **Review** the diff since the last release (Codex first, else a fresh-context Claude agent) and settle every finding.
5. **git commit + push (dev)**, then `scripts/release-public.sh` (commits and tags `skills-YYYY-MM-DD`), review the
   diff, then run the two commands it prints: `git push --follow-tags` and `gh release create` (users watch Releases).
6. **npm** — `npm pack --dry-run` lists only `skills/` plus package.json, README and LICENSE; bump `package.json`
   version; `npm publish` from the public checkout. After the first publish of `purpose-tree`, run
   `npm deprecate homunculus-code "Renamed to purpose-tree; see https://github.com/JavanC/purpose-tree"`.
7. **Reinstall globally** — `npx -y skills add JavanC/purpose-tree -g -y`; if the global skills folder is
   version-controlled, commit it together with its `.skill-lock.json`.

## Project Structure

- `skills/` — 6 building blocks: purpose-tree, purpose-plant, purpose-work, purpose-decide, purpose-reconcile,
  purpose-review; each has `SKILL.md`, `scripts/*.cjs`, `tests/`. Also 4 entries (`skills/pt-plant/`,
  `pt-grow/`, `pt-tend/`, `pt-prune/`: a SKILL.md only, `disable-model-invocation: true`, that calls its block)
  and the one-version alias `purpose-sync` (a stub that calls purpose-reconcile; deleted next version).
- `docs/` — translated READMEs (`zh-TW`, `zh-CN`) and the private plans

## Key Design Decisions

- **Zero dependencies** — Only Node.js stdlib
- **Skill scripts are `.cjs`** — installed skills run inside host projects, some of which are ESM
- **Blocks are named `purpose-*`; entries use the `pt-` prefix** (`/pt-plant`, `/pt-grow`, `/pt-tend`, `/pt-prune`).
  The summary line prefix `purpose-sync:` is frozen (cross-project counts read it).
