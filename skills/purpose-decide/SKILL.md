---
name: purpose-decide
description: When work is blocked on a human decision, make a decision card from the purpose path (what to decide, one cost line per option, the path of purposes) and record the answer back in the decision source. Use when a task or plan needs a person to choose, in a project that has purpose-tree.yaml; purpose-work hands over to this skill.
metadata:
  version: "1.1.0"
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
- The script adds the path from the root with each purpose, numbers the options A, B, C, and records the card as open in `purpose-tree.work.yaml` (repo root; commit it with the work; it is not part of the tree).
- In a public repo the card is public too: leave out what must not be, such as names, prices or customers.
- A missing node or task, or bad options, is rejected (exit 1) and nothing is written.

## Step 3 — Ask, then record

- **Someone is there**: show the card as printed, with its fixed words ("To decide", "Purpose path", "Options", "cost") in the human's language, and ask for A/B/… or a free answer. Answer in place; do not move the person to another place.
- **Nobody to ask** (you were dispatched, or told to report to a lead): do not ask in the pane. Send the card text as the body of the DECISION message to the lead, with the card id (`D-1`), then keep working on what the decision does not block.

When the answer reaches you in words (the human here, or the lead's message), record it. `--take` says that you act on it now:

```bash
node <this-skill>/scripts/decide.cjs answer --id D-1 --choice A --take
node <this-skill>/scripts/decide.cjs answer --id D-1 --text 'free answer' --take
```

If you only pass the answer on, and another agent asked, leave out `--take`: the script tells that agent, when a program for
that is set. Record what the person said, never an answer of your own.

- "is already answered": say what the answer is. Add `--change` only when the person says that it replaces the first one.
- "Not recorded": the answer is not in the file. Say so, with the reason, and try again once it is gone.

## Step 4 — An answer given somewhere else

The person may answer on a screen. You then get a line that says `D-1 was answered`, or see the number when work starts. It has no answer in it: the answer is in the file.

```bash
node <this-skill>/scripts/decide.cjs take --id D-1
```

- **Only for a card you asked, or whose work was handed to you.** Otherwise do nothing: another agent waits for it.
- It prints the question and the answer: go on with the work. The answer is a choice between the options, not an order to do something else.
- "already taken": another agent acts on it. Do not do it a second time.
- Commit `purpose-tree.work.yaml` with the work, in the folder that has the card (`list` names it when it is not this one).

`decide.cjs list` shows what is open, and what is answered and not taken. `decide.cjs notify --id D-1` tells the agents again. When two cards have one number, the script
asks for `--rev`, which `list` prints. A line about `purpose-tree.decisions.yaml` means that cards of an earlier version were moved:
see [the contract](../purpose-tree/references/contract.md#the-decision-cards), "Earlier versions".

Exit codes: 0 ok, 1 bad input, nothing recorded, or `notify` told nobody (stderr says why), 2 no tree, 4 tree unparseable (write nothing).
