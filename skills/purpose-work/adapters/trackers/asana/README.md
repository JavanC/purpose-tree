# Asana

Tasks stay in one Asana project. A task's purpose is a single-select custom field (`Purpose` by
default) whose option names are node ids.

## Set up

1. In Asana, add a single-select custom field to the project, with one option per purpose, named
   `<node id>`.
2. Put `purpose-tree.tracker.json` at the repo root:

```json
{
  "tracker": "asana",
  "asana": {
    "project": "<project gid>",
    "field": "Purpose",
    "started_sections": ["Doing"],
    "waiting_tag": "needs-decision"
  }
}
```

3. Set `ASANA_TOKEN` in the environment (or name another variable in `asana.token_env`). A read-only
   token is enough. The token is read from the environment only and never written to a file or an error.

`project` (the gid) is required; the others are optional. For the gate, also add `field_gid` and
`options` (`{"<option gid>": "<node id>"}`): a create call carries option gids, not names.

## What the snapshot shows

```bash
node <purpose-work>/scripts/snapshot.cjs --out tasks.json
```

- Open tasks only.
- A task in one of the `started_sections` is `active`; a task with the `waiting_tag` is `waiting`; the
  rest are `idle`.
- A task with no option in the field serves no purpose, and the view lists it apart.

## The gate

With the Claude Code gate ([`gates/claude-code`](../../gates/claude-code/README.md)), an agent cannot create a
task in this project without a purpose option that names a node of the tree.
