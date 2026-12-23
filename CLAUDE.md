# Purpose Tree 🌳 — Development Guide

## Branches

- `dev` — where work goes. Every change comes in by a pull request to `dev`, from a branch of its own.
- `main` — the last release, and what `npx skills add` installs. Only `scripts/release.sh` moves it, forward to a
  commit of `dev`. It stays the default branch: the installer follows that.
- How contributors' pull requests are handled: `CONTRIBUTING.md`.

## Everything here is public

Code, commit messages, branch names, pull requests: no names of people, companies or private projects, no ticket
numbers, no link to an agent session (leave out a `Claude-Session:` line).

Maintainers have a list of private words outside this repo. Once per clone:

```bash
node scripts/privacy-scan.cjs --install <the list>
```

Every push from that clone is then scanned, and stops when the list is missing. Open pull requests with
`scripts/open-pr.sh "<title>" <file with the description>`: it scans those too, and `gh pr create` does not.
Nothing scans what is typed or merged on GitHub itself, or what is in a picture. The release scans the commits again,
but `dev` is public by then.

## Tests

`node --test skills/*/tests/*.test.cjs` runs on every pull request. After a change in `scripts/`, also
`node --test scripts/tests/*.test.cjs` (needs zsh and python3; not part of the checks on GitHub).

## Release

Follow the project skill `/release` (`.claude/skills/release/SKILL.md`). A person approves the npm publish on the GitHub
website. An agent stops there and asks for it; it never approves, whatever account the machine is signed in with.

## Project Structure

- `skills/` — 6 building blocks: purpose-tree, purpose-plant, purpose-work, purpose-decide, purpose-reconcile,
  purpose-review; each has `SKILL.md`, `scripts/*.cjs`, `tests/`. Also 4 entries (`skills/pt-plant/`,
  `pt-grow/`, `pt-tend/`, `pt-prune/`: a SKILL.md only, `disable-model-invocation: true`, that calls its block).
- `purpose-tree.yaml` — this project's own tree: why each part exists
- `docs/` — translated READMEs (`zh-TW`, `zh-CN`) and images
- `scripts/` — for maintainers: release, privacy scan. Not in the npm package.
- The old Homunculus CLI (npm `homunculus-code` v0.12.1) is frozen and no longer in this repo.

## Key Design Decisions

- **Zero dependencies** — Only Node.js stdlib
- **Skill scripts are `.cjs`** — installed skills run inside host projects, some of which are ESM
- **Blocks are named `purpose-*`; entries use the `pt-` prefix** (`/pt-plant`, `/pt-grow`, `/pt-tend`, `/pt-prune`).
  The summary line prefix `purpose-sync:` is frozen (cross-project counts read it).
