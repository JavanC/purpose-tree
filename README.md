**Language:** [English](README.md) | [繁體中文](docs/zh-TW/README.md) | [简体中文](docs/zh-CN/README.md)

# 🌳 Purpose Tree

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/Node.js-18+-green)](https://nodejs.org)
[![agentskills.io](https://img.shields.io/badge/agentskills.io-compatible-purple)](https://agentskills.io)

**Keep a tree of why each part of your project exists — and let your AI agent keep it true.**

Purpose Tree is a set of agent skills. A project writes down its purposes (why each part exists) separately from the implementations that realize them (what does it now), and the agent proposes tree updates at the end of every session. Purposes change only when you confirm them.

> **Formerly Homunculus.** The old self-evolving CLI (npm `homunculus-code` v0.12.1) is frozen and no longer in this repo. Find it on npm as `homunculus-code`, or at the Git tag `legacy-cli-final`.

---

## Skills

Purpose Tree is a set of three agent skills.

| Skill | What it does | When it runs |
|---|---|---|
| `purpose-tree` | The method: a tree of purposes (why each part exists), each realized by implementations (what does it now). Includes a validator. | Read by the other two |
| `purpose-sync` | At the end of a session, proposes `realized_by` updates for the code that changed, and flags changes that serve no purpose. When there is no proposal, gap or review item it asks nothing and prints only a one-line summary. An agent with nobody to ask hands the items to its lead instead. | Session end, or "sync the purpose tree" |
| `purpose-review` | Builds a first tree for a project that has none, or reviews the whole tree: gaps, missing paths, stale nodes, failing health checks, better ways to realize a purpose, and purposes that should split, merge or grow children. A review is one list, top down, at most 10 items. | Only when you ask ("review the purpose tree") |

Purposes, at any level, change only when you confirm them; the AI proposes implementations. Answers to review suggestions are kept under each node's `reviewed`, so the same suggestion is not asked again.

**Privacy.** `purpose-review --sessions` is off by default. When you ask for repeated-work detection, it reads this machine's Claude Code transcripts for the repo (`~/.claude/projects/`) and keeps only the first line of each request (up to 120 characters) and each command's name (plus the subcommand for tools such as `git` or `npm`), with secrets, emails and handles replaced. That text goes to the AI model as tool output, like any file it reads; the skill stores and sends nothing else. Pattern-based redaction can miss a secret.

**Install**

```bash
npx skills add JavanC/purpose-tree          # this project
npx skills add JavanC/purpose-tree -g       # all projects
```

**Update.** A release is a commit on `main` of this repo, tagged `skills-YYYY-MM-DD`. The skills CLI does not notify you, so update now and then:

```bash
npx skills update -g      # global installs; -p for project installs
```

To hear about new releases, watch this repo on GitHub with **Watch → Custom → Releases**. Each release lists what changed.

---

## What's New

### skills-2026-12-18

- **Renamed to Purpose Tree 🌳** — the project was Homunculus. Skill names stay `purpose-tree`, `purpose-sync`, `purpose-review`. Install with `npx skills add JavanC/purpose-tree`; the old `JavanC/Homunculus` address redirects. The npm package is `purpose-tree`. The old CLI (`bin/`, `core/`, `commands/`, `templates/`, the per-agent skills) left this repo; it stays on npm as `homunculus-code` and at the `legacy-cli-final` tag

### skills-2026-11-25

- **purpose-tree** — `health_check` now needs `fails_when` (a negative control: an env like `HEALTH_EMPTY=1`, or a command that empties the data); without it the check counts as none. A manual check is `{kind: manual, owner, last_run, every_days?}`. The existence-probe blacklist is a warning now. Docs say what goes in `tests` (implementation is correct) and what in `health_check` (purpose is met on real data)
- **purpose-review** — `--run-checks` runs each check twice, the second time with `fails_when` applied, and gives every check a `status`: `ok`, `failing`, `false_green`, `no_check`, `negative_error`, `manual_ok`, `manual_overdue`
- **purpose-tree** — a node can carry `confirmed: {by, on}`: no `confirmed` means draft, the validator warns (never errors) and `purpose-review` lists drafts first; `source:` is now a structured list (`kind`, `ref`, `note`) instead of `# src:` comments; new `confirm.cjs` writes `confirmed` without losing comments; new shared `pending.cjs` writes `purpose-tree.pending.yaml`, the file a skill leaves when nobody can be asked
- **purpose-review** — `unconfirmed` and `pending` come first in the output, `changes_since_synced` shows the diff since `last_synced`, and `--record <answers.json>` writes `reviewed` (and `confirmed`) for you; bootstrap and review use the pending file when no human is present
- **purpose-sync** — a dispatched agent's pending items are also written to `purpose-tree.pending.yaml`, so any later session can apply the answers and delete the file

### skills-2026-11-17

- **purpose-sync** — how far behind the tree is now counts changed files that reach a node's `realized_by`, leaving out noise directories (`data/`, `drafts/`, or the tree's own `sync_ignore:` list); when it is more than 50 behind, sync still proposes, but only for this session's unmatched files plus moves and deletions of realized paths, and no longer offers to reset the baseline (that happens only when you ask); a dispatched agent that cannot ask anyone prints a pending block (`purpose-sync: pending …`) for its lead to ask you, and the answers are applied later
- **purpose-tree** — new top-level `sync_ignore:` key, checked by the validator

### skills-2026-10-30

- **purpose-review** — improvement pass (better means, findings to tickets, repeated work with `--sessions`), purpose-structure pass (grow children, split, merge), one top-down list of at most 10 items, answered suggestions recorded under `reviewed`; unowned entries already decided in a `status_note` are no longer raised
- **purpose-sync** — silent when nothing changed; a tree that does not parse is skipped with one line instead of stopping the session end; directory-only matches inside a new subdirectory are asked about
- **purpose-tree** — the rule is now purposes (any level, human-confirmed) vs implementations (AI-proposed); the validator rejects tabs, flow mappings and mis-indented keys, and checks `reviewed`

---

## License

MIT
