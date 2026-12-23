// 資料層：把 view.cjs --json（每個專案一個檔）轉成面板畫的形狀。面板其餘部分（main.js、logic.js…）沿用原本的私人面板。
// 對應：樹 → doc（docFromView）；task state → active 轉圈（today 的 working）、waiting 紅字（票的 needsDecision）；
// decisions[] → 原本 board 的決策卡。面板不寫入：按選項或「其他…」只顯示 decide.cjs answer 指令（answerHint）。

import { W } from "./words.js";

export const VIEW_SRC = "view"; // 卡片來源：view json 的 decisions[]（面板自己回答：顯示指令，不寫入）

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
  return [...(newer ? [W.newerFile] : []),
    ...[...byState].map(([state, ids]) => W.unknownState(state, ids.slice(0, MAX_IDS), Math.max(0, ids.length - MAX_IDS)))];
}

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
      health: "", // 原本的面板不畫健康檢查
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
      review: { unlabeled: ub(false), unknown_node: ub(true), new_purpose: drafts, mismatch },
    },
  };
}

// 所有專案的 task → 一張表 { items }（面板註解說的「today」）：轉圈＝active，等人處理＝waiting
export function todayFromViews(texts) {
  const items = [];
  for (const [slug, text] of Object.entries(texts ?? {})) {
    const r = read(text);
    if (r.err) continue;
    const tasks = [...r.j.nodes.flatMap((n) => (Array.isArray(n?.tasks) ? n.tasks : [])), ...list(r.j.unbound), ...list(r.j.draft_bound)];
    for (const t of tasks.filter((x) => x && x.id != null)) {
      items.push({ id: String(t.id), title: str(t.title), source: "", project: slug, due: str(t.due).slice(0, 10), done: str(t.state) === "done",
        flags: [], working: isWorking(t) }); // 等人處理的紅字由 ticket().needsDecision 決定；flags 會原樣畫在票名前，不放
    }
  }
  return { items, date: "" };
}

// decisions[] → 面板的卡片形狀（同 plugins.js 的卡片，plugin＝VIEW_SRC，由面板自己回答：顯示指令）。
// 細節（預設收起）＝提問日、目的路徑、怎麼記下答案
export function cardsFromView(text, slug) {
  const r = read(text);
  if (r.err) return [];
  const parent = new Map(r.j.nodes.filter((n) => n && typeof n.id === "string").map((n) => [n.id, str(n.parent)]));
  const pathOf = (id) => { const out = []; for (let cur = id, hop = 0; cur && parent.has(cur) && hop < 100; cur = parent.get(cur), hop++) out.unshift(cur); return out.join(" › "); };
  return (Array.isArray(r.j.decisions) ? r.j.decisions : []).filter((d) => d && d.id != null).map((d) => {
    const opts = (Array.isArray(d.options) ? d.options : []).filter((o) => o && o.label != null);
    const uid = `${slug}:${d.id}`;
    const c = {
      key: `${VIEW_SRC}:${uid}`, plugin: VIEW_SRC, uid, id: String(d.id), title: str(d.question), ticket: str(d.task), project: slug, text: "",
      buttons: opts.map((o) => ({ label: String(o.label), desc: str(o.cost), star: false })),
      reply: true, note: "", links: [], state: "", error: "",
    };
    const path = pathOf(str(d.node));
    const status = [str(d.asked) ? W.asked(d.asked) : "", path ? W.purposePath(path) : ""].filter(Boolean).join("  ");
    c.details = [status, W.recordAnswer(answerCommand(c))].filter(Boolean);
    return c;
  });
}

const letter = (i) => String.fromCharCode(65 + i);
const labels = (c) => c.buttons.map((b) => b.label);
export const answerCommand = (c) => `decide.cjs answer --id ${c.id} --choice ${labels(c).map((_, i) => letter(i)).join("|") || "A"}`;
// 按了選項或送出「其他…」：面板不寫入，回要跑的指令
export function answerHint(c, label, text = "") {
  if (text) return W.recordAnswer(`decide.cjs answer --id ${c.id} --text ${JSON.stringify(text)}`);
  const i = labels(c).indexOf(label);
  return W.recordAnswer(i < 0 ? answerCommand(c) : `decide.cjs answer --id ${c.id} --choice ${letter(i)}`);
}
