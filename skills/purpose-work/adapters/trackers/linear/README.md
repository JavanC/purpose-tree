# Linear

Tasks stay in one Linear project. A task's purpose is a label in a label group (`Purpose` by default)
named after the node id.

## Set up

1. In Linear, make a label group (say `Purpose`) and one label per purpose, named `<node id>`, or
   `<node id>·<anything>` when two trees share a team (Linear wants label names unique per team).
2. Put `purpose-tree.tracker.json` at the repo root:

```json
{
  "tracker": "linear",
  "linear": {
    "project": "<project name>",
    "label_group": "Purpose",
    "waiting_label": "needs-decision"
  }
}
```

3. Set `LINEAR_API_KEY` in the environment (or name another variable in `linear.token_env`). A read-only
   key is enough. The key is read from the environment only and never written to a file or an error.

`project` is required; the others are optional. `milestones`, a list of milestone names or ids, limits the
tree to issues in those milestones: the snapshot leaves the others out and the gate lets them through. List
the ids too when your agents' calls carry ids; a milestone the list does not name counts as another one.

Three more are for the gate, when your agents' tool calls
carry ids (the newer Linear servers do):

- `project_id`: the project's id.
- `aliases`: a list of more ids or names the project goes by.
- `labels`: `{"<label id>": "<node id>"}`, for purpose labels given by id.

## What the snapshot shows

```bash
node <purpose-work>/scripts/snapshot.cjs --out tasks.json
```

- Open issues only (not completed, canceled or duplicate).
- `started` issues are `active`; backlog, unstarted and triage issues are `idle`; an issue with the
  `waiting_label` is `waiting`.
- An issue with no label from the group serves no purpose, and the view lists it apart.

## The gate

With the Claude Code gate ([`gates/claude-code`](../../gates/claude-code/README.md)), an agent cannot create an
issue in this project without a purpose label that names a node of the tree.
