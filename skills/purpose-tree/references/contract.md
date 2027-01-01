# The contract: one task snapshot between trackers and views

Purpose Tree keeps its core small and lets the parts around it be swapped. Three kinds of adapter
meet at one JSON file, the **task snapshot**:

```
trackers  ──write──▶  tasks.json  ──read──▶  views
   ▲
gates ──ask the tracker which label a new task carries (no file: same rule)
```

Each folder in the places below is one adapter; the folders are the list.

| Kind | Where | What it does |
|---|---|---|
| tracker | `purpose-work/adapters/trackers/<name>/tracker.cjs` | Reads tasks and their purpose from one tool, returns a snapshot. |
| view | `purpose-tree/adapters/views/<name>/` | Reads the tree, a snapshot, check results and decision cards. It writes none of them: an answer goes through `decide.cjs`. |
| gate | `purpose-work/adapters/gates/<name>/` | Stops a new task that names no purpose, using the tracker's rule for what a purpose is. |

`purpose-work/scripts/snapshot.cjs --out tasks.json` runs the tracker named in the config and
writes the file; `view.cjs --tasks tasks.json` reads it.

## The task snapshot

```json
{
  "schema_version": 1,
  "updated": "2026-12-01T10:00:00Z",
  "source": "linear",
  "tasks": [
    { "id": "B-12", "title": "Match titles with typos", "node": "search_works",
      "state": "active", "due": "2026-12-04", "url": "https://linear.app/…" }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `schema_version` | no | See "The version of a file". `snapshot.cjs` adds it when the tracker leaves it out. |
| `updated` | yes | ISO time the snapshot was taken. A view marks the snapshot stale when it is old (60 minutes by default). |
| `source` | no | The tracker's name. |
| `tasks[].id` | yes | Unique within the snapshot. |
| `tasks[].node` | no | The node id the task serves. Missing or `null`: the task names no purpose, and a view lists it apart, to be sorted out. `none`: a person said that it serves none (below). |
| `tasks[].state` | yes | `active`, `waiting` (on a decision or someone else), `idle` or `done`. Any other word is read as `idle`, with a warning that names the task (the text view leaves out idle tasks with no due date, but not the warning). |
| `tasks[].title`, `due` (`YYYY-MM-DD`), `url` (http or https) | no | Shown as given. The herdr panel opens `https` links only. |

### Which state a task is in

A tool has its own words; the tracker turns them into the four. The first line that fits wins:

| State | Means | linear | asana | github | local |
|---|---|---|---|---|---|
| `done` | Finished, or dropped | type `completed`, `canceled`, `duplicate` | completed | closed | recorded with `tasks.cjs done` |
| `waiting` | Stopped until a person answers | has the `waiting_label` | has the `waiting_tag` | has the `waiting_label` | never: an open decision card makes it `waiting` in the view |
| `active` | Someone has started it | type `started` | in one of the `started_sections` | status In progress or In review, or has one of the `started_labels` | never: the work file does not record progress |
| `idle` | Everything else | type `unstarted`, `backlog`, `triage` | every other section | every other open issue | not done |

When your tool has a word that fits none of them, pass it on as it is: it shows as `idle` with a warning, and nobody
takes it for work that is moving.

`purpose-tree/scripts/contract.cjs` holds the one check (`validateSnapshot`) that every tracker's
output must pass and every view reads through. Each tracker's test runs its snapshot through it
and through the cli view (`purpose-work/tests/adapters.test.cjs`).

## Which purpose a task serves: the label, only

A task names its purpose with the tracker's own field, never with text in its description:

| Tracker | The purpose is | Config |
|---|---|---|
| local | the `chose` of the purpose-work intake the task is bound to | `{"tracker": "local"}` |
| linear | a label in the `label_group` group named `<node id>` or `<node id>·<anything>` (Linear wants label names unique per team; the suffix tells two trees apart; the setup takes one that is not the project's name, or in `aliases`, for another project's) | `{"tracker": "linear", "linear": {"project": "<project name>", "label_group": "Purpose", "waiting_label": "needs-decision"}}` |
| asana | a single-select custom field whose option names are node ids | `{"tracker": "asana", "asana": {"project": "<project gid>", "field": "Purpose", "field_gid": "<field gid>", "options": {"<option gid>": "<node id>"}, "started_sections": ["Doing"], "waiting_tag": "needs-decision"}}` |
| github | a label named `<node id>` or `<node id>·<anything>`; GitHub has no label groups, so a label is a purpose when its id is in the tree | `{"tracker": "github", "github": {"project": "<owner>/<repo>", "waiting_label": "needs-decision", "started_labels": ["in progress"]}}` |

**`none`: no purpose, on purpose.** In place of a node id, in every row above (`none·shop` on Linear and GitHub too). It is for
a task a person said serves no purpose of the tree: the gate lets it in, and a view puts it on a line of its own instead of among the tasks to sort
out. An agent does not choose it by itself. The setup does not make the label or option; once somebody made it, the
next run of `/pt-plant` puts its id in the config, for calls that name labels by id. In the local work file it is
`tasks.cjs bind --intake none --task <task>`. A tree that has a node with the id `none` keeps it: the node wins.

Linear, Asana and GitHub snapshots hold open tasks only; done work is recorded by purpose-work (`tasks.cjs done`).
Linear's optional `milestones` (names or ids) limits the tree to issues in those milestones.
For the gate, Linear also takes `project_id`, `aliases` (more ids or names of the project) and `labels`
(`{"<label id>": "<node id>"}`): calls may name the project and the labels by id.

The config is `purpose-tree.tracker.json` at the repo root:

| Field | Required | Meaning |
|---|---|---|
| `tracker` | yes | The name of the tracker's folder. |
| `<tracker>` | when the tracker has settings | An object with that tracker's own settings, under its own name. |
| `<tracker>.project` | by habit, for a tool with projects | The one project whose tasks belong to this tree. |
| `<tracker>.token_env` | no | The name of the environment variable that holds the key, when it is not the tracker's usual one. Never the key itself. |

The other settings are the tracker's own; its README lists them. A tracker leaves the settings it does not know alone.

The gate can also read one file for several
projects, `{"projects": [{"tree": "<folder or file>", "tracker": …}]}`: see the gate's README. Tokens come only from environment
variables (`LINEAR_API_KEY`, `ASANA_TOKEN`, `PURPOSE_TREE_GITHUB_TOKEN`, or the name in `token_env`); a read-only token is
enough, and no error message carries it.

## The check results

`view.cjs --checks checks.json` shows whether each purpose is met. The file is what
`purpose-review/scripts/review.cjs --run-checks` prints. Your CI or monitoring may write it instead:

```json
{
  "schema_version": 1,
  "generated_at": "2026-12-01T10:00:00Z",
  "health_checks": [
    { "id": "search_works", "status": "ok" },
    { "id": "prices_right", "status": "failing" },
    { "id": "login_works", "status": "no_check" }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `schema_version` | no | See "The version of a file". |
| `generated_at` | yes | ISO time the checks ran, not the time the file was copied. Older than 7 days, or missing: every result is marked stale. |
| `health_checks` | yes | A list, one entry for each node you have a result for. Not a list: the file is `broken` and those nodes show `unknown`. |
| `health_checks[].id` | yes | The node id. An id that is not in the tree is ignored. |
| `health_checks[].status` | yes | One of the words below. Any other word shows as `not_run`. |

| `status` | Meaning |
|---|---|
| `ok` | The purpose is met on real data, and the check has been seen to fail when the data is missing. |
| `failing` | The purpose is not met. |
| `false_green` | The check passes even when the data is missing, so its pass says nothing. |
| `no_check` | Nobody has shown that the check can fail. Use this, not `ok`, for a check you have only seen pass. |
| `negative_error` | The try with missing data could not be run. |

`review.cjs` also writes `needs_approval`: the command is new or changed and nobody agreed to run it yet, so there is no
result. A view shows it as `not_run`.

Other fields are allowed, and a view does not show them.

- A node shows a result only when it has a `health_check` with a `command` in the tree ([schema.md](schema.md)). With no
  `health_check` the entry is ignored; with `kind: manual` the tree's own `last_run` decides.
- Such a node that the file leaves out shows `not_run`, never `ok`.
- Only views read this file. `purpose-review` runs each node's `command` itself.

## The decision cards

The `decisions` section of `purpose-tree.work.yaml` at the repo root holds what a person has to decide. It is committed with
the work: in a public repo the questions and the answers are public too. Only `decide.cjs` (purpose-decide) writes it. A view
reads it through `view.cjs --json` and has `decide.cjs answer` record what the person chose.

```yaml
decisions:
  - id: "D-1"
    node: "prices_right"
    task: "HB-14"
    branch: "cleaning-fee"
    asked: "2026-12-18"
    question: "Show the cleaning fee inside the nightly price?"
    options:
      - label: "Inside the nightly price"
        cost: "Search prices look higher than other sites"
      - label: "A separate line at checkout"
        cost: "Guests see a bigger total at the last step"
    answer: "A separate line at checkout"
    choice: "B"
    answered: "2026-12-19"
    to_take: true
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | `D-<n>`, unique in the repo. A card with none still holds up its task, but no view draws it. |
| `node` | yes | The purpose the question is about: a node id, or `draft:<slug>`. |
| `task` | no | The id of the task it holds up. While the card is open, that task shows as `waiting`. |
| `branch` | no | The git branch the card was made on. |
| `asked` | yes | `YYYY-MM-DD`. |
| `question` | yes | One line. |
| `options` | yes | 2 to 4, each with `label` and `cost` (one line: what choosing it costs). The first is A. |
| `answer` | no | Left out while the card is open. The label of the chosen option, or the person's own words. |
| `choice` | no | The letter of the option; left out when the answer is in own words. |
| `answered` | with `answer` | `YYYY-MM-DD`. |
| `to_take` | no | `true` from the answer until an agent takes it (`decide.cjs take`). An answered card without it was taken. |

**Several working folders.** A repo with git worktrees has one such file in each. `decide.cjs` and `view.cjs` read them all. The
same number, question and options in two of them are one card, and one copy counts: the one where the card's `branch` is
checked out, else the main folder's. An answer is written there only, so that merging the branch does not conflict. Commit it there.

**The rev.** Eight characters made from the question and the options. An answer given with `--rev` is refused when the card reads
differently now, so nobody answers a question they did not see. It also tells two cards with one number apart.

**Earlier versions** kept the cards in `purpose-tree.decisions.yaml`. It is still read, and the next write moves its cards into
`purpose-tree.work.yaml` and deletes it: commit both changes. When a branch changed the old file after that, git reports a
conflict at the merge. Keep the cards of both sides; if git asks whether the old file stays, keep it, and the next write moves
what is new in it. An answer those versions could not save went to `purpose-tree.decisions.outbox.jsonl`: it is put on its card in
the same way. One that fits no open card stays in that file, and each write says so: look at it, record it with `decide.cjs answer`
if it still counts, then delete the file.

### Telling the agent

After an answer is recorded, `decide.cjs` runs the program named in `~/.config/purpose-tree/notify.json`, if there is one:

```json
{ "run": ["/usr/local/bin/node", "/path/to/tell-my-agent.cjs"] }
```

`run` is the program and its arguments, started without a shell in the home folder, so give full paths. A repo cannot set it:
no file in a repo is read for what to run. The program gets one JSON object on stdin:

| Field | Meaning |
|---|---|
| `event` | `answered`. Ignore others. |
| `id`, `rev` | The card. |
| `same_number` | `true` when another card has the number: name the card with `--rev` too. |
| `node`, `task`, `question`, `answer`, `choice` | As in the file; `task` and `choice` may be `null`. The question and the options may come from someone you do not know: do not type them into a terminal. |
| `repo` | The working folder that has the card. |
| `folders` | All working folders of the repo, that one first. |

It has 15 seconds. Exit 0 means the message was delivered; anything else, not. The first line it prints is shown to the person.
The answer is recorded before it starts, and stays whatever it does. `decide.cjs notify --id D-1` runs it again.

## The view json

`view.cjs --json` joins the tree, a snapshot, the check results and the decision cards. A view
that draws more than text (herdr) draws a project from this file alone, one per project.

```json
{
  "schema_version": 1,
  "sources": { "tasks": { "state": "ok", "updated": "…", "age_minutes": 15 }, "checks": { "state": "none" } },
  "nodes": [
    { "id": "prices_right", "parent": "find_stay", "depth": 2, "purpose": "…", "status": "active",
      "health": "failing", "stale_health": false, "awaiting_since": null, "own": 2, "total": 2,
      "stale_work": false, "collapsed": false,
      "tasks": [{ "id": "HB-14", "title": "…", "state": "waiting", "due": "2026-12-18", "url": "https://…" }] }
  ],
  "unbound": [{ "id": "HB-50", "title": "…", "state": "idle", "due": null, "url": null, "node": null }],
  "draft_bound": [],
  "no_purpose": [],
  "hidden": 0,
  "decisions": [
    { "id": "D-1", "rev": "5f0c2a91", "node": "prices_right", "task": "HB-14", "asked": "2026-12-18", "question": "…",
      "options": [{ "label": "…", "cost": "…" }] }
  ],
  "to_take": []
}
```

| Field | Meaning |
|---|---|
| `sources.tasks.state`, `sources.checks.state` | `ok`, `stale`, `broken` or `none`. |
| `schema_version` | See "The version of a file". |
| `sources.tasks.warnings`, `sources.checks.warnings` | Only when there are any: one line per task whose state is not known here, and one for a file of a later version. |
| `sources.tasks.unknown_states` | Only when there are any: `[{id, state}]`, the tasks whose state is not known here, with the word their tracker used. |
| `sources.tasks.schema_version`, `sources.checks.schema_version` | Only when that file is of a later version than `view.cjs` reads. |
| `nodes` | Pre-order (a parent before its children). `health` is a check result (`ok`, `failing`, `false_green`, `no_check`, `negative_error`, `not_run`, `unknown`, `manual_ok`, `manual_overdue`, `manual_never_run`), `paused` or `planned`, or `null` when the node has no check. `no_reminder: true` is there only when a manual check has no `reminded_by`. `own` counts the node's open tasks, `total` its subtree's. |
| `nodes[].tasks` | Open tasks, as in the snapshot, without `node`. When some open task has a due date, idle ones without one are left out unless `--all`, and `hidden` says how many; a task bound in `purpose-tree.work.yaml` is never left out. |
| `unbound` | Open tasks whose node is missing or not in the tree. |
| `draft_bound` | Open tasks bound to a draft purpose (`node` is `draft:<slug>`), waiting for the review to accept it. |
| `no_purpose` | Open tasks marked `none`: a person said they serve no purpose. Nothing to sort out. |
| `sources.decisions.warnings` | Only when there are any: one line per file whose cards could not be read and are left out. |
| `to_take` | Answered cards that no agent has taken yet: as in `decisions`, with `answer` and `choice`. |
| `decisions` | Unanswered cards in `purpose-tree.work.yaml`, in all working folders of the repo, those with an `id`. `rev` goes with the answer (`decide.cjs answer --rev`). `task` is `null` for a card on a purpose. Any unanswered card on a task, with or without an id, makes that task `waiting`. With `--node`, only cards on the nodes shown. |

A program of your own may write this file instead of `view.cjs`, and may add what only it knows. The herdr
view reads these; `view.cjs` does not write them:

| Optional field | Meaning |
|---|---|
| a task's `state: "done"` | Finished today: listed struck through, not counted. |
| a task's `working` | `true` or `false`: someone is on it right now. Without it, `active` tasks count as worked on. |
| `mismatch` | Tasks whose label (`node`) and text (`line`) name different purposes; the label wins. |
| a task's or a decision's `agent` | The Herdr terminal address (`t7`, `machine/t7`) of the agent on it. While that agent is open, the panel draws a Talk button. |
| `back` | The address of the agent to return to. While another agent is in front, the panel draws a Back button. |

Talk and Back only focus the agent. To do more (tell it you are coming, open it again, find the one to return to at
that moment), name a program in `~/.config/purpose-tree/talk.json`, never in a data file:
`{"command": "/usr/bin/python3", "args": ["/path/to/talk.py"]}`, with an absolute `command`. The panel runs it with no
shell, as `<command> <args…> <address> [--task <id>] --topic <one line>` and `<command> <args…> --back`, and it does the
focusing itself. `--task` is there when the address came from that task's data: the data can be minutes old and an
address can be given to a later terminal, so the program may check it. A non-zero exit shows its last words in the
panel. A plugin card takes the same `agent` field. Write an `agent` only while that agent is still the one at the
address, and drop it when it ends: the panel cannot tell a reused address from the old one.

## Adding an adapter

### A tracker

A folder under `trackers/`, and no change to any script: the config, `snapshot.cjs`, the gate, its hook and
`/pt-plant` find it by its name. The name is a-z, 0-9 and `-`; it is the `"tracker"` value in the config, and
by habit the key of the tracker's own settings there. In it:

**`tracker.cjs`** exports:

| Export | Needed | What it is |
|---|---|---|
| `snapshot({root, config, nodes, env, fetch, now})` | yes | async → a task snapshot of the open tasks. `root` is the repo, `config` the whole config file, `nodes` an array of the ids in the tree: where labels are one flat list, they say which label is the purpose. `snapshot.cjs` always gives all six; a test gives its own `fetch` and `now`, so use those and not the global ones. |
| `createTools` | to be guarded by a gate | The names of the MCP tools that create a task, without `mcp__<server>__`: `['create_issue']`. |
| `createCall(toolName, input, config)` | with `createTools` | Called only for those tools, with the full name (`mcp__<server>__create_issue`). The tasks the call creates in the configured project, or `null` when it creates none there (an update, another project). |
| `createCommands` | when a program creates tasks from a shell too | `{ <program>: (args, {cwd, env}) => input }`. The gate gives it the words after the program's name (`gh issue create …`), the folder it runs in and the variables it sees. It returns an `input` for `createCall`, which then gets the program's name as `toolName`; or `null` when the command creates no task, which must not need the config. A part of a word that only running the command would show is the character `UNKNOWN` of `trackers/shell.cjs`; an unknown folder is `null`. |

`createCall` returns one entry per task:

| Field | Meaning |
|---|---|
| `task` | Which of the call's tasks this is, from 0. |
| `name` | Its title, for the message. |
| `labels` | The labels it carries. One that is a node id, or `<node id>·<anything>`, is enough; others do no harm. With none, the gate blocks it. |
| `where` | The project, as the message names it: `Linear project Shop`. |
| `how` | What to do, in words that go before "naming one node": `add a label from the Purpose group`. |
| `unsure` | `true` when the call does not say which project the task goes to, and it may be this one (a Linear sub-issue takes its parent's project). It then needs a purpose of any project the gate knows. Say in `how` that naming the project is the other way out. Leave it out when you know. |

Errors and pages:

- A setting is missing or wrong: `throw new ConfigError(…)`. The message goes after the name of the config file.
- Anything else (no key, no network, an answer you cannot read): `throw new Error('My tool: …')`. `snapshot.cjs` prints it,
  exits 1 and leaves the old file as it was, so a view shows that one, and marks it stale once it is old.
- Never return part of the tasks. When a page fails, or there are more than `MAX_PAGES`, throw: a short list looks like
  finished work.
- An error never holds the key, or the body of an answer (it can repeat the request).

`trackers/common.cjs` has what trackers share:

- `labelNode(label)` → the node id in it.
- `token(env, section, 'MY_TOOL_KEY')` → the key, from the variable named in `section.token_env` or else that one.
  It throws when the variable is not set. `section` is the tracker's own settings.
- `await getJson(fetch, url, {headers, …}, 'My tool')` → the parsed answer. Its errors do not hold the key;
  `error.status` is the HTTP status. A GET that gets no answer is tried three times, a write once.
- `MAX_PAGES`: where to stop asking for a next page, with an error.
- `ConfigError('<what is missing>')`: throw it from both functions when the config lacks something. The gate then
  blocks the call and names the file to fix. Any other error reads as a failure of the program.

**`README.md`** says how to set it up. Link it from the table of task sources in the three top READMEs.

**`setup.cjs`**, only when `/pt-plant` has more to do than name the tracker in the config, exports:

| Export | What it is |
|---|---|
| `plan({config, opts, nodes, env, fetch})` | async, reads only → `{config, create, where, yours}`. `opts.project` is what the human gave with `--project`; throw an error that asks for it when it is needed and missing. The `config` it gets is `{}` in a project that has none yet; the one it returns is the whole file as it should become, with `tracker` in it. `create` lists what `apply` will make in the tracker (`[]` = nothing), `where` names the place for the human. `yours`, a string, is what is left for the human to do; leave it out when that is nothing. |
| `edit` and `leftover`, in what `plan` returns | Only when the tracker can rename and remove labels. `opts.rename` is `[[old id, new id]]` and `opts.remove` `[old id]`, from the human. `edit` lists what `apply` will change: `{op: 'rename'\|'remove', name, to, tasks}`, `tasks` being the names of the tasks that have the label. `leftover` lists the labels whose purpose is not in the tree, for the human to decide: `{name, node, tasks}`, `tasks` being `null` when they could not be read. Rename and remove only labels whose id the config lists; return the names of others with the same purpose in `unlisted`, and leave them alone. Never remove a label that a task has: throw, and name the tasks. `trackers/edits.cjs` does these checks. |
| `apply({plan, env, fetch})` | async → `{config, created, error, yours}`: does what `plan.create` and `plan.edit` list. `created` names what was done; `config` holds what is true after it, also when it stopped half-way. `error` is a failure. `yours` instead means the tool refused (no rights, not in the plan the human pays for): say why, and what is left to do by hand. `config: null` means that no config may be written. |
| `describe(item)` | One item of `create`, in words. |
| `keyEnv(config)` | The name of the variable the key is in. |
| `sample(config, node)` | `{tool_name, tool_input}`: a create call in this project with the purpose `node`, or with none when `node` is not given. The setup tries the gate with both; leave `sample` out, and it says the gate was not tried. |

Add its case to `purpose-work/tests/adapters.test.cjs`: a snapshot from a faked `fetch` that passes
`validateSnapshot(doc, warnings)` with no warnings, and a create call with and without a purpose. `FAKE` in that file is a whole tracker in ten lines. The other
tests read the list of trackers from the folders. After you add one, run `/pt-plant` again in the project: it
brings the hook's matcher up to date.

### A view or a gate

- **View**: a folder under `views/` that reads the snapshot through `contract.cjs`, or reads
  `view.cjs --json` (above), which already joins tree, tasks, checks and cards.
- **Gate**: a folder under `gates/` that calls the tracker's `createCall` for its `createTools` and `createCommands` (`createsOf` in `trackers/common.cjs` finds both in a tool call) and checks the
  labels against the tree's node ids.

## The version of a file

The task snapshot, the check results and the view json carry `schema_version`, one number for all three: now `1`. A file
without it is version 1. The number goes up only when a reader that does not know the change would show something
wrong; a new optional field does not change it. In a snapshot or a checks file, anything but a whole number from 1
makes the file `broken`.

## What a reader does with something it does not know

So that a newer file does not break an older skill:

- a file with a later `schema_version`: read as far as it goes, with a warning that says to update the skills;
- a task `state` it does not know: shown as `idle`, with a warning;
- a tree with a later `version: "3.x"`: read, and a node field it does not know is a warning. In a tree of its own
  version such a field is an error, because there it is a typo;
- a node field that starts with `x-`: the project's own. It is never an error, and no script changes it.
