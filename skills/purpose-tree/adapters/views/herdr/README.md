# herdr view

A Herdr side panel: each project's purpose tree, the work under each purpose, and
the decision cards waiting on a person, next to the agents doing that work.

| English | 繁體中文 |
|---|---|
| ![The panel in English, demo data](../../../../../docs/images/purpose-tree-herdr-en.png) | ![The panel in Chinese, demo data](../../../../../docs/images/purpose-tree-herdr-zh-TW.png) |

It reads one file per project: the output of `view.cjs --json --all`, which joins the tree, the task
snapshot, the check results and the open decision cards ([contract](../../../references/contract.md)).
It never calls a tracker, and it writes nothing for these cards (it only keeps its own view state).

## Install

Herdr must be running. `$PT` is the installed `purpose-tree` skill folder.

```
node "$PT/adapters/views/herdr/install.cjs" --demo en
```

- Copies the panel to `~/.config/herdr-app/mods/purpose-tree`.
- Adds it to the side panel, next to Files and Changes. Herdr's own layouts are read-only, so the
  shown layout is copied first (`main` becomes `main-purpose-tree`) and Herdr switches to the copy.
- `--demo en` (or `zh-TW`) fills the data folder with eight made-up projects to try it on. Leave it
  out to start empty. `--lang zh-TW` shows the panel's own words in Chinese.

Run it again to update the panel or change `--lang`; it reuses the layout copy. It refuses to replace
a `purpose-tree` mod it did not install, and a data file that is not the demo's: to switch the demo
to the other language, delete the eight demo files first. To go back, pick your old layout in Herdr's
layout picker. Set `HERDR_APP_HOME` to install into another Herdr app folder.

To bring the panel back after Files or Changes took its place: command palette (⇧⌘P), **Purpose tree**.

## Feed it your projects

One file per project, named after it, in `~/.config/herdr-app/purpose-tree/`. Write it from the
project's repo, and again whenever the tasks change (a cron job or your tracker's snapshot step):

```
cd ~/code/shop
node "$PT/../purpose-work/scripts/snapshot.cjs" --out tasks.json
node "$PT/adapters/views/cli/view.cjs" --json --all --tasks tasks.json --checks checks.json \
  > ~/.config/herdr-app/purpose-tree/shop.json
```

`--checks` is the saved output of `purpose-review/scripts/review.cjs --run-checks`; leave it out if
you have none. The panel watches the folder and redraws when a file changes. Remove the demo files
when you add your own.

An optional `projects.json` in the same folder sets, per project, the tab, the color and other names:

```
{ "projects": [ { "slug": "shop", "tab": "personal", "space": "Shop", "color": "ansi4", "aliases": ["Storefront"] } ],
  "tab_names": { "work": "Company" },
  "personal_spaces": ["laptop/"] }
```

- `tab` is `work` (the default) or `personal`.
- `space` names the Herdr space whose color the project takes, when its name differs from the project's.
- `color` (`ansi1`–`ansi6`) is for a project with no space.
- `aliases` are more names a card may call the project by. Case, spaces and punctuation do not matter;
  its slug and `space` always count.
- `tab_names` renames the two tabs.
- `personal_spaces` lists the start of Herdr space ids (`<machine>/` for a remote machine's) that open on
  Personal. Elsewhere the panel opens on Work. Once you pick a tab in a space, that space keeps it.

## What it shows

- **Two tabs**, Work and Personal. A tab's name is red when a card in it waits on you, and then one of its
  projects is red or the list of loose cards at the bottom has one. Clicking a red tab opens it and
  selects the first card from the top, scrolled into view; clicking a tab that is not red only opens it.
- **A row per project**, one open at a time. Drag a row to reorder the tab. The dot is the number of
  open tasks; a ring spins while any is active.
- **Project colors** follow the Spaces sidebar: a project named like a space takes that space's color.
  Others get `color` from `projects.json`, or else a color by the sidebar's rule for a new space (the
  least used among the projects, in palette order), kept for that name from then on.
- **Red**: a task waits on a person (state `waiting`, or an open decision card). When a decision
  card hangs on the task, the purposes above it, the project name and the tab turn red too; a
  `waiting` task with no card reddens only its own row. Clicking a red project, or a purpose, jumps
  to its first red task (else its first active one).
- **Switches**, per project: Fold / Open (list the tasks under every purpose), Near / All (near:
  overdue, due within two working days, active or waiting), Lean / Full (purposes with no tasks too).
- **Tasks**: under their purpose, soonest due first. Overdue dates are red; the next two working days
  are green. A task's date (or the link mark) opens its link; only `https` links are kept.
- **Decision cards** (from [purpose-decide](../../../../purpose-decide/SKILL.md)): under the selected
  task, one button per option with what it costs, then **Other…** and **Details** (asked date, the
  purpose path, the `decide.cjs` command; closed until you open it). The panel writes nothing:
  pressing an option shows the command that records that answer.
- **At the bottom**, two lists, each drawn only when it has something:
  - **Cards not tied to a purpose**: open cards with no task in a tree, under their project's name. A card
    whose project the panel does not know is listed too, in both tabs, so no card goes missing.
  - **Tasks to sort out**, for the open project: tasks that name no purpose, name one that is not in the
    tree, wait on a draft purpose, or whose label and text disagree. Each line says which.

## Cards from other mods

Another Herdr mod can add its own decision cards (for example from a team's board) and decide what a
press does. The panel runs no command and sends no message for them: it draws the cards and passes
each press back. Herdr mods cannot import each other, so the channel is Herdr's shared state
([plugins.js](plugins.js) has the exact shapes):

- The mod writes `shared("purpose-tree.cards")[<mod name>] = { at, seen, cards, notices, error }` and
  refreshes `at` (milliseconds) at least every 30 seconds; an entry older than a minute is ignored.
  A card has `uid`, `title`, `buttons` (`label`, `desc`, `star`) and optionally `id`, `rev` (changes
  whenever what the card says changes), `ticket` (the task it hangs on), `project`, `text`, `reply`
  (show **Other…**), `note`, `details`, `links` (files the panel shows inside the card, read as given:
  the mod decides which files a card may open), `state` (`sent` hides it, `waiting` shows that a reply
  is awaited), `error`, `fallback` (project names to try, in order, when neither `ticket` nor `project`
  places the card) and `unplaced` (`hide` leaves the card out when it fits no project). A notice is one line above the footer with an optional `action` button.
- A press is appended to `shared("purpose-tree.requests")` as `{ seq, at, plugin, uid, rev, button, index }`
  (or `text` for **Other…**, `notice` for a notice's button), then the panel runs `<mod name>.request`,
  which reaches the mod's `nextCommand()`. The mod acts on `button` (the label pressed), refuses a press
  whose `rev` is not the card's current one, sets `seen` to the last `seq` it handled, and updates its cards.
- Until `seen` reaches a press, the panel hides that card, so a second click cannot send it twice. With no
  answer within 5 seconds (the mod is not loaded, or stuck) the card comes back with an error.

The demo data is built by [demo/build.cjs](demo/build.cjs) from real trees and snapshots, so it is
always in the current format.
