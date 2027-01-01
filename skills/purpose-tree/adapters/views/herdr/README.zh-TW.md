**語言：** [English](README.md) | [繁體中文](README.zh-TW.md)

# herdr 面板

Herdr 的側邊面板：每個專案的目的樹、每個目的底下的任務，還有在等人決定的決策卡，就擺在做事的 agent 旁邊。

## 怎麼看這個面板

| 看到什麼 | 意思 |
|---|---|
| 分頁 **工作**、**個人** | 兩組專案。數字是列出的未完成任務數。 |
| 按鈕 **折疊**／**展開** | 任務收起來／列在每個目的底下。 |
| 按鈕 **今日**／**近期**／**全期** | 已逾期或今天到期、進行中、在等你的任務／同左，再加上快到期的／全部任務。 |
| 按鈕 **分枝**／**全樹** | 只列有任務的目的／列出整棵樹。 |
| 圓點裡的數字 | 那裡列出的未完成任務數。圓點的顏色只用來分辨專案。 |
| 外圈在轉 | 正在做。 |
| 紅色名稱 | 那裡有事在等你回答。 |
| 紅色日期 | 逾期了。 |
| 綠色名稱 | 接下來兩個工作天內到期，淺綠的先到。 |
| 灰色名稱 | 沒有未完成任務的目的，或還不急的任務。 |
| 虛線圈 | 計畫中、還沒開始的目的。 |
| 決策卡 | 要你決定的問題，每個選項都寫了代價。 |

- **按鈕上的字是現在的狀態**，按一下就換成下一個。
- 點紅色的分頁或專案，會跳到在等你的卡。點任務會打開它的卡，點日期會打開任務的連結。
- 按下選項就會記下答案，並通知在這個 repo 工作的 agent。答過的題在下方留一行，有 agent 接手後才消失；點那行會再通知一次。

看到其他不懂的，直接問你的 agent，它有[完整說明](../../../references/herdr-panel.md)（英文）可以查。

<img src="../../../../../docs/images/purpose-tree-herdr-zh-TW.png" width="300" alt="中文面板，示範資料">

（圖是較早的版本：`CB-15` 逾期了，現在只有日期會變紅。）

## 安裝

`/pt-plant` 會裝好面板，並定期更新專案的資料。想自己動手，或先用示範資料試試：

Herdr 要先開著。`$PT` 是裝好的 `purpose-tree` skill 資料夾。

```
node "$PT/adapters/views/herdr/install.cjs" --demo zh-TW
```

- 把面板複製到 `~/.config/herdr-app/mods/purpose-tree`。
- 把面板加進側邊面板，跟 Files、Changes 並排。Herdr 內建的版面只能讀，所以會先複製一份現在的版面（`main` 變成 `main-purpose-tree`），再讓 Herdr 切到複製的那份。
- `--demo zh-TW`（或 `en`）在資料夾裡放八個虛構的專案，讓你試用，面板本身的文字也會是中文。想從空的開始，就改用 `--lang zh-TW`：沒有示範資料，面板文字是中文。

要更新面板或改 `--lang`，再跑一次就好。每次都要加 `--lang zh-TW`，沒加會變回英文。想換回去，在 Herdr 的版面選單選回原本的版面。

面板的位置被 Files 或 Changes 佔走時，這樣叫回來：打開 command palette（⇧⌘P），選 **Purpose tree**。

## 放進你的專案

在 macOS，`/pt-plant` 會幫你做好：每個專案一個背景工作，每 15 分鐘更新一次。其他系統，它會給你一行 crontab 設定，自己加上去。按成 **展開** 和 **全期** 還是看不到任務時，可能是背景工作沒讀到 key：它讀 login shell 的設定檔（zsh 是 `~/.zshenv`，bash 是 `~/.bash_profile`），不讀 `~/.zshrc`。

想自己來，就在 `~/.config/herdr-app/purpose-tree/` 替每個專案放一個檔，檔名用專案的名稱。在專案的 repo 裡跑這段；任務有變動就再跑一次：

```
cd ~/code/shop
node "$PT/../purpose-work/scripts/snapshot.cjs" --out tasks.json
node "$PT/adapters/views/cli/view.cjs" --json --all --tasks tasks.json > ~/.config/herdr-app/purpose-tree/shop.json
```

檔案一變，面板就會重畫。放進自己的專案後，把示範檔刪掉。

## 其他設定

都寫在[完整說明](../../../references/herdr-panel.md)（英文），也可以直接請 agent 幫你改：

- [把專案放到另一個分頁、改顏色、改分頁名稱](../../../references/herdr-panel.md#tabs-colors-and-names-projectsjson)
- [停掉背景工作、看它的錯誤](../../../references/herdr-panel.md#the-background-job)
- [安裝程式會改什麼、不會動什麼](../../../references/herdr-panel.md#the-installer)

## 去找 agent 談

資料裡寫了 agent、而那個 agent 還開著的票或卡，會多一個「去談」，點了切過去；「回主管」切回來。`view.cjs` 寫的資料沒有
agent：要你自己產資料的程式加上 `agent` 與 `back`（[欄位](../../../references/contract.md#the-view-json)，英文）。要用快捷鍵，
在 `~/.config/herdr-app/keys.json` 加 `"<鍵>": "purpose-tree.back"`。

## 別的 mod 的卡

別的 Herdr mod 可以加上自己的決策卡，例如來自團隊的 board。卡長得一樣，但按下去會交給那個 mod 處理。想寫這樣的 mod，看[格式](../../../references/herdr-panel.md#cards-from-other-mods)（英文）。
