---
name: purpose-work
description: Before building something new, tie the idea to a purpose in the project's purpose tree, write its three cells (purpose, who/when/trigger, how to verify) and run a pre-mortem. Use when a human says "I want to build/add/change X" or a lead hands over an idea in a project that has purpose-tree.yaml. Also binds tasks to the chosen node and records done work.
metadata:
  version: "1.2.0"
---

Load the [purpose-tree](../purpose-tree/SKILL.md) skill first; this skill uses its method and scripts.

Turns an idea into a purpose-bound plan **before** anyone says "OK". Do not answer
"good idea" first. Do the steps; the answer is the record.

## Step 1 — Locate the tree

```bash
node <purpose-tree>/scripts/locate.cjs
```

- exit 0: the path is printed; go on. When it also names decisions that are answered and not taken: if one is yours (you asked it, or its work was handed to you), take it first ([purpose-decide](../purpose-decide/SKILL.md), Step 4). Leave the others alone.
- exit 2: say in one line that this project has no purpose tree yet and `/pt-plant` comes first, and stop.
- exit 4: write nothing (no tree, no pending, no work file). Say that purpose-tree.yaml cannot be read, with the error, and must be fixed first (`validate.cjs`), and stop.

The scripts print English. Whatever you show the human goes in the human's language.

## Step 2 — Pick the purpose

Read the tree. List **at most 3** candidate nodes, each with its path from the root
(`root/a/b`), and say in one line why it fits. List only nodes that really fit: one is fine, do not pad with `root`
or unrelated nodes (none fit = draft below). The human picks one. `candidates` holds the paths; `chose` is the bare node id.

- **Nobody to ask** (you were dispatched, or told to report to a lead): use only the node id the
  task message gives. If it gives none, do not choose a node: write the draft (below) and report the
  pending block to the lead. Build nothing.
- **No candidate fits**: draft a new purpose (why, not how) and a parent node, then
  ```bash
  echo '{"items":[{"kind":"draft","slug":"retry_safely","parent":"in_project","text":"A failed login is retried without locking the account."}]}' \
    | node <purpose-tree>/scripts/pending.cjs --source work
  ```
  The draft stays in `purpose-tree.pending.yaml` until `purpose-review` promotes it. Never write
  it into the tree yourself. Its intake `chose` is `draft:<slug>`.

## Step 3 — Write the three cells (before saying "OK")

| Cell | Write | A gap is |
|---|---|---|
| **Purpose** | What the idea is for (why, not how). | A purpose that names a tool or a file: that is an implementation. |
| **Implementation** (`realized_by`) | Who runs it, when, and **what triggers it**: `hook`, `schedule`, `script`, `checklist` (which step of which list), or `memory`. | `memory` only. Mark it GAP and, in the same reply, propose the mechanism to add (what wakes whom, when). |
| **Verification** | The metric, its `healthy` threshold, the health check, and its **negative control** (how the check is made to fail on purpose, so green means something). Also: who measures, and when. | No negative control. |

Ask of each timed rule: "what wakes anyone at that time?" A rule that says "measure at 1h and 4h" with
nothing that fires at 1h and 4h is `memory`: a gap. A rule already carried by a hook or a schedule is
not a gap; do not report one.

## Step 4 — Pre-mortem

Assume the work failed one month from now. List the most likely causes (1–5). Turn each into a step
of the plan or a risk on the task: `<cause> → <step or risk>`.

For a one-off ordering, `checklist` is valid only if a real list exists that someone opens at that step; otherwise it is `memory`: a gap.
If the pre-mortem shows the requested plan defeats its own purpose, record the plan as asked, put the conflict
first in the pre-mortem, and make the choice the one decision you hand the human.

Ordering and multi-step plans are not purposes; they are steps toward one. Ask what each order forces:
which later work would be written against something this plan will change (a name, a format, a
location) and so be done twice. Put that cause in the pre-mortem.

## Step 5 — Write the intake record

```bash
echo '<json>' | node <this-skill>/scripts/work.cjs intake
```

```json
{"id":"grow-2026-12-18-retry","idea":"…","purpose":"…",
 "candidates":["root/login_works","root/errors_visible"],"chose":"login_works",
 "realized_by":{"who":"…","when":"…","trigger":"script"},
 "verify":{"metric":"…","healthy":"…","check":"…","negative_control":"…"},
 "premortem":["cause → step"],"tasks":["optional task ids"]}
```

`trigger` is one of hook|schedule|script|checklist|memory (anything else is rejected). Add `"gap":"<mechanism to add>"`
to `realized_by` only when `trigger` is `memory` (required then). It checks the fields, that `chose` is a node in the tree (or a draft in pending), and appends to
`purpose-tree.work.yaml` (repo root; commit it with the work; it is not part of the tree). `GAP:` in its
output means the idea shipped with a memory-only trigger: say so, with the mechanism, in your reply.

Reply with: the chosen purpose, the three cells, the gaps, the pre-mortem, and the one thing the human
must decide, if any.

## Step 6 — Tasks: bind, rebind, done

`tasks.cjs` only edits `purpose-tree.work.yaml`. It never runs a check and never edits the tree.

```bash
node <this-skill>/scripts/tasks.cjs bind   --intake <intake id> --task <task id>
node <this-skill>/scripts/tasks.cjs done   --task <task id> [--on YYYY-MM-DD]
node <this-skill>/scripts/tasks.cjs rebind --from draft:<slug> --to <node id>
```

- **bind** right after you create a task: it joins that intake's `tasks`, so it is tied to the intake's `chose` (a node, or a draft that is in pending). An unknown intake, a task already bound, or a `chose` that is no longer in the tree is rejected (exit 1).
- **A task that serves no purpose, on purpose**: only when the human said so. `bind --intake none --task <task id>` needs no intake and no pre-mortem; `done` then leaves nothing to check. In a tracker, give the task the label or option `none`. Never pick it yourself because no node fits: that is a new purpose to draft (Step 2), or a question.
- **Commits carry the task**: end every commit message of the task with a trailer line `Purpose-Task: <task id>` (e.g. `Purpose-Task: T-12`). `purpose-reconcile` finds the commits only through it. A branch for unmerged work starts with the task id (`T-12-login-retry`).
- **done** when the task is finished: writes `done` (task, node, date) and `awaiting_check` (node, since). `purpose-review --run-checks` runs the node's check and clears `awaiting_check` (a node with no check keeps it until the human answers); `purpose-reconcile` reads `done` and clears it once a human answered. A task bound to a draft cannot be done: rebind first. A second `done` of the same task is rejected while its `done` entry is still in the file; once `purpose-reconcile` cleared it, the task counts as new work.
- **rebind** after `purpose-review` promotes a draft (or the human picks another node): moves every intake whose `chose` is `--from` to `--to`, which must be a node in the tree. Nothing bound to `--from`, or a `--to` that is not in the tree, is rejected and the file stays as it was.

Exit codes: 0 written, 1 bad input, 2 no tree, 4 tree unparseable (write nothing).

## Blocked on a human

When a task cannot go on without a person's decision, use [purpose-decide](../purpose-decide/SKILL.md): it makes the decision card from the task's purpose path and records the answer. Do not write your own card.

## Trackers and the gate

A task names its purpose with the tracker's own field, never with text in its description: a label
`<node id>` (or `<node id>·<suffix>`) in the Purpose group on Linear, a label of that name on GitHub, the Purpose field on Asana, the
intake's `chose` for the local work file. When you create a task in a tracker, set that field to the node
chosen in Step 2.

- `node <this-skill>/scripts/snapshot.cjs --out tasks.json` asks the tracker named in
  `purpose-tree.tracker.json` (`local`, `linear`, `asana`, `github`) for its tasks and writes the snapshot the view
  reads. Tokens come from env vars only (`LINEAR_API_KEY`, `ASANA_TOKEN`, `PURPOSE_TREE_GITHUB_TOKEN`). Exit 0 written, 1 config or fetch
  error, 2 no tree, 3 no tracker config, 4 tree unparseable.
- `adapters/gates/claude-code/gate.cjs` is a Claude Code PreToolUse hook: it blocks a new Linear, Asana or GitHub task
  in the configured project whose purpose field names no node of the tree (`none` passes). In other agents, and for tasks in the
  local work file, nothing is blocked. Setup: `adapters/gates/claude-code/README.md`.
- One project, or tasks created only from inside each project's own folder: the config stays at each repo's
  root and the hook in that project's `.claude/settings.json`. Nothing more is needed.
- Tasks for several projects created from one place (a lead agent, a notes repo): suggest one shared config
  file yourself, the first time you see it. Build it from the repos' existing configs, show it, and write it
  only after the human agrees; never ask them to copy it by hand. Steps: "Several projects" in the gate README.
- Config, fields and how to add a tracker: `../purpose-tree/references/contract.md`.

## Not in this skill yet

Creating the tasks themselves (the agent uses the tracker's own tools), the unbound-work list, and the
`binding` health check. Do not improvise them.
