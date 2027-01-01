# Purpose tree

A side panel that shows why each part of your projects exists, and the work going on under each reason. Every project is a small tree of purposes; the open tasks hang under the purpose they serve, a ring turns where work is active, and whatever waits on you is red, with the question and its answers right there.

![Purpose tree](preview.png)

The picture shows made-up projects. The trees come from the [Purpose Tree](https://github.com/JavanC/purpose-tree) skills: a mod alone has no data, and until there is some the panel says how to get it.

## What you see

One tab of the side panel, next to Files and Changes, made for a width of about 350px. The background is the theme's `chrome`, corners 10px. Top to bottom:

- **Bar**, 40px. Left: two tabs, Work and Personal, 26px high, 12.5px text, each followed by its number of open tasks in 11px `dim`. The open tab has the `selected` background. Right: three switches, 24px high, 11.5px `dim` text on `hover`; each shows its present state: Fold or Open; Today, Near or All; Lean or Full.
- **Projects**, scrolling. One row each, 28px, name in 13.5px semibold. At most one is open, and its tree goes down from its row.
  - **Purpose**: a 24px row with its id in 12.5px. The selected one and those above it also show their sentence, 12px `muted`.
  - **Dot**, in a 22px column: a 16px disc in the project's color with the number of open tasks below it, white 9.5px semibold. A purpose with no tasks has a 6px `dim` dot and a `muted` name. A planned one has a dashed `muted` ring, a paused one a `#6b7280` disc; both carry a small tag. So does one whose manual check was never run, is overdue or names no reminder.
  - **Lines**, 2px in the project's color, each level 22px further in, the last corner rounded 6px.
  - **Task**: a 6px dot, then id and title in 12px on 17px lines, three at most; at the end its due date in 10px, or a 9px link mark when it has a link and no date. Overdue is `foreground` with only the date in `blocked` (red), due today `foreground`, the next working day `#a6e3a1`, the one after `#3fa55b`, later `#7f849c`. A finished one is struck through.
  - **Decision card**, under the selected task: the panel's background mixed with 20% red, corners 8px. The question in 12.5px semibold, one button per answer that says what it leads to, then Other… on the left and Details on the right.
- **Two lists at the bottom**, each only when it has something: Cards not tied to a purpose, and Tasks to sort out. A 28px head with a red number; open, at most 320px high, scrolling.

A project's color is the one its space has in the Spaces sidebar. One with no space takes the least used of the six space colors and keeps it.

**With no projects** the list is three lines of `muted` 11px text: that there are none yet, the command that installs the skills (`npx skills add JavanC/purpose-tree`), and to type `/pt-plant` in a coding agent. It is never blank.

## How it behaves

- **Agent status**: the panel shows none. Its state is the tasks':
  - active: a ring in `working` turns around the dot of the task (12px, once in 900ms) and of every purpose above it (22px, once in 1200ms);
  - waiting on a person: the task is `blocked` red. With a decision card on it, the purposes above, the project and the tab are red too;
  - idle: no mark. Done today: struck through, not counted.
- **Click a tab**: opens it. A red one also selects its first card and scrolls to it.
- **Click a project's name**: opens it and closes the other. A red project then goes to its next card with each click, and after the last one clears the selection. Its dot opens and closes it.
- **Click a purpose**: selects the first red task under it, else the first active one, else the purpose. Again: clears it. Its dot folds the branch.
- **Click a task**: selects it and shows its cards. Its date, or the link mark, opens the link in the browser.
- **With a selection**, white marks run along the lines from the root to it, 80ms a step. Click an empty place to clear it.
- **Click an answer**: it is recorded in the project's repo, the agents there are told, and the card goes away. When that fails the card stays, with the reason in `blocked`. Other… opens a text field; Enter does the same with your words. For a project `/pt-plant` did not connect, a line at the bottom shows the command that records the answer, and nothing is changed.
- **Answered, not taken yet**: one line per card at the bottom, 11px `muted`, four at most, until an agent takes the answer. A click tells the agents again.
- **Talk and Back**: a task or a card whose data names an agent that is open has a Talk button: 11px on `hover`, before the task's date, or left of Details. A click goes to that agent. While another agent than the one the data names as `back` is in front, the bar has a Back button after the tabs, in the same style as Talk. With no `talk.json` both only focus the agent.
- **Drag a project's row** (more than 4px) to reorder the tab: it turns half transparent and a 2px `accent` line shows where it goes.
- **Switches**, one setting for both tabs and all projects, kept per Herdr space with the purposes folded there: Fold or Open the tasks of every purpose; one button goes Today, Near, All, and starts at Near: Near shows what is overdue, due within two working days, active, waiting or finished today, Today the same with due dates only up to today, All every task; Lean leaves out purposes with no tasks.
- The panel redraws when a data file changes. A file that breaks keeps its last good tree, with a line that says so.
- Keys: none bound. `purpose-tree.back` is Back, for a line in `keys.json`. The command palette has **Purpose tree**, which brings the panel to the front.

## Built from

- One mod, `mods/purpose-tree/`: `main.js` (the view), `logic.js` (rows, colors, what a click selects), `view-data.js` (reads the data), `today.js` (dates, tabs), `plugins.js` (cards from other mods), `talk.js` (Talk and Back), `words.js` (English and Traditional Chinese), `ring.svg`, `link.svg`.
- `mod.json` places it nowhere. Put this block in a layout, in the stack `panel-body`:

  ```json
  { "id": "purpose-tree", "type": "block", "content": { "mod": "purpose-tree", "props": {} } }
  ```

  The skill's `install.cjs` does that, and `/pt-plant` runs it for you.
- Props: `lang` (`en`, or `zh-TW`) and `dir` (another data folder). The others in the code are for taking pictures.
- From `herdr`: `View`, `theme`, `props`, `home`, `appHome`, `readTextFile`, `watchFolder`, `exec`, `spaces`, `shared` and `setShared` (the sidebar's `space.colors`; the cards of other mods), `run` (wakes the mod whose card was pressed; focuses an agent), `agents` (which addresses are open), `focused` (which one is in front), `nextCommand` (the key command); an older Herdr without any of the last three draws no Talk or Back, and the rest works as before. `localStorage` keeps what is open, the order and the colors.
- **Programs it runs**: `ls`, to list its data folder, and `open`, with a task's `https` link when you click it. When you answer a card or click an answered one: `node` with two scripts of the skill, `decide.cjs` (records the answer in the repo, then runs the program you set in `~/.config/purpose-tree/notify.json`) and `refresh.cjs` (writes the data file again). The paths come from the file `/pt-plant` wrote in your home folder, never from the data. For Talk and Back, the program you name in `~/.config/purpose-tree/talk.json`, if you made that file; it gets the agent's address and the task's title. Nothing else; no shell, and it uses no network itself.
- **Files it reads outside its own folder**: `~/.config/herdr-app/purpose-tree/*.json`, one per project, written by the skill's `view.cjs --json --all`, and `projects.json` there (tabs, colors, names; optional). `~/.config/purpose-tree/panel/<project>.json`, when you answer: where the repo and the skill are. `~/.config/purpose-tree/talk.json`, on Talk or Back. When another mod gives a card with links to files, it reads the file you click. It writes no file.
- Art: its two icons, and Herdr's own `mods/workspace-chrome/spinner.svg` for the ring of a task.

## Watch out

- The data does not come with the mod. `/pt-plant` sets up a job that writes it every 15 minutes; the job belongs to the skill, not to this mod.
- The folder may not exist yet: `watchFolder` throws then. Wait 5 seconds and look again, so the first project shows up without a restart.
- The palette entry selects the block in `panel-body`; in a layout without it, it does nothing. Herdr's own layouts are read-only: copy one first.
- `open` is the macOS command. Where there is none, a click on a date does nothing.
- Read each file as untrusted: a link that is not `https` is dropped, and a broken file must not take the other projects down.
- A row that stops a click from going further also stops the mouse-up that ends a drag. Clear the drag in the row's own click.
- `scroll_to_item` finds only direct children of the scrolling list, so the open project is cut in three at the selected row.
- `dim` text on a light theme is below 3:1. Use `muted` for names.

## Done when

- `herdr-app check mods/purpose-tree` reports no problem.
- With no data folder, the panel shows the three lines of the empty state, with the install command and `/pt-plant`. When a first file is written there, its project appears within 10 seconds, with no restart.
- With the demo data (`install.cjs --demo en`), Work shows Cabin in red, and one click on its name selects `CB-14` and shows its card with two answers.
- With the demo data, a click on an answer shows a command and changes no file. In a project `/pt-plant` connected, it writes the answer to `purpose-tree.work.yaml`, and the card becomes a line at the bottom.
- Fold, Near and Lean say the same in the other tab and in every project, and the trees match them. Another space keeps its own. All are the same after a restart.
- With one data file cut in half, that project says so and the others still draw.
