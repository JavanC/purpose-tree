# Local work file

Tasks stay in the repo, in `purpose-tree.work.yaml`. `/pt-grow` writes them there as it ties each one to a
purpose. No network, no token.

## Set up

Nothing to set up. To make it the tracker the snapshot reads, put `purpose-tree.tracker.json` at the repo root:

```json
{ "tracker": "local" }
```

## What the snapshot shows

```bash
node <purpose-work>/scripts/snapshot.cjs --out tasks.json
```

- A task's purpose is the purpose its `/pt-grow` intake chose. A task bound to a draft purpose serves no
  purpose until it is bound again.
- A task that should have no purpose: `tasks.cjs bind --intake none --task <task>`. It is then listed apart from the
  tasks to sort out.
- The work file knows which tasks are bound and which are done, not their progress: a bound task is
  `idle` until it is `done`.

The Claude Code gate lets every call through with this tracker: there is no tool call to guard.
