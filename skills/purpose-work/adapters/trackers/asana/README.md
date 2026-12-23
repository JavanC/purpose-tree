# Asana

Tasks stay in one Asana project. A task's purpose is a single-select custom field (`Purpose` by
default) whose option names are node ids.

## Set up

`/pt-plant` does all of this: it lists the field and the options that are missing, makes them once you agree,
reads them back, and writes the config with the ids the gate needs. For that the token must be allowed to
change the project.

- **The field is made in this project only.** Until Asana confirms that, the setup writes no config and no gate: also
  when the connection breaks half-way. It then says that the field may be there, and where in Asana to look.
- **A field that is there is used**, and gets only the options it lacks. It is found by the id in the config, so you may
  give it another name in Asana; without an id, by its name. If the whole workspace shares
  that field, the setup does not change it: add the options yourself, or give another name with `--label-group`.
- **When Asana refuses** (your plan has no custom fields, or the token has no right to change the project), it says
  which of the two it was, and what to add by hand.

When the tree changes, your agent renames an option (its tasks keep it) or removes it, after it showed you
which tasks have it. An option that a task has, finished tasks included, is not removed. Only tasks in this project
are looked at, not subtasks outside it. Asana cannot delete an option: a removed one is switched off. Only an option that
`asana.options` in the config lists is renamed or removed. The setup lists them when it runs, so run it once before you
change a purpose in a tree whose options you made by hand.

By hand:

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

3. Set `ASANA_TOKEN` in the environment (or name another variable in `asana.token_env`). A token that
   can only read is enough for the snapshot. Put the `export` line in `~/.zshenv` (zsh) or `~/.bash_profile` (bash), which background
   jobs read too. The token is read from the environment only and never written to a file or an error.

`project` (the gid) is required; the others are optional. For the gate, also add `field_gid` and
`options` (`{"<option gid>": "<node id>"}`): a create call carries option gids, not names. With `field_gid`, the
snapshot finds the field by it, and by the name in `field` only when no field has that id.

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
