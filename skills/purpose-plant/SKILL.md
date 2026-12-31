---
name: purpose-plant
description: Build a purpose tree for a project that has none (scan the code, draft the root and first layer, let the human confirm) or rebuild one that no longer parses, then set up what works with it (task tool labels, the gate, the panel). Use only when the human asks to build, bootstrap, plant or rebuild the purpose tree, or to set up its tools (e.g. "build a purpose tree", "建一棵目的樹").
metadata:
  version: "1.1.0"
---

Plant a project's purpose tree. First load the [purpose-tree](../purpose-tree/SKILL.md)
method (Claude Code does not carry it over). Runs only when the human asks and is present;
it drafts purposes the human must confirm. When dispatched with nobody to ask, see "Nobody to ask?" below.

## Step 1 — Collect facts

```bash
node <this-skill>/scripts/plant.cjs
```

The output's `mode` decides the next step:

- `bootstrap` — no tree yet. Continue below with `intent_docs`, `inventory` and `pending`.
- `tree_exists` — a parseable tree is already there. Never plant over it or change it: say so in one
  line (changing it is `/pt-prune`), then go to "Set up".
- `rebuild` (exit 4) — the file exists but does not parse; `error` says why. Show one numbered
  list: the error (a small fix such as a tab or a `{...}` mapping is a better proposal than a rebuild),
  then the offer to rebuild, reading the old file as one more intent doc. Ask once (if `purpose-review`
  sent you here, it has already asked: do not ask again). On rebuild, rename the old file to
  `<name>.old` (`git mv` if tracked, else `mv`; never delete it) and read it as an intent doc. The `.old` file is not a feature area: leave it out when you read the inventory, then continue below.

## Bootstrap

The AI may **draft** the root and first layer, labeled by source. The human confirms
every line; until then a node is a draft (no `confirmed`). Do not open with "Why does this project exist?" when the repo has material
to draft from.

1. **Read first.** Read every file in `intent_docs` (README, CLAUDE.md/AGENTS.md, product
   brief, ADRs, docs/) and the full `inventory`, including each entry's `areas` (one level
   deeper, e.g. `src/compliance/`). Every area must end up under a purpose or a gap line.
2. **Draft the root and first layer together.** Root = one sentence of *why*. First layer =
   3–6 purposes that serve the root (fewer when the project is that small), each with the inventory entries/areas that realize it.
   Every line carries its source: `(from doc: README.md:3)` or `(inferred from code: src/sync/)`.
3. **Self-check the draft before showing it.** Fix, don't just note:
   - **Means as purposes.** A proposed purpose that names a tool, product, platform, or
     file ("iOS app + Supabase", "subscription", "the CLI") is a means: move it into the
     `realized_by` of the purpose it serves.
   - **Sibling overlap.** Two siblings that would be satisfied by the same work are one
     purpose: merge them.
   - **Mixed root.** If the root sentence also carries origin story, constraints, or
     targets, split them out: constraints/targets → `metrics` or children; background →
     `status_note`. The root keeps only the why.
   - **Coverage.** Inventory areas that fit no purpose go under a **gap** line, not into an
     invented purpose.
4. **Ask what code cannot show.** If any draft line is inferred from code, add direct
   questions for what code cannot reveal: profit or revenue goal, the owner's own use,
   community or audience, purposes not built yet.
5. Show two lists in one message, and ask once. Leave out a list that is empty.
   - **The draft**, numbered 1, 2, 3: the root, the first layer, the gaps. "Accept all? (or e.g.
     'reject 2', '3: reword to …')". "Accept all" is about the draft only: it answers no question.
     Unanswered lines count as rejected. A rejected or unanswered root means no tree yet: ask for
     the root in one sentence.
   - **Questions**, numbered Q1, Q2: what step 4 asks. They are answered in words, not accepted. An
     answer that adds or changes a purpose becomes a draft line: show it and have it accepted before
     you write it. A question left open goes in the pending file (command below), not in the tree.
6. Write `purpose-tree.yaml` from the [template](../purpose-tree/templates/purpose-tree.yaml)
   with the accepted nodes (without the example's `status` and `paused_reason`), set `last_synced:` to
   the current `HEAD`, and validate. Give each accepted node `confirmed` with `confirm.cjs --by <the human>`
   (their `git config user.name`; ask when it is empty); give each drafted line a
   `source:` list instead of a comment.
   Do not draft deeper levels now; a later full review grows them (purpose-structure pass).
   `purpose-reconcile` never adds purposes. Then go to "Set up".

**Nobody to ask?** If no human can answer in this session (you were dispatched by another
agent, or the run is non-interactive), still write the tree: the drafted root and first
layer as drafts, with `source:` and no `confirmed`. Put the questions and gap lines
of step 5 in the pending file instead of asking:

```bash
echo '{"items":[{"kind":"question","text":"Is the root: \"...\"?"}, {"kind":"draft","node":"sync","text":"..."}]}' \
  | node <purpose-tree-skill>/scripts/pending.cjs --source bootstrap
```

Commit both files and report. Skip "Set up": it needs answers. A later session with a human asks the questions from the file,
confirms the nodes they accept, and clears the file.

**Empty or near-empty repo** (no intent docs and almost no inventory): there is nothing to
draft from. Ask exactly one question — "Why does this project exist? (one sentence)" —
use the answer as the root, then continue from step 2 for the first layer.

## Set up

With the tree in place, connect it to where the work happens. `setup.cjs` does the writing and the
checking; you ask, show and report, in the language the human writes in. `S` below is
`node <this-skill>/scripts/setup.cjs`, run inside the repo.

1. **Look**: `S status`. It says what is set up, which `trackers` there are, and which keys are set.
2. **Ask at most four questions, all at once**, each with your recommendation and a "no". Leave out a
   question whose part is set up, or that does not apply. A part that is `out_of_date` needs no
   question either: the plan repairs it, and the human sees that in step 4.
   - **Where do the tasks live?** One option per entry of `trackers` (`local` = a file in this repo),
     plus "nowhere, do not connect". Recommend the tool this project already uses if you can see it (its key
     is set, links in the docs, its tools in your session), else `local`. For Linear you need the
     project's name (`S projects --tracker linear` lists them when the key is set); for Asana, the
     project's link; for another tracker, what its README under `purpose-work/adapters/trackers/` says.
     Ask for it in the same question.
   - **Block new tasks that name no purpose?** Only when the tasks are in a tracker other than `local`, and
     only if the human uses Claude Code (the gate is a Claude Code hook). Recommend yes.
   - **Show the tree in the Herdr side panel?** Only when `panel.state` is not `no_herdr`. Recommend
     yes. Say that it adds a background job that refreshes the panel every 15 minutes, and that answering a decision there
     types one line into the terminals of the agents in that repo.
   - **Tell an agent that starts here which answers nobody has acted on?** Only if the human uses Claude Code (it is a hook).
     Recommend yes: it covers an answer given while no agent was open.
3. **Plan**: turn the answers into options and run `S plan`, which writes nothing:
   `--tracker linear --project "<name>"`, `--tracker asana --project "<link>"`, `--tracker local`,
   `--tracker none`, or another of `trackers` the same way; `--gate`; `--remind`; `--panel` (with `--lang zh-TW` when the human writes Traditional
   Chinese). When `blocked` asks for a choice (which project, which team), ask, then plan again.
4. **Show everything in `changes`** in plain words: each file with what is added to it, every label (in
   Asana: the field and its options) by name and where it is made, renamed or removed, the background job. Then what is `blocked` and why. Ask once whether to go
   ahead. If they drop a part, plan again without it (`--no-gate`, `--no-remind`, `--no-panel`, `--tracker none`). Nothing in `changes`: skip to step 5 with that plan.
5. **Apply**: `S apply <the same options> --plan <id>`. It refuses when something changed since the plan
   was shown: then plan and ask again. Never write these files yourself instead.
6. **Report every row of `report`**, one line each: set up / already set up / not set up / yours to do /
   blocked / failed, with what its `check` found. For "yours to do", give the exact step from `detail`.
   Do not call a part done when its state is not `set_up` or `already`. When the gate or the reminder was `set_up` just
   now, add that Claude Code sessions already open may need a restart before they use the hook.
7. **When `panel` is `set_up` just now**, end with how to read it: these four points in the human's language, one short
   sentence each. Otherwise leave this out.
   - A red name: something there waits for your answer.
   - A ring turning around a dot: it is being worked on.
   - The number in a dot: how many open tasks are listed there.
   - The word on a button is how it is now: **Near** lists only the tasks that are due soon, started or waiting. Say
     that word as it is on their screen ([the words in both languages](../purpose-tree/references/herdr-panel.md#words-on-the-screen)).

### Labels after the tree changed

The purpose labels in Linear, or the options in Asana, follow the tree, and you keep them in line, not the human.
Do this after a purpose was added, renamed or removed, and whenever a report has an `old_labels` row:

1. Plan for the labels alone: `S plan --no-gate --no-remind --no-panel`. Add `--rename <old id>=<new id>` for each purpose that
   got a new id, and `--remove <old id>` for each one that is gone. You know which it is when the change was
   made in this session; otherwise ask, with the tasks that `old_labels` names. Leaving a label as it is is an answer too.
2. Show what it would make, rename and remove. A renamed label stays on its tasks: name those tasks (`tasks`),
   since their label changes. A label that a task still has is never removed: the plan is `blocked` and names the
   tasks. Ask which purpose they get, change them, then plan again.
   An `unlisted_labels` row names a label the config does not list: it can be another project's, so it was left
   alone. Pass it on; do not plan again for it.
3. Ask once, then `S apply` with the same options and `--plan <id>`, and report as in step 6. When the tracker
   refused, the `labels` row says why and what is left to do by hand: pass on both.

**Keys.** The script reads a key from the environment only. Never ask for one in the chat, print one, or
write one to a file. If the human pastes one, do not use it: tell them to revoke it and to set a new one
the way `detail` says.

## Rules

- Never write a purpose the human has not confirmed. Draft with sources; the human decides.
- Never overwrite an existing tree file.
- Commit nothing unless asked (the "Nobody to ask?" path above is the exception: it commits the tree and the pending file).
- End with one line: `purpose-plant: mode=<bootstrap|rebuild|setup> nodes=<N> accepted=<N> rejected=<N> version=<version from setup.cjs>`
  (`setup`: the tree was already there; accepted and rejected are 0)
