**語言：** [English](../../README.md) | [繁體中文](README.md) | [简体中文](../zh-CN/README.md)

# 🌳 Purpose Tree（目的樹）

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/Node.js-18+-green)](https://nodejs.org)
[![agentskills.io](https://img.shields.io/badge/agentskills.io-compatible-purple)](https://agentskills.io)

**把專案每個部分「為什麼存在」記成一棵樹，讓 AI agent 幫你維持它的正確。**

Purpose Tree 是一組 agent skill。專案把目的（每個部分為什麼存在）和實作（現在由什麼完成）分開寫下，agent 在每次收尾時提議樹的更新。目的只有你確認才會改。

> **前身是 Homunculus。** 舊的自我演化 CLI（npm `homunculus-code` v0.12.1）已凍結，不在這個 repo 裡。可在 npm 找 `homunculus-code`，或看 Git tag `legacy-cli-final`。

---

## Skills

Purpose Tree 是三個 agent skill。

| Skill | 做什麼 | 什麼時候跑 |
|---|---|---|
| `purpose-tree` | 方法本身：一棵目的樹（每個部分為什麼存在），每個目的由實作（現在由什麼完成）來實現。附 validator。 | 另外兩個 skill 會讀它 |
| `purpose-sync` | 收尾時，針對這次改動的程式碼提議 `realized_by` 的更新，並標出不服務任何目的的改動。沒有提案、缺口或審視項目時不會發問，只印一行摘要。沒有人可問的 agent 會把項目交給主管。 | 收尾時，或說「同步目的樹」 |
| `purpose-review` | 替還沒有目的樹的專案建第一棵樹，或審整棵樹：缺口、不存在的路徑、久未更新的節點、失敗的 health check、更好的實現方式，以及該拆分、合併或長出子目的的節點。審樹時是一份由上而下、最多 10 項的清單。 | 只在你要求時（「審目的樹」） |

任何層的目的都只有在你確認後才會改；AI 只提議實作。你對 review 建議的回答會記在各節點的 `reviewed`，同樣的建議不會再問一次。

**隱私。** `purpose-review --sessions` 預設關閉。你要求找「重複的手動工作」時，它會讀這台電腦上這個 repo 的 Claude Code transcript（`~/.claude/projects/`），只保留每個請求的第一行（最多 120 字）和每個指令的名稱（`git`、`npm` 這類工具會多留 subcommand），並把密鑰、email、帳號代號替換掉。這些文字會以工具輸出的形式交給 AI 模型，就像它讀任何檔案一樣；skill 本身不儲存、也不送出其他東西。依樣式遮罩仍可能漏掉密鑰。

**安裝**

```bash
npx skills add JavanC/purpose-tree          # 這個專案
npx skills add JavanC/purpose-tree -g       # 所有專案
```

**更新。** 每次發佈是這個 repo `main` 上的一個 commit，並打上 `skills-YYYY-MM-DD` tag。skills CLI 不會通知你，請不定期更新：

```bash
npx skills update -g      # 全域安裝；專案內安裝用 -p
```

想在有新版時收到通知：在 GitHub 上對這個 repo 設 **Watch → Custom → Releases**。每則 Release 都會列出改了什麼。

---

## 最新更新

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
