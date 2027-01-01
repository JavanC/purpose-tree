---
name: purpose-tree
description: The purpose-tree method — how to read, write, and check a project's tree of purposes (why each part exists) separately from its implementations (what currently realizes them). Use when creating, reading, editing, or validating purpose-tree.yaml or architecture.yaml, or when deciding whether a change serves a project's purposes. Also use when the user asks what a color, button, number or state in the Herdr side panel means (e.g. "why is this project red?", "面板的紅色是什麼意思").
metadata:
  version: "1.2.0"
---

A project's **purpose tree** records *why* each part of the project exists. Implementations
change often; purposes rarely do. Keeping them apart lets you replace any implementation
without losing sight of what it was for.

## Where the tree lives

- In the project, never in this skill: `purpose-tree.yaml` at the project root.
- If it is missing, look for the legacy name `architecture.yaml`. Read and update whichever
  exists; do not rename it unless asked.
- `node <this-skill>/scripts/locate.cjs` is the shared pre-check: exit 0 prints the tree path, exit 2 = no tree,
  exit 4 = the tree cannot be parsed.
- Create the file lazily: only when the human states the first (root) purpose.

## Purpose, metric, realization

Each node separates three things that change at different speeds:

| Question | Field | Example | Changes |
|---|---|---|---|
| **Why** | `purpose` | "The user never drops a commitment, without having to remember it." | rarely |
| **What to achieve** | `metrics[].healthy` | "0 dropped commitments per week" | sometimes |
| **How, right now** | `realized_by` | "a morning brief at 08:00" | often |

If a `purpose` names a number or target, move it to `metrics`. If it names a tool, file, or
schedule, move it to `realized_by`. Then ask what it is *for*.

## Node format (v3.0)

A purpose is realized by a list of means. A means is either a **concrete implementation**
(a string) or a **sub-purpose** (an object with `purpose`). One list, two kinds — an item
with a `purpose` field is a sub-purpose; anything else is an implementation.

```yaml
version: "3.0"
root:
  id:            root
  purpose:       Why this exists (one sentence)
  status:        active | paused | planned   # default active; retired nodes are deleted
  status_note:   Current state, known gaps
  paused_reason: Required when paused or planned: why, and how to resume
  confirmed:                                 # a human's sign-off; no confirmed = draft
    by: Ada
    on: 2026-11-19
  source:                                    # where a drafted purpose came from
    - kind: doc                              # doc | code | commit | ticket | conversation | other
      ref: README.md:3
  metrics:                                   # list of block mappings, not {...}
    - name: …
      source: …
      healthy: …
  tests:         [test file patterns]
  health_check:                              # the purpose is met on real data; exit 0 = healthy
    command: …
    fails_when: …                            # makes the data empty / env like HEALTH_EMPTY=1; without it, no check
    expected: …
  # or, a check only a human can run:  health_check: {kind: manual, owner, last_run, reminded_by}
  realized_by:
    - scripts/capture.js                     # implementation
    - id: daily_awareness                    # sub-purpose: same node format, recursive
      purpose: Know what matters before the day starts
      realized_by:
        - morning brief job
```

- Every sub-purpose needs a unique `id` so it can be referenced.
- All items in `realized_by` are needed together (AND). Alternatives (OR) are not modeled yet.
- If a sub-purpose is later replaced by a single tool, swap the object for a string.
- Top-level `sync_ignore:` lists noise directories (default `data/`, `drafts/`) that
  sync skips; see the schema.
- A field of the project's own starts with `x-` (`x-owner: Ada`); the skills leave it alone. Any other unknown field is an error.
- **Legacy trees:** a `goals:` map (key = id, value = node) is read as sub-purposes
  appended to `realized_by`. Do not convert unless asked.

Field details and examples: [references/schema.md](references/schema.md).
Blank starting tree: [templates/purpose-tree.yaml](templates/purpose-tree.yaml).

## Draft and confirmed

A node with no `confirmed: {by, on}` is a **draft**: the AI inferred it and no human has said
yes. Drafts are legal, so a dispatched agent that cannot ask still writes the tree. The
validator gives each draft a warning (never an error) and `purpose-review` lists them first
on every run, so they do not sit there unnoticed. Never write `confirmed` on your own; it
records the human's answer. When they confirm, write it with:

```bash
node <this-skill>/scripts/confirm.cjs [tree] --by <name> [--on YYYY-MM-DD] (--all | <node-id>...)
```

Use `source:` on a drafted node instead of a `# src:` comment, so tools can read it.

## When nobody can be asked

A skill run by a dispatched agent (no human in the session) does not ask and does not guess
an answer. It writes the question to `purpose-tree.pending.yaml` at the repo root, commits it
with the work, and reports it:

```bash
echo '{"items":[{"kind":"question","node":"billing","text":"..."}]}' \
  | node <this-skill>/scripts/pending.cjs --source reconcile|bootstrap|review|work
```

Any later session reads the file (plain YAML: `items[].text` is the question as asked),
asks the human, applies the answers, then deletes it with `pending.cjs --clear`.
`purpose-review` shows pending items in its output.

## Top-down rule

Two kinds of node, two kinds of authority:

1. **Purposes** (the root and every sub-purpose, at any depth) belong to the human. You may
   draft one — its wording, or a new, split, merged or removed purpose — with each line labeled
   by its source (a doc line or "inferred from code"). The human confirms each by an explicit
   answer. Never write or reword a purpose the human has not confirmed.
2. **Implementations** (the strings in `realized_by`) are yours to propose; the human accepts
   or rejects, and "accept all" covers them.
3. A child must serve its parent. If you cannot say how, it does not belong there.
4. Purposes change only in an explicit review — never as a side effect of daily work.

## Health rules

- **No false greens.** A `health_check` must fail when the data it judges does not exist, and must say how to prove it with `fails_when`:
  `review --run-checks` runs the check again with `fails_when` applied, and a check that still exits 0 is a `false_green`. No `fails_when` = no check.
  A new or changed command runs only after the human read and agreed to it (purpose-review, Step 1).
  Unit tests go in `tests`, not `health_check`. A check only a human can run is `kind: manual` with `owner`, `last_run` and
  `reminded_by` (what gets it run). Nobody has run it yet: `last_run: never`, not a made-up date.
- **No empty husks.** A `paused` or `planned` node must have a `paused_reason`.
- **No orphans.** Every node except root sits under a parent purpose.

## Replacing an implementation

When a `realized_by` item is replaced (not just renamed), the purpose can lose a measurement
without any check turning red: the old thing did several jobs, the new one does fewer, and the
metrics that watched the dropped jobs vanish with it. Example: a team replaced its
full session close-out with a light one. Its duties "lessons are filed" and "deliverables are filed" had no metric
afterwards; the only one left was a stock number ("lines left in today's notes", healthy at 0), and
0 means both "all landed" and "nothing was written". Every close-out looked healthy.

Rule: list **each duty** of the old implementation, one per line, and map each to **one
metric** of the new implementation. A duty with no metric is reported as **measurement lost after the replacement**
(`lost_measurement`): propose a metric for it, or write down that the duty
was dropped on purpose.

- A duty is something that would be missed if it stopped, not a feature name. Read the old
  implementation (`git show <base>:<path>`) to list them; do not guess from its title.
- Name the duty in the words the metric's `name` uses. A metric that only sounds related
  does not count.
- Rename or reword only → same implementation, nothing to map.
- `purpose-reconcile/scripts/replaced.cjs` does the comparison and prints `lost_measurement`.

## Flow, not just stock

A **stock** metric measures what is piled up now and is healthy at 0 (backlog lines, orphan
worktrees). A **flow** metric measures what happened in a period (lessons landed per day, a
ratio). A node whose metrics are all stock cannot tell "finished" from "never started": give
it a flow metric. `purpose-review` lists these as `stock_only`. Mark a metric's type with
`kind: stock|flow` when the guess from `healthy` is wrong.

## Validate

```bash
node <this-skill>/scripts/validate.cjs [path-to-tree]
```

Exit 0 = valid; exit 1 prints each problem. Run it after every edit to the tree.

## View

Show the tree with the work under each purpose, so nobody has to open the YAML:

```bash
node <this-skill>/adapters/views/cli/view.cjs [--tasks FILE] [--checks FILE] [--node ID] [--depth N] [--all] [--json]
```

The cli view is one adapter; a view reads only the tree, the task snapshot and saved check results
(`references/contract.md`). `purpose-work/scripts/snapshot.cjs` writes the task snapshot from the
project's tracker.

- Each node shows its task count (its whole subtree, also when `--depth` collapses it), its check
  result, and `awaiting_check since <date>` when purpose-work marked it done. Each task shows
  `active`, `waiting` (also: an open purpose-decide card) or `idle`, its due date and link.
- `--tasks`: a task snapshot `{"updated": "<ISO time>", "tasks": [{"id", "title", "node", "state", "due", "url"}]}`
  (`state` is active|waiting|idle|done; another word shows as idle, with a warning). Tasks bound in
  `purpose-tree.work.yaml` show even without it.
- `--checks`: a saved `purpose-review/scripts/review.cjs --run-checks` output. view never runs a check; a
  command check that file does not have shows `not_run`. The file's age comes from its `generated_at` (review.cjs
  writes it); a file without one counts as stale. A task recorded as `done` in `purpose-tree.work.yaml` is never
  shown as open, whatever `--tasks` still says.
- A tasks file older than 60 minutes or a checks file older than 7 days is marked `stale`, a file that does
  not parse `broken`, on every count, task and result it feeds (`--tasks-max-age`, `--checks-max-age` change the limits).
- When some tasks have a due date, idle ones without are hidden and not counted; the last line says how many, and `--all` shows
  them. Tasks bound in `purpose-tree.work.yaml` always show. Asked to print the tree, show the output as it is, in a code block.
- Tasks with no purpose, or one not in the tree, are listed apart (`not in the tree:`), never counted under a node.
  Tasks bound to a drafted purpose (`draft:<slug>`, waiting for review) are bound: they are listed on their own
  line (`bound to a draft purpose:`; `draft_bound` in `--json`), not as not in the tree. Tasks marked `none`, which the
  human said serve no purpose, are on another (`no purpose, on purpose:`; `no_purpose`): leave them as they are.
- No tree: exit 2, prints nothing. Tree unparseable: exit 4.

Asked what a color, button, number or state in the Herdr side panel means? Read
[references/herdr-panel.md](references/herdr-panel.md) and answer from it.
