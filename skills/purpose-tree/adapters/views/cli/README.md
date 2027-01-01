# Terminal view (`view.cjs`)

Prints the purpose tree in a terminal, with the work under each purpose: the tasks, the health check
results, and a `stale` mark on any data that is old.

![The terminal view: the purpose tree with the tasks, health and stale data under each purpose](../../../../../docs/images/view-demo.png)

## Run it

Tell your agent: "print the purpose tree". Or run it yourself, from the root of a repo that has a purpose tree:

```bash
node <purpose-tree>/adapters/views/cli/view.cjs [--tasks FILE] [--checks FILE] [--node ID] [--depth N] [--all] [--json]
```

- `--tasks`: a task snapshot, written by `purpose-work/scripts/snapshot.cjs` from your tracker
  ([the task sources](../../../../purpose-work/adapters/trackers/)). Tasks bound in
  `purpose-tree.work.yaml` show even without it.
- `--checks`: a saved `purpose-review/scripts/review.cjs --run-checks` output. The view never runs a check.
- `--node`, `--depth`: show one branch, or fold the tree below a depth. When some tasks have a due date, idle ones
  without are left out and the last line counts them; `--all` shows them too. `--json`: the joined tree, tasks and checks, for another view to draw.

The full list of options and marks is in the purpose-tree skill (`SKILL.md`, "View").

## Try it on the demo

From a clone of this repo (the view reads the tree of the git repo it runs in, so the demo gets its own):

```
$ PT="$PWD/skills/purpose-tree/adapters/views/cli"
$ DEMO="$(mktemp -d)" && cp -R examples/demo/. "$DEMO" && cd "$DEMO" && git init -q
$ node "$PT/view.cjs" --tasks tasks.json --checks checks.json
```

One task is waiting (`T-15`), one check is failing (`password_reset`), and one task serves no purpose
at all (`T-30`). The demo project is in [`examples/demo`](../../../../../examples/demo). Its times are
fixed, so when you run it the counts, the check results and the tasks are marked `stale`: that is the
view telling you the data is old.
