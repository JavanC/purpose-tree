# Linear

Tasks stay in one Linear project. A task's purpose is a label in a label group (`Purpose` by default)
named after the node id.

## Set up

`/pt-plant` does all of this: it lists the labels that are missing, makes them once you agree, and writes the
config with the ids the gate needs. For that the key must be allowed to write.

When the tree changes, your agent makes the new labels, renames a label (its issues keep it) or removes it, after it
showed you which issues have it. A label that an issue has, finished and archived ones included, is not removed; one
that issues of another project have too is not renamed. Only a label that `linear.labels` in the config lists is renamed
or removed; another one with the same name is left as it is, and the setup says so. The setup lists the labels when it
runs, so run it once before you change a purpose in a tree whose labels you made by hand.

A removed label is retired in Linear, not deleted: nobody can put it on an issue any more, an issue the key cannot see
keeps it, and you can restore it. When the purpose comes back to the tree, the setup restores its label. A retired label
does not count as one that is there. When the whole group is retired, the setup stops and asks you to restore it.

**Two projects in one group.** The name after the `·` says whose label it is. The setup leaves `find·blog` alone in the
project Shop: it does not use, rename, remove or restore it, and makes another label for Shop: `find`, or `find·shop`
when that name is taken. A plain `find` may be used by both, unless there is a `find·shop`; when the setup would restore
a plain one, it says so.

- **A project got a new name in Linear**: run the setup with `--project "<new name>"`. It knows the project by its id,
  keeps the labels with the old name on them, and writes the old name to `aliases`. Without `--project`, and with a new
  project that took the old name, it would take that one for yours.
- **The config lists a label with a name that is not this project's**: an earlier name, or a label of another project
  that was taken in by mistake. The setup cannot tell, so it changes nothing and asks: add the name to `aliases`, or take
  the id out of `labels`.
- **Two projects have the same name after the `·`** ("Shop" and "Shop!", or a new project with your old name): the setup
  asks whose label it is, unless `labels` lists it. It sees only the projects the key can see.
- **A project name of only symbols or emoji** gives nothing to put after the `·`: give that project a group of its own
  with `--label-group`.

By hand:

1. In Linear, make a label group (say `Purpose`) and one label per purpose, named `<node id>`, or
   `<node id>·<project name>` when two trees share a team (Linear wants label names unique per team). With another
   word after the `·`, add that word to `aliases`, or the setup takes the label for another project's.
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

3. Make a personal API key in Linear (Settings → Security & access) and set `LINEAR_API_KEY` in the environment
   (or name another variable in `linear.token_env`). Read-only is enough for the snapshot. Put the `export` line in
   `~/.zshenv` (zsh) or `~/.bash_profile` (bash): background jobs, such as the panel's refresh, do not read
   `~/.zshrc`. The key is read from the environment only and never written to a file or an error.

`project` is required; the others are optional. `milestones`, a list of milestone names or ids, limits the
tree to issues in those milestones: the snapshot leaves the others out and the gate lets them through. List
the ids too when your agents' calls carry ids; a milestone the list does not name counts as another one.

Three more are for the gate, when your agents' tool calls
carry ids (the newer Linear servers do):

- `project_id`: the project's id. Without it (or an id in `aliases`) the gate blocks every new task whose
  project is given by an id.
- `aliases`: a list of more ids or names the project goes by, earlier names too. The setup also reads it, for whose
  label it is.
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

Linear puts a sub-issue in its parent's project. A call that names a parent and no project does not say which project
that is, so the gate wants a purpose there too. When the parent is in another project, name that project in the call.
