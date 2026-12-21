# Contributing to Purpose Tree

Thanks for your interest! The easiest ways to help:

- **Show how you use it.** Open a Discussion with the tree you built, what `purpose-reconcile` proposed, and what surprised you.
- **Report a bug.** Say what you expected, what happened, how to reproduce it, and your Node and agent versions.
- **Improve the docs.** Fix unclear wording, or translate.

## Code

1. Fork the repo and create a branch.
2. Change a skill under `skills/`. Add or update its test in `skills/<skill>/tests/`.
3. Run `node --test skills/*/tests/*.test.cjs`.
4. Open a PR.

Skill scripts are `.cjs`, use only the Node.js standard library, and run inside the host project, which may be ESM.

## License

By contributing, you agree that your contributions will be licensed under the MIT License.
