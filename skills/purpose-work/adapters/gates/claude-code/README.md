# Claude Code gate: no new task without a purpose

`gate.cjs` is a PreToolUse hook. When an agent creates a Linear issue or Asana task in the project
named in `purpose-tree.tracker.json`, the call goes through only if the task's purpose label (Linear)
or purpose field (Asana) names a node of the repo's purpose tree. Otherwise the call is blocked and
the agent is told which nodes it can choose from.

Only the label or field counts. A purpose written in the description does not.

## Set up

1. Put `purpose-tree.tracker.json` at the repo root ([contract](../../../../purpose-tree/references/contract.md)).
2. Add the hook to `.claude/settings.json` (the project's) or `~/.claude/settings.json`, with the path
   to your installed purpose-work skill:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "mcp__.*__(save_issue|create_issue|create_tasks|create_task)",
        "hooks": [{ "type": "command", "command": "node <purpose-work>/adapters/gates/claude-code/gate.cjs" }]
      }
    ]
  }
}
```

## What it lets through, and what it blocks

- Through: updates (a Linear call with an `id`), other projects, other tools, a repo with no tree or no
  tracker config, a payload that is not JSON.
- Through: everything when the config names `local`. The gate guards only the tracker in the config.
- Blocked, with the reason: a create call in a repo whose `purpose-tree.tracker.json` does not parse,
  names an unknown tracker or misses the project, or whose tree does not parse. A broken setup is
  seen at once instead of guarding nothing.

It reads no network and needs no token: it checks the tool call against the tree on disk.

## Limits

- Linear labels are matched by name; the gate cannot see a label's group. This holds because Linear
  keeps label names unique within a team: keep labels named after nodes in the Purpose group only.
  A call that passes label ids instead of names is blocked; pass names.
- The project is matched exactly by name (any case), or in a URL by the segment after `/project/`;
  set `linear.project_id` for calls that pass the project's id.
- A create call the gate fails to check (a malformed label list, say) is blocked with the reason.
- Only tools named `mcp__<server>__save_issue`, `create_issue`, `create_tasks` or `create_task` are
  checked. A connector whose tools are named differently is not guarded.
- Asana option gids are mapped to nodes through `options` in the config; a call that passes the option
  name works without it.
