**Language:** [English](README.md) | [繁體中文](README.zh-TW.md)

# herdr view

A Herdr side panel: each project's purpose tree, the work under each purpose, and
the decision cards waiting on a person, next to the agents doing that work.

| English | 繁體中文 |
|---|---|
| ![The panel in English, demo data](preview.png) | ![The panel in Chinese, demo data](../../../../../docs/images/purpose-tree-herdr-zh-TW.png) |

In these pictures the overdue task `CB-15` has a red name. That was an earlier version: now only its date is red.

## How to read the panel

The short version: a **red name** waits for a person's answer, a **red date** is overdue, a **turning ring** is being
worked on, and the **number** in a dot counts open tasks. The colors of the dots only tell projects apart.

### Tabs

| You see | It means | Click it |
|---|---|---|
| **Work**, **Personal** | Two groups of projects. The tab with a background is the open one. | Opens that tab. |
| Red tab name | A decision card in this tab waits for an answer. | Opens the tab, selects the first card from the top and scrolls to it. |
| Grey number after the name | Open tasks listed in all projects of this tab. It changes with **Near / All**. No number means 0. | Same as the tab. |

### Project rows

One project is open at a time. Drag a row to change the order.

| You see | It means | Click it |
|---|---|---|
| Number in the dot | Open tasks listed in this project. With **Near** on, later tasks are not counted. | Opens or folds the project. |
| Ring turning around the dot | Someone is working on a task in this project. | Same. |
| Small dot, no number | No open task is listed now. With **Near** on, there may still be later ones. | Same. |
| Small grey dot | The project's file cannot be read, or its top purpose is paused. | Same. When the file is the reason, an open project says so under its name. |
| Color of the dot and the lines | Which project it is, not how it is doing. A project with a space of the same name in Herdr's Spaces sidebar has that space's color. | |
| Project name | Red: a decision card waits here. | Folded, red: opens it and goes to the first card.<br>Folded, not red: opens it. If its ring turns, the first task that waits, or else the first being worked on, is selected too.<br>Open and red: goes to the next card.<br>Open, not red: selects the first task that waits, or else the first being worked on, or else shows the project's purpose. |

### Purposes in the tree

| You see | It means | Click it |
|---|---|---|
| Purpose name | One purpose of the project. | Selects the first task under it that waits, or else the first being worked on. With neither, selects the purpose, shows its description and lists its tasks. Click again to clear. |
| Number in the dot, or a ring | Open tasks listed under this purpose and the ones below it. The ring means one of them is being worked on. | Folds or unfolds the purposes below, if it has any. |
| Small grey dot | No open task is listed here or below. | Same. |
| Dashed circle, tag **Planned** | A purpose that is planned and not started. | Same. |
| Grey dot with a number, tag **Paused** | A paused purpose that still has open tasks. Its ring is grey too. | Same. |
| Grey background | What you selected. | Click the empty space to clear it. |
| White dashes moving along the lines | The path from the project down to what you selected. Each purpose on it shows its description. | |

### The three buttons, top right

**The word on a button is how it is now.** Press it to switch to the other word. The buttons change the open project only, and each project remembers its own. They start as **Fold**, **Near**, **Lean**.

| It says | What the panel shows now | Press it |
|---|---|---|
| **Fold** | Purposes without their tasks. Only the purpose you selected, or whose task you selected, lists them. | Becomes **Open** |
| **Open** | Tasks under every purpose that has some. | Becomes **Fold** |
| **Near** | Only tasks that are overdue, due today or within the next two working days, started, waiting for an answer, or finished today. Other tasks, also those with no date, are hidden and not counted. | Becomes **All** |
| **All** | Every task. | Becomes **Near** |
| **Lean** | Only purposes with open tasks listed, and the ones above them. | Becomes **Full** |
| **Full** | The whole tree, with purposes that have no tasks. | Becomes **Lean** |

### Red

| What is red | It means | Click it |
|---|---|---|
| Task name and its dot | The task waits for an answer: its state is `waiting`, or it has a decision card. | Selects the task. Its cards open under it. |
| Purpose name | A task under it has a decision card. | Selects the first task under it that waits. |
| Project name | The project has a decision card, in its tree or in the list at the bottom. | Goes to a card. Each click goes to the next one; after the last, the selection clears. |
| Tab name | A project in the tab is red, or a card at the bottom belongs to no project. | Goes to the first card. |
| Date | Overdue. It does not mean that someone has to answer. | Opens the task's link. |
| Number at the bottom | How many are in that list. | Opens or folds the list. |
| Line under a project's name | The project's file is broken. The line says how. | |
| Line near the bottom | A message: another mod says something or did not answer, or the question you answered is gone. | Only its button, if it has one. |

A `waiting` task with no card is red alone: the purpose, project and tab above it stay as they are.

### Task names and dates

Working days are Monday to Friday; holidays are not known. In a light theme, white text is dark.

| You see | It means | Click it |
|---|---|---|
| Red date | Overdue. | Opens the task's link, if it has one. |
| Grey date | Any other due date. | Same. |
| Small link mark in place of a date | The task has a link, and no due date or it is finished. | Opens the task's link. |
| White name | Due today or overdue. | Selects the task; click again to clear. |
| Light green name | Due on the next working day. | Same. |
| Dark green name | Due on the working day after that. | Same. |
| Grey name | Any other due date, or none. | Same. |
| Grey name, struck through | Finished today. Not counted. | Same. |
| Red name | Waits for an answer, whatever the date. | Same. |
| Ring in place of the task's dot | Someone is working on it. A red ring: it waits for an answer too. | Same. |

### Grey and dashed

| You see | It means |
|---|---|
| Grey purpose name | No open task is listed under it, or it is **Paused** or **Planned**. |
| Dashed circle | A **Planned** purpose. A number in it counts its open tasks. |
| Grey task name | Not due in the next two working days, or no due date. Struck through: finished today. |
| Grey text under a purpose | Its description. |
| Grey line above the tree, or under a project's name | There is no data yet, the project's file could not be read and an older copy is shown, the file is from a newer version, or a task has a state the panel does not know. The line says which. |

### Decision cards

[purpose-decide](../../../../purpose-decide/SKILL.md) makes the cards. A card opens under its task when you select the
task. The panel does not record your answer: it shows you the command that does.

| You see | It means | Click it |
|---|---|---|
| Red title | The card's number and the question. | |
| A button per option | The choice, then what it costs. | Shows the command that records this answer, near the bottom of the panel. Click the command to hide it. |
| **Other…** | None of the options fits. | Opens a text box. Press Enter to get the command with your text in it. |
| **Details ▸** | The date it was asked, the path of purposes, and the `decide.cjs` command that records the answer. Closed until you open it. | Opens or closes them. |

Cards from [another mod](#cards-from-other-mods) look the same, but a press goes to that mod, and the card is hidden while the mod handles it.
In those cards an option in another text color is the one the mod marks with a star, and **Details** can hold files to open.

### The two lists at the bottom

Each is there only when it has something. Click its title to open or fold it.

| Title | What is in it | Click a row |
|---|---|---|
| **Cards not tied to a purpose** | Open cards in this tab with no unfinished task in a tree, under their project's name. It starts open. | Answer the card right there. |
| **Tasks to sort out** | Tasks of the open project that name no purpose, name one that is not in the tree, wait on a draft purpose, or whose label and text disagree. Each line says which. It starts folded. | Opens the task's link. |

## Install

`/pt-plant` installs the panel and keeps your project's data fresh ("Kept fresh by /pt-plant", below). By hand,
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

Run it again to update the panel or change `--lang`; it reuses the layout copy. It takes over a
copy of this panel that came from Herdr's Gallery. It refuses to replace another mod named `purpose-tree`, and a data file that is not the demo's: to switch the demo
to the other language, delete the eight demo files first. To go back, pick your old layout in Herdr's
layout picker. Set `HERDR_APP_HOME` to install into another Herdr app folder.

To bring the panel back after Files or Changes took its place: command palette (⇧⌘P), **Purpose tree**.

## Feed it your projects

It reads one file per project: the output of `view.cjs --json --all`, which joins the tree, the task
snapshot, the check results and the open decision cards ([contract](../../../references/contract.md)).
It never calls a tracker, and it writes nothing for these cards (it only keeps its own view state).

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

**Kept fresh by /pt-plant.** It adds one background job per project, which runs [refresh.cjs](refresh.cjs) (the
two commands above, without `--checks`) every 15 minutes. `<name>` is the repo's folder name, or another you choose.

- macOS: the LaunchAgent `~/Library/LaunchAgents/purpose-tree.<name>.plist`. To stop it:
  `launchctl bootout gui/$(id -u)/purpose-tree.<name>`, then delete that file.
- Elsewhere: it gives you the line to add with `crontab -e`.
- The job reads your key from your login shell's profile (`~/.zshenv` for zsh, `~/.bash_profile` for bash), not
  from `~/.zshrc`. Without a key the panel shows the tree with no tasks. Errors go to
  `~/.config/purpose-tree/panel/<name>.log`.
- After an update of the skills, `/pt-plant` replaces the panel's own files and leaves your layouts alone.
- It leaves a job file you changed, and a data file it did not write. When a job of your own already writes
  this project's data, it uses that and adds none.
- To let `/pt-plant` forget the project, also delete `~/.config/purpose-tree/panel/<name>.json` and the project's data file.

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

## More about the panel

- **Clicking through a red project**: first its tasks with a card, from the top of the tree, then its cards in the
  list at the bottom (which opens and scrolls to the card, and outlines it). The click after the last one clears the
  selection, and the next starts over. A click that opens a folded project is the first step. The dot still folds an
  open project.
- **Project colors**: a project named like a space takes that space's color. Others get `color` from
  `projects.json`, or else a color by the sidebar's rule for a new space (the least used among the projects, in
  palette order), kept for that name from then on.
- **Order of tasks**: soonest due first, then those with no date, then finished ones. Purposes come before the
  tasks of the purpose above them.
- **Links**: only `https` links are kept.
- **Card numbers before a task's name**: when cards of [another mod](#cards-from-other-mods) wait on a task that is
  not selected, their numbers (`id`) come before its name: `D-7 CB-14 Show the price`.
- **Cards of a finished task** move to the list at the bottom. A card whose project the panel does not know is listed
  there too, in both tabs, so no card goes missing.
- **Purposes hidden by Lean**: the first click on the dot above them lists them all; the next one folds.

## Cards from other mods

Another Herdr mod can add its own decision cards (for example from a team's board) and decide what a
press does. The panel runs no command and sends no message for them: it draws the cards and passes
each press back. Herdr mods cannot import each other, so the channel is Herdr's shared state
([plugins.js](mods/purpose-tree/plugins.js) has the exact shapes):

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
