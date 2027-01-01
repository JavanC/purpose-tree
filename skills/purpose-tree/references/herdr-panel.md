# The Herdr side panel: what everything on it means

For an agent whose user asks about the panel.

**How to answer.** Use the user's language. Answer only the thing they asked about, in one or two sentences. Do not paste
this file, a table from it, or a tour of the panel. Name things with the words on the user's own screen: the panel has
an English and a Chinese version, listed below. If you cannot tell which one they have, use the one in the language they write.

## Words on the screen

| English | 繁體中文 | What it is |
|---|---|---|
| **Work**, **Personal** | **工作**, **個人** | The two tabs. `projects.json` can rename them. |
| **Fold** / **Open** | **折疊** / **展開** | First button: are tasks listed. |
| **Today** / **Near** / **All** | **今日** / **近期** / **全期** | Second button: which tasks are listed. |
| **Lean** / **Full** | **分枝** / **全樹** | Third button: which purposes are listed. |
| **Paused**, **Planned** | **暫停**, **計畫** | Tag after a purpose. |
| **Never run**, **Check overdue**, **No reminder** | **從沒跑過**, **檢查逾期**, **沒寫誰提醒** | Tag after a purpose or a project's name ([below](#what-do-the-tags-about-a-check-mean)). |
| **Other…**, **Details** | **其他…**, **細節** | On a decision card. |
| **Talk** | **去談** | On a task or a card: goes to the agent that is on it. Only while that agent is open. |
| **Back** | **回主管** | Next to the tabs, while another agent is in front: returns. |
| **Could not go there: …** | **沒有切過去：…** | A line near the bottom: the program named for Talk failed; the line says why. |
| **Other thoughts, Enter to send** | **其他想法，Enter 送出** | In the text box that **Other…** opens. |
| **Record the answer: …** | **記下答案：…** | The command that records the answer, when the panel cannot do it itself. |
| **… answered: …, waiting for an agent to take it** | **… 已答：…，等接手** | A line near the bottom: a card you answered, until an agent takes the answer. |
| **Tell the agent again** | **再通知一次** | At the end of that line. |
| **… more waiting to be taken** | **還有 … 題等接手** | Under those lines, when there are more than four. |
| **asked …**, **purpose: …** | **… 提問**, **目的：…** | In **Details**: the date, and the path of purposes. |
| **Cards not tied to a purpose** | **沒掛到目的的卡** | List at the bottom. |
| **No project** | **沒寫專案** | In that list: cards that name no project. |
| **Tasks to sort out** | **目的要整理的票** | List at the bottom. |
| **No purpose** | **未標目的** | In that list: the task names no purpose. |
| **names …, which is not in the tree** | **寫的目的 … 不在樹上** | In that list: the task names a purpose the tree does not have. |
| **Unknown node** | **節點不存在** | The same, when the name is not known. |
| **Needs new purpose** | **需要新目的** | In that list: the task waits on a draft purpose. |
| **label …, text says … (the label wins)** | **標籤 …，描述寫 …（以標籤為準）** | In that list: the task's label and text name different purposes. |
| **No purpose, on purpose** | **刻意不掛目的的票** | List at the bottom. |

## Why is this red?

| What is red | Why | What a click does |
|---|---|---|
| Task name and its dot | The task waits for an answer: its state is `waiting`, or it has a decision card. | Selects the task; its cards open under it. |
| Purpose name | A task under it has a decision card. | Selects the first task under it that waits. |
| Project name | The project has a decision card, in its tree or in the list at the bottom. | Goes to a card. Each click goes to the next one; after the last, the selection clears. |
| Tab name | A project in the tab is red, or a card at the bottom belongs to no project. | Opens the tab and goes to its first card. |
| Date | Overdue. It does not mean that someone has to answer. | Opens the task's link. |
| Number at the bottom | How many are in that list. Always red. | Opens or folds the list. |
| Title of a decision card | Always red. | |
| Line under a project's name | The project's file is broken; the line says how. | |
| Line near the bottom | A message ([below](#messages)). | Only its button, if it has one. |

- A `waiting` task with no card is red alone: the purpose, project and tab above it stay as they are. So a red project
  always has a card, and clicking its name goes to it.
- An overdue task has a red date, not a red name.
- "Which card is it?" Tell them to click the red name. Or look yourself: the open cards are under `decisions` in
  `~/.config/herdr-app/purpose-tree/<project>.json`. Cards from another mod are not in that file.

## What is the number? The turning ring? The dot?

| On the panel | Meaning |
|---|---|
| Number in a project's or purpose's dot | Open tasks listed there and below. With **Near** or **Today** on, the tasks it hides are not counted. |
| Grey number after a tab's name | Open tasks listed in all projects of the tab. No number means 0. It changes with **Today / Near / All**. |
| Turning ring around a dot | Someone is working on a task there or below. |
| Ring in place of a task's dot | Someone is working on this task. A red ring: it waits for an answer too. |
| Small dot in the project's color, no number | A project with no open task listed. With **Near** or **Today** on, there may still be later ones. |
| Small grey dot | On a purpose: no open task is listed here or below. On a project: its file cannot be read, or its top purpose is paused. |
| Grey dot with a number | A **Paused** purpose that still has open tasks. Its ring is grey too. |
| Dashed circle | A **Planned** purpose: not started. A number in it counts its open tasks. |

A task counts as worked on when its state is `active`, unless the data says otherwise with `working`. Finished tasks are never counted.

## What do the three buttons do? Where did my tasks go?

**The word on a button is how it is now**; pressing it switches to the next word (the second button goes **Today**, **Near**, **All**, and back). The buttons change every project
in both tabs, and each Herdr space remembers its own, with the purposes you folded there. They start as **Fold**, **Near**, **Lean**. They are not there when no project is open or its data cannot be read.

| It says | What the panel shows now |
|---|---|
| **Fold** | Purposes without their tasks. Only the purpose that is selected, or whose task is selected, lists them. |
| **Open** | Tasks under every purpose that has some. |
| **Near** | Only tasks that are overdue, due today or within the next two working days, started, waiting for an answer, or finished today. Others, also those with no date, are hidden and not counted. |
| **Today** | As **Near**, but of the dated tasks only those that are overdue or due today. |
| **All** | Every task. |
| **Lean** | Only purposes with open tasks listed, and the ones above them. |
| **Full** | The whole tree, with purposes that have no tasks. |

A missing task is most often hidden by **Near** or **Today** (press until it says **All**) or by **Fold** (it becomes **Open**).
With **Lean** on, the first click on the dot of a purpose lists the hidden ones under it; the next one folds. For the first level, press it: **Full**.

## What do the colors of task names and dates mean?

Working days are Monday to Friday; holidays are not known. In a light theme, white text is dark.

| On the panel | Meaning |
|---|---|
| Red name | Waits for an answer, whatever the date. |
| White name | Due today or overdue. |
| Light green name | Due on the next working day. |
| Dark green name | Due on the working day after that. |
| Grey name | Any other due date (also a weekend), or none. |
| Grey name, struck through | Finished today. Not counted. |
| Red date | Overdue. |
| Grey date | Any other due date. A green name's date is grey too. |
| Small link mark in place of a date | The task has a link, and no due date or it is finished. |
| Card numbers before the name: `D-7 CB-14 Show the price` | Cards of another mod wait on this task. Shown while the task is not selected. |

Order: soonest due first, then those with no date, then finished ones. Purposes come before the tasks of the purpose above them.
A very long number in a task's id is shortened to its last digits.

## What does grey, dashed or moving mean?

| On the panel | Meaning |
|---|---|
| Grey purpose name | No open task is listed under it, or it is **Paused** or **Planned**. |
| Grey background | What is selected. Clicking the empty space clears it. |
| Grey text under a purpose | Its description. |
| White dashes moving along the lines | The path from the project down to what is selected. Each purpose on it shows its description. |
| Grey line above the tree, or under a project's name | A message ([below](#messages)). |

## What do the tags about a check mean?

Some purposes have a check that only a person can run. A tag says what is left to do about it.

| Tag | Meaning |
|---|---|
| **Never run** | Nobody has run the check yet. |
| **Check overdue** | It was last run longer ago than the tree allows. |
| **No reminder** | The tree does not say what gets the check run (`reminded_by`). |

No tag does not mean that all is well: the panel does not show the checks a machine runs. Those are in the terminal view.
With **Lean** on, a purpose with no open task is not listed, and neither is its tag.

## Why does a project have this color?

The color of the dot and the lines says which project it is, not how it is doing. A project with a space of the same
name in Herdr's Spaces sidebar takes that space's color. Others take `color` from [`projects.json`](#tabs-colors-and-names-projectsjson),
or else a color by the sidebar's rule for a new space (the least used among the projects, in palette order), kept for that name from then on.

## Decision cards: what happens when I press an option?

**The answer is recorded at once**, in the project's `purpose-tree.work.yaml`, and the agents Herdr has open in that repo are told.
The card goes away, and a line near the bottom says that it waits for an agent to take it. Once one has, that line goes away at the
next run of the [background job](#the-background-job), up to 15 minutes later, or when it is clicked.
A card opens under its task when the task is selected. [purpose-decide](../../purpose-decide/SKILL.md) makes the cards: if the
user tells you their choice, record it with its `decide.cjs`.

| On the card | Meaning | What a click does |
|---|---|---|
| Red title | The card's number and the question. | |
| A button per option | The choice, then what it costs. | Records this answer and tells the agents. |
| **Other…** | None of the options fits. | Opens a text box. Enter records that text as the answer. |
| **Details ▸** | The date it was asked, and the path of purposes. Closed at first. | Opens or closes them. |

- When it could not be recorded, the card stays, with the reason on it. Press again.
- **Pressed the wrong one?** `decide.cjs answer --id D-7 --choice B --change` replaces it, and the agents are told again.
- "Waiting for an agent to take it" stays when nobody is there to read the message: no agent is open in that repo, or it waits at
  a dialog. The answer is safe. Click the line to tell them again, or tell the agent yourself.
- The panel shows the command, and records nothing, for a project that `/pt-plant` did not connect to the panel (its file is
  written by something else). Run that command in the repo.
- A card from [another mod](#cards-from-other-mods) looks the same, but a press goes to that mod, and the card is hidden while the
  mod handles it. An option in another text color is the one the mod marks with a star; **Details** can hold files to open.

## The two lists at the bottom

Each is there only when it has something. Clicking the title opens or folds it.

| Title | What is in it | Clicking a row |
|---|---|---|
| **Cards not tied to a purpose** | Open cards in this tab with no unfinished task in a tree, under their project's name: the card names no task, or its task is finished. A card whose project the panel does not know is listed too, in both tabs, so no card goes missing. Open at first. | The card is answered right there. |
| **Tasks to sort out** | Tasks of the open project that name no purpose, name one that is not in the tree, wait on a draft purpose, or whose label and text disagree. Folded at first. | Opens the task's link. |
| **No purpose, on purpose** | Tasks of the open project marked `none`: a person said they serve no purpose of the tree. Nothing to do, so the number is gray. Folded at first. | Opens the task's link. |

## What does a click do?

| Click | What happens |
|---|---|
| Tab | Opens it. A red one also selects its first card from the top and scrolls to it. |
| Project's dot | Opens or folds the project. One project is open at a time. |
| Project's name, folded | Opens it. Red: goes to the first card. Ring turning: selects the first task that waits, or else the first being worked on. |
| Project's name, open and red | Goes to the next card: first the tasks with a card, from the top of the tree, then its cards in the list at the bottom (which opens, scrolls to the card and outlines it). The click after the last one clears the selection, and the next starts over. A click that opened the project was the first step. |
| Project's name, open and not red | Selects the first task that waits, or else the first being worked on, or else shows the project's purpose. |
| Purpose's name | Selects the first task under it that waits, or else the first being worked on. With neither, selects the purpose, shows its description and lists its tasks. Again: clears. |
| Purpose's dot | Folds or unfolds the purposes below, if it has any. |
| Task's name or dot | Selects it and opens its cards. Again: clears. |
| Task's date or link mark | Opens the task's link. Only `https` links are kept. |
| Line of an answered card | Tells the agents again. |
| Empty space | Clears the selection. |
| Dragging a project's row | Changes the order. |

## Messages

`…` stands for a name, an id or a number.

| English | 繁體中文 | Meaning, and what to do |
|---|---|---|
| No projects yet. In your project's folder: … | 還沒有專案。在你的專案資料夾裡：… | The data folder is empty. Run `/pt-plant` in a project. |
| No data yet: write view.cjs --json --all output into this folder | 目的樹資料還沒產生：用 view.cjs --json --all 寫進這個資料夾 | The project's file is not there or cannot be read. See [the project's file](#the-projects-file). |
| ….json is missing or broken: showing the last good copy until it is written again | ….json 讀不到或壞了，先顯示上一份；下次寫入後會自動恢復 | The tree shown is an older copy. Write the file again. |
| ….json: …; it recovers when the file is written again | ….json：…；下次寫入後會自動恢復 | The file is broken, and there is no older copy. The next four say how. |
| The data is not valid JSON | 目的樹資料格式壞了 | Write the file again. |
| Not a view json (view.cjs --json) | 目的樹資料格式不認得（要 view.cjs --json 的輸出） | Something else was written into the file. |
| The tree has no nodes | 目的樹資料沒有節點 | Check `purpose-tree.yaml`, then write the file again. |
| Not a view json: it needs exactly one root | 目的樹資料格式不認得（要剛好一個根） | The same. |
| The data is from a newer version, and some of it may not show: update the skills, then run /pt-plant again | 資料來自比較新的版本，有些內容可能沒顯示：請更新 skills，再跑一次 /pt-plant | As it says. |
| Unknown state "…", shown as idle: … | 不認得的狀態「…」，先當成 idle：… | The snapshot has a task state the panel does not know. Those tasks are shown as not started. |
| Recording the answer… | 正在記下答案… | Wait. |
| Not recorded: … | 沒有記下：… | On the card, with the reason. The card is as it was: press again once the reason is gone. |
| It may not be recorded: press again | 不確定有沒有記下，請再按一次 | It took too long to know. Pressing the same answer twice records it once. |
| Recorded, but this panel was not updated: … | 已記下，但畫面沒有更新：… | The answer is in the file; only the card is still drawn. The next run of the [background job](#the-background-job) takes it away. |
| run /pt-plant again in this project | 請在這個專案重跑 /pt-plant | After "Not recorded", "not updated" or "not told". The skills, Node or the repo were moved, or an earlier version connected this project. |
| Telling the agent… | 通知中… | Wait. |
| The agent was told | 已通知 agent | The message is in its terminal. It has not taken the answer yet. |
| The agent was not told: … | 沒有通知到：… | The answer is recorded. Click the line to try again. |
| It is not known whether the agent was told | 不確定有沒有通知到 | It took too long to know. The answer is recorded. Look at the agent before clicking the line to tell it again. |
| Nothing is set to tell the agent: run /pt-plant again | 還沒設定通知：再跑一次 /pt-plant | The answer is recorded. `/pt-plant` sets the program that tells the agents ([below](#telling-the-agents)). |
| … file(s) cannot be read, and their decision cards are left out: have an agent run decide.cjs list to see why | 有 … 個檔案讀不到，裡面的決策卡沒有列出：請 agent 跑 decide.cjs list 看原因 | Often a merge conflict left in `purpose-tree.work.yaml`. `decide.cjs list` names each file. |
| This question is gone | 這題已經不在了 | The card was answered or removed while the user was typing. |
| … did not answer; press again | … 沒有回應，請再按一次 | The mod that made the card is not loaded, or stuck. |
| Waiting for reply… | 等回覆… | The mod that made the card waits for an answer from elsewhere. |
| Loading… | 讀取中… | Wait. |
| …first … of … lines | …只顯示前 … 行，共 … 行 | A long file inside a card is cut. |
| Reading timed out: close and click again to retry | 讀取逾時，收起再點一次可重試 | A file inside a card. |
| File not found | 找不到這個檔案 | A file inside a card. |
| Cannot read this file | 讀不到這個檔案 | A file inside a card. |

Any other red line near the bottom was written by another mod.

## Tabs, colors and names: `projects.json`

An optional `projects.json` in `~/.config/herdr-app/purpose-tree/` sets, per project, the tab, the color and other names:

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

## The project's file

The panel reads one file per project, `~/.config/herdr-app/purpose-tree/<name>.json`: the output of `view.cjs --json --all`, which
joins the tree, the task snapshot, the check results and the decision cards ([contract](contract.md)). It never calls a
tracker. It watches the folder and redraws when a file changes.

An answer is recorded by `decide.cjs`, which the panel runs in the project's repo; then it has the file written again, with the
last tasks. Which program that is, and in which folder, it reads only from `~/.config/purpose-tree/panel/<name>.json`, which
`/pt-plant` writes: never from the project's file, and never from a repo. No shell is involved, so no text of a card can run.

The commands that write the file are in the [README](../adapters/views/herdr/README.md#feed-it-your-projects); a cron job or the tracker's
snapshot step can run them. `view.cjs` also takes `--checks checks.json`, the saved output of
`purpose-review/scripts/review.cjs --run-checks`; the panel does not show check results.

## The background job

`/pt-plant` adds one job per project, which runs [refresh.cjs](../adapters/views/herdr/refresh.cjs) (the README's two commands)
every 15 minutes. `<name>` is the repo's folder name, or another the user chose.

- macOS: the LaunchAgent `~/Library/LaunchAgents/purpose-tree.<name>.plist`. To stop it:
  `launchctl bootout gui/$(id -u)/purpose-tree.<name>`, then delete that file.
- Elsewhere: it gives the line to add with `crontab -e`; remove that line to stop it.
- The job reads the key from the login shell's profile (`~/.zshenv` for zsh, `~/.bash_profile` for bash), not
  from `~/.zshrc`. Without a key the panel shows the tree with no tasks. Errors go to
  `~/.config/purpose-tree/panel/<name>.log`.
- After an update of the skills, `/pt-plant` replaces the panel's own files and leaves the layouts alone.
- It leaves a job file the user changed, and a data file it did not write. When a job of the user's own already writes
  this project's data, it uses that and adds none.
- To let `/pt-plant` forget the project, also delete `~/.config/purpose-tree/panel/<name>.json` and the project's data file.

## Telling the agents

`/pt-plant` writes `~/.config/purpose-tree/notify.json` along with the panel. It names
[notify-herdr.cjs](../../purpose-decide/scripts/notify-herdr.cjs), which runs after an answer is recorded and types one line into
the terminals of the agents in that repo: the card's number and how to take the answer, never a word of the card.

- It goes to the agents in the working folder (git worktree) that has the card; with none there, to those in the repo's other
  folders. Only on this machine, never to a terminal without an agent, and not to one that waits at a dialog.
- To stop it, delete that file. `/pt-plant` offers it again. To use a program of your own, name it there
  ([contract](contract.md#telling-the-agent)): `/pt-plant` leaves that alone.
- An agent that was not there to be told can still find out: `/pt-plant` can add a hook that names the answers nobody has taken
  as a Claude Code session starts in the repo, and purpose-work says it as work starts.

## The installer

[`install.cjs`](../adapters/views/herdr/install.cjs) copies the panel to `~/.config/herdr-app/mods/purpose-tree` and adds it to the side
panel. Herdr's own layouts are read-only, so the shown layout is copied first (`main` becomes `main-purpose-tree`) and Herdr switches to the copy.

- Run again, it updates the panel and reuses the layout copy. `--lang zh-TW` is needed every time; without it the words are English.
- It takes over a copy of this panel that came from Herdr's Gallery.
- It refuses to replace another mod named `purpose-tree`, and a data file that is not the demo's: to switch the demo to
  the other language, delete the eight demo files first.
- `HERDR_APP_HOME` installs into another Herdr app folder.
- The demo data is built by [demo/build.cjs](../adapters/views/herdr/demo/build.cjs) from real trees and snapshots, so it is always in the current format.

## Cards from other mods

Another Herdr mod can add its own decision cards (for example from a team's board) and decide what a
press does. The panel runs no command and sends no message for them: it draws the cards and passes
each press back. Herdr mods cannot import each other, so the channel is Herdr's shared state
([plugins.js](../adapters/views/herdr/mods/purpose-tree/plugins.js) has the exact shapes):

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
