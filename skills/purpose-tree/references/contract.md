# The contract: one task snapshot between trackers and views

Purpose Tree keeps its core small and lets the parts around it be swapped. Three kinds of adapter
meet at one JSON file, the **task snapshot**:

```
trackers (local, linear, asana)  ──write──▶  tasks.json  ──read──▶  views (cli, herdr)
                                                 ▲
gates (claude-code) ──ask the tracker which label a new task carries──┘ (no file: same rule)
```

| Kind | Where | What it does |
|---|---|---|
| tracker | `purpose-work/adapters/trackers/<name>/tracker.cjs` | Reads tasks and their purpose from one tool, returns a snapshot. |
| view | `purpose-tree/adapters/views/<name>/` | Reads the tree, a snapshot and check results; never writes. |
| gate | `purpose-work/adapters/gates/<name>/` | Stops a new task that names no purpose, using the tracker's rule for what a purpose is. |

`purpose-work/scripts/snapshot.cjs --out tasks.json` runs the tracker named in the config and
writes the file; `view.cjs --tasks tasks.json` reads it.

## The task snapshot

```json
{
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
| `updated` | yes | ISO time the snapshot was taken. A view marks the snapshot stale when it is old (60 minutes by default). |
| `source` | no | The tracker's name. |
| `tasks[].id` | yes | Unique within the snapshot. |
| `tasks[].node` | no | The node id the task serves. Missing or `null`: the task serves no purpose, and a view lists it apart. |
| `tasks[].state` | yes | `active`, `waiting` (on a decision or someone else), `idle` or `done`. |
| `tasks[].title`, `due` (`YYYY-MM-DD`), `url` (http or https) | no | Shown as given. |

`purpose-tree/scripts/contract.cjs` holds the one check (`validateSnapshot`) that every tracker's
output must pass and every view reads through. Each tracker's test runs its snapshot through it
and through the cli view (`purpose-work/tests/adapters.test.cjs`).

## Which purpose a task serves: the label, only

A task names its purpose with the tracker's own field, never with text in its description:

| Tracker | The purpose is | Config |
|---|---|---|
| local | the `chose` of the purpose-work intake the task is bound to | `{"tracker": "local"}` |
| linear | a label in the `label_group` group named `<node id>` or `<node id>·<anything>` (Linear wants label names unique per team; the suffix tells two trees apart) | `{"tracker": "linear", "linear": {"project": "<project name>", "label_group": "Purpose", "waiting_label": "needs-decision"}}` |
| asana | a single-select custom field whose option names are node ids | `{"tracker": "asana", "asana": {"project": "<project gid>", "field": "Purpose", "field_gid": "<field gid>", "options": {"<option gid>": "<node id>"}, "started_sections": ["Doing"], "waiting_tag": "needs-decision"}}` |

Linear and Asana snapshots hold open tasks only; done work is recorded by purpose-work (`tasks.cjs done`).
Linear's optional `milestones` (names or ids) limits the tree to issues in those milestones.
For the gate, Linear also takes `project_id`, `aliases` (more ids or names of the project) and `labels`
(`{"<label id>": "<node id>"}`): calls may name the project and the labels by id.

The config is `purpose-tree.tracker.json` at the repo root. The gate can also read one file for several
projects, `{"projects": [{"tree": "<folder or file>", "tracker": …}]}`: see the gate's README. Tokens come only from environment
variables (`LINEAR_API_KEY`, `ASANA_TOKEN`, or the name in `token_env`); a read-only token is
enough, and no error message carries it.

## The view json

`view.cjs --json` joins the tree, a snapshot, the check results and the open decision cards. A view
that draws more than text (herdr) reads this, one file per project, and nothing else.

```json
{
  "sources": { "tasks": { "state": "ok", "updated": "…", "age_minutes": 15 }, "checks": { "state": "none" } },
  "nodes": [
    { "id": "prices_right", "parent": "find_stay", "depth": 2, "purpose": "…", "status": "active",
      "health": "failing", "stale_health": false, "awaiting_since": null, "own": 2, "total": 2,
      "stale_work": false, "collapsed": false,
      "tasks": [{ "id": "HB-14", "title": "…", "state": "waiting", "due": "2026-12-18", "url": "https://…" }] }
  ],
  "unbound": [{ "id": "HB-50", "title": "…", "state": "idle", "due": null, "url": null, "node": null }],
  "hidden": 0,
  "decisions": [
    { "id": "D-1", "node": "prices_right", "task": "HB-14", "asked": "2026-12-18", "question": "…",
      "options": [{ "label": "…", "cost": "…" }] }
  ]
}
```

| Field | Meaning |
|---|---|
| `sources.tasks.state`, `sources.checks.state` | `ok`, `stale`, `broken` or `none`. |
| `nodes` | Pre-order (a parent before its children). `health` is a check result (`ok`, `failing`, `false_green`, `no_check`, `negative_error`, `not_run`, `unknown`, `manual_ok`, `manual_overdue`), `paused` or `planned`, or `null` when the node has no check. `own` counts the node's open tasks, `total` its subtree's. |
| `nodes[].tasks` | Open tasks, as in the snapshot, without `node`. Idle tasks with no due date are left out unless `--all`. |
| `unbound` | Open tasks whose node is missing or not in the tree. |
| `draft_bound` | Open tasks bound to a draft purpose (`node` is `draft:<slug>`), waiting for the review to accept it. |
| `decisions` | Unanswered cards in `purpose-tree.decisions.yaml` (purpose-decide writes it), those with an `id`. `task` is `null` for a card on a purpose. Any unanswered card on a task, with or without an id, makes that task `waiting`. With `--node`, only cards on the nodes shown. |

A program of your own may write this file instead of `view.cjs`, and may add what only it knows. The herdr
view reads these; `view.cjs` does not write them:

| Optional field | Meaning |
|---|---|
| a task's `state: "done"` | Finished today: listed struck through, not counted. |
| a task's `working` | `true` or `false`: someone is on it right now. Without it, `active` tasks count as worked on. |
| `mismatch` | Tasks whose label (`node`) and text (`line`) name different purposes; the label wins. |

## Adding an adapter

- **Tracker**: a folder under `trackers/` with `tracker.cjs` exporting
  `snapshot({root, config, fetch, env, now})` → snapshot. Export `createCall(toolName, input, config)`
  too if a gate should guard it: it returns, for a tool call that creates tasks in the configured
  project, `[{task, labels, where, how}]` (`task`: which of the call's tasks, from 0; `labels`: the purpose
  values it carries), else `null`.
  Add its case to `adapters.test.cjs`.
- **View**: a folder under `views/` that reads the snapshot through `contract.cjs`, or reads
  `view.cjs --json` (above), which already joins tree, tasks, checks and cards.
- **Gate**: a folder under `gates/` that calls the tracker's `createCall` and checks the labels
  against the tree's node ids.
