// 資料層：把 view.cjs --json（每個專案一個檔）轉成面板畫的形狀。面板其餘部分（main.js、logic.js…）沿用原本的私人面板。
// 對應：樹 → doc（docFromView）；task state → active 轉圈（today 的 working）、waiting 紅字（票的 needsDecision）；
// decisions[] → 原本 board 的決策卡。面板自己不寫檔：按了就跑 decide.cjs answer（answerRun），由它記下並通知 agent；
// 不知道專案在哪（沒有 /pt-plant 的安裝紀錄）就只顯示指令（answerHint）。to_take[] → 已答、還沒有 agent 接手的（takingFromView）。

import { W } from "./words.js";
import { address } from "./talk.js";

export const VIEW_SRC = "view"; // 卡片來源：view json 的 decisions[]（面板自己回答：跑 decide.cjs）

const str = (v) => (typeof v === "string" ? v : "");
const list = (a) => (Array.isArray(a) ? a : []).filter((t) => t && t.id != null); // 任務清單：缺或壞＝空
const httpsUrl = (u) => (typeof u === "string" && /^https:\/\/\S+$/.test(u) ? u : "");

function read(text) {
  if (text == null) return { err: W.noData };
  let j;
  try { j = JSON.parse(text); } catch { return { err: W.broken }; }
  if (!j || !Array.isArray(j.nodes) || !j.sources) return { err: W.notView };
  return { j };
}

function ticket(t, node) {
  const state = str(t.state);
  return {
    id: String(t.id), title: str(t.title), url: httpsUrl(t.url),
    active: state === "active", state,
    node, proposal: "", line: "",
    due: str(t.due).slice(0, 10),
    needsDecision: state === "waiting",
    done: state === "done", // finished today: drawn struck through, not counted
  };
}
// Someone is on it now: the task says so, else its state does
const isWorking = (t) => str(t.state) !== "done" && (typeof t.working === "boolean" ? t.working : str(t.state) === "active");

const SCHEMA_VERSION = 1; // 跟 contract.cjs 同一個數字（測試比對）
const MAX_IDS = 5;
// 樹上方要說的話：檔案（或它的來源檔）比面板新、有不認得的狀態
function notesOf(j) {
  const src = j.sources.tasks ?? {};
  const newer = [j, src, j.sources.checks].some((x) => x?.schema_version > SCHEMA_VERSION);
  const byState = new Map();
  for (const t of list(src.unknown_states)) byState.set(str(t.state), [...(byState.get(str(t.state)) ?? []), String(t.id)]);
  const unread = Array.isArray(j.sources.decisions?.warnings) ? j.sources.decisions.warnings.length : 0;
  return [...(newer ? [W.newerFile] : []), ...(unread ? [W.unreadCards(unread)] : []),
    ...[...byState].map(([state, ids]) => W.unknownState(state, ids.slice(0, MAX_IDS), Math.max(0, ids.length - MAX_IDS)))];
}

// 人工檢查要人動手的事 → words.js 的鍵，一件一枚標籤。狀態由 view.cjs 判斷，這裡只換成字；manual_ok 沒事，不畫
const MANUAL_TAG = { manual_never_run: "neverRun", manual_overdue: "checkOverdue" };
const manualTags = (n) => [MANUAL_TAG[str(n.health)], n.no_reminder === true && "noReminder"].filter(Boolean);

// view json → { doc } | { err }（own／subtree 由 logic.js scopeDoc 算）
export function docFromView(text, slug = "") {
  const r = read(text);
  if (r.err) return r;
  const nodes = new Map();
  for (const n of r.j.nodes) {
    if (!n || typeof n.id !== "string" || nodes.has(n.id)) continue;
    nodes.set(n.id, {
      id: n.id, parent: typeof n.parent === "string" ? n.parent : null, children: [],
      purpose: str(n.purpose), status: n.status === "paused" || n.status === "planned" ? n.status : "active",
      health: "", // 機器跑的檢查不畫；人工檢查要人動手的才畫（manualTags）
      manual: manualTags(n),
      tickets: (Array.isArray(n.tasks) ? n.tasks : []).filter((t) => t && t.id != null).map((t) => ticket(t, n.id)),
      own: { active: 0, todo: 0 }, subtree: { active: 0, todo: 0 },
    });
  }
  if (nodes.size === 0) return { err: W.noNodes };
  // view json 是前序（父在前）：照檔案順序掛子節點
  for (const n of nodes.values()) if (n.parent && nodes.has(n.parent)) nodes.get(n.parent).children.push(n.id);
  const roots = [...nodes.values()].filter((n) => !n.parent || !nodes.has(n.parent));
  if (roots.length !== 1) return { err: W.oneRoot };
  const unbound = list(r.j.unbound);
  const ub = (hasNode) => unbound.filter((t) => Boolean(str(t.node)) === hasNode).map((t) => ticket(t, str(t.node)));
  // 綁在草稿目的（draft:<slug>，等 review 轉正）的票：放「需要新目的」，不跟沒標目的的混在一起
  const drafts = list(r.j.draft_bound).map((t) => ({ ...ticket(t, str(t.node)), proposal: str(t.node) })); // 建議欄＝等轉正的那個草稿
  const mismatch = list(r.j.mismatch).map((t) => ({ ...ticket(t, str(t.node)), line: str(t.line) }));
  return {
    doc: {
      project: slug, source: VIEW_SRC, updated: str(r.j.generated_at), nodes, root: roots[0].id, notes: notesOf(r.j),
      // no_purpose：人說了刻意不掛目的。不在 REVIEW_KINDS，所以不算要整理；放在 review 底下，票號縮寫與卡片歸屬才認得到它
      review: { unlabeled: ub(false), unknown_node: ub(true), new_purpose: drafts, mismatch, no_purpose: list(r.j.no_purpose).map((t) => ticket(t, str(t.node))) },
    },
  };
}

// 所有專案的 task → 一張表 { items }（面板註解說的「today」）：轉圈＝active，等人處理＝waiting
export function todayFromViews(texts) {
  const items = [];
  for (const [slug, text] of Object.entries(texts ?? {})) {
    const r = read(text);
    if (r.err) continue;
    const tasks = [...r.j.nodes.flatMap((n) => (Array.isArray(n?.tasks) ? n.tasks : [])), ...list(r.j.unbound), ...list(r.j.draft_bound), ...list(r.j.no_purpose)];
    for (const t of tasks.filter((x) => x && x.id != null)) {
      items.push({ id: String(t.id), title: str(t.title), source: "", project: slug, due: str(t.due).slice(0, 10), done: str(t.state) === "done",
        flags: [], working: isWorking(t), agent: address(t.agent) }); // 等人處理的紅字由 ticket().needsDecision 決定；flags 會原樣畫在票名前，不放
    }
  }
  return { items, date: "" };
}

// Where "Back" goes: the first view json that names it
export function backFromViews(texts) {
  for (const text of Object.values(texts ?? {})) {
    const r = read(text);
    const back = r.err ? "" : address(r.j.back);
    if (back) return back;
  }
  return "";
}

// decisions[] → 面板的卡片形狀（同 plugins.js 的卡片，plugin＝VIEW_SRC，由面板自己回答）。
// 細節（預設收起）＝提問日、目的路徑
export function cardsFromView(text, slug) {
  const r = read(text);
  if (r.err) return [];
  const parent = new Map(r.j.nodes.filter((n) => n && typeof n.id === "string").map((n) => [n.id, str(n.parent)]));
  const pathOf = (id) => { const out = []; for (let cur = id, hop = 0; cur && parent.has(cur) && hop < 100; cur = parent.get(cur), hop++) out.unshift(cur); return out.join(" › "); };
  return (Array.isArray(r.j.decisions) ? r.j.decisions : []).filter((d) => d && d.id != null).map((d) => {
    const opts = (Array.isArray(d.options) ? d.options : []).filter((o) => o && o.label != null);
    const uid = `${slug}:${d.id}${str(d.rev) ? `:${d.rev}` : ""}`; // 合併後可能有兩張同號的卡
    const c = {
      key: `${VIEW_SRC}:${uid}`, plugin: VIEW_SRC, uid, id: String(d.id), rev: str(d.rev), title: str(d.question), ticket: str(d.task), project: slug, text: "",
      buttons: opts.map((o) => ({ label: String(o.label), desc: str(o.cost), star: false })),
      reply: true, note: "", links: [], state: "", error: "", agent: address(d.agent),
    };
    const path = pathOf(str(d.node));
    const status = [str(d.asked) ? W.asked(d.asked) : "", path ? W.purposePath(path) : ""].filter(Boolean).join("  ");
    c.details = [status].filter(Boolean);
    return c;
  });
}

const letter = (i) => String.fromCharCode(65 + i);
const labels = (c) => c.buttons.map((b) => b.label);
const sq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`; // 給人貼進 shell 的指令：單引號裡什麼都不會被執行
export const answerCommand = (c) => `decide.cjs answer --id ${c.id} --choice ${labels(c).map((_, i) => letter(i)).join("|") || "A"}`;
// 記下這個答案要跑的指令，給沒有安裝紀錄的專案顯示
export function answerHint(c, label, text = "") {
  if (text) return W.recordAnswer(`decide.cjs answer --id ${c.id} --text ${sq(text)}`);
  const i = labels(c).indexOf(label);
  return W.recordAnswer(i < 0 ? answerCommand(c) : `decide.cjs answer --id ${c.id} --choice ${letter(i)}`);
}

// ───── 按下就記錄 ─────
// 要跑哪支程式、在哪個資料夾跑，只讀 /pt-plant 寫在家目錄的安裝紀錄，不讀資料檔：資料檔可能是別的程式寫的。
// 每個參數分開交給系統，不經 shell，所以題目或答案裡的文字不會變成指令。
export const RUN_MS = 25000; // 比 decide.cjs 等通知程式的 15 秒長
export const recordFile = (home, slug) => `${home}/.config/purpose-tree/panel/${slug}.json`;
const abs = (p) => typeof p === "string" && p.startsWith("/");
// null＝沒有紀錄；false＝有，但不能用（舊版寫的沒有 skills，或壞了）：重跑 /pt-plant 就會補上
export function recordOf(text) {
  if (text == null) return null;
  let r;
  try { r = JSON.parse(text); } catch { return false; }
  return Boolean(r) && abs(r.repo) && abs(r.node) && abs(r.skills) && { repo: r.repo, node: r.node, skills: r.skills };
}
const decide = (rec, c, args) => ({ command: rec.node, cwd: rec.repo,
  args: [`${rec.skills}/purpose-decide/scripts/decide.cjs`, args[0], "--id", c.id, ...(c.rev ? ["--rev", c.rev] : []), ...args.slice(1), "--json"] });
export function answerRun(rec, c, { index = -1, text = "" }) {
  return decide(rec, c, ["answer", ...(text ? ["--text", text] : ["--choice", letter(index)])]);
}
export const tellRun = (rec, c) => decide(rec, c, ["notify"]);
// 記下之後馬上重寫這個專案的資料檔（用上次的任務，不連線），不等背景工作
export const refreshRun = (rec, { dir, home, slug }) => ({ command: rec.node, cwd: rec.repo,
  args: [`${rec.skills}/purpose-tree/adapters/views/herdr/refresh.cjs`, "--no-fetch", "--repo", rec.repo, "--out", `${dir}/${slug}.json`, "--tasks", recordFile(home, slug).replace(/\.json$/, ".tasks.json")] });

// 跑完的結果：r＝exec 的回傳；起不來＝{ error }；太久沒回＝null
const lastLine = (s) => str(s).trim().split("\n").at(-1) ?? "";
// 沒成功的原因，一行。程式、node 或專案資料夾搬走了＝重跑 /pt-plant；node 當掉時最後一行只是版本號，取錯誤那行
function why(r) {
  const err = str(r.stderr);
  if (/No such file|os error 2\b/.test(r.error ?? "") || /^Error: Cannot find module/m.test(err)) return W.rerun;
  return r.error || (/^\w*Error: .*$/m.exec(err)?.[0] ?? lastLine(err)) || `exit ${r.code}`;
}
const outOf = (r) => { try { return JSON.parse(lastLine(r.stdout)) ?? {}; } catch { return {}; } };
// → { ok, note, answer }：answer＝檔案裡記下的那句
export function answerResult(r) {
  if (!r) return { ok: false, note: W.notSure };
  if (r.code !== 0) return { ok: false, note: W.notRecorded(why(r).replace(/^Not recorded: /, "")) };
  const j = outOf(r);
  return { ok: true, note: toldNote(j), answer: str(j.answer) };
}
export function tellResult(r) {
  if (!r) return W.maybeTold;
  return toldNote(outOf(r)) || W.notTold(why(r));
}
// 資料檔重寫了＝""，沒有＝原因（refresh.cjs 的那行前面有時間）
export function refreshResult(r) {
  if (!r) return "timeout";
  return r.code === 0 ? "" : why(r).replace(/^\d{4}-\S+Z /, "");
}
function toldNote(j) {
  if (j.told === "sent") return W.told;
  if (j.told === "none") return W.noNotifier;
  if (j.told === "unsure") return W.maybeTold;
  return j.told ? W.notTold(str(j.said) || j.told) : "";
}

// to_take[] → 一題一行：已經答了，還沒有 agent 接手。最新的在前
export const takingKey = (slug, id, rev, answer) => `${slug}:${id}:${rev}:${answer}`; // 改了答案就是另一行：上一個答案的通知結果不留在這行
export const MAX_TAKING = 4;
const MAX_ANSWER = 24;
export function takingFromView(text, slug) {
  const r = read(text);
  if (r.err) return [];
  return list(r.j.to_take).map((d) => {
    const answer = str(d.choice) || str(d.answer);
    return { key: takingKey(slug, d.id, str(d.rev), str(d.answer)), id: String(d.id), rev: str(d.rev), project: slug, text: W.taking(String(d.id), [...answer].length > MAX_ANSWER ? `${[...answer].slice(0, MAX_ANSWER).join("")}…` : answer) };
  }).reverse();
}
