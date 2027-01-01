**Language:** [English](README.md) | [繁體中文](docs/zh-TW/README.md) | [简体中文](docs/zh-CN/README.md)

# 🌳 Purpose Tree

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) [![Node.js](https://img.shields.io/badge/Node.js-18+-green)](https://nodejs.org) [![agentskills.io](https://img.shields.io/badge/agentskills.io-compatible-purple)](https://agentskills.io)

**With several agents at once, what wears you out is not one hard question. It is the constant switching.**

You switch to a tab, and an agent is stopped here:

```
Books with no publication year: list them last, or hide them?
```

To answer, you first have to recall: which project is this? What is it building? What was it all for?

With a purpose tree, the same question looks like this:

```
📚 BookShelf: readers find the books they want        ← project
└── search finds the book                             ← purpose
    └── sort by publication year                      ← task
        └── Books with no year: list last, or hide?
```

Read it from the top, and by the time you reach the question you often have the answer: the purpose is "search finds the book", so they should not be hidden.

**You define the purpose. Leave the rest to your agents.**

Purpose Tree is a set of agent skills that keeps your agents on purpose. It turns why your project exists into one tree: you see at a glance where the project stands, every piece of agent work maps to a purpose, and work that drifts is stopped before it starts. You decide the purposes; agents only propose.

## The tree

A project is its purpose. That purpose splits into smaller purposes, and those split again, like the branches of a tree. The leaves are the implementations: the code and tools that do the work today.

```
📚 BookShelf (a reading app)
root: readers find the books they want   ← the project's purpose
├── search_works: search finds the book  ← a smaller purpose
│   └── search.js, the search index      ← leaves: implementations
└── reading_list: the list is the same everywhere
    └── the sync service
```

- **Leaves change; purposes stay.** Swap an implementation for a better one, and the purpose above it does not move.
- **You see the whole tree.** From the top down, every purpose and what realizes it is in one place.
- **Change a purpose, and what hangs below it stops mattering.** When a higher purpose changes, nobody keeps working on the smaller purposes under the old one.

## Why

Agents left alone have a cost too:

- **Drift.** An agent slowly builds things nobody asked for.
- **Rabbit holes.** The questions an agent brings you are often deep in a detail that does not matter.

Ask an agent to add "share reviews" to BookShelf: if no purpose fits, it asks before writing 300 lines nobody uses.

## See the whole tree

![Task tools → tree and tasks → views](docs/images/adapters.svg)

Swap either side: where tasks live, and how you look at them.

| [Terminal: `view.cjs`](skills/purpose-tree/adapters/views/cli/README.md) | [herdr panel](skills/purpose-tree/adapters/views/herdr/README.md) |
|---|---|
| ![The terminal view: the purpose tree with the tasks, health and stale data under each purpose](docs/images/view-demo.png) | ![The herdr panel: projects in the side panel, one open with its purposes, tasks and a decision card](skills/purpose-tree/adapters/views/herdr/preview.png) |
| Prints the whole tree in a terminal: the tasks under each purpose, the health check results, and a mark on any data that is old. Tell your agent: "print the purpose tree". | The tree in a side panel next to your agents: the tasks under each purpose, which are in progress, and which wait on your decision. |

## Purposes and implementations

Every purpose in the tree lists the implementations that realize it today: code, services or tools.

Before you build anything, ask which purpose it serves. `/pt-grow` maps your idea to a purpose in the tree, then ties the task to it; if nothing fits, it writes a draft purpose for you to confirm. A task tied to no purpose shows up on its own line, like `T-30` in the picture above. One that should have none gets the mark `none`: it is then listed apart, and nobody is asked about it again.

**Blocking a new task that names no purpose works in Claude Code only**, and only for tasks in Linear, Asana or GitHub. In other agents, and with the local work file, nothing is blocked: the task shows up on that line instead.

Tasks stay in the tool you already use:

| Tasks live in | Where the purpose is |
|---|---|
| [local work file](skills/purpose-work/adapters/trackers/local/README.md) | `purpose-tree.work.yaml`, nothing to set up |
| [Linear](skills/purpose-work/adapters/trackers/linear/README.md) | A label named after the purpose id |
| [Asana](skills/purpose-work/adapters/trackers/asana/README.md) | A single-select custom field |
| [GitHub Issues](skills/purpose-work/adapters/trackers/github/README.md) | A label named after the purpose id |

`/pt-plant` sets this up once you agree, and keeps it in line when the tree changes. To connect another tool or view, add a folder that follows [the contract](skills/purpose-tree/references/contract.md).

---

## Getting started

### Install

1. Install the skills:

   ```bash
   npx skills add JavanC/purpose-tree          # this project
   npx skills add JavanC/purpose-tree -g       # all projects
   ```

2. In your project's git repo, open your agent and type `/pt-plant`. It drafts the tree from your code, and you confirm it.
3. Answer up to four questions: where your tasks live, whether to block new tasks that name no purpose, whether an agent that starts should hear of answers nobody has acted on, and whether you want the panel in [Herdr](https://herdr.dev), an app for working with agents. Linear, Asana and GitHub need an API key that may write in your environment; it tells you where to put it if there is none.

It shows every change before making it, then checks each part. Run `/pt-plant` again at any time to set up what is missing; it does not touch the tree.

### Use

Type `/pt-plant` the first time; then `/pt-grow` before you start, `/pt-tend` after the work, and `/pt-prune` to tidy up ([what each does](#skills)).

**Privacy.** `purpose-review --sessions`, which looks for repeated manual work, is off by default; when on, it reads this machine's Claude Code transcripts for the repo, keeps only the first line of each request and each command's name, and hands them, redacted, to the AI model. Pattern-based redaction can miss a secret.

### Update

Each release has one version number, such as `v1.0.0`: the same on GitHub, on npm and in every skill. The skills CLI does not notify you, so update now and then:

```bash
npx skills update -g                                       # global installs; -p for project installs
grep version: ~/.claude/skills/purpose-tree/SKILL.md       # the version you have; .claude/skills/… for project installs
```

Then type `/pt-plant` in your project again. It brings the panel, the gate and the background job up to date, also after you moved the skills between a project and a global install.

To hear about new releases, watch this repo on GitHub with **Watch → Custom → Releases**. Each release lists what changed.

---

## Skills

The four `/pt-*` commands are the entries:

| Command | When | What it does |
|---|---|---|
| `/pt-plant` (plant) | First time in a project | Drafts a tree from your code for you to confirm |
| `/pt-grow <idea>` (grow) | Before you start | Ties the idea and its tasks to a purpose |
| `/pt-tend` (tend) | After the work | Brings the tree up to date with the code |
| `/pt-prune` (prune) | Now and then | Finds gaps and what has gone out of date |

The entries carry `disable-model-invocation: true`, so in Claude Code only you can call them. The blocks are different: besides being called by an entry, an agent uses them on its own when it needs them. Agents that ignore that flag (Codex, for example) may call even the entries on their own.

The six blocks:

- **`purpose-tree`**: the method itself, how a purpose tree is written, with a validator and `view.cjs`. The other blocks build on it.
- **`purpose-plant`** (`/pt-plant`): plants the first tree in a project that has none. It asks for the root purpose in an empty project, or drafts a tree from the existing code for you to confirm. Then it sets up the task tool, the gate and the panel you choose. It also rebuilds a tree that no longer parses.
- **`purpose-work`** (`/pt-grow`): before work starts, maps the idea to a purpose, writes down what it is for, what triggers it and how to verify it, runs a pre-mortem, and ties the tasks to the purpose. The work record is `purpose-tree.work.yaml`.
- **`purpose-decide`**: when the work waits on your decision, makes a decision card: what to decide, and one line of cost per option. Answer in the chat, or on the card in the Herdr panel: the answer goes in `purpose-tree.work.yaml`, and the agents Herdr has open in that repo are told.
- **`purpose-reconcile`** (`/pt-tend`): at the end of a session, looks at the code that changed, proposes updates to the purposes' implementations, and flags changes that serve no purpose. With nothing to ask it stays quiet and prints a one-line summary; an agent with nobody to ask hands the questions to whoever dispatched it. A "keep this purpose" answer is remembered until its implementations changed 3 more times. If you would rather not approve implementation updates one by one, put `{"auto_apply": true}` in `~/.config/purpose-tree/reconcile.json` (off by default): the agent then edits `realized_by` itself and shows how to undo it; purposes still change only when you say so.
- **`purpose-review`** (`/pt-prune`): reviews the whole tree for gaps, paths that no longer exist, nodes left too long, failing health checks, better ways to realize a purpose, and nodes that should split, merge or grow children. The result is one list, top down, at most 10 items. Promoting drafts, and adding, changing or deleting purposes, happen here too. Health checks are commands written in the tree: a new or changed one is shown to you first, and runs only after you agree.

Purposes, at any level, change only when you confirm them; the AI proposes implementations. Answers to review suggestions are kept under each node's `reviewed`, so the same suggestion is not asked again.

---

## What's New

### v1.2.0

- **Health checks ask before they run.** A check is a shell command in the tree, and the tree may come from somebody else's repo. `review.cjs --run-checks` now lists every new or changed command and runs it only after you agree; your agent shows you the list. **The first review after this update asks once for the checks you have.** With nobody to ask, as in CI, they do not run until somebody passes `--approve <code>` on that machine; the exit code stays 0, so a CI job has to treat the status `needs_approval` as not passed. A check also gets only basic environment variables now; name others with `--pass-env`
- **Installing the Herdr panel stays inside its folder.** `install.cjs --layout` takes only the plain name of a layout, and refuses a layout file that links to somewhere else
- **Tasks with no purpose, on purpose.** Give such a task the label or option `none` (`tasks.cjs bind --intake none` for the local work file): the gate lets it in, and it is listed apart from the tasks to sort out. Agents use it only when you say so
- **The terminal view shows tasks with no date.** Tasks in the local work file always show, and when no task has a date, all do. Ask your agent: "print the purpose tree"
- **Talk and Back on the panel.** When your data names the agent on a task or a card, a button goes to it, and another brings you back. The data the skills write names none: [contract](skills/purpose-tree/references/contract.md), "The view json", says how to add it
- **Cards of other Herdr mods hang under the purpose they name**, when they have no task in a tree
- **The panel keeps itself up to date**: it refreshes on a fixed period, and a lock left by a job that was cut off expires after five minutes
- **Fewer questions after the work.** "Keep this purpose" is remembered, and `auto_apply` (off by default) lets the agent update implementations without asking ([`purpose-reconcile`](#skills))
- **Fewer false "missing path" reports.** Full-width punctuation such as `，` and `（` ends a file name, and what you write after `external:` in an implementation, up to the next semicolon, is not looked for
- **You have the Herdr panel?** Run `/pt-plant` again after the update: the old panel does not show the tasks marked `none`
- The README says where the gate works: in Claude Code, for tasks in Linear, Asana or GitHub

### v1.1.0

- **Panel users: run `/pt-plant` once in each project after you update.** In a project where you have not, the panel does not record an answer: it shows a command, or asks you to run `/pt-plant`
- **GitHub Issues as a task source**, next to Linear and Asana: a label on the issue names its purpose, and the gate also checks `gh issue create`
- **Answer a decision on the panel.** Pressing an option records your answer and tells the agents Herdr has open in that repo. When it cannot be recorded, the card stays and says why. `/pt-plant` can also add a Claude Code hook that tells a starting agent which answers nobody has acted on
- **Decision cards moved into `purpose-tree.work.yaml`.** Your next card or answer moves them and deletes `purpose-tree.decisions.yaml`: commit both changes. `decide.cjs flush` is gone. People who share a repo should update together, because v1.0.1 does not see the moved cards
- **A manual check says what gets it run.** Write it in `reminded_by`; without it you get a warning. `last_run: never` says that nobody has run it yet, and it is shown apart from overdue
- **The panel's range button goes Today, Near, All**, and its three buttons are one setting per space, for both tabs and every project
- Fixed: a manual check run today could show as overdue in the first hours of the day east of Greenwich. The gate refused an Asana task whose purpose field was set, when the fields came as a JSON string. Cards made at the same moment are no longer lost

### v1.0.1

- **The Herdr panel has a guide.** What the colors, numbers and buttons you see most in the side panel mean, on [one short page](skills/purpose-tree/adapters/views/herdr/README.md), now also in Traditional Chinese
- **Ask your agent about the panel** — "why is this project red?", "what does Near do?" — and it answers from a full reference that comes with the skill
- After `/pt-plant` sets up the panel, it ends with four short points on how to read it

No action needed beyond `npx skills update -g` (`-p` for a project install). Your tree and settings stay as they are.

### v1.0.0

- **BREAKING — `purpose-sync` is removed.** It was the old name of `purpose-reconcile`. Three things to do when you update: (1) anything of yours that calls the skill `purpose-sync` (a session-end skill or hook) should call `purpose-reconcile`; (2) anything that runs `purpose-sync/scripts/changes.cjs` or `pending.cjs` by path should run the same file in `purpose-reconcile/scripts/`; (3) `npx skills update` leaves the old folder behind, so delete it with `npx skills remove purpose-sync -g` (without `-g` for a project install). The summary line still starts with `purpose-sync:`, so scripts that count it keep working
- **Gate: act on this if your tools name a Linear project by its id.** While `linear.project_id` is not set, the gate now blocks every new Linear task whose project is given by an id, because it cannot tell which project that is; it used to let them through. Run `/pt-plant`, or set `linear.project_id` yourself. The gate also reads `projectId` and `labelIds`, which some Linear servers send
- **`/pt-plant` sets up the rest** — after you confirm the tree, it asks up to three questions (where your tasks live, whether to block tasks with no purpose, whether you want the panel), shows every change, and makes them once you agree: the Linear labels or the Asana field, `purpose-tree.tracker.json`, the hook in `.claude/settings.json`, the herdr panel and a background job that keeps it fresh. Then it checks each part and says what is set up, what is not, and what is left for you. In a project that has a tree it only does the set-up, and what is already there is left alone
- **Your agent keeps the labels, not you** — in Asana it now makes the purpose field and its options too, in that project only; you do it by hand only when Asana refuses, and it says why. When a purpose is added, renamed or removed, it brings the Linear labels or Asana options in line after showing you the tasks that have them. A label that a task still has is never removed, and in Linear a label with another project's name on it (`find·blog`) is left alone
- **Version numbers** — releases are now numbered (`v1.0.0`) instead of dated, with one number for GitHub, npm and every skill. The version you have is under `metadata` in each installed `SKILL.md`. The number starts above the old Homunculus CLI's last one (v0.12.1)
- **herdr panel** — clicking a red project now reaches its cards in the list at the bottom, also when the project is already open; each further click moves to the next card. A card whose task is finished is listed there, under its project, instead of staying on the finished task
- **herdr panel: card numbers on the tasks** — when cards of another mod wait on a task, their numbers now come before the task's name (`D-7 CB-14 …`), so you can find a card without selecting tasks one by one. A card title that had the task's id in brackets no longer shows empty brackets
- **herdr panel: its files moved** — from `adapters/views/herdr/` to `adapters/views/herdr/mods/purpose-tree/`, the folder shape Herdr's Gallery asks for. A panel you installed keeps working. To get this version's panel, run `/pt-plant` again in a project it set up, or, if you installed it by hand, the same command as before: `node <purpose-tree skill>/adapters/views/herdr/install.cjs` (with your `--lang`). `install.cjs`, `setup.cjs` and `refresh.cjs` stay where they were, so the refresh job needs no change. Only a script of your own that copies `main.js` and the other panel files needs the new path
- **herdr panel: with no projects it says what to do next** — how to install the skills and to run `/pt-plant`
- **purpose-review** — `--run-checks` no longer clears the awaiting-check mark of a node that has no health check: nothing was checked. The mark stays until you answer (`settled` in `--record`) or the node gets a check
- **herdr panel: a red task name always means it waits on you** — an overdue task's name was red too. Now only its date is
- **Script output is English** — `decide.cjs` printed Chinese to everyone. Scripts now print English and your agent shows it in your language
- **Add your own task tool** — a tracker is now one folder: it declares the tools that create a task (`createTools`), and the gate, its hook and `/pt-plant` read them there. How: [contract](skills/purpose-tree/references/contract.md), "Adding an adapter". The gate no longer judges your config on a call to another tracker's tool
- **Show the results of your own CI or monitoring** — the file `view.cjs --checks` reads is now described, so any program can write it: [contract](skills/purpose-tree/references/contract.md), "The check results"
- **Contributing** — [CONTRIBUTING.md](CONTRIBUTING.md) says which files a new tracker, view or gate needs, how to run the tests, and what happens to a pull request. A pull request runs the same tests
- **Newer files do not break older skills** — a task state the skill does not know shows as idle with a warning, instead of the whole task list being refused. In a tree with a later `version: "3.x"`, an unknown field is a warning; in `"3.0"` it stays an error. Fields that start with `x-` (`x-owner`) are yours: always allowed, never changed. The task snapshot, the check results and the view json now carry `schema_version`; a file from a later version is read, with a warning to update. The herdr panel shows these warnings above the tree
- **Gate: a Linear sub-issue needs a purpose too.** Linear puts a sub-issue in its parent's project, so a new one that named a parent and no project used to get past the gate. It now needs a purpose label, or the name of its project when that is another one
- **`/pt-plant` shows the draft and its questions apart** — "Accept all" accepts the draft and answers no question; a question you leave open is kept for later
- **purpose-reconcile says when nothing was lost** — after you replace an implementation, one line says that every duty of the old one still has a metric
- **BREAKING — `view.cjs --tasks` reads only the task snapshot.** The undocumented older shape (`schema: 1`, with `needs_<name>` flags) is gone; write the [snapshot](skills/purpose-tree/references/contract.md) instead

### skills-2026-12-22

- **Gate: act on this if you use Linear.** Newer Linear MCP servers create issues with a tool named `CreateIssue`, which the gate did not check. Update, then add `CreateIssue` to the `matcher` in your hook settings (see the [gate README](skills/purpose-work/adapters/gates/claude-code/README.md)); without it the hook never runs. These servers name projects and labels by id, so list the ids in the new `linear.aliases` and `linear.labels`
- **Gate: several projects** — if an agent creates tasks for several projects from one folder, list them in one file and run the hook with `--config <file>` ([how](skills/purpose-work/adapters/gates/claude-code/README.md), "Several projects from one place"). One project needs no change
- **Linear tracker** — `linear.milestones` limits the tree to the issues of some milestones, in the snapshot and in the gate. A project URL that ends in Linear's short id is recognized
- **herdr panel** — cards tied to no purpose are in one section at the bottom, under their project's name. Clicking a red tab selects the first card that waits for you on it and scrolls to it. A red tab always has a red project or a card in that section. `projects.json` takes `aliases` (more names a card may call a project by) and `tab_names` (the names of the two tabs)
### skills-2026-12-21

- **BREAKING — the skill names changed.** The 12-18 release said the names stay; this one changes them. `purpose-sync` is now `purpose-reconcile`, and building a first tree moved from `purpose-review` to the new `purpose-plant`. `purpose-sync` stays for this release as an alias that calls `purpose-reconcile`; the next release removes it. The summary line still starts with `purpose-sync:`, so scripts that count it keep working
- **Migrate** — run `npx skills update -g` (or `-p`). Anything of yours that calls `purpose-sync` by name (a session-end skill or hook) should call `purpose-reconcile`. `pending.cjs --source sync` still works for this release and is stored as `reconcile`; the pending block is now labelled `purpose-reconcile-pending`. `review.cjs` in a project with no tree prints `mode: no_tree` instead of a bootstrap inventory: use `/pt-plant`
- **New entries** `/pt-plant`, `/pt-grow`, `/pt-tend`, `/pt-prune` — what you type; each calls its block (`/pt-grow` also calls `purpose-decide` when the work waits on you). Only you can call them in Claude Code (`disable-model-invocation: true`); agents that ignore that flag, such as Codex, may call them on their own
- **purpose-work** (new) — before you build, ties the idea to a purpose (or drafts a new one into the pending file), writes what it is for, what triggers it and how to verify it, and runs a pre-mortem. `tasks.cjs bind|rebind|done` keeps the work record `purpose-tree.work.yaml`; commits carry a `Purpose-Task: <task>` trailer. `snapshot.cjs` writes `tasks.json` from the local work file, Linear or Asana (`purpose-tree.tracker.json`; tokens from env vars only), and `adapters/gates/claude-code/gate.cjs` is a Claude Code hook that blocks a new Linear or Asana task without a purpose label (a purpose line in the description does not count)
- **purpose-decide** (new) — a decision card from the purpose path: what to decide and one line of cost per option. The answer is recorded in `purpose-tree.decisions.yaml`; one that cannot be written waits in an outbox instead of being lost
- **purpose-tree** — `view.cjs` (in `adapters/views/cli/`) draws the tree with the work under each purpose, check results, what awaits a check, and marks old or broken data as stale; `locate.cjs` is the shared pre-check (exit 0 tree found, 2 none, 4 unparseable); `pending.cjs --source work` keeps drafts with `slug` and `parent` until `purpose-review` promotes or rejects them
- **herdr panel** (new) — `adapters/views/herdr/` shows the tree, today's tasks and decision cards inside the Herdr app, reading `view.cjs --json`. English and Traditional Chinese; `install.cjs --demo en|zh-TW` installs it with 8 sample projects. The panel itself only shows and never sends anything: another mod can add its own decision cards and handle their buttons through the shared keys `purpose-tree.cards` and `purpose-tree.requests` (see the herdr README, "Cards from other mods")
- **purpose-reconcile** — `replaced.cjs`: when an implementation is replaced, each duty of the old one must map to a metric of the new one, or it is reported as `lost_measurement`; `done.cjs` finds the commits of finished tasks as evidence for `realized_by`
- **purpose-review** — checks the nodes purpose-work marked as awaiting a check, and clears them after `--run-checks`; `--node <id>` reviews one node; `delete` is a recorded kind; the output carries `generated_at`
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
