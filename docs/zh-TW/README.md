**語言：** [English](../../README.md) | [繁體中文](README.md) | [简体中文](../zh-CN/README.md)

# 🌳 Purpose Tree（目的樹）

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) [![Node.js](https://img.shields.io/badge/Node.js-18+-green)](https://nodejs.org) [![agentskills.io](https://img.shields.io/badge/agentskills.io-compatible-purple)](https://agentskills.io)

**同時跑好幾個 agent，累的不是某一題很難，是一直切換。**

你切到一個分頁，agent 停在這裡：

```
找不到出版年的書，要排最後，還是不顯示？
```

要回答它，你得先想起來：這是哪個專案？在做什麼功能？當初為了什麼？

有了目的樹，同一個問題長這樣：

```
📚 BookShelf：讀者找得到想看的書        ← 專案
└── 搜尋找得到書                        ← 目的
    └── 依出版年排序                    ← 任務
        └── 沒有出版年的書：排最後，還是不顯示？
```

由上往下讀，讀到問題時，答案通常也有了：目的是「找得到書」，所以不該藏起來。

**人類負責定義目的，其餘就交給 agent 吧！**

Purpose Tree 是一組 agent skill，讓你的 agent 只做有目的的事。它把專案「為了什麼」畫成一棵樹：專案做到哪裡，你看一眼就知道；agent 做的每件事都對得到一個目的，做偏的在動手前就會被攔下來。目的由你決定，agent 只負責提議。

## 這棵樹是什麼

每個專案，就是它的目的。目的往下拆成子目的，子目的還能再拆，一層一層長成一棵樹。最末端的葉子是實作，也就是現在真正在做事的程式和工具。

```
📚 BookShelf（讀書 App）
root：讀者找得到想看的書  ← 專案的目的
├── search_works：搜尋找得到書  ← 子目的
│   └── search.js、搜尋索引  ← 葉子：實作
└── reading_list：書單到哪都一樣
    └── 同步服務
```

- **葉子可以換，目的不變。** 實作換成更好的，上面的目的不用跟著改。
- **整棵樹從上到下都看得到。** 從上往下看，每個目的、靠什麼完成，都在同一個地方。
- **上層目的一改，底下就不用再糾結。** 上層的目的換了，底下的子目的也就不重要了，不必再在上面花力氣。

## 為什麼需要它

AI agent 放著不管，也有代價：

- **越做越偏。** agent 會慢慢做出沒人要的東西。
- **鑽牛角尖。** agent 拿來問你的，常常是無關緊要的細節。

請 agent 幫 BookShelf 加「書評分享」：對不到目的，它會先問你，不會悶頭寫出 300 行沒人用的程式。

## 看整棵樹

![任務工具 → 目的樹與任務 → 畫面](../images/adapters.svg)

兩邊都能換：任務放哪裡，和怎麼看。

| [終端機：`view.cjs`](../../skills/purpose-tree/adapters/views/cli/README.md) | [herdr 面板](../../skills/purpose-tree/adapters/views/herdr/README.zh-TW.md) |
|---|---|
| ![終端機畫面：目的樹，以及每個目的底下的任務、健康檢查、過期資料](../images/view-demo.png) | ![herdr 面板：側邊欄列出專案，展開的那個顯示目的、任務和一張決策卡](../images/purpose-tree-herdr-zh-TW.png) |
| 在終端機印出整棵樹：每個目的底下的任務、健康檢查結果，資料舊了會標出來。跟你的 agent 說「把目的樹印出來」就看得到。 | 樹擺在 agent 旁邊的側欄：每個目的底下有哪些任務、哪些正在進行、哪些在等你決定。 |

## 目的與實作

樹上每個目的，都寫著現在靠哪些實作完成：程式、服務或工具。

開發任何功能之前，先想它服務哪個目的。`/pt-grow` 會把你的想法對到樹上的一個目的，再把任務綁上去；對不到的，先寫成草稿目的等你確認。沒綁目的的任務會單獨列出來，就像上圖的 `T-30`。本來就不該有目的的任務，標成 `none`：它會另外放，之後不再問你。

**「沒寫目的就擋下新任務」只在 Claude Code 有效**，而且只管 Linear、Asana、GitHub 的任務。用別的 agent，或任務放在本機工作檔時，不會擋，只會把它列在上面那一行。

任務可以留在你原本用的工具裡：

| 任務放在 | 目的記在哪 |
|---|---|
| [本機工作檔](../../skills/purpose-work/adapters/trackers/local/README.md) | `purpose-tree.work.yaml`，不用設定 |
| [Linear](../../skills/purpose-work/adapters/trackers/linear/README.md) | 名稱是目的 id 的 label |
| [Asana](../../skills/purpose-work/adapters/trackers/asana/README.md) | 單選 custom field |
| [GitHub Issues](../../skills/purpose-work/adapters/trackers/github/README.md) | 名稱是目的 id 的 label |

`/pt-plant` 在你同意後幫你設定，樹改了也由它同步。要接別的工具或畫面，照[契約](../../skills/purpose-tree/references/contract.md)加一個資料夾。

---

## 如何開始

### 安裝

1. 安裝 skill：

   ```bash
   npx skills add JavanC/purpose-tree          # 這個專案
   npx skills add JavanC/purpose-tree -g       # 所有專案
   ```

2. 在專案的 git repo 裡打開 agent，打 `/pt-plant`。它從你的程式碼擬一棵樹，由你確認。
3. 回答最多四題：任務放哪裡、要不要擋下沒寫目的的新任務、要不要在 agent 開工時提醒還沒接手的答案、要不要裝 [Herdr](https://herdr.dev)（和 agent 一起工作的 app）裡的面板。Linear、Asana 和 GitHub 需要環境變數裡有可寫入的 API key，沒有的話它會告訴你設在哪裡。

動手前會先列出每一項改動給你看，做完逐項檢查。之後隨時可以再打一次 `/pt-plant` 補設定，不會動到樹。

### 使用

第一次打 `/pt-plant`；之後動手前 `/pt-grow`，做完 `/pt-tend`，想整理時 `/pt-prune`（[各自做什麼](#skills)）。

**隱私。** 找重複手動工作的 `purpose-review --sessions` 預設關閉；開了會讀這台電腦上這個 repo 的 Claude Code transcript，只取每個請求的第一行和指令名稱，遮罩後交給 AI 模型。遮罩是照樣式比對，還是可能漏掉密鑰。

### 更新

每次發佈有一個版本號，例如 `v1.0.0`，GitHub、npm 和每個 skill 都用同一個。skills CLI 不會通知你，記得偶爾更新：

```bash
npx skills update -g                                       # 全域安裝；專案內安裝用 -p
grep version: ~/.claude/skills/purpose-tree/SKILL.md       # 你裝的版本；專案內安裝看 .claude/skills/…
```

更新後在專案裡再打一次 `/pt-plant`，面板、gate 和背景工作會一起更新。skill 在專案安裝和全域安裝之間換過位置時也一樣。

想在出新版時收到通知：在 GitHub 對這個 repo 設 **Watch → Custom → Releases**，每則 Release 都會寫改了什麼。

---

## Skills

4 個 `/pt-*` 指令是入口：

| 指令 | 什麼時候用 | 做什麼 |
|---|---|---|
| `/pt-plant` 種樹 | 專案第一次 | 讀程式擬一棵樹給你確認 |
| `/pt-grow <想法>` 生長 | 開工前 | 把想法和任務掛到目的上 |
| `/pt-tend` 照顧 | 做完後 | 讓樹跟上程式 |
| `/pt-prune` 修剪 | 定期 | 找出缺口和過時的地方 |

入口設了 `disable-model-invocation: true`，在 Claude Code 只有你叫得動。積木不一樣：除了被入口叫用，agent 需要時也會自己用。不認這個設定的 agent（例如 Codex）可能連入口都會自己叫。

積木共 6 個：

- **`purpose-tree`**：方法本身，規定目的樹怎麼寫，附 validator 和 `view.cjs`。其他積木都建立在它上面。
- **`purpose-plant`**（`/pt-plant`）：替還沒有目的樹的專案種第一棵樹。空專案先問根目的；既有專案從程式碼擬一棵草稿樹，等你確認。接著照你的選擇設定任務工具、開票檢查和面板。樹壞到解析不了時，也用它重建。
- **`purpose-work`**（`/pt-grow`）：動手前把想法對到目的，寫下它為了什麼、靠什麼觸發、怎麼驗證，做 pre-mortem，再把任務綁上去。工作紀錄存在 `purpose-tree.work.yaml`。
- **`purpose-decide`**：工作卡在要你決定時，出一張決策卡：要決定什麼、每個選項的代價各一行。在對話裡回答，或直接按 Herdr 面板上的卡：答案記進 `purpose-tree.work.yaml`，並通知 Herdr 裡開在這個 repo 的 agent。
- **`purpose-reconcile`**（`/pt-tend`）：收尾時看這次改了哪些程式碼，提議更新目的的實作，也標出沒服務任何目的的改動。沒事要問就不出聲，只印一行摘要；沒有人可問的 agent 會把問題交給派工的人。回答過「目的維持不變」會記住，實作清單再改 3 次才重問。不想逐條核准實作清單的話，在 `~/.config/purpose-tree/reconcile.json` 放 `{"auto_apply": true}`（預設關閉）：agent 直接改 `realized_by`，並告訴你怎麼復原；目的仍然只有你說了才改。
- **`purpose-review`**（`/pt-prune`）：審整棵樹，找出缺口、已經不存在的路徑、太久沒更新的節點、沒過的 health check、更好的做法，以及該拆、該併、該長出子目的的節點。結果是一份由上往下、最多 10 項的清單。草稿轉正，以及新增、修改、刪除目的，也都在這裡做。健康檢查是寫在樹裡的指令：新的或改過的會先列給你看，你同意才跑。

任何一層的目的，都要你確認才會改；AI 只提議實作。你回答過的 review 建議會記在節點的 `reviewed`，同一個建議不會再問第二次。

---

## 最新更新

### v1.2.0

- **健康檢查要先問過你才跑。** 檢查是寫在樹裡的 shell 指令，而樹可能來自別人的 repo。`review.cjs --run-checks` 現在會先列出每一條新的或改過的指令，你同意才跑；清單由 agent 拿給你看。**更新後第一次 review，會把現有的檢查問一次。** 沒有人可問的地方（例如 CI）不會跑，要有人在那台機器上帶 `--approve <code>`；結束碼仍是 0，所以 CI 要把 `needs_approval` 這個狀態當成沒通過。檢查也只拿得到基本的環境變數，需要別的用 `--pass-env` 指名
- **安裝 Herdr 面板只會動它自己的資料夾。** `install.cjs --layout` 只收單純的版面名稱，版面檔是連到別處的連結也會拒絕
- **刻意不掛目的的任務。** 給它標籤或選項 `none`（本機工作檔用 `tasks.cjs bind --intake none`）：開票檢查會放行，也不再列在要整理的任務裡。只有你說了，agent 才會用它
- **終端機畫面看得到沒日期的任務。** 本機工作檔的任務一律顯示；所有任務都沒日期時，全部顯示。跟 agent 說「把目的樹印出來」
- **面板上的「去談」和「回主管」。** 資料裡寫了任務或卡片由哪個 agent 處理時，按一下就切過去，再按一下回來。skill 自己寫的資料不含 agent：怎麼加見[契約](../../skills/purpose-tree/references/contract.md)的「The view json」
- **其他 Herdr mod 的卡片會掛在它寫的目的底下**，條件是它沒有對應到樹上的任務
- **面板自己保持最新**：固定時間更新一次；工作被中斷留下的鎖，五分鐘後失效
- **收工時少問。** 「目的維持不變」會記住；`auto_apply`（預設關閉）讓 agent 不問就更新實作清單（[`purpose-reconcile`](#skills)）
- **少誤報「路徑不存在」。** `，`、`（` 這類全形標點不再算進檔名；實作裡寫在 `外部：` 後面、到下一個分號為止的路徑不查
- **有裝 Herdr 面板的話**，更新後再跑一次 `/pt-plant`：舊面板不會顯示標了 `none` 的任務
- README 寫明開票檢查在哪裡有效：Claude Code，任務放在 Linear、Asana 或 GitHub

### v1.1.0

- **有用面板的人：更新後，每個專案重跑一次 `/pt-plant`。** 還沒跑的專案，面板不會記下答案，只顯示一行指令或提醒你重跑
- **任務來源多了 GitHub Issues**，和 Linear、Asana 並列：用 issue 的標籤寫目的，開票檢查也會看 `gh issue create`
- **在面板上直接回答決策。** 按下選項就記下答案，並通知 Herdr 裡開在這個 repo 的 agent。記不進去時，卡片會留著並寫出原因。`/pt-plant` 也能加一個 Claude Code hook，在 agent 開工時提醒還沒人接手的答案
- **決策卡搬進 `purpose-tree.work.yaml`。** 下一次出卡或回答時會自動搬好，並刪掉 `purpose-tree.decisions.yaml`，兩個檔的改動都要 commit。`decide.cjs flush` 拿掉了。共用同一個 repo 的人請一起更新，v1.0.1 看不到搬過去的卡
- **人工檢查可以寫由誰或什麼提醒。** 寫在 `reminded_by`，沒寫會警告。`last_run: never` 表示還沒有人跑過，和逾期分開顯示
- **面板的範圍按鈕依序是今日、近期、全期**，三個按鈕每個 space 一份設定，兩個分頁和所有專案共用
- 修正：格林威治以東的清晨，當天跑完的人工檢查可能顯示逾期；Asana 欄位以 JSON 字串傳入時，寫了目的的任務也被擋下；同一時間建立的決策卡不會再遺失

### v1.0.1

- **herdr 面板有說明了。** 側邊面板上常見的顏色、數字和按鈕代表什麼，寫成[一頁短說明](../../skills/purpose-tree/adapters/views/herdr/README.zh-TW.md)，有英文和繁體中文
- **面板看不懂可以直接問 agent**，例如「這個專案為什麼是紅色？」「Near 是做什麼的？」。skill 裡附了完整的參考說明，它會照著回答
- `/pt-plant` 裝好面板後，最後會用四句話說明怎麼看

只要跑 `npx skills update -g`（裝在專案裡的用 `-p`），其他不用做。你的樹和設定都不會變。

### v1.0.0

- **BREAKING — 移除 `purpose-sync`。** 它是 `purpose-reconcile` 的舊名。更新時要做三件事：(1) 你自己用名字呼叫 `purpose-sync` 的地方（收尾 skill、hook）改叫 `purpose-reconcile`；(2) 用路徑執行 `purpose-sync/scripts/changes.cjs` 或 `pending.cjs` 的地方，改成 `purpose-reconcile/scripts/` 裡的同名檔案；(3) `npx skills update` 不會刪掉舊資料夾，要自己跑 `npx skills remove purpose-sync -g`（裝在專案裡的不加 `-g`）。摘要行照舊以 `purpose-sync:` 開頭，靠它統計的腳本不受影響
- **開票檢查：工具用 id 指定 Linear 專案的人要動手。** 沒設 `linear.project_id` 時，gate 現在會擋下所有用 id 指定專案的 Linear 新任務，因為它分不出那是哪個專案；以前會放行。跑 `/pt-plant`，或自己設 `linear.project_id`。有些 Linear server 送的 `projectId` 和 `labelIds`，gate 也認得了
- **`/pt-plant` 接著把其他東西設好** — 你確認樹之後，它問最多三題（任務放哪裡、要不要擋下沒寫目的的任務、要不要面板），列出每一項改動，你同意才動手：Linear 標籤或 Asana 欄位、`purpose-tree.tracker.json`、`.claude/settings.json` 裡的 hook、herdr 面板，以及定期更新面板資料的背景工作。做完逐項檢查，告訴你哪些設好了、哪些沒設、哪些要你自己做。專案已經有樹時只做設定，已經設好的不會再動
- **標籤交給 agent 管** — Asana 的目的欄位和選項現在也由它建立，而且只建在那個專案；Asana 拒絕時才需要你手動，它會說明原因。目的新增、改名或刪除時，它先列出受影響的任務給你看，再同步 Linear 標籤或 Asana 選項。還有任務在用的標籤不會刪；Linear 裡帶著別的專案名稱的標籤（例如 `find·blog`）也不會動
- **版本號** — 發佈從日期改成版本號（`v1.0.0`），GitHub、npm 和每個 skill 用同一個號碼。你裝的是哪一版，寫在每個 `SKILL.md` 的 `metadata` 底下。號碼從舊 Homunculus CLI 的最後一版（v0.12.1）之後開始
- **herdr 面板：檔案搬家** — 從 `adapters/views/herdr/` 搬到 `adapters/views/herdr/mods/purpose-tree/`，也就是 Herdr Gallery 要求的資料夾形狀。已經裝好的面板照常能用。要換成這一版的面板，在它設定過的專案再跑一次 `/pt-plant`；當初手動裝的，再跑一次同樣的指令：`node <purpose-tree skill>/adapters/views/herdr/install.cjs`（有加 `--lang` 的照加）。`install.cjs`、`setup.cjs`、`refresh.cjs` 位置不變，所以更新資料的背景工作不用改。只有你自己寫的、會複製 `main.js` 等面板檔案的腳本，才要改成新路徑
- **herdr 面板：還沒有專案時會說下一步** — 怎麼安裝 skills，以及執行 `/pt-plant`
- **herdr 面板** — 點紅色專案現在會走到最下面那一區屬於它的卡，專案已經展開時也一樣；每多點一次換下一張。任務已經完成的卡改列在那一區、掛在專案名下，不再掛在完成的任務上
- **herdr 面板：任務前面有卡號** — 別的 mod 的卡在等某個任務時，卡號會寫在任務名稱前面（`D-7 CB-14 …`），不用逐個點開任務找卡。卡片標題把任務編號寫在括號裡時，不再留下空括號
- **purpose-review** — 節點沒有健康檢查時，`--run-checks` 不再清掉它的待驗標記，因為什麼都沒驗到。標記會留到你回答（`--record` 的 `settled`），或節點有了檢查
- **herdr 面板：任務名稱變紅，一定是在等你決定** — 逾期的任務以前名稱也會變紅，現在只有日期是紅的
- **腳本輸出改成英文** — `decide.cjs` 以前對所有人都印中文。現在腳本一律印英文，由你的 agent 用你的語言轉述
- **接上你自己的任務工具** — 一個 tracker 現在就是一個資料夾：它自己宣告哪些工具會開票（`createTools`），gate、hook 和 `/pt-plant` 都從那裡讀。做法見[契約](../../skills/purpose-tree/references/contract.md)的「Adding an adapter」。呼叫的是別家 tracker 的工具時，gate 不再檢查你的設定
- **顯示你自己的 CI 或監控結果** — `view.cjs --checks` 讀的檔案格式寫進[契約](../../skills/purpose-tree/references/contract.md)了（「The check results」），任何程式都可以產生這個檔
- **貢獻說明** — [CONTRIBUTING.md](../../CONTRIBUTING.md) 寫了新增 tracker、view 或 gate 要動哪些檔、怎麼跑測試，以及 PR 送出後會怎麼處理。PR 會跑同一套測試
- **新格式的檔案不會弄壞舊版 skill** — 遇到不認得的任務狀態，顯示成 idle 並警告，不再拒絕整份任務清單。樹的 `version` 是比較新的 `"3.x"` 時，不認得的欄位只是警告；`"3.0"` 照舊是錯誤。`x-` 開頭的欄位（`x-owner`）歸你用：一律允許，也不會被改動。任務快照、檢查結果和 view json 現在都帶 `schema_version`；遇到較新版本的檔案照樣讀，並提醒你更新。herdr 面板會把這些警告顯示在樹的上方
- **開票檢查：Linear 子任務也要有目的。** Linear 會把子任務放進父任務的專案，所以只寫父任務、沒寫專案的新任務以前會繞過 gate。現在它要有目的標籤；如果屬於別的專案，就在呼叫裡寫出專案名稱
- **`/pt-plant` 把草稿和問題分開列** — 「全部接受」只接受草稿，不算回答問題；沒回答的問題會留到之後
- **purpose-reconcile 沒漏掉東西時也會說** — 換掉實作之後，用一行告訴你舊實作做的每件事都還有指標在量
- **BREAKING — `view.cjs --tasks` 只讀任務快照。** 沒寫進文件的舊格式（`schema: 1`，帶 `needs_<名字>` 欄位）移除了，請改寫[快照](../../skills/purpose-tree/references/contract.md)

### skills-2026-12-22

- **開票檢查：用 Linear 的人要動手。** 新版 Linear MCP 開票的工具叫 `CreateIssue`，舊的 gate 不會檢查它。更新後，在 hook 設定的 `matcher` 加上 `CreateIssue`（見 [gate README](../../skills/purpose-work/adapters/gates/claude-code/README.md)）；沒加的話 hook 不會跑。這些 server 用 id 指定專案和標籤，所以要把 id 列進新的 `linear.aliases` 和 `linear.labels`
- **開票檢查：多個專案** — agent 在同一個資料夾替好幾個專案開票時，把專案列在一個檔，hook 加上 `--config <檔案>`（[做法](../../skills/purpose-work/adapters/gates/claude-code/README.md)的「Several projects from one place」）。只有一個專案的不用改
- **Linear tracker** — `linear.milestones` 讓目的樹只收某幾個 milestone 的票，snapshot 和 gate 都照這個設定。結尾帶 Linear 短 id 的專案 URL 也認得了
- **herdr 面板** — 沒掛到目的的卡合成一區放在最下面，標出屬於哪個專案。點紅色分頁會選到那一頁第一張等你的卡，並捲到它的位置。分頁變紅時，一定有紅色的專案，或最下面那一區有卡。`projects.json` 可以寫 `aliases`（卡片對專案的其他叫法）和 `tab_names`（兩個分頁的名稱）
### skills-2026-12-21

- **BREAKING — skill 名稱改了。** 12-18 那版說名稱不變，這版改了：`purpose-sync` 改名 `purpose-reconcile`，建第一棵樹從 `purpose-review` 搬到新的 `purpose-plant`。`purpose-sync` 這一版還留著，當成呼叫 `purpose-reconcile` 的別名，下一版移除。摘要行照舊以 `purpose-sync:` 開頭，靠它統計的腳本不受影響
- **遷移** — 跑 `npx skills update -g`（或 `-p`）。你自己用名字呼叫 `purpose-sync` 的地方（收尾 skill、hook）改叫 `purpose-reconcile`。`pending.cjs --source sync` 這一版還能用，存成 `reconcile`；待回答區塊的標籤改成 `purpose-reconcile-pending`。沒有目的樹時 `review.cjs` 改印 `mode: no_tree`，不再印建樹用的盤點：請用 `/pt-plant`
- **新入口** `/pt-plant`、`/pt-grow`、`/pt-tend`、`/pt-prune` — 你打的指令，各自呼叫對應的積木（`/pt-grow` 在工作卡在等你時，另外呼叫 `purpose-decide`）。在 Claude Code 只有你能叫（`disable-model-invocation: true`）；不認這個設定的 agent（例如 Codex）可能會自己叫
- **purpose-work**（新）— 動手之前把想法對到一個目的（沒有合適的就把草稿目的寫進待回答檔），寫出它為了什麼、靠什麼觸發、怎麼驗證，並做 pre-mortem。`tasks.cjs bind|rebind|done` 維護工作紀錄 `purpose-tree.work.yaml`；commit 帶 `Purpose-Task: <任務>` trailer。`snapshot.cjs` 從本機工作檔、Linear 或 Asana 寫出 `tasks.json`（設定在 `purpose-tree.tracker.json`，token 只從環境變數讀）；`adapters/gates/claude-code/gate.cjs` 是 Claude Code hook，擋下沒有目的標籤的 Linear 或 Asana 新任務（描述裡寫目的不算）
- **purpose-decide**（新）— 從目的路徑做決策卡：要決定什麼、每個選項一行代價。答案記進 `purpose-tree.decisions.yaml`；寫不進去的答案留在 outbox，不會遺失
- **purpose-tree** — `view.cjs`（在 `adapters/views/cli/`）用樹線畫出目的樹、每個目的底下的工作、檢查結果、哪些目的待驗，資料過期或壞掉時標成 stale；`locate.cjs` 是共用的前置檢查（exit 0 找到樹、2 沒有、4 解析不了）；`pending.cjs --source work` 保留帶 `slug`、`parent` 的草稿，直到 `purpose-review` 轉正或拒絕
- **herdr 面板**（新）— `adapters/views/herdr/` 在 Herdr app 裡顯示目的樹、今天的任務和決策卡，資料來自 `view.cjs --json`。有英文和繁體中文；`install.cjs --demo en|zh-TW` 連同 8 個範例專案一起裝好。面板本身只顯示、不送出任何東西；其他 mod 可以透過 shared key `purpose-tree.cards` 和 `purpose-tree.requests` 加上自己的決策卡並處理按鈕（見 herdr README「Cards from other mods」）
- **purpose-reconcile** — `replaced.cjs`：換掉一個實作時，舊實作的每條職責都要對到新實作的一個 metric，對不到的列為 `lost_measurement`；`done.cjs` 找出已完成任務的 commit，當成 `realized_by` 的證據
- **purpose-review** — 檢查 purpose-work 標成待驗的節點，`--run-checks` 跑過後清掉；`--node <id>` 只審一個節點；`delete` 成為可記錄的類別；輸出帶 `generated_at`
### skills-2026-12-18

- **改名為 Purpose Tree（目的樹）🌳** — 專案原名 Homunculus。skill 名稱不變：`purpose-tree`、`purpose-sync`、`purpose-review`。安裝用 `npx skills add JavanC/purpose-tree`，舊的 `JavanC/Homunculus` 網址會轉址。npm 套件名為 `purpose-tree`。舊 CLI（`bin/`、`core/`、`commands/`、`templates/`、各 agent 專用 skill）已移出這個 repo，仍在 npm 的 `homunculus-code` 與 `legacy-cli-final` tag

### skills-2026-11-25

- **purpose-tree** — `health_check` 現在必須有 `fails_when`（陰性對照：`HEALTH_EMPTY=1` 這類環境變數，或讓資料變空的指令），沒寫就視為沒有 check；人工檢查寫成 `{kind: manual, owner, last_run, every_days?}`；「只測存在」的黑名單降為警告；文件說明 `tests`（實作是對的）與 `health_check`（目的在真實資料上達成）的分工
- **purpose-review** — `--run-checks` 每個 check 跑兩次，第二次套用 `fails_when`，每個 check 輸出 `status`：`ok`、`failing`、`false_green`、`no_check`、`negative_error`、`manual_ok`、`manual_overdue`
- **purpose-tree** — 節點可加 `confirmed: {by, on}`：沒有就是草稿，validator 只警告（不報錯），`purpose-review` 把草稿排在最前面；`source:` 改成結構化清單（`kind`、`ref`、`note`），取代 `# src:` 註解；新增 `confirm.cjs`（寫入 `confirmed` 且保留註解）與共用的 `pending.cjs`（無人可問時寫出 `purpose-tree.pending.yaml`）
- **purpose-review** — 輸出最前面是 `unconfirmed` 與 `pending`，新增 `changes_since_synced`（自 `last_synced` 起的變更），`--record <answers.json>` 直接寫入 `reviewed`（與 `confirmed`）；bootstrap 與 review 在沒有人可問時改走 pending 檔
- **purpose-sync** — 被派工的 agent 的待確認項目也會寫進 `purpose-tree.pending.yaml`，之後任何 session 都能套用答案並刪檔

### skills-2026-11-17

- **purpose-sync** — 目的樹落後多少，改成算「碰到某個節點 `realized_by` 的變更檔案數」，並排除雜訊目錄（`data/`、`drafts/`，或目的樹自己的 `sync_ignore:` 清單）；落後超過 50 個時照樣提案，但只看這次 session 還沒對上目的的檔案，加上已實現路徑的搬移與刪除，不再問要不要重設基準（只在你明說時才重設）；被派出去、沒有人可問的 agent 會印出待回答區塊（`purpose-sync: pending …`），由主管問你後再套用
- **purpose-tree** — 新增最上層的 `sync_ignore:`，validator 會檢查

### skills-2026-10-30

- **purpose-review** — 新增改進建議（更好的實現方式、發現轉成票、配合 `--sessions` 找重複工作）與結構建議（長出子目的、拆分、合併）；一份由上而下、最多 10 項的清單；答過的建議記在 `reviewed`；已在 `status_note` 決定過的未歸屬項目不再重提
- **purpose-sync** — 沒有變動就不出聲；目的樹解析失敗時只印一行並跳過，不再卡住收尾；只靠目錄比對到、又落在新子目錄裡的改動會詢問
- **purpose-tree** — 規則改為目的（任何層，由人確認）vs 實作（由 AI 提議）；validator 會擋 tab 縮排、flow mapping 和縮排錯誤的 key，並檢查 `reviewed`

---

## 授權

MIT
