**Language:** [English](README.md) | [繁體中文](README.zh-TW.md)

# herdr view

A Herdr side panel: each project's purpose tree, the tasks under each purpose, and the decision cards waiting on
a person, next to the agents doing the work.

## How to read the panel

| You see | It means |
|---|---|
| Tabs **Work**, **Personal** | Two groups of projects. The number is how many open tasks are listed. |
| Button **Fold** / **Open** | Tasks are folded away / listed under each purpose. |
| Button **Today** / **Near** / **All** | Due today at the latest, started or waiting for you / the same, and due soon / every task. |
| Button **Lean** / **Full** | Only purposes with tasks / the whole tree. |
| Number in a dot | Open tasks listed there. The dot's color only tells projects apart. |
| Turning ring | It is being worked on now. |
| Red name | Something there waits for your answer. |
| Red date | Overdue. |
| Green name | Due in the next two working days; light green comes first. |
| Grey name | A purpose with no open tasks, or a task that is not due soon. |
| Dashed circle | A purpose that is planned, not started. |
| Decision card | A question for you, with what each option costs. |

- **The word on a button is how it is now.** Press it for the next one.
- Click a red tab or project to go to the card that waits. Click a task to open its card, or its date to open its link.
- Pressing an option records your answer and tells the agents working in that repo. A line at the bottom stays until one of
  them takes it; click the line to tell them again.

Something else on the panel? Ask your agent; it has [the full guide](../../../references/herdr-panel.md).

<img src="preview.png" width="300" alt="The panel in English, demo data">

(An older picture: `CB-15` is overdue, and now only its date is red.)

## Install

`/pt-plant` installs the panel and keeps your project's data fresh. By hand,
or to try the demo:

Herdr must be running. `$PT` is the installed `purpose-tree` skill folder.

```
node "$PT/adapters/views/herdr/install.cjs" --demo en
```

- Copies the panel to `~/.config/herdr-app/mods/purpose-tree`.
- Adds it to the side panel, next to Files and Changes. Herdr's own layouts are read-only, so the
  shown layout is copied first (`main` becomes `main-purpose-tree`) and Herdr switches to the copy.
- `--demo en` (or `zh-TW`) fills the data folder with eight made-up projects to try it on. Leave it
  out to start empty. `--lang zh-TW` shows the panel's own words in Chinese.

Run it again to update the panel or change `--lang`. To go back, pick your old layout in Herdr's layout picker.

To bring the panel back after Files or Changes took its place: command palette (⇧⌘P), **Purpose tree**.

## Feed it your projects

`/pt-plant` does this for you on macOS: one background job per project, every 15 minutes. Elsewhere it gives you a line for your crontab. If tasks are
missing even with **Open** and **All** on, the job may not have found your key: it reads your login shell's profile (`~/.zshenv` for zsh, `~/.bash_profile` for bash), not `~/.zshrc`.

To do it yourself, write one file per project, named after it, in `~/.config/herdr-app/purpose-tree/`. Run this in the
project's repo, and again whenever the tasks change:

```
cd ~/code/shop
node "$PT/../purpose-work/scripts/snapshot.cjs" --out tasks.json
node "$PT/adapters/views/cli/view.cjs" --json --all --tasks tasks.json > ~/.config/herdr-app/purpose-tree/shop.json
```

The panel redraws when a file changes. Remove the demo files when you add your own.

## More

In [the full guide](../../../references/herdr-panel.md), for you or your agent:

- [Put a project on another tab, or change its color or the tab names](../../../references/herdr-panel.md#tabs-colors-and-names-projectsjson)
- [Stop the background job, or find its errors](../../../references/herdr-panel.md#the-background-job)
- [What the installer changes and refuses](../../../references/herdr-panel.md#the-installer)

## Talk to the agent

A task or a card whose data names an open agent has a **Talk** button that goes to it, and **Back** returns. The data
view.cjs writes names no agent: your own writer adds `agent` and `back`
([the fields](../../../references/contract.md#the-view-json)). For a key, add `"<key>": "purpose-tree.back"` to
`~/.config/herdr-app/keys.json`.

## Cards from other mods

Another Herdr mod can add its own decision cards, for example from a team's board. They look the same, but a press
goes to that mod. To write such a mod, see [the format](../../../references/herdr-panel.md#cards-from-other-mods).
