**语言：** [English](../../README.md) | [繁體中文](../zh-TW/README.md) | [简体中文](README.md)

# 🌳 Purpose Tree（目的树）

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) [![Node.js](https://img.shields.io/badge/Node.js-18+-green)](https://nodejs.org) [![agentskills.io](https://img.shields.io/badge/agentskills.io-compatible-purple)](https://agentskills.io)

**人类负责定义目的，其余就交给 agent 吧！**

Purpose Tree 是一组 agent skill，让你的 agent 只做有目的的事。它把项目“为了什么”画成一棵树：项目做到哪里，你看一眼就知道；agent 做的每件事都对得上一个目的，跑偏的在动手前就会被拦下来。目的由你决定，agent 只负责提议。

## 这棵树是什么

每个项目，就是它的目的。目的往下拆成子目的，子目的还能再拆，一层一层长成一棵树。最末端的叶子是实现，也就是现在真正在干活的程序和工具。

```
📚 BookShelf（读书 App）
root：读者找得到想看的书  ← 项目的目的
├── search_works：搜索找得到书  ← 子目的
│   └── search.js、搜索索引  ← 叶子：实现
└── reading_list：书单到哪都一样
    └── 同步服务
```

- **叶子可以换，目的不变。** 实现换成更好的，上面的目的不用跟着改。
- **整棵树从上到下都看得到。** 从上往下看，每个目的、靠什么完成，都在同一个地方。
- **上层目的一改，下面就不用再纠结。** 上层的目的换了，下面的子目的也就不重要了，不必再在上面花力气。

## 为什么需要它

AI agent 帮你做了很多事，也带来新的麻烦：

- **决策疲劳。** 每个 agent 都会停下来问你，你只能在它们之间来回跑。
- **背景要重想。** 每次回头碰某个功能，都得先重新想起它当初为什么存在。
- **越做越偏。** 放着不管，agent 会慢慢做出没人要的东西。
- **钻牛角尖。** agent 拿来问你的，常常是无关紧要的细节。

举个例子：你请 agent 给 BookShelf 加“按出版年排序”。有目的树的话，它会先确认这件事属于“搜索找得到书”，才开始动手；对不上任何目的，它会停下来问你要不要新增一个，不会闷头写出 300 行没人用的代码。

## 看整棵树

同一棵树可以用不同方式呈现。每一种呈现方式都是可以替换的 view adapter，读的是同一份数据；要多一种画面，只要多一个文件夹。

| [终端：`view.cjs`](../../skills/purpose-tree/adapters/views/cli/README.md) | [herdr 面板](../../skills/purpose-tree/adapters/views/herdr/README.md) |
|---|---|
| ![终端画面：目的树，以及每个目的下的任务、健康检查、过期数据](../images/view-demo.png) | ![herdr 面板：侧边栏列出项目，展开的那个显示目的、任务和一张决策卡](../images/purpose-tree-herdr-zh-TW.png) |
| 在终端打印整棵树：每个目的下的任务、健康检查结果，数据旧了会标出来。 | 树摆在 agent 旁边的侧栏：每个目的下有哪些任务、哪些正在进行、哪些在等你决定。 |

安装和用法写在各自的 README，点表头的名称就能看到。

## 目的与实现

树上每个目的，都写着现在靠哪些实现完成：程序、服务或工具。

开发任何功能之前，先想它服务哪个目的。`/pt-grow` 会把你的想法对到树上的一个目的，再把任务绑上去；对不上的，先写成草稿目的等你确认。没绑目的的任务会单独列出来，就像上图的 `T-30`。

任务可以留在你原本用的工具里，目前支持：

| 任务放在 | 目的记在哪 |
|---|---|
| [本地工作文件](../../skills/purpose-work/adapters/trackers/local/README.md) | `/pt-grow` 绑任务时写进 repo 里的 `purpose-tree.work.yaml`，不用另外配置。 |
| [Linear](../../skills/purpose-work/adapters/trackers/linear/README.md) | 任务贴一个 label，名称就是目的的 id。 |
| [Asana](../../skills/purpose-work/adapters/trackers/asana/README.md) | 任务的单选 custom field，选项就是目的的 id。 |
| [GitHub Issues](../../skills/purpose-work/adapters/trackers/github/README.md) | issue 贴一个 label，名称就是目的的 id。 |

`/pt-plant` 会帮你配置：你同意后，agent 会建好标签或字段，树改了也由它同步。想自己动手，步骤在各自的 README。要接别的工具，加一个文件夹，输出同一份 `tasks.json` 就行，格式写在[契约](../../skills/purpose-tree/references/contract.md)。

---

## 如何开始

### 安装

1. 安装 skill：

   ```bash
   npx skills add JavanC/purpose-tree          # 当前项目
   npx skills add JavanC/purpose-tree -g       # 所有项目
   ```

2. 在项目的 git repo 里打开 agent，输入 `/pt-plant`。它从你的代码拟一棵树，由你确认。
3. 回答最多四题：任务放哪里、要不要拦下没写目的的新任务、要不要在 agent 开工时提醒还没接手的答案、要不要装 [Herdr](https://herdr.dev)（和 agent 一起工作的 app）里的面板。Linear、Asana 和 GitHub 需要环境变量里有可写入的 API key，没有的话它会告诉你配置在哪里。

动手前会先列出每一项改动给你看，做完逐项检查。之后随时可以再输入一次 `/pt-plant` 补配置，不会动到树。

### 使用

1. **第一次**：输入 `/pt-plant`，种树并完成配置。
2. **每次动手前**：输入 `/pt-grow <想法>`，把这件事对到一个目的，再把任务绑上去。
3. **代码改完**：输入 `/pt-tend`，让树上的实现跟上代码。
4. **想整理整棵树时**：输入 `/pt-prune`。

**隐私。** 查找重复手动工作的 `purpose-review --sessions` 默认关闭；打开后会读取本机上这个 repo 的 Claude Code transcript，只取每个请求的第一行和命令名称，脱敏后交给 AI 模型。基于模式匹配的脱敏仍可能漏掉密钥。

### 更新

每次发布有一个版本号，例如 `v1.0.0`，GitHub、npm 和每个 skill 都用同一个。skills CLI 不会通知你，请不定期更新：

```bash
npx skills update -g                                       # 全局安装；项目内安装用 -p
grep version: ~/.claude/skills/purpose-tree/SKILL.md       # 你装的版本；项目内安装看 .claude/skills/…
```

更新后在项目里再输入一次 `/pt-plant`，面板、gate 和后台任务会一起更新。skill 在项目安装和全局安装之间换过位置时也一样。

想在有新版本时收到通知：在 GitHub 上对这个 repo 设置 **Watch → Custom → Releases**。每个 Release 都会列出改了什么。

---

## Skills

4 个 `/pt-*` 命令是入口，每个入口调用一个积木来干活。

| 你输入的命令 | 调用的积木 |
|---|---|
| `/pt-plant` | `purpose-plant` |
| `/pt-grow <想法>` | `purpose-work`（卡在需要你决定时，再调用 `purpose-decide`） |
| `/pt-tend` | `purpose-reconcile` |
| `/pt-prune` | `purpose-review` |

入口设置了 `disable-model-invocation: true`，在 Claude Code 中只有你能调用。积木不一样：除了被入口调用，agent 需要时也会自己用。不识别这个设置的 agent（例如 Codex）可能连入口都会自行调用。

积木共 6 个：

- **`purpose-tree`**：方法本身，规定目的树怎么写，附 validator 和 `view.cjs`。其他积木都建立在它之上。
- **`purpose-plant`**：为还没有目的树的项目种第一棵树。空项目先问根目的；已有项目从代码拟一棵草稿树，等你确认。接着按你的选择配置任务工具、开票检查和面板。树坏到无法解析时，也用它重建。
- **`purpose-work`**：动手前把想法对到目的，写下它为了什么、靠什么触发、怎么验证，做 pre-mortem，再把任务绑上去。工作记录存在 `purpose-tree.work.yaml`。
- **`purpose-decide`**：工作卡在需要你决定时，生成一张决策卡：要决定什么、每个选项的代价各一行。在对话里回答，或直接按 Herdr 面板上的卡：答案记录到 `purpose-tree.work.yaml`，并通知 Herdr 里开在这个 repo 的 agent。
- **`purpose-reconcile`**：收尾时看本次改了哪些代码，提议更新目的的实现，也标出不服务任何目的的改动。没事要问就不出声，只输出一行摘要；无人可问的 agent 会把问题交给派工的人。
- **`purpose-review`**：审查整棵树，找出缺口、已经不存在的路径、太久没更新的节点、没通过的 health check、更好的做法，以及该拆、该并、该长出子目的的节点。结果是一份从上往下、最多 10 项的清单。草稿转正，以及新增、修改、删除目的，也都在这里做。

任何层级的目的，都要你确认才会改；AI 只提议实现。你对 review 建议的回答会记录在各节点的 `reviewed`，同样的建议不会再问一次。

---

## 更新日志

### v1.0.1

- **herdr 面板有说明了。** 侧边面板上常见的颜色、数字和按钮代表什么，写成[一页短说明](../../skills/purpose-tree/adapters/views/herdr/README.md)，有英文和繁体中文
- **面板看不懂可以直接问 agent**，例如「这个项目为什么是红色？」「Near 是做什么的？」。skill 里附了完整的参考说明，它会照着回答
- `/pt-plant` 装好面板后，最后会用四句话说明怎么看

只要运行 `npx skills update -g`（装在项目里的用 `-p`），其他不用做。你的树和配置都不会变。

### v1.0.0

- **BREAKING — 移除 `purpose-sync`。** 它是 `purpose-reconcile` 的旧名。更新时要做三件事：(1) 你自己按名称调用 `purpose-sync` 的地方（收尾 skill、hook）改为调用 `purpose-reconcile`；(2) 按路径运行 `purpose-sync/scripts/changes.cjs` 或 `pending.cjs` 的地方，改为 `purpose-reconcile/scripts/` 里的同名文件；(3) `npx skills update` 不会删掉旧文件夹，要自己运行 `npx skills remove purpose-sync -g`（装在项目里的不加 `-g`）。摘要行照旧以 `purpose-sync:` 开头，依赖它统计的脚本不受影响
- **开票检查：工具用 id 指定 Linear 项目的人要动手。** 没设 `linear.project_id` 时，gate 现在会拦下所有用 id 指定项目的 Linear 新任务，因为它分不出那是哪个项目；以前会放行。运行 `/pt-plant`，或自己设 `linear.project_id`。有些 Linear server 发送的 `projectId` 和 `labelIds`，gate 也能识别了
- **`/pt-plant` 接着把其他东西配置好** — 你确认树之后，它问最多三题（任务放哪里、要不要拦下没写目的的任务、要不要面板），列出每一项改动，你同意才动手：Linear 标签或 Asana 字段、`purpose-tree.tracker.json`、`.claude/settings.json` 里的 hook、herdr 面板，以及定期更新面板数据的后台任务。做完逐项检查，告诉你哪些配置好了、哪些没配置、哪些要你自己做。项目已经有树时只做配置，已经配置好的不会再动
- **标签交给 agent 管** — Asana 的目的字段和选项现在也由它创建，而且只建在那个项目；Asana 拒绝时才需要你手动，它会说明原因。目的新增、改名或删除时，它先列出受影响的任务给你看，再同步 Linear 标签或 Asana 选项。还有任务在用的标签不会删；Linear 里带着别的项目名称的标签（例如 `find·blog`）也不会动
- **版本号** — 发布从日期改成版本号（`v1.0.0`），GitHub、npm 和每个 skill 用同一个号码。你装的是哪一版，写在每个 `SKILL.md` 的 `metadata` 下面。号码从旧 Homunculus CLI 的最后一版（v0.12.1）之后开始
- **herdr 面板：文件搬家** — 从 `adapters/views/herdr/` 搬到 `adapters/views/herdr/mods/purpose-tree/`，也就是 Herdr Gallery 要求的文件夹形状。已经装好的面板照常能用。要换成这一版的面板，在它设置过的项目再跑一次 `/pt-plant`；当初手动装的，再跑一次同样的命令：`node <purpose-tree skill>/adapters/views/herdr/install.cjs`（有加 `--lang` 的照加）。`install.cjs`、`setup.cjs`、`refresh.cjs` 位置不变，所以更新数据的后台任务不用改。只有你自己写的、会复制 `main.js` 等面板文件的脚本，才要改成新路径
- **herdr 面板：还没有项目时会说下一步** — 怎么安装 skills，以及执行 `/pt-plant`
- **herdr 面板** — 点红色项目现在会走到最下面那一区属于它的卡，项目已经展开时也一样；每多点一次换下一张。任务已经完成的卡改列在那一区、挂在项目名下，不再挂在完成的任务上
- **herdr 面板：任务前面有卡号** — 别的 mod 的卡在等某个任务时，卡号会写在任务名称前面（`D-7 CB-14 …`），不用逐个点开任务找卡。卡片标题把任务编号写在括号里时，不再留下空括号
- **purpose-review** — 节点没有健康检查时，`--run-checks` 不再清除它的待验标记，因为什么都没验到。标记会留到你回答（`--record` 的 `settled`），或节点有了检查
- **herdr 面板：任务名称变红，一定是在等你决定** — 逾期的任务以前名称也会变红，现在只有日期是红的
- **脚本输出改成英文** — `decide.cjs` 以前对所有人都输出中文。现在脚本一律输出英文，由你的 agent 用你的语言转述
- **接入你自己的任务工具** — 一个 tracker 现在就是一个文件夹：它自己声明哪些工具会开票（`createTools`），gate、hook 和 `/pt-plant` 都从那里读取。做法见[契约](../../skills/purpose-tree/references/contract.md)的「Adding an adapter」。调用的是别家 tracker 的工具时，gate 不再检查你的配置
- **显示你自己的 CI 或监控结果** — `view.cjs --checks` 读取的文件格式写进[契约](../../skills/purpose-tree/references/contract.md)了（「The check results」），任何程序都可以生成这个文件
- **贡献说明** — [CONTRIBUTING.md](../../CONTRIBUTING.md) 写了新增 tracker、view 或 gate 要改哪些文件、怎么跑测试，以及 PR 提交后会怎么处理。PR 会跑同一套测试
- **新格式的文件不会弄坏旧版 skill** — 遇到不认识的任务状态，显示为 idle 并警告，不再拒绝整份任务列表。树的 `version` 是较新的 `"3.x"` 时，不认识的字段只是警告；`"3.0"` 照旧是错误。`x-` 开头的字段（`x-owner`）归你用：一律允许，也不会被改动。任务快照、检查结果和 view json 现在都带 `schema_version`；遇到较新版本的文件照样读取，并提醒你更新。herdr 面板会把这些警告显示在树的上方
- **开票检查：Linear 子任务也要有目的。** Linear 会把子任务放进父任务的项目，所以只写父任务、没写项目的新任务以前会绕过 gate。现在它要有目的标签；如果属于别的项目，就在调用里写出项目名称
- **`/pt-plant` 把草稿和问题分开列** — 「全部接受」只接受草稿，不算回答问题；没回答的问题会留到之后
- **purpose-reconcile 没漏掉东西时也会说** — 换掉实现之后，用一行告诉你旧实现做的每件事都还有指标在量
- **BREAKING — `view.cjs --tasks` 只读任务快照。** 没写进文档的旧格式（`schema: 1`，带 `needs_<名字>` 字段）移除了，请改写[快照](../../skills/purpose-tree/references/contract.md)

### skills-2026-12-22

- **开票检查：用 Linear 的人要动手。** 新版 Linear MCP 开票的工具叫 `CreateIssue`，旧的 gate 不会检查它。更新后，在 hook 设置的 `matcher` 加上 `CreateIssue`（见 [gate README](../../skills/purpose-work/adapters/gates/claude-code/README.md)）；没加的话 hook 不会运行。这些 server 用 id 指定项目和标签，所以要把 id 列进新的 `linear.aliases` 和 `linear.labels`
- **开票检查：多个项目** — agent 在同一个文件夹替好几个项目开票时，把项目列在一个文件，hook 加上 `--config <文件>`（[做法](../../skills/purpose-work/adapters/gates/claude-code/README.md)的「Several projects from one place」）。只有一个项目的不用改
- **Linear tracker** — `linear.milestones` 让目的树只收某几个 milestone 的任务，snapshot 和 gate 都按这个设置。结尾带 Linear 短 id 的项目 URL 也能识别了
- **herdr 面板** — 没挂到目的的卡合成一区放在最下面，标出属于哪个项目。点红色标签页会选到那一页第一张等你的卡，并滚动到它的位置。标签页变红时，一定有红色的项目，或最下面那一区有卡。`projects.json` 可以写 `aliases`（卡片对项目的其他叫法）和 `tab_names`（两个标签页的名称）
### skills-2026-12-21

- **BREAKING — skill 名称改了。** 12-18 那版说名称不变，这版改了：`purpose-sync` 改名为 `purpose-reconcile`，建第一棵树从 `purpose-review` 移到新的 `purpose-plant`。`purpose-sync` 这一版仍保留，作为调用 `purpose-reconcile` 的别名，下一版移除。摘要行照旧以 `purpose-sync:` 开头，依赖它统计的脚本不受影响
- **迁移** — 运行 `npx skills update -g`（或 `-p`）。你自己按名称调用 `purpose-sync` 的地方（收尾 skill、hook）改为调用 `purpose-reconcile`。`pending.cjs --source sync` 这一版仍可用，存为 `reconcile`；待回答区块的标签改为 `purpose-reconcile-pending`。没有目的树时 `review.cjs` 改为输出 `mode: no_tree`，不再输出建树用的盘点：请用 `/pt-plant`
- **新入口** `/pt-plant`、`/pt-grow`、`/pt-tend`、`/pt-prune` — 你输入的命令，各自调用对应的积木（`/pt-grow` 在工作卡在等你时，另外调用 `purpose-decide`）。在 Claude Code 中只有你能调用（`disable-model-invocation: true`）；不识别这个设置的 agent（例如 Codex）可能会自行调用
- **purpose-work**（新）— 动手之前把想法对到一个目的（没有合适的就把草稿目的写进待回答文件），写出它为了什么、靠什么触发、怎么验证，并做 pre-mortem。`tasks.cjs bind|rebind|done` 维护工作记录 `purpose-tree.work.yaml`；commit 带 `Purpose-Task: <任务>` trailer。`snapshot.cjs` 从本地工作文件、Linear 或 Asana 写出 `tasks.json`（配置在 `purpose-tree.tracker.json`，token 只从环境变量读取）；`adapters/gates/claude-code/gate.cjs` 是 Claude Code hook，拦下没有目的标签的 Linear 或 Asana 新任务（描述里写目的不算）
- **purpose-decide**（新）— 从目的路径生成决策卡：要决定什么、每个选项一行代价。答案记录到 `purpose-tree.decisions.yaml`；写不进去的答案留在 outbox，不会丢失
- **purpose-tree** — `view.cjs`（在 `adapters/views/cli/`）用树线画出目的树、每个目的下的工作、检查结果、哪些目的待验，数据过期或损坏时标为 stale；`locate.cjs` 是共用的前置检查（exit 0 找到树、2 没有、4 无法解析）；`pending.cjs --source work` 保留带 `slug`、`parent` 的草稿，直到 `purpose-review` 转正或拒绝
- **herdr 面板**（新）— `adapters/views/herdr/` 在 Herdr app 中显示目的树、今天的任务和决策卡，数据来自 `view.cjs --json`。支持英文和繁体中文；`install.cjs --demo en|zh-TW` 连同 8 个示例项目一起安装。面板本身只显示、不发送任何内容；其他 mod 可以通过 shared key `purpose-tree.cards` 和 `purpose-tree.requests` 加入自己的决策卡并处理按钮（见 herdr README「Cards from other mods」）
- **purpose-reconcile** — `replaced.cjs`：替换一个实现时，旧实现的每条职责都要对应到新实现的一个 metric，对不上的列为 `lost_measurement`；`done.cjs` 找出已完成任务的 commit，作为 `realized_by` 的证据
- **purpose-review** — 检查 purpose-work 标为待验的节点，`--run-checks` 运行后清除；`--node <id>` 只审一个节点；`delete` 成为可记录的类别；输出带 `generated_at`
### skills-2026-12-18

- **改名为 Purpose Tree（目的树）🌳** — 项目原名 Homunculus。skill 名称不变：`purpose-tree`、`purpose-sync`、`purpose-review`。安装用 `npx skills add JavanC/purpose-tree`，旧的 `JavanC/Homunculus` 地址会跳转。npm 包名为 `purpose-tree`。旧 CLI（`bin/`、`core/`、`commands/`、`templates/`、各 agent 专用 skill）已移出这个 repo，仍在 npm 的 `homunculus-code` 与 `legacy-cli-final` tag

### skills-2026-11-25

- **purpose-tree** — `health_check` 现在必须有 `fails_when`（阴性对照：`HEALTH_EMPTY=1` 这类环境变量，或让数据变空的指令），没写就视为没有 check；人工检查写成 `{kind: manual, owner, last_run, every_days?}`；「只测存在」的黑名单降为警告；文档说明 `tests`（实现是对的）与 `health_check`（目的在真实数据上达成）的分工
- **purpose-review** — `--run-checks` 每个 check 跑两次，第二次套用 `fails_when`，每个 check 输出 `status`：`ok`、`failing`、`false_green`、`no_check`、`negative_error`、`manual_ok`、`manual_overdue`
- **purpose-tree** — 节点可加 `confirmed: {by, on}`：没有就是草稿，validator 只警告（不报错），`purpose-review` 把草稿排在最前面；`source:` 改成结构化清单（`kind`、`ref`、`note`），取代 `# src:` 注释；新增 `confirm.cjs`（写入 `confirmed` 且保留注释）与共用的 `pending.cjs`（无人可问时写出 `purpose-tree.pending.yaml`）
- **purpose-review** — 输出最前面是 `unconfirmed` 与 `pending`，新增 `changes_since_synced`（自 `last_synced` 起的变更），`--record <answers.json>` 直接写入 `reviewed`（与 `confirmed`）；bootstrap 与 review 在没有人可问时改走 pending 档
- **purpose-sync** — 被派工的 agent 的待确认项目也会写进 `purpose-tree.pending.yaml`，之后任何 session 都能套用答案並刪档

### skills-2026-11-17

- **purpose-sync** — 目的树落后多少，改为计算"触及某个节点 `realized_by` 的变更文件数"，并排除噪声目录（`data/`、`drafts/`，或目的树自己的 `sync_ignore:` 列表）；落后超过 50 个时照常提议，但只看本次 session 尚未对应到目的的文件，以及已实现路径的移动与删除，不再询问是否重设基准（只在你明确要求时才重设）；被派出去、无人可问的 agent 会输出待回答区块（`purpose-sync: pending …`），由主管询问你后再应用
- **purpose-tree** — 新增顶层的 `sync_ignore:`，validator 会检查

### skills-2026-10-30

- **purpose-review** — 新增改进建议（更好的实现方式、发现转为工单、配合 `--sessions` 查找重复工作）与结构建议（长出子目的、拆分、合并）；一份自上而下、最多 10 项的清单；回答过的建议记录在 `reviewed`；已在 `status_note` 中决定过的未归属条目不再重复提出
- **purpose-sync** — 没有变动就不出声；目的树解析失败时只输出一行并跳过，不再阻塞收尾；仅靠目录匹配、又位于新子目录中的改动会询问
- **purpose-tree** — 规则改为目的（任何层级，由人确认）vs 实现（由 AI 提议）；validator 会拒绝 tab 缩进、flow mapping 和缩进错误的 key，并检查 `reviewed`

---

## 许可

MIT
