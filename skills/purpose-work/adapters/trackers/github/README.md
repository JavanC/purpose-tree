# GitHub Issues

Tasks stay in the issues of one GitHub repository. An issue's purpose is a label named after the node id.

## Set up

`/pt-plant` does all of this: it lists the labels that are missing, makes them once you agree, and writes the config.
It needs a key that may write labels.

1. On GitHub, make a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) for this
   repository only, with the permission **Issues: read and write**. For the snapshot alone, read-only is enough.
2. Set it as `PURPOSE_TREE_GITHUB_TOKEN` in the environment. Put the `export` line in `~/.zshenv` (zsh) or
   `~/.bash_profile` (bash): background jobs, such as the panel's refresh, do not read `~/.zshrc`.
3. Run `/pt-plant` and give it the repository, as `<owner>/<repo>` or its link.

The key has a name of its own because `gh` uses `GITHUB_TOKEN` before its own login: a key with few rights under that
name would break your `gh`. To use a variable you already have, name it in `github.token_env`. The key is read from the
environment only and never written to a file or an error.

By hand: make one label per purpose, named `<node id>`, and put `purpose-tree.tracker.json` at the repo root:

```json
{
  "tracker": "github",
  "github": {
    "project": "<owner>/<repo>",
    "waiting_label": "needs-decision",
    "started_labels": ["in progress"]
  }
}
```

`project` is required; the others are optional.

- `waiting_label`: an issue with this label waits for a person.
- `started_labels`: an issue with one of these labels is being worked on. You need it only when the repository has no issue
  statuses.
- `aliases`: earlier names of the repository, for the gate. The setup adds the old name when you rename the repository.
- `labels`: `{"<label id>": "<node id>"}`, the labels this tree is known to use. The setup writes it.

## The labels

- **A label with the name of a purpose is there already** (say `docs`): the setup shows it in the plan. Once you agree, the
  issues that have it count for that purpose. If they should not, rename the label on GitHub first.
- **The tree changes**: your agent makes the new labels and renames a label (its issues keep it). It removes a label only
  when no issue and no pull request has it, closed ones included. Only a label listed in `labels` is renamed or removed.
- **A removed label is archived, not deleted.** When the purpose comes back, the setup takes it out of the archive.
- **Capitals**: `Search` and `search` are one label to GitHub, but two ids to the tree. The setup stops and asks you to
  rename it.
- **Length**: GitHub takes a label name of 50 characters at most, so a node id cannot be longer.
- `<node id>·<anything>` works as well, but the setup makes only plain names. Use one repository for one tree.

## What the snapshot shows

```bash
node <purpose-work>/scripts/snapshot.cjs --out tasks.json
```

- Open issues only. Pull requests are left out.
- An issue with the `waiting_label` is `waiting`. One whose status is In progress or In review, or that has one of the
  `started_labels`, is `active`. The rest are `idle`. GitHub's issue statuses are in public preview and may change.
- An issue is due when its milestone is.
- An issue is named `GH-<number>`, such as `GH-12`, which GitHub makes a link in comments and commit messages.
- An issue with no purpose label serves no purpose, and the view lists it apart.
- More than about 5,000 open issues and pull requests: the snapshot stops with an error.

## The gate

With the Claude Code gate ([`gates/claude-code`](../../gates/claude-code/README.md)), an agent cannot create an issue in
this repository without a label that names a node of the tree. It checks:

- the command `gh issue create`: the purpose goes in `--label <node id>`. The repository is the one `gh` takes: `--repo`,
  then `GH_REPO`, then the remotes of the folder.
- the [GitHub MCP server](https://github.com/github/github-mcp-server): `issue_write` (v0.20.0 and later) and
  `create_issue` (before that).

What to know:

- **Not checked**: `gh api`, `gh issue create --web`, `curl`, a script that runs `gh`, and the website. Such an issue shows
  up in the view, apart from the purposes.- With the server's flag `issues_granular` on, `create_issue` takes no labels, so the gate blocks every new issue. Turn
  that flag off.
- GitHub drops the labels of a new issue, and says nothing, when its author has no write access to the repository. The gate
  cannot see that. The issue shows up apart from the purposes.
