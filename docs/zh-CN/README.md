**语言：** [English](../../README.md) | [繁體中文](../zh-TW/README.md) | [简体中文](README.md)

# 🌳 Purpose Tree（目的树）

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/Node.js-18+-green)](https://nodejs.org)
[![agentskills.io](https://img.shields.io/badge/agentskills.io-compatible-purple)](https://agentskills.io)

**把项目每个部分“为什么存在”记成一棵树，让 AI agent 帮你保持它的正确。**

Purpose Tree 是一组 agent skill。项目把目的（每个部分为什么存在）和实现（现在由什么完成）分开写下，agent 在每次收尾时提议树的更新。目的只有你确认才会改。

> **前身是 Homunculus。** 旧的自我进化 CLI（npm `homunculus-code` v0.12.1）已冻结，不在这个 repo 里。可在 npm 找 `homunculus-code`，或看 Git tag `legacy-cli-final`。

---

## Skills

Purpose Tree 是三个 agent skill。

| Skill | 做什么 | 什么时候运行 |
|---|---|---|
| `purpose-tree` | 方法本身：一棵目的树（每个部分为什么存在），每个目的由实现（现在由什么完成）来达成。附 validator。 | 另外两个 skill 会读取它 |
| `purpose-sync` | 收尾时，针对本次改动的代码提议 `realized_by` 的更新，并标出不服务任何目的的改动。没有提议、缺口或审视项时不会提问，只输出一行摘要。无人可问的 agent 会把条目交给主管。 | 收尾时，或说"同步目的树" |
| `purpose-review` | 为还没有目的树的项目建第一棵树，或审查整棵树：缺口、不存在的路径、长期未更新的节点、失败的 health check、更好的实现方式，以及该拆分、合并或长出子目的的节点。审查时是一份自上而下、最多 10 项的清单。 | 只在你要求时（"审查目的树"） |

任何层级的目的都只有在你确认后才会改；AI 只提议实现。你对 review 建议的回答会记录在各节点的 `reviewed`，同样的建议不会再问一次。

**隐私。** `purpose-review --sessions` 默认关闭。你要求查找"重复的手动工作"时，它会读取本机上这个 repo 的 Claude Code transcript（`~/.claude/projects/`），只保留每个请求的第一行（最多 120 个字符）和每个命令的名称（`git`、`npm` 这类工具会多保留子命令），并替换掉密钥、邮箱和账号代号。这些文本会以工具输出的形式交给 AI 模型，就像它读取任何文件一样；skill 本身不存储、也不发送其他内容。基于模式匹配的脱敏仍可能漏掉密钥。

**安装**

```bash
npx skills add JavanC/purpose-tree          # 当前项目
npx skills add JavanC/purpose-tree -g       # 所有项目
```

**更新。** 每次发布是这个 repo `main` 上的一个 commit，并打上 `skills-YYYY-MM-DD` tag。skills CLI 不会通知你，请不定期更新：

```bash
npx skills update -g      # 全局安装；项目内安装用 -p
```

想在有新版本时收到通知：在 GitHub 上对这个 repo 设置 **Watch → Custom → Releases**。每个 Release 都会列出改了什么。

---

## 更新日志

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
