# Contributing to Purpose Tree

Thanks for your interest! The easiest ways to help:

- **Show how you use it.** Open a Discussion with the tree you built, what `purpose-reconcile` proposed, and what surprised you.
- **Report a bug.** Say what you expected, what happened, how to reproduce it, and your Node and agent versions.
- **Improve the docs.** Fix unclear wording, or translate.

## Code

1. Fork the repo and create a branch from `dev`.
2. Make your change. When it changes what a skill does, add or update a test in `skills/<skill>/tests/`.
3. Run the tests (below).
4. Open a PR to `dev`. GitHub suggests `main`: change it with the "base" menu.

Write skill scripts as CommonJS in `.cjs` files (they run inside other people's projects, some of which are ESM), and use
only the Node.js standard library.

## What happens to your PR

Work happens on `dev`. `main` is the last release, and what people install.

1. You usually get a first answer within 3 working days. The same goes for issues.
2. A maintainer reviews your PR. If it points at `main`, they change it to `dev`; you do not have to open a new one.
3. An accepted PR is merged into `dev` and shows as **Merged**. You stay the author of your commits, with the name and
   email you commit with. Use GitHub's [noreply address](https://docs.github.com/en/account-and-profile/setting-up-and-managing-your-personal-account-on-github/managing-email-preferences/setting-your-commit-email-address)
   if you want to keep yours private.
4. It goes out with the next release, when `dev` goes to `main`.

## Add a tracker, a view or a gate

What each one receives and returns is in the [contract](skills/purpose-tree/references/contract.md), under "Adding an adapter".

**A tracker** reads tasks from one tool, such as Jira. No existing script changes. `<name>` is a-z, 0-9 and `-`.

| File | What to do |
|---|---|
| `skills/purpose-work/adapters/trackers/<name>/tracker.cjs` | new: reads the tasks, and says which tool calls create one |
| `skills/purpose-work/adapters/trackers/<name>/README.md` | new: how a user sets it up |
| `skills/purpose-work/adapters/trackers/<name>/setup.cjs` | new, optional: lets `/pt-plant`, the setup command, create or look up things in the tool |
| `skills/purpose-work/tests/adapters.test.cjs` | add a test: a snapshot from a faked `fetch`, and a create call with and without a purpose |
| `README.md`, `docs/zh-TW/README.md`, `docs/zh-CN/README.md` | add its row to the table of task sources (English is fine in all three) |

**A view** shows the tree: a new folder `skills/purpose-tree/adapters/views/<name>/` with its program and a `README.md`,
linked from the table of views in the same three READMEs, and a test in `skills/purpose-tree/tests/`.

**A gate** stops a new task that names no purpose: a new folder `skills/purpose-work/adapters/gates/<name>/` with its
program and a `README.md`, and a test in `skills/purpose-work/tests/`.

## Tests

```bash
node --test skills/*/tests/*.test.cjs
```

Node 18 or later and Git are all you need: there is nothing to install. It is about 480 tests and takes a minute or two.
They use temporary folders and stand-ins, never your real tracker. A PR runs the same command on Linux; a first PR
waits until a maintainer lets it run.

## Leave out

- API keys and tokens, also in tests and examples
- names of your company, its customers or its private projects
- internal ticket numbers and links

## License

By contributing, you agree that your contributions will be licensed under the MIT License.
