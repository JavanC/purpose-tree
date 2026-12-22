**語言：** [English](../../README.md) | [繁體中文](README.md) | [简体中文](../zh-CN/README.md)

# 🌳 Purpose Tree（目的樹）

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) [![Node.js](https://img.shields.io/badge/Node.js-18+-green)](https://nodejs.org) [![agentskills.io](https://img.shields.io/badge/agentskills.io-compatible-purple)](https://agentskills.io)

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

AI agent 幫你做了很多事，也帶來新的麻煩：

- **決策疲勞。** 每個 agent 都會停下來問你，你只能在它們之間來回跑。
- **背景要重想。** 每次回頭碰某個功能，都得先重新想起它當初為什麼存在。
- **越做越偏。** 放著不管，agent 會慢慢做出沒人要的東西。
- **鑽牛角尖。** agent 拿來問你的，常常是無關緊要的細節。

舉個例子：你請 agent 幫 BookShelf 加「依出版年排序」。有目的樹的話，它會先確認這件事屬於「搜尋找得到書」，才開始動手；對不到任何目的，它會停下來問你要不要新增一個，不會悶著頭寫出 300 行沒人用的程式。

## 看整棵樹

同一棵樹可以用不同方式呈現。每一種呈現方式都是可以抽換的 view adapter，讀的是同一份資料；要多一種畫面，只要多一個資料夾。

| [終端機：`view.cjs`](../../skills/purpose-tree/adapters/views/cli/README.md) | [herdr 面板](../../skills/purpose-tree/adapters/views/herdr/README.md) |
|---|---|
| ![終端機畫面：目的樹，以及每個目的底下的任務、健康檢查、過期資料](../images/view-demo.png) | ![herdr 面板：側邊欄列出專案，展開的那個顯示目的、任務和一張決策卡](../images/purpose-tree-herdr-zh-TW.png) |
| 在終端機印出整棵樹：每個目的底下的任務、健康檢查結果，資料舊了會標出來。 | 樹擺在 agent 旁邊的側欄：每個目的底下有哪些任務、哪些正在進行、哪些在等你決定。 |

安裝和用法寫在各自的 README，點表頭的名稱就能看到。

## 目的與實作

樹上每個目的，都寫著現在靠哪些實作完成：程式、服務或工具。

開發任何功能之前，先想它服務哪個目的。`/pt-grow` 會把你的想法對到樹上的一個目的，再把任務綁上去；對不到的，先寫成草稿目的等你確認。沒綁目的的任務會單獨列出來，就像上圖的 `T-30`。

任務可以留在你原本用的工具裡，目前支援三種：

| 任務放在 | 目的記在哪 |
|---|---|
| [本機工作檔](../../skills/purpose-work/adapters/trackers/local/README.md) | `/pt-grow` 綁任務時寫進 repo 裡的 `purpose-tree.work.yaml`，不用另外設定。 |
| [Linear](../../skills/purpose-work/adapters/trackers/linear/README.md) | 任務貼一個 label，名稱就是目的的 id。 |
| [Asana](../../skills/purpose-work/adapters/trackers/asana/README.md) | 任務的單選 custom field，選項就是目的的 id。 |

每一種的設定方式寫在各自的 README。要接別的工具，加一個資料夾，輸出同一份 `tasks.json` 就行，格式寫在[契約](../../skills/purpose-tree/references/contract.md)。

---

## 如何開始

### 安裝

```bash
npx skills add JavanC/purpose-tree          # 這個專案
npx skills add JavanC/purpose-tree -g       # 所有專案
```

### 使用

1. **第一次**：打 `/pt-plant`，替專案種第一棵目的樹。
2. **每次動手前**：打 `/pt-grow <想法>`，把這件事對到一個目的，再把任務綁上去。
3. **程式碼改完**：打 `/pt-tend`，讓樹上的實作跟上程式碼。
4. **想整理整棵樹時**：打 `/pt-prune`。

**隱私。** 找重複手動工作的 `purpose-review --sessions` 預設關閉；開了會讀這台電腦上這個 repo 的 Claude Code transcript，只取每個請求的第一行和指令名稱，遮罩後交給 AI 模型。遮罩是照樣式比對，還是可能漏掉密鑰。

### 更新

每次發佈就是這個 repo `main` 上的一個 commit，加上 `skills-YYYY-MM-DD` tag。skills CLI 不會通知你，記得偶爾更新：

```bash
npx skills update -g      # 全域安裝；專案內安裝用 -p
```

想在出新版時收到通知：在 GitHub 對這個 repo 設 **Watch → Custom → Releases**，每則 Release 都會寫改了什麼。

---

## Skills

4 個 `/pt-*` 指令是入口，每個入口叫用一個積木來做事。

| 你打的指令 | 叫用的積木 |
|---|---|
| `/pt-plant` | `purpose-plant` |
| `/pt-grow <想法>` | `purpose-work`（卡在要你決定時，再叫 `purpose-decide`） |
| `/pt-tend` | `purpose-reconcile` |
| `/pt-prune` | `purpose-review` |

入口設了 `disable-model-invocation: true`，在 Claude Code 只有你叫得動。積木不一樣：除了被入口叫用，agent 需要時也會自己用。不認這個設定的 agent（例如 Codex）可能連入口都會自己叫。

積木共 6 個：

- **`purpose-tree`**：方法本身，規定目的樹怎麼寫，附 validator 和 `view.cjs`。其他積木都建立在它上面。
- **`purpose-plant`**：替還沒有目的樹的專案種第一棵樹。空專案先問根目的；既有專案從程式碼擬一棵草稿樹，等你確認。樹壞到解析不了時，也用它重建。
- **`purpose-work`**：動手前把想法對到目的，寫下它為了什麼、靠什麼觸發、怎麼驗證，做 pre-mortem，再把任務綁上去。工作紀錄存在 `purpose-tree.work.yaml`。
- **`purpose-decide`**：工作卡在要你決定時，出一張決策卡：要決定什麼、每個選項的代價各一行。答案記進 `purpose-tree.decisions.yaml`。
- **`purpose-reconcile`**：收尾時看這次改了哪些程式碼，提議更新目的的實作，也標出沒服務任何目的的改動。沒事要問就不出聲，只印一行摘要；沒有人可問的 agent 會把問題交給派工的人。
- **`purpose-review`**：審整棵樹，找出缺口、已經不存在的路徑、太久沒更新的節點、沒過的 health check、更好的做法，以及該拆、該併、該長出子目的的節點。結果是一份由上往下、最多 10 項的清單。草稿轉正，以及新增、修改、刪除目的，也都在這裡做。

`purpose-sync` 是 `purpose-reconcile` 的舊名，這一版還留著當別名，下一版移除。

任何一層的目的，都要你確認才會改；AI 只提議實作。你回答過的 review 建議會記在節點的 `reviewed`，同一個建議不會再問第二次。

---

## 最新更新

### skills-2026-12-22

- **開票檢查：用 Linear 的人要動手。** 新版 Linear MCP 開票的工具叫 `CreateIssue`，舊的 gate 不會檢查它。更新後，在 hook 設定的 `matcher` 加上 `CreateIssue`（見 [gate README](../../skills/purpose-work/adapters/gates/claude-code/README.md)）；沒加的話 hook 不會跑。這些 server 用 id 指定專案和標籤，所以要把 id 列進新的 `linear.aliases` 和 `linear.labels`
- **開票檢查：多個專案** — agent 在同一個資料夾替好幾個專案開票時，把專案列在一個檔，hook 加上 `--config <檔案>`（[做法](../../skills/purpose-work/adapters/gates/claude-code/README.md)的「Several projects from one place」）。只有一個專案的不用改
- **Linear tracker** — `linear.milestones` 讓目的樹只收某幾個 milestone 的票，snapshot 和 gate 都照這個設定。結尾帶 Linear 短 id 的專案 URL 也認得了
- **herdr 面板** — 沒掛到目的的卡合成一區放在最下面，標出屬於哪個專案。點紅色分頁會選到那一頁第一張等你的卡，並捲到它的位置。分頁變紅時，一定有紅色的專案，或最下面那一區有卡。`projects.json` 可以寫 `aliases`（卡片對專案的其他叫法）和 `tab_names`（兩個分頁的名稱）
- **已知問題**（之後的版本修）— `review.cjs --run-checks` 收集事實時，就把沒有健康檢查的節點的待驗標記清掉，不等你回答；工具用設定裡沒列的 id 指定專案時，gate 會放行新的 Linear 任務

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
- **已知問題**（之後的版本修）— `review.cjs --run-checks` 收集事實時，就把沒有健康檢查的節點的待驗標記清掉，不等你回答；工具用帶 id 後綴的 URL 或 UUID 指定專案、又沒設 `project_id` 時，Claude Code gate 會放行新的 Linear 任務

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
