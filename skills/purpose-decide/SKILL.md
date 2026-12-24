---
name: purpose-decide
description: When work is blocked on a human decision, make a decision card from the purpose path (what to decide, one cost line per option, the path of purposes) and record the answer back in the decision source. Use when a task or plan needs a person to choose, in a project that has purpose-tree.yaml; purpose-work hands over to this skill.
metadata:
  version: "1.0.1"
---

Load the [purpose-tree](../purpose-tree/SKILL.md) skill first; this skill uses its method and scripts.

The purpose path is the context. The card carries only the decision, so a person can choose
from the card alone. Do not paste background, history, or your own analysis into it.

## Step 1 — Locate the tree

`decide.cjs` runs the check itself; its exit code is the answer.

- exit 2: say in one line that this project has no purpose tree yet and `/pt-plant` comes first, and stop.
- exit 4: write nothing. Say that purpose-tree.yaml cannot be read, with the error, and must be fixed first (`validate.cjs`), and stop.

The scripts print English. Whatever you show the human goes in the human's language.

## Step 2 — Make the card

```bash
echo '{"node":"retry_ok","question":"Which login errors should be retried?",
 "options":[{"label":"Network errors only","cost":"misses random failures on the server side"},
            {"label":"Every error","cost":"may hide a real error"}]}' \
  | node <this-skill>/scripts/decide.cjs card
```

- Write `question`, `label` and `cost` in the human's language.
- Give exactly one of `node` (a node id) or `task` (a task id; it resolves through the intake that lists it, and a task bound to a draft shows the draft under its parent path).
- `question`: one line, what to decide. `options`: 2–4, each with a `label` and a one-line `cost` (what choosing it costs). Both must be one line.
- The script adds the path from the root with each purpose, numbers the options A, B, C, and records the card as open in `purpose-tree.decisions.yaml` (repo root; commit it with the work; it is not part of the tree).
- A missing node or task, or bad options, is rejected (exit 1) and nothing is written.

## Step 3 — Ask, then record

- **Someone is there**: show the card as printed, with its fixed words ("To decide", "Purpose path", "Options", "cost") in the human's language, and ask for A/B/… or a free answer. Answer in place; do not move the person to another place.
- **Nobody to ask** (you were dispatched, or told to report to a lead): do not ask in the pane. Send the card text as the body of the DECISION message to the lead, with the card id (`D-1`), then keep working on what the decision does not block. When the answer comes back, record it.

```bash
node <this-skill>/scripts/decide.cjs answer --id D-1 --choice A
node <this-skill>/scripts/decide.cjs answer --id D-1 --text "free answer"
```

A card that does not exist, a letter that is not an option, or a card already answered is rejected (exit 1). Answers are final in the file; to change one, edit `purpose-tree.decisions.yaml` by hand.

## Step 4 — If the answer cannot be written

Exit 3 means the answer was parked in `purpose-tree.decisions.outbox.jsonl`, not lost. `decide.cjs list` still shows the card as open and says its answer is waiting in the outbox. Fix the cause (usually a read-only file), then run `decide.cjs flush`.

`decide.cjs list` shows what is still open. Exit codes: 0 ok, 1 bad input, 2 no tree, 3 answer parked, 4 tree unparseable (write nothing).
