# Claude Code gate: no new task without a purpose

`gate.cjs` is a PreToolUse hook. When an agent creates a Linear issue, Asana task or GitHub issue in the project
named in `purpose-tree.tracker.json`, the call goes through only if the task's purpose label (Linear, GitHub)
or purpose field (Asana) names a node of the repo's purpose tree. Otherwise the call is blocked and
the agent is told which nodes it can choose from.

Only the label or field counts. A purpose written in the description does not.

**It works in Claude Code only.** In another agent nothing is blocked. Nor are tasks in the local work file: only
Linear, Asana and GitHub have a call to stop.

**A task that serves no purpose, on purpose** gets the label or option `none` (or `none·<suffix>`) and goes through. That is the human's call, never
the agent's. Make the label once in your tracker (on Linear in the Purpose group, on Asana as an option of the purpose
field), then run `/pt-plant`: it puts the id in the config, for calls that name labels by id.

## Set up

`/pt-plant` does this for the project it runs in: it adds the hook to `.claude/settings.json`, leaves the rest of
the file as it is, and tries the hook on a made-up call. It also replaces a hook of ours whose matcher is out of
date. By hand:

1. Put `purpose-tree.tracker.json` at the repo root ([contract](../../../../purpose-tree/references/contract.md)).
2. In the project's folder, print the hook, then add it to `.claude/settings.json` (the project's) or
   `~/.claude/settings.json`. It matches the create tools of every tracker you have:

```
node <purpose-work>/adapters/gates/claude-code/install.cjs
```

In a project on GitHub it prints two hooks. The second is for the command `gh issue create`: its `"if": "Bash(gh *)"`
starts it for `gh` alone, not for every command. Projects on Linear and Asana do not get it.

This is all one project needs, and all several projects need when each one's tasks are created from
inside its own folder.

## Several projects from one place

When an agent creates tasks for several projects from one folder, the repo it works in is not the project
the task is for. List the projects in one file, `~/.config/purpose-tree/trackers.json`:

```json
{
  "projects": [
    { "tree": "~/code/shop", "tracker": "linear", "linear": { "project": "Shop", "aliases": ["<project id>"] } },
    { "tree": "~/code/blog", "tracker": "asana", "asana": { "project": "<project gid>", "field": "Purpose" } }
  ]
}
```

Each entry is that repo's `purpose-tree.tracker.json` plus `tree`: the folder that holds the purpose tree, or
the tree file. `~` is your home folder; a relative path starts at this file's folder. Point the hook at it in
`~/.claude/settings.json`, with the same matcher as above. When one of the projects is on GitHub, print the hooks with
`install.cjs github` and give both this command:

```
node <purpose-work>/adapters/gates/claude-code/gate.cjs --config ~/.config/purpose-tree/trackers.json
```

The file can be anywhere; this place belongs to no single repo, and reinstalling the skills does not touch it.
The gate reads it only when the hook names it.

**For the agent setting this up:** read `purpose-tree.tracker.json` in each repo the human names, add `tree`
to each, and show the whole file and the hook. Write them only after the human agrees. Leave the repos' own
files where they are (`snapshot.cjs` reads them), and remove the gate hook from those projects'
`.claude/settings.json`, or both hooks run and both must pass. Then create a task with no purpose in one
project and see it blocked.

Which config decides:

- The first entry that matches the project a task is created in. A repo's own config for the same project is
  not used.
- A project no entry matches is checked against the config of the repo the agent works in, if it has one.
- An entry whose `tree` is missing or does not parse blocks new tasks in that project and says why. The other
  projects are not affected.
- An entry that does not say which project it is for (an unknown tracker, no `project`) blocks the new tasks
  no other config decides. A shared file that is missing or does not parse blocks every new task.

## What it lets through, and what it blocks

- Through: updates (a Linear call with an `id`, or the `UpdateIssue` tool), other projects, a milestone not in
  `linear.milestones` when that is set, other tools, a repo with no tree or no
  tracker config, a payload that is not JSON, a task marked `none`.
- Through: everything when the config names `local`. The gate guards only the tracker in the config.
- Blocked, with the reason: a create call in a repo whose `purpose-tree.tracker.json` does not parse,
  names an unknown tracker or misses the project, or whose tree does not parse. A broken setup is
  seen at once instead of guarding nothing.

It reads no network and needs no token: it checks the tool call against the tree on disk.

## Limits

- Linear labels are matched by name; the gate cannot see a label's group. This holds because Linear
  keeps label names unique within a team: keep labels named after nodes in the Purpose group only.
  A label given by id is blocked unless `linear.labels` maps that id to a node.
- The project is matched by name (any case), by its Linear URL, or by its id in `linear.project_id` (or
  `linear.aliases`, a list). Newer Linear servers send only the id. **While the config has no id, a new task
  whose project is given by an id (a UUID) is blocked**, in every project: the gate cannot tell yours from another.
  Set `linear.project_id` (`/pt-plant` does it) and other projects pass again. In a shared file every Linear entry
  needs its own id: one entry without it blocks the ids no other entry lists, and the message names that entry.
- A create call the gate fails to check (a malformed label list, say) is blocked with the reason.
- Only the tools the project's tracker declares (`createTools` in its `tracker.cjs`) are checked, on any server:
  `mcp__<server>__save_issue`, `create_issue` and `CreateIssue` for Linear, `create_tasks` and `create_task` for
  Asana. A connector whose tools are named differently is not guarded, and a server can rename its tools:
  after an update, try to create a task with no purpose and see it blocked.
- Of the commands in a shell, only those the tracker declares (`createCommands`) are checked: `gh issue create` for
  GitHub. The gate reads the command and runs none of it. A label or repository that comes from the output of another command
  is blocked, with how to write it. A script in a file, `sh -c "…"`, an alias and a path to `gh` get past the hook.
  Claude Code calls its `if` filter best effort: this stops an agent that forgets, not one that wants to get around it.
- Asana option gids are mapped to nodes through `options` in the config; a call that passes the option
  name works without it.
