---
name: purpose-plant
description: Build a purpose tree for a project that has none (scan the code, draft the root and first layer, let the human confirm), or rebuild one that no longer parses. Use only when the human asks to build, bootstrap, plant or rebuild the purpose tree (e.g. "build a purpose tree", "建一棵目的樹").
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
- `tree_exists` — a parseable tree is already there. Never overwrite it: say so in one line and
  point to `purpose-review`.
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
   3–6 purposes that serve the root, each with the inventory entries/areas that realize it.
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
5. Show root + first layer + gaps + questions as **one numbered list** and ask once:
   "Accept all? (or e.g. 'reject 2', '3: reword to …')". Unanswered items count as rejected.
   A rejected or unanswered root means no tree yet: ask for the root in one sentence.
6. Write `purpose-tree.yaml` from the [template](../purpose-tree/templates/purpose-tree.yaml)
   with the accepted nodes, set `last_synced:` to the current `HEAD`, and validate. Give each
   accepted node `confirmed` with `confirm.cjs --by <the human>`; give each drafted line a
   `source:` list instead of a comment.
   Do not draft deeper levels now; a later full review grows them (purpose-structure pass).
   `purpose-reconcile` never adds purposes.

**Nobody to ask?** If no human can answer in this session (you were dispatched by another
agent, or the run is non-interactive), still write the tree: the drafted root and first
layer as drafts, with `source:` and no `confirmed`. Put the numbered questions and gap lines
of step 5 in the pending file instead of asking:

```bash
echo '{"items":[{"kind":"question","text":"Is the root: \"...\"?"}, {"kind":"draft","node":"sync","text":"..."}]}' \
  | node <purpose-tree-skill>/scripts/pending.cjs --source bootstrap
```

Commit both files and report. A later session with a human asks the questions from the file,
confirms the nodes they accept, and clears the file.

**Empty or near-empty repo** (no intent docs and almost no inventory): there is nothing to
draft from. Ask exactly one question — "Why does this project exist? (one sentence)" —
use the answer as the root, then continue from step 2 for the first layer.

## Rules

- Never write a purpose the human has not confirmed. Draft with sources; the human decides.
- Never overwrite an existing tree file.
- Commit nothing unless asked (the "Nobody to ask?" path above is the exception: it commits the tree and the pending file).
- End with one line: `purpose-plant: mode=<bootstrap|rebuild> nodes=<N> accepted=<N> rejected=<N>`
