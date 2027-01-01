// 目的樹面板的純邏輯（不 import herdr，方便 node --test）。
// 面板讀的是 view.cjs --json，由 view-data.js 轉成這裡用的 doc。
// 註解裡的「today」＝todayFromViews 的 items：所有專案的票攤平成一張表。
import { nextWorkday, bucket } from "./today.js";
import { W } from "./words.js";

// 圓點：total＝子樹進行中＋待做（畫在實心圓裡）；busy＝子樹有進行中（外圈轉動）。total 0 的整列變灰。
export function dot(node) {
  const { active, todo } = node.subtree;
  return { busy: active > 0, total: active + todo };
}

const total = (n) => n.subtree.active + n.subtree.todo;

// 分頁（公司／個人）旁的數字＝該分頁各專案「畫面上」根圓點的票數加總。吃 scopeDoc 後的 doc，所以跟著範圍按鈕變。
export const tabTicketCount = (scopedDocs) => scopedDocs.reduce((s, d) => s + (d?.nodes.get(d.root) ? dot(d.nodes.get(d.root)).total : 0), 0);

// ───── 票的範圍與三個開關（round j／k）─────
// 近期＝逾期、N+2 個工作日內到期（N＝今天，工作日算法同 today.js）、進行中、待決策（waiting 或有決策卡）、今天完成。
// 其餘（含沒有 due 的）＝「N+2 以後」。due 一律先 today 的 info(id).due、沒有才用票自己的（ticketDue，顏色、日期、排序同一順序）。
// 「今日」＝同一套，只是到期日只算到今天。
export function isNear(tk, { today, info, hasCard }, until = nextWorkday(today, 2)) {
  if (tk.done || tk.active || tk.needsDecision || hasCard(tk)) return true;
  const due = ticketDue(tk, info(tk.id));
  return Boolean(due) && due <= until;
}
// 範圍按鈕依這個順序輪流，由小到大；沒有記錄時是 near。
export const SCOPES = ["today", "near", "all"];
export const nextScope = (s) => SCOPES[(SCOPES.indexOf(s) + 1) % SCOPES.length];
// 回一份新 doc：只留 scope 範圍內的票；每個節點的 own／subtree 一律由「留下的票」重算（完成的票列出但不計數），
// 數字因此永遠跟畫面上的票一致（不用樹資料自帶的 own／subtree）。
export function scopeDoc(doc, { today, info, hasCard, scope }) {
  const ctx = { today, info, hasCard };
  const keep = scope === "all" ? () => true : (t) => isNear(t, ctx, scope === "today" ? today : undefined);
  const nodes = new Map();
  for (const n of doc.nodes.values()) nodes.set(n.id, { ...n, tickets: n.tickets.filter(keep) });
  const own = (n) => {
    // 進行中（轉圈）＝today 資料標 working（有 agent 正在做這張票）；票在 tracker 上的狀態不算。
    // 跟票列 ticketDot 的 busy 同一條件
    const live = n.tickets.filter((t) => !t.done), active = live.filter((t) => ctx.info?.(t.id)?.working === true).length;
    return { active, todo: live.length - active };
  };
  const seen = new Set();
  const sub = (id) => {
    const n = nodes.get(id);
    if (!n || seen.has(id)) return { active: 0, todo: 0 }; // 壞資料有環
    seen.add(id);
    n.own = own(n);
    const s = { ...n.own };
    for (const c of n.children) { const x = sub(c); s.active += x.active; s.todo += x.todo; }
    return (n.subtree = s);
  };
  sub(doc.root);
  for (const n of nodes.values()) if (!seen.has(n.id)) { n.own = own(n); n.subtree = n.own; }
  return { ...doc, nodes };
}

// ───── 一個 Space 一份記錄 ─────
// { tickets: 展開（折疊／展開）, scope: 範圍（今日／近期／全期）, empty: 全樹（分枝／全樹）, folds }，所有專案共用。
// folds：專案 → 使用者一個一個點出來的差異 { collapsed: 收起的, shown: 分枝時點開看沒票的, shut: 展開時收掉票的 }。
// 只存差異，樹每次由按鈕算（treeState），所以按鈕寫的和樹不會矛盾。
const FOLDS = ["collapsed", "shown", "shut"];
const START = { tickets: false, scope: "near", empty: false, folds: {} };
const isMap = (o) => Boolean(o) && typeof o === "object" && !Array.isArray(o);
const parseMap = (raw) => { try { const o = JSON.parse(raw ?? "{}"); return isMap(o) ? o : {}; } catch { return {}; } };
const strings = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === "string") : []);

// localStorage "spaceViews"：space id → 記錄；壞掉的欄位退回預設
export function parseSpaceViews(raw) {
  return Object.fromEntries(Object.entries(parseMap(raw)).filter(([, v]) => isMap(v)).map(([sid, v]) => [sid, {
    tickets: v.tickets === true, scope: SCOPES.includes(v.scope) ? v.scope : START.scope, empty: v.empty === true,
    folds: Object.fromEntries(Object.entries(isMap(v.folds) ? v.folds : {}).map(([p, f]) => [p, Object.fromEntries(FOLDS.map((k) => [k, strings(f?.[k])]))])),
  }]));
}
export const spaceView = (views, sid) => views?.[sid] ?? START;

// 舊版以專案為 key 存在 views／collapsed／hideEmpty／tkOpen（所有 space 共用）。取專案 p 的按鈕當起點，各專案收起的目的照留。
// 更舊的記錄：沒有 tickets 看 tkOpen 是否非空，沒有 scope 看 far；完全沒有按鈕記錄時，有收合記錄而且 hideEmpty 空＝全樹。
// 沒有 hideEmpty 的 collapsed 是更早的「最小」，不沿用。
// others：p 沒有舊記錄時可以改用的專案（上次打開的專案已經不在了才給）。
export function oldView({ views, collapsed, hideEmpty, tkOpen }, p, others = []) {
  const all = parseMap(views);
  if (!isMap(all[p])) p = others.find((x) => isMap(all[x])) ?? p;
  const folded = hideEmpty == null ? {} : parseCollapsed(collapsed), v = all[p];
  const folds = Object.fromEntries(Object.entries(folded).map(([k, ids]) => [k, { collapsed: ids, shown: [], shut: [] }]));
  const listed = (parseCollapsed(tkOpen)[p] ?? []).length > 0;
  if (!isMap(v)) return { ...START, tickets: Boolean(folded[p]) && listed, empty: Boolean(folded[p]) && !parseCollapsed(hideEmpty)[p]?.length, folds };
  return { tickets: typeof v.tickets === "boolean" ? v.tickets : listed, scope: SCOPES.includes(v.scope) ? v.scope : v.far === true ? "all" : START.scope, empty: v.empty === true, folds };
}

// 按一顆按鈕，回新記錄。跟這顆按鈕矛盾的手動差異在每個專案都清掉：折疊／展開＝全部重來，分枝／全樹＝收起的留著，範圍＝只重列票。
export function pressView(rec, key) {
  const kept = key === "tickets" ? [] : key === "empty" ? ["collapsed"] : ["collapsed", "shown"];
  return { ...rec, [key]: key === "scope" ? nextScope(rec.scope) : !rec[key],
    folds: kept.length ? Object.fromEntries(Object.entries(rec.folds).map(([p, f]) => [p, { collapsed: [], shown: [], shut: [], ...Object.fromEntries(kept.map((k) => [k, f[k]])) }])) : {} };
}
export const withFold = (rec, p, change) => ({ ...rec, folds: { ...rec.folds, [p]: { collapsed: [], shown: [], shut: [], ...rec.folds[p], ...change } } });

// 專案 p 的樹怎麼畫：按鈕算出來的，再套上手動差異
export function treeState(doc, rec, p) {
  const st = viewState(doc, rec), f = rec.folds[p];
  const less = (set, ids) => new Set([...(set ?? [])].filter((id) => !ids?.includes(id)));
  return { collapsed: new Set(f?.collapsed), hideEmpty: less(st.hideEmpty, f?.shown), tkOpen: less(st.tkOpen, f?.shut) };
}

// 展開狀態＝{ collapsed, hideEmpty }（都是節點 id 集合）。
//   collapsed：整個收起，子孫都不列。
//   hideEmpty：只列有票的子節點，沒票的子節點不列（不畫箭頭提示，由右上「分枝／全樹」開關控制）。
// 精簡＝每個有子節點的節點都 hideEmpty：只剩有票的節點與通往它們的祖先；整棵沒票時只剩根。
// showEmpty（開關「全樹」）開 → hideEmpty 空，整棵都列。之後點圓點仍可各自展開／收合。
export function minimalState(doc, { showEmpty = false } = {}) {
  return { collapsed: new Set(), hideEmpty: showEmpty ? new Set() : new Set([...doc.nodes.values()].filter((n) => n.children.length > 0).map((n) => n.id)) };
}
// 「展開」＝精簡的路徑，再讓每個自己有票的目的自動展開出票節點（不展開說明）。
export function ticketModeState(doc, opts) {
  return { ...minimalState(doc, opts), tkOpen: new Set([...doc.nodes.values()].filter((n) => n.tickets.length > 0).map((n) => n.id)) };
}

// 同一目的底下的票順序：未完成依 due 由近到遠（逾期自然在最前；沒 due 的排在有 due 之後；同 due 保持原順序），完成的最後。
// info(id)＝today 裡那張票（{ due, done }）或 null。
export function orderTickets(list, info) {
  const key = (t) => {
    const i = info(t.id);
    const due = i?.due || t.due || ""; // today 的 due 優先，沒有才用樹資料票自己的 due（isNear 同一順序）
    const done = Boolean(t.done || i?.done);
    return [done ? 2 : due ? 0 : 1, done || !due ? "" : due.slice(0, 10)];
  };
  return list.map((t, k) => [t, k, key(t)]).sort((a, b) => a[2][0] - b[2][0] || (a[2][1] < b[2][1] ? -1 : a[2][1] > b[2][1] ? 1 : 0) || a[1] - b[1]).map(([t]) => t);
}

// 點節點圓點：有被隱藏的沒票子節點 → 先全部列出（手動展開＝看全部子節點）；否則切換收合。回新 state。
export function toggleNode(doc, state, id) {
  const collapsed = new Set(state.collapsed), hideEmpty = new Set(state.hideEmpty);
  const n = doc.nodes.get(id);
  const hidden = hideEmpty.has(id) && !collapsed.has(id) && n?.children.some((c) => doc.nodes.has(c) && total(doc.nodes.get(c)) === 0);
  if (hidden) hideEmpty.delete(id);
  else if (collapsed.has(id)) { collapsed.delete(id); }
  else collapsed.add(id);
  return { collapsed, hideEmpty };
}

// 攤平成要畫的列（前序）。openId＝被選的目的（列出它的票）；tkOpen＝不用選中也列票的目的 id 集合（「展開」開關用）。
// 票接在子目的之後，當成樹上的子節點；order＝票的排序函式（預設維持原順序）。
// 每列：{ kind, node, depth, last, guides, hasChildren, collapsed, expanded, more }
//   kind＝"node"（目的）或 "ticket"（票；多帶 ticket，node 是它所屬的目的，不會有子孫）。
//   guides[k]（k＝1..depth-1）＝第 k 層的祖先後面還有兄弟，該欄要畫直線。根是第 0 層，沒有 elbow。
//   hasChildren＝有子目的（可點）；expanded＝至少列出一個子節點（含票；圓點下方接線）；
//   more＝底下還有沒列出的子目的（收起，或被 hideEmpty 藏起的沒票子節點）；畫面不再用它畫箭頭（回饋 10），測試與狀態判斷仍用。
export function visibleRows(doc, collapsed = new Set(), hideEmpty = new Set(), openId = null, { tkOpen = new Set(), order = (l) => l, keep = new Set() } = {}) {
  const out = [];
  const seen = new Set();
  const walk = (id, depth, last, guides) => {
    const n = doc.nodes.get(id);
    if (!n || seen.has(id)) return; // 壞資料有環時不無限遞迴
    seen.add(id);
    const kids = n.children.filter((c) => doc.nodes.has(c) && !seen.has(c));
    const hasChildren = kids.length > 0, isCollapsed = hasChildren && collapsed.has(id);
    const shown = isCollapsed ? [] : hideEmpty.has(id) ? kids.filter((c) => total(doc.nodes.get(c)) > 0 || keep.has(c)) : kids;
    const listed = id === openId || (tkOpen.has(id) && !isCollapsed) ? order(n.tickets) : [];
    const tks = listed;
    out.push({ kind: "node", node: n, depth, last, guides, hasChildren, collapsed: isCollapsed, expanded: shown.length + tks.length > 0, more: shown.length < kids.length });
    const next = depth === 0 ? [] : [...guides, !last];
    shown.forEach((c, i) => walk(c, depth + 1, i === shown.length - 1 && tks.length === 0, next));
    const tkRow = (tk, last) => ({ kind: "ticket", ticket: tk, node: n, depth: depth + 1, last, guides: next, hasChildren: false, collapsed: false, expanded: false, more: false });
    tks.forEach((tk, i) => out.push(tkRow(tk, i === tks.length - 1)));
  };
  walk(doc.root, 0, true, []);
  return out;
}

// 票節點的圓點：不放數字。kind＝todo（專案色）／decide（t.blocked）／done（淡灰小點）；busy＝外圈轉動（有活著的 agent 在做；Linear started 不算）。
export function ticketDot(tk, { decide = false, working = false } = {}) {
  if (tk.done) return { kind: "done", busy: false };
  return { kind: decide ? "decide" : "todo", busy: working };
}

// 票節點轉圈的色調：待決策 decide、暫停目的 muted、其餘（進行中）working
export const ticketSpinTone = (kind, paused) => (kind === "decide" ? "decide" : paused ? "muted" : "working");

// 狀態色：直接取主題 token，跟 herdr 左下角 agents 清單同一來源（workspace-chrome：working 用 t.working、「Needs you」用 t.blocked）。
export const statusColors = (t) => ({ decide: t.blocked, working: t.working });

// 票全名：票號在標題前面（沒標題就只有票號）；cards 是還沒展開的決策卡，有編號的寫在最前面
export const ticketLabel = (tk, short, cards = []) => [...cards.map((c) => c.id), short?.get(tk.id) ?? tk.id, tk.title].filter(Boolean).join(" ");

// 長數字票號短號：<字母>-<15–19 位數字>（有些 tracker 的 id 是一長串數字）顯示成 <前兩字母大寫>-<末 4 碼>；
// 同一份顯示資料裡末碼撞號的幾張一起加長到能區分。回 Map(原號 → 顯示號)，其他票號原樣。
export const LONG_ID = /^([a-z]+)-(\d{15,19})$/i;
export function shortIds(ids) {
  const longs = [...new Set(ids)].map((id) => [id, LONG_ID.exec(id)]).filter(([, m]) => m).map(([id, m]) => [id, m[2], m[1].slice(0, 2).toUpperCase()]);
  const out = new Map(ids.map((id) => [id, id]));
  for (const [id, g, pre] of longs) {
    let k = Math.min(4, g.length);
    while (k < g.length && longs.some(([o, h]) => o !== id && h.slice(-k) === g.slice(-k))) k++;
    out.set(id, `${pre}-${g.slice(-k)}`);
  }
  return out;
}

// 需驗三種，固定順序；每種的標題與每張票的建議目的。
// 標題在 words.js（W.review[key]），跟著 props.lang
export const REVIEW_KINDS = ["unlabeled", "unknown_node", "new_purpose", "mismatch"].map((key) => ({ key, get label() { return W.review[key]; } }));
export function suggestion(kind, t) {
  if (kind === "unknown_node") return t.node ? W.notInTree(t.node) : "";
  if (kind === "mismatch") return W.mismatch(t.node, t.line);
  if (kind === "new_purpose") return t.proposal;
  return "";
}
// The four kinds as one list: [{ ticket, hint }], the hint saying which kind it is.
export const reviewList = (doc) => REVIEW_KINDS.flatMap(({ key, label }) => (doc.review[key] ?? []).map((ticket) => {
  const s = suggestion(key, ticket);
  return { ticket, hint: key === "new_purpose" && s ? `${label}${W.sep}${s}` : s || label };
}));

// 專案清單：資料夾裡的 <slug>.json，排序；記住的專案不在清單就用第一個。
export function projectsFrom(names) {
  return [...new Set((names ?? []).map((f) => /^([\w-]+)\.json$/.exec(String(f).trim())?.[1]).filter(Boolean))].sort();
}
export const pickProject = (list, stored) => (list.includes(stored) ? stored : list[0] ?? "");
export const projectLabel = (slug) => (slug ? slug[0].toUpperCase() + slug.slice(1) : "");

// 舊版 localStorage 的收合集合（以專案為 key，oldView 讀）；壞掉就當空。
export function parseCollapsed(raw) {
  try {
    const o = JSON.parse(raw ?? "{}");
    if (!o || typeof o !== "object" || Array.isArray(o)) return {};
    const out = {};
    for (const [k, v] of Object.entries(o)) if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string");
    return out;
  } catch { return {}; }
}

// 專案在 herdr spaces 的顏色，跟左側 Spaces 側欄的圖示底色一致（12/14）。
// 對應：資料夾裡 projects.json 的 space 欄位（opts.name）優先，指定了卻找不到就回 null、不猜；
// 沒指定才比對 space 名稱＝專案 slug（去掉符號、不分大小寫），本機優先。不比對資料夾：space.folder 不可靠（曾把一個專案配到另一個 space）。
// 換算照 herdr 的 Spaces 側欄：沒選顏色當 ansi6；#hex 原樣，否則 MARK，再否則主題同名 token。
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
export function spaceColor(slug, spaces, colors, { name, theme } = {}) {
  if (!Array.isArray(spaces)) return null;
  const key = norm(name || slug);
  if (!key) return null;
  const match = (x) => norm(x.name) === key;
  const sp = spaces.find((x) => !x.machine && match(x)) ?? spaces.find(match);
  if (!sp) return null;
  const c = colors?.[sp.id];
  const v = typeof c === "string" ? c : "ansi6";
  return v.startsWith("#") ? v : MARK[v] ?? theme?.[v] ?? null;
}
// A card's Details row: a click, once made, wins; start (props.details, for screenshots) only sets the first state.
export const detailsOpen = (state, uid, start) => (typeof state?.[uid] === "boolean" ? state[uid] : Boolean(start));
// Same palette and rule as the Spaces sidebar gives a new space: least-used color, first in this order on a tie.
const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
export const markColor = (c) => (PALETTE.includes(c) ? MARK[c] : null);
export function parseKept(text) {
  try { const j = JSON.parse(text ?? ""); return j && typeof j === "object" && !Array.isArray(j) ? j : {}; } catch { return {}; }
}
// Projects without a same-name space: { slug: palette name }. spaceFills = { slug: hex } of projects that have a space
// (counted as used); kept = earlier result, so a color once given never moves (the sidebar keeps space.colors the same way).
// A kept project missing from this round (its file unreadable) stays kept, so it gets its color back.
export function fallbackColors(projects, spaceFills, kept) {
  const out = {};
  for (const [p, c] of Object.entries(kept ?? {})) if (!spaceFills[p] && PALETTE.includes(c)) out[p] = c;
  const uses = (c) => projects.filter((p) => (spaceFills[p] ? spaceFills[p] === MARK[c] : out[p] === c)).length;
  for (const p of projects) {
    if (spaceFills[p] || out[p]) continue;
    out[p] = PALETTE.reduce((best, c) => (uses(c) < uses(best) ? c : best));
  }
  return out;
}
// projects config: { projects: [{ slug, color: "ansi4" }] } → { slug: palette name }; only palette names count
export function parseColorMap(text) {
  let j;
  try { j = JSON.parse(text ?? ""); } catch { return {}; }
  const out = {};
  for (const p of Array.isArray(j?.projects) ? j.projects : []) {
    if (typeof p?.slug === "string" && PALETTE.includes(p.color)) out[p.slug] = p.color;
  }
  return out;
}
// Color per project: its space's color, else the one set in the config, else the sidebar rule (kept so it never moves).
export function projectFills(projects, spaceFills, setColors, kept) {
  const fixed = { ...spaceFills };
  for (const p of projects) if (!fixed[p] && setColors?.[p]) fixed[p] = MARK[setColors[p]];
  const next = fallbackColors(projects, fixed, kept);
  return { fills: Object.fromEntries(projects.map((p) => [p, fixed[p] ?? markColor(next[p])])), kept: next };
}
// purpose-projects.json 的 space 欄位 → { slug: Spaces 側欄上的 space 名稱 }；壞檔當空
export function parseSpaceMap(text) {
  let j;
  try { j = JSON.parse(text ?? ""); } catch { return {}; }
  const out = {};
  for (const p of Array.isArray(j?.projects) ? j.projects : []) {
    if (typeof p?.slug === "string" && typeof p.space === "string" && p.space) out[p.slug] = p.space;
  }
  return out;
}

// 專案列的圓點：用專案色原色（同票轉圈的 fill），不經 darkFill；不是 #rrggbb 時退到 fallback。
export function projectDotColor(slug, fills, fallback) {
  const c = fills?.[slug];
  return /^#[0-9a-f]{6}$/i.test(String(c)) ? c : fallback;
}

// 專案名稱的字色：待決策 decide，其餘（含沒票的專案）一律主要前景色。
export function projectNameTone({ flagged }) {
  return flagged ? "decide" : "foreground";
}

// 數字圓的底色：專案色同色相調深，直到白字對比 ≥ 4.5（WCAG AA）。樹線用原色，不經過這裡。
export function contrastWithWhite(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex));
  if (!m) return 0;
  const lin = (i) => { const v = parseInt(m[1].slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
  return 1.05 / (L + 0.05);
}
export function darkFill(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(String(hex))) return null;
  let rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const out = () => "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  for (let i = 0; i < 40 && contrastWithWhite(out()) < 4.5; i++) rgb = rgb.map((v) => v * 0.94);
  return out();
}

// ───── 決策卡片掛到票 ─────
// 卡片的 ticket 欄位先比；沒有就從卡片文字（標題＋text）裡抓票號（ABC-123 這種），對得到樹上的票才掛。
const TICKET_ID = /\b[A-Z][A-Z0-9]*-\d+\b/g;
const nk = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
export const cardText = (c) => [c.title, c.text, c.ticket].filter(Boolean).join(" ");
export const ticketIds = (doc) => new Set([...doc.nodes.values()].flatMap((n) => n.tickets.map((t) => t.id)));

// docs：{ slug: doc }。回 { byTicket: Map("slug|ABC-1" → cards), byNode: Map("slug|purpose" → cards), orphans: Map(slug → cards), stray: cards }。
// 長數字票號（LONG_ID）：卡片可能只寫那串數字、<任意大寫前綴>-<整串數字>，或顯示號（shortIds）。
// 都換成樹上的完整 id 再比對；對不到樹上票的數字不掛。
// 數字前後不能緊貼英數（含全形數字）。short＝面板的 shortIds 對照表（涵蓋所有專案與審查清單）；沒給就用 allIds 算。
const GID = /(?<![A-Za-z0-9０-９])\d{15,19}(?![A-Za-z0-9０-９])/g;
export function cardTicketIds(text, allIds, short = shortIds([...allIds])) {
  const byShort = new Map([...short].filter(([id, s]) => s !== id).map(([id, s]) => [s, id]));
  const byNumber = new Map([...allIds].map((id) => [LONG_ID.exec(id)?.[2], id]).filter(([g]) => g));
  const out = [];
  for (const m of text.matchAll(new RegExp(`${GID.source}|${TICKET_ID.source}`, "g"))) {
    const t = m[0];
    const g = /^\d+$/.test(t) ? t : /^[A-Z][A-Z0-9]*-(\d{15,19})$/.exec(t)?.[1];
    out.push(g ? byNumber.get(g) ?? t : byShort.get(t) ?? t);
  }
  return out;
}

// projects config → Map(normalized name → slug). A project answers to its slug, its space name and its `aliases`;
// a slug is never taken over by another project's space or alias.
export function parseNames(text) {
  let j;
  try { j = JSON.parse(text ?? ""); } catch { return new Map(); }
  const ps = (Array.isArray(j?.projects) ? j.projects : []).filter((p) => typeof p?.slug === "string");
  const out = new Map();
  for (const namesOf of [(p) => [p.slug], (p) => [p.space], (p) => (Array.isArray(p.aliases) ? p.aliases : [])]) {
    for (const p of ps) for (const v of namesOf(p)) {
      const k = typeof v === "string" ? nk(v) : "";
      if (k && !out.has(k)) out.set(k, p.slug);
    }
  }
  return out;
}

// No open card is dropped. One with no task in a tree goes to orphans (slug → cards) when its project is known:
// its task is in that project's review lists, it names the project, or a `fallback` name does (tried in order).
// The rest are stray, except a card that asks not to be shown then (unplaced: "hide").
// A card whose task is finished (the tree says so, or `doneToday(id)`) goes to orphans too: a finished task is not
// drawn red, so nobody would find the card there.
// A card that names a purpose (`node`) and has no open task in a tree goes to byNode ("slug|node" → cards).
// names＝parseNames(config).
const reviewIds = (doc) => new Set(Object.values(doc.review ?? {}).flat().map((t) => t.id));
export function groupCards(cards, docs, short, names = new Map(), doneToday = () => false) {
  const slugs = Object.keys(docs), ids = Object.fromEntries(slugs.map((s) => [s, ticketIds(docs[s])]));
  const done = Object.fromEntries(slugs.map((s) => [s, new Set([...docs[s].nodes.values()].flatMap((n) => n.tickets.filter((t) => t.done).map((t) => t.id)))]));
  const rids = Object.fromEntries(slugs.map((s) => [s, reviewIds(docs[s])]));
  const allIds = new Set(slugs.flatMap((s) => [...ids[s], ...rids[s]]));
  const byTicket = new Map(), byNode = new Map(), orphans = new Map(), stray = [];
  const push = (m, k, c) => m.set(k, [...(m.get(k) ?? []), c]);
  const slugOf = (v) => { const k = nk(v); return k ? slugs.find((s) => nk(s) === k) ?? slugs.find((s) => s === names.get(k)) : undefined; };
  // The tree a card's purpose is in: the one it names for it, else its project's or a fallback's. With no project at all,
  // the only tree that has that purpose; two trees sharing the name is not guessed.
  const purposeSlug = (c) => {
    if (!c.node) return undefined;
    const has = (s) => Boolean(s && docs[s].nodes.has(c.node));
    if (c.nodeProject) return [slugOf(c.nodeProject)].find(has);
    const named = [c.project, ...(c.fallback ?? [])].map(slugOf).filter(Boolean);
    if (named.length) return named.find(has);
    const all = slugs.filter(has);
    return all.length === 1 ? all[0] : undefined;
  };
  for (const c of cards) {
    const slug = slugOf(c.project);
    const pool = slug ? [slug] : slugs;
    // 卡片自己的票號欄位先比：問題裡順口提到的別張票不該搶走這張卡
    const found = [...(c.ticket ? cardTicketIds(String(c.ticket), allIds, short) : []), ...cardTicketIds(cardText(c), allIds, short)];
    let hit = null;
    for (const id of found) {
      const s = pool.find((p) => ids[p].has(id));
      if (s) { hit = [s, id]; break; }
    }
    const finished = hit && (done[hit[0]].has(hit[1]) || doneToday(hit[1]));
    if (hit && !finished) { push(byTicket, `${hit[0]}|${hit[1]}`, c); continue; }
    const under = purposeSlug(c);
    if (under) { push(byNode, `${under}|${c.node}`, c); continue; }
    if (hit) { push(orphans, hit[0], c); continue; }
    const orphanOf = found.map((id) => pool.find((p) => rids[p].has(id))).find(Boolean)
      ?? slug ?? (c.fallback ?? []).map(slugOf).find(Boolean);
    if (orphanOf) push(orphans, orphanOf, c);
    else if (c.unplaced !== "hide") stray.push(c);
  }
  return { byTicket, byNode, orphans, stray };
}

// The cards with no task in a tree, as one list for a tab: [{ label, cards }], its projects in the order shown,
// then the stray ones under the name they gave. Stray cards belong to no tab, so every tab lists them.
export function looseCards(group, projects) {
  const out = projects.filter((p) => group.orphans.has(p)).map((p) => ({ label: projectLabel(p), cards: group.orphans.get(p) }));
  for (const c of group.stray) {
    const label = c.project || W.noProject, hit = out.find((x) => x.label === label);
    if (hit) hit.cards = [...hit.cards, c]; else out.push({ label, cards: [c] });
  }
  return out;
}

// 有待決策的節點＋它所有祖先（收起時也看得到）：ticketKeys＝這個專案有卡片的票號集合，nodeKeys＝直接掛著卡片的目的
export function flaggedNodes(doc, ticketKeys, nodeKeys = new Set()) {
  const out = new Set();
  for (const n of doc.nodes.values()) {
    if (!nodeKeys.has(n.id) && !n.tickets.some((t) => ticketKeys.has(t.id))) continue;
    for (let cur = n, hop = 0; cur && !out.has(cur.id) && hop < 100; cur = doc.nodes.get(cur.parent), hop++) out.add(cur.id);
  }
  return out;
}

// 節點名稱的色調：待決策一律用 t.blocked（含展開中）；其餘展開用前景色，沒票／暫停／計畫降一階
export function nodeTone({ flagged = false, sel = false, empty = false, paused = false, planned = false }) {
  if (flagged) return "decide";
  if (sel) return "foreground";
  return empty || paused || planned ? "muted" : "foreground";
}

// 票節點的點＝今日面板的點（today/main.js 的 row）：12 的格子、6 的實心點、12 的 spinner 轉 900ms。
export const TICKET_MARK = { box: 12, dot: 6, ring: 12, spinner: "mods/workspace-chrome/spinner.svg", spinMs: 900 };

// 決策卡文字去重：卡片已掛在那張票底下，票上已顯示票號與標題。
// 1) 「票號 ＋ 緊接的一段 ＋ 冒號」，那一段（正規化後）是票標題的一部分 → 整段連冒號拿掉；2) 其餘只拿掉跟所屬票相同的票號。
// 冒號前那段不在票標題裡（是題目自己的話）就不動；別張票的號碼保留。
// 括號裡只有票號就連括號拿掉；還有別的字（「CB-12 之後」）就整個括號保留，拿掉票號會變成殘句。
export function dedupeTicket(text, ticketId = "", ticketTitle = "") {
  const s = String(text ?? "");
  if (!ticketId) return s;
  const id = ticketId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const bound = `(?<![\\w-])${id}(?![\\w-])`;
  const OPEN = "[(（\\[【]", CLOSE = "[)）\\]】]", inside = "[^()（）\\[\\]【】]*";
  const alone = `${OPEN}\\s*${id}\\s*${CLOSE}`;
  const title = nk(ticketTitle);
  const withTitle = ticketTitle
    ? s.replace(new RegExp(`(?:${alone}|${bound})\\s*([^：:\\n]{3,60}?)[：:]\\s*`, "g"), (m, pre) => (nk(pre).length >= 3 && title.includes(nk(pre)) ? "" : m))
    : s;
  return withTitle
    .replace(new RegExp(`\\s*${alone}(\\s*)`, "g"), (m, after) => (after ? " " : ""))
    .replace(new RegExp(`${OPEN}${inside}${CLOSE}|${bound}\\s*`, "g"), (m) => (/^[(（[【]/.test(m) ? m : ""))
    .trim();
}
// 卡片標題：「編號 問題」（沒有編號就只有問題），問題裡跟所屬票重複的票號拿掉
export function cardTitle(c, ticketId = "", ticketTitle = "") {
  const q = dedupeTicket(c.title, ticketId, ticketTitle);
  return c.id ? `${c.id} ${q}` : q;
}

// ───── 卡片三層：問題一行 → 選項按鈕（star 那顆用強調色文字）→ 其他… 與細節收合 ─────
export const OTHER = "其他…"; // 「其他…」按鈕的內部代號（顯示的字在 words.js）
// 按鈕一行：「代號：說明」，太長自然折行
export const buttonText = (b) => (b.desc ? `${b.label}${W.sep}${b.desc}` : b.label);
// 中文避頭尾（回饋 4：「」」單獨折到下一行）：gpui 的折行把每個中文字與中文標點都當成可斷點，也不認 U+2060 word joiner（實測）。
// 所以把文字切成不可拆的小段，呼叫端用 flex_wrap 一段一段排，只在段與段之間折行：
// 結尾標點黏前一段、開頭標點黏後一段、英數連成一段（#24、main），空白換成不斷行空白黏在前一段尾。
const CLOSE = /[」』）》〉】。，、！？：；…,.!?:;)\]]/u, OPEN = /[「『（《〈【(\[]/u, WORD = /[A-Za-z0-9#@_~\-/.%$&+=']/;
export function wrapUnits(s) {
  const out = [];
  let open = "";
  for (const ch of String(s ?? "")) {
    const last = out.length - 1;
    // 空白換成 nbsp、留在原位：開頭標點後的接在 open（「( A」），沒有前段時自成一段（前導空白）
    if (ch === " " && open) { open += " "; continue; }
    if (ch === " " && last < 0) { out.push(" "); continue; }
    if (ch === " ") { if (last >= 0) out[last] += " "; continue; }
    if (CLOSE.test(ch) && last >= 0 && !open) { out[last] += ch; continue; }
    if (OPEN.test(ch)) { open += ch; continue; }
    if (WORD.test(ch) && !open && last >= 0 && WORD.test(out[last].slice(-1))) { out[last] += ch; continue; }
    out.push(open + ch); open = "";
  }
  if (open) out.push(open);
  return out;
}
// 按鈕文字顯示「現在的狀態」：開關是關／開各一個詞，範圍是三個詞。
export const viewLabel = (key, v) => W.views[key][key === "scope" ? v : v ? "on" : "off"]; // 字在 words.js

// 「展開」開＝含票狀態（有票的目的自動列出票），關＝折疊；empty 對應「全樹」。
export const viewState = (doc, v) => (v.tickets ? ticketModeState(doc, { showEmpty: v.empty }) : minimalState(doc, { showEmpty: v.empty }));

// 票的 due 一律先 today、沒有才用票自己的（isNear、顏色、日期、排序共用）。
export const ticketDue = (tk, ti) => (ti?.due || tk.due || "").slice(0, 10);
// 顏色分級（同 today.bucket）：0 逾期、1 今天、2 下一工作天、3 下下工作天、4 其他；沒 due 與完成＝4（灰）。
export function ticketBucket(tk, ti, today) {
  if (tk.done || ti?.done) return 4;
  return bucket(ticketDue(tk, ti), today);
}
// 短日期 M/D（不補零）；空值或格式不對回 ""。樹裡的票與審查清單共用同一個寫法。
export function shortDate(due) {
  const [, m, day] = String(due ?? "").slice(0, 10).split("-").map(Number);
  return m && day ? `${m}/${day}` : "";
}
// 票右邊的短日期；沒 due 或完成不顯示。
export function dueLabel(tk, ti) {
  if (tk.done || ti?.done) return "";
  return shortDate(ticketDue(tk, ti));
}

// ───── 選擇（round l）─────
// sel＝null 或 { node } 或 { node, ticket }：同時只選一個目的或一張票。點同一個＝取消。
export const selectNode = (sel, id) => (sel && !sel.ticket && sel.node === id ? null : { node: id });
export const selectTicket = (sel, nodeId, ticketId) => (sel?.ticket === ticketId && sel.node === nodeId ? null : { node: nodeId, ticket: ticketId });

// 每一列在「根 → 被選節點（或票）」這條路徑上的亮法（sparse 陣列，沒亮的欄是 undefined）：
//   on＝這列在路徑上（轉角的橫線、名稱說明展開）；dotBelow＝路徑上的祖先，圓點往下接的線亮；
//   cols[k]＝第 k 層的直線欄在這列亮（k＝1..depth；k＝depth 時是這列自己的轉角欄：上半亮；on 的列下半不亮，因為路徑不往之後的兄弟走）。
// 路徑上每一對 (祖先 a → 路徑子節點 c)：a 之後到 c（含 c）之間的列，c 那一層的欄都亮。
export function pathMarks(rows, sel) {
  const marks = rows.map(() => ({ on: false, dotBelow: false, cols: [] }));
  if (!sel) return marks;
  const find = (ticket) => rows.findIndex((r) => r.node.id === sel.node && (ticket ? r.kind === "ticket" && r.ticket.id === ticket : r.kind === "node"));
  const t = sel.ticket && find(sel.ticket) >= 0 ? find(sel.ticket) : find(null); // 選中的票被濾掉（列不在）：退回它所屬的目的
  if (t < 0) return marks;
  const path = [t];
  let cur = t;
  if (rows[t].kind === "ticket") {
    cur = rows.findLastIndex((r, i) => i < t && r.kind === "node" && r.node.id === sel.node);
    if (cur < 0) return marks;
    path.unshift(cur);
  }
  while (rows[cur].depth > 0) {
    const up = rows.findLastIndex((r, i) => i < cur && r.kind === "node" && r.depth === rows[cur].depth - 1);
    if (up < 0) break;
    path.unshift(up);
    cur = up;
  }
  path.forEach((i) => { marks[i].on = true; });
  for (let j = 0; j + 1 < path.length; j++) {
    const a = path[j], c = path[j + 1], k = rows[c].depth;
    marks[a].dotBelow = true;
    for (let i = a + 1; i <= c; i++) marks[i].cols[k] = true;
  }
  return marks;
}

// ───── round m ─────
// 票尾只放一個東西：有 due＝日期（有網址時日期本身是連結）；沒 due 有網址＝小連結圖示。
export function ticketTail(tk, ti) {
  const text = dueLabel(tk, ti), link = Boolean(tk.url);
  if (text) return { kind: "date", text, link };
  return link ? { kind: "icon", text: "", link } : { kind: "none", text: "", link: false };
}

// 選擇路徑的線：切成 cell px 一格，每格輪流「明暗暗」、相鄰格錯一拍，亮點就沿路徑往下走（round n）。
// frames 是原生輪播、所有 view 共用一個時鐘，錯相位的清單自然同步，不需要重畫。
// round m 以為「frames 在欄狀排版只顯示兩格」，實際是 line_height(2) 的數字是倍數不是 px，加上 2px 字的 █ 只畫成 1px 的點。
export const FLOW = { cell: 4, period: 3, ms: 80 };
export const cellPhases = (i, period = FLOW.period) => Array.from({ length: period }, (_, k) => k === ((i % period) + period) % period);
export const cellFrames = (i) => cellPhases(i).map((on) => (on ? "█" : " "));
// 一段直線：一個多行文字元素，每拍一個字串、每行一格；start＝這段的第一格接在路徑第幾格之後
export function flowFrames(lines, start = 0) {
  return Array.from({ length: FLOW.period }, (_, k) =>
    Array.from({ length: lines }, (_, j) => (cellPhases(j + start)[k] ? "█" : " ")).join("\n"));
}
export const cellsFor = (px) => Math.ceil(px / FLOW.cell);
export const flowStart = (offsetPx) => Math.round(offsetPx / FLOW.cell) % FLOW.period;
// 列高與線寬放這裡，各段 flow 的起始相位跟著它們算（main.js 直接用 SEG_START）
export const ROW = 24, LINE = 2;
export const CORNER_H = ROW / 2 + LINE / 2;
export const SEG_START = { rootBelow: flowStart(ROW + 4), dotBelow: flowStart(ROW), elbowBelow: flowStart(CORNER_H), corner: flowStart(CORNER_H) };

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const lum = (hex) => { const [r, g, b] = rgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export function contrast(a, b) { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
const mix = (a, b, t) => toHex(rgb(a).map((v, i) => v * (1 - t) + rgb(b)[i] * t));

// 決策卡：「待決定」色（t.blocked）以低透明度疊在面板底色上（先混成實色，不靠 alpha）；邊框同色系加深一階。
// 標題色：深色主題直接用該色；淺色主題太亮時，往黑混到對比 ≥4.5。
export function decideCard(bg, fg, amber = "#f5a524", accent = "#5b8def") {
  if (![bg, fg, amber].every((c) => /^#[0-9a-f]{6}$/i.test(String(c)))) return null; // 呼叫端退回舊底色
  const dark = lum(bg) < 0.4;
  const fill = mix(bg, amber, dark ? 0.2 : 0.22);
  const border = mix(bg, amber, dark ? 0.5 : 0.6);
  let title = amber;
  for (let i = 0; i < 30 && contrast(fill, title) < 4.5; i++) title = mix(title, dark ? "#ffffff" : "#000000", 0.1);
  // 選項按鈕不用細框，靠底色：一般鈕比卡底再往琥珀一階，建議鈕再一階；內文對比不到 4.5 就往卡底退
  // 選項按鈕全部同一個底色，比卡底亮一階（回饋 6）；建議那顆只換字色（回饋 4 拿掉標記、回饋 5 拿掉不同底色）：
  // 主題強調色，對比不到 4.5 就往白（深色）／黑（淺色）推。強調色不是 #rrggbb 就用預設藍。
  let opt = mix(fill, "#ffffff", dark ? 0.1 : 0.55);
  for (let k = 0; k < 20 && contrast(opt, fg) < 4.5; k++) opt = mix(opt, fill, 0.2); // 內文對比不到 4.5 就往卡底退
  let rec = /^#[0-9a-f]{6}$/i.test(String(accent)) ? accent : "#5b8def";
  for (let i = 0; i < 30 && contrast(opt, rec) < 4.5; i++) rec = mix(rec, dark ? "#ffffff" : "#000000", 0.1);
  let dim = mix(fg, fill, 0.3); // 次要文字：內文色往底色混 30%，對比不到 4.5 就少混一點（按鈕上只用內文色）
  for (let w = 0.25; w > 0 && contrast(fill, dim) < 4.5; w -= 0.05) dim = mix(fg, fill, w);
  return { fill, border, title, dim, opt, rec };
}

// 右上開關：開與關同一個外觀（token 名，呼叫端對應 theme），只有文字會換；hover 只換底、字不變。
export const switchStyle = (_on) => ({ bg: "hover", fg: "dim", medium: false, hoverBg: "selected" });

// 決策卡只在選中那張票時展開；沒選時票列本身的紅字就是提示
export const cardsVisible = (sel, nodeId, ticketId) => Boolean(sel?.ticket) && sel.ticket === ticketId && sel.node === nodeId;

// ───── 專案排序（每個分頁各自記；拖曳手感照 herdr 的 Spaces 側欄）─────
// localStorage "order" 的字串 → { work, personal }；壞掉或不是字串陣列就當空，重複只留第一個
export function parseOrder(raw) {
  let o;
  try { o = JSON.parse(raw ?? "{}"); } catch { o = null; }
  const list = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === "string"))] : []);
  return o && typeof o === "object" && !Array.isArray(o) ? { work: list(o.work), personal: list(o.personal) } : { work: [], personal: [] };
}
// 記過的照記的順序在前，沒記過的（新專案）照原順序接在後
export function applyOrder(projects, saved) {
  const have = new Set(projects), seen = new Set((saved ?? []).filter((p) => have.has(p)));
  return [...seen, ...projects.filter((p) => !seen.has(p))];
}
// 被拖的佔走目標的位置：往下拖落在目標後、往上拖落在目標前（同 Spaces 的 space.move）
export function reorder(list, from, over) {
  const i = list.indexOf(from), j = list.indexOf(over);
  if (i < 0 || j < 0 || i === j) return list;
  const next = list.filter((p) => p !== from);
  next.splice(j, 0, from);
  return next;
}
// 拖曳狀態機：down＝按住專案列（還不算拖曳）；按住移動超過 DRAG_SLOP 才 active 並換目標；up／click／leave 一律清掉。
// click 也要清：專案列的 on_click 會 stop_propagation，放開事件到不了區塊與清單的 on_mouse_up（12/14 藍線 bug 的根因）。
// herdr 的 MouseMoveEvent 沒有「按鍵是否按著」，所以靠每個放開路徑都清狀態。
export const DRAG_SLOP = 4;
export function dragNext(s, ev) {
  if (ev.type === "down") return { from: ev.p, over: ev.p, y0: ev.y ?? 0, active: false };
  if (ev.type !== "move" || !s) return null;
  if (!s.active && Math.abs((ev.y ?? 0) - s.y0) <= DRAG_SLOP) return s;
  return { ...s, active: true, over: ev.p };
}
// 在 p 放開時要不要換位：拖曳中、目標就是 p、而且不是拖回自己
export const dropOn = (s, p) => Boolean(s?.active && s.over === p && s.from !== p);
// 拖曳中目標專案的提示線畫在哪：往下拖畫在底、往上拖畫在頂；不是目標或還沒超過門檻回 null
export function dropLine(list, drag, p) {
  if (!drag?.active || drag.over !== p || drag.from === p) return null;
  const i = list.indexOf(drag.from), j = list.indexOf(p);
  return i < 0 || j < 0 ? null : i < j ? "bottom" : "top";
}

// Red always leads to a card: a project is red when it has one (in its tree or in the loose list),
// a tab when one of its projects is, or when a stray card is listed under it.
export const projectFlagged = (group, p) => group.orphans.has(p) || [group.byTicket, group.byNode].some((m) => [...(m?.keys() ?? [])].some((k) => k.startsWith(`${p}|`)));
export const tabFlagged = (group, projects) => group.stray.length > 0 || projects.some((p) => projectFlagged(group, p));
// The first card of a tab from the top, as drawn: { project, node, ticket } in a tree, else { card: key } in the loose
// list, else null. projects＝the tab's, in the order shown; docOf(p)＝the doc drawn; order＝the panel's task order.
export function firstTabCard(group, projects, docOf, order = (l) => l) {
  for (const p of projects) {
    const doc = docOf(p);
    const hit = doc && treeStops(group, p, doc, order)[0];
    if (hit) return { project: p, ...hit };
  }
  const loose = looseCards(group, projects)[0]?.cards[0];
  return loose ? { card: loose.key } : null;
}

// Every place that reddens project p, in the order clicks on its name walk them: the tasks with a card as drawn from
// the top ({ node, ticket }), then its cards in the loose list ({ card: key }). doc is null when its file is unreadable.
export function projectCards(group, p, doc, order = (l) => l) {
  return [...treeStops(group, p, doc, order), ...(group.orphans.get(p) ?? []).map((c) => ({ card: c.key }))];
}
// The rows of project p's tree with a card, from the top: a task ({ node, ticket }) or a purpose ({ node, ticket: undefined }).
function treeStops(group, p, doc, order) {
  const rows = doc ? visibleRows(doc, new Set(), new Set(), null, { tkOpen: new Set(doc.nodes.keys()), order }) : [];
  const tree = new Map();
  for (const r of rows) {
    if (r.kind === "node") {
      if (group.byNode?.has(`${p}|${r.node.id}`)) tree.set(`node|${r.node.id}`, { node: r.node.id, ticket: undefined });
    } else if (!tree.has(r.ticket.id) && group.byTicket.has(`${p}|${r.ticket.id}`)) {
      tree.set(r.ticket.id, { node: r.node.id, ticket: r.ticket.id });
    }
  }
  return [...tree.values()];
}
// The stop after the current selection; null after the last one (deselect); the first when the selection is elsewhere.
export function nextStop(stops, sel, looseSel) {
  const i = stops.findIndex((s) => (s.card ? s.card === looseSel : s.ticket ? s.ticket === sel?.ticket : !sel?.ticket && sel?.node === s.node));
  return i < 0 ? stops[0] ?? null : stops[i + 1] ?? null;
}

// ───── 點紅字專案自動選第一張紅字票 ─────
// 紅字票：未完成（樹或 today 任一標完成就算）且（waiting 或有決策卡）。main.js ticketTone 也用它
export const decideTicket = (tk, ti, hasCard) => !(tk.done || ti?.done) && Boolean(tk.needsDecision || hasCard);
// 只有點「還沒展開、而且紅字或轉圈中（有 agent 活著在做）」的專案才自動挑票；已展開或兩者皆非照舊
export const autoPick = ({ wasOpen, flagged, busy = false }) => !wasOpen && Boolean(flagged || busy);
// 畫面由上到下的第一張紅字票：用全部展開的 visibleRows（子目的的票在父目的自己的票之前），order＝畫面的票排序
export function firstDecideTicket(doc, isDecide, order = (l) => l) {
  const all = new Set(doc.nodes.keys());
  const r = visibleRows(doc, new Set(), new Set(), null, { tkOpen: all, order }).find((x) => x.kind === "ticket" && isDecide(x.ticket));
  return r ? { node: r.node.id, ticket: r.ticket.id } : null;
}
// 自動挑票：先挑第一張紅字票（待你決定的優先），沒有才挑第一張轉圈票
export const firstPickTicket = (doc, isDecide, isBusy, order = (l) => l) =>
  firstDecideTicket(doc, isDecide, order) ?? firstDecideTicket(doc, isBusy, order);
// 點目的節點自動選票：同 firstPickTicket，但只看 rootId 子樹（含自己）的票；沒有回 null，呼叫端維持選目的。
// hasCard(nodeId)：子目的自己掛著卡也算一張紅字（{ node, ticket: undefined }）
export function pickInNode(doc, rootId, isDecide, isBusy, order = (l) => l, hasCard = () => false) {
  const inside = (id) => {
    for (let cur = doc.nodes.get(id), hop = 0; cur && hop < 100; cur = doc.nodes.get(cur.parent), hop++) if (cur.id === rootId) return true;
    return false;
  };
  const all = new Set(doc.nodes.keys());
  const first = (pred, card = () => false) => {
    const r = visibleRows(doc, new Set(), new Set(), null, { tkOpen: all, order })
      .find((x) => inside(x.node.id) && (x.kind === "ticket" ? pred(x.ticket) : x.kind === "node" && card(x.node.id)));
    return r ? { node: r.node.id, ticket: r.ticket?.id } : null;
  };
  return first(isDecide, hasCard) ?? first(isBusy);
}
// 點目的後的選取：pick（pickInNode 的結果）已經是目前選中的就取消；否則選 pick，沒有 pick 照舊選目的／取消
export function clickPurpose(sel, id, pick) {
  if (pick && sel?.node === pick.node && sel.ticket === pick.ticket) return null;
  const next = selectNode(sel, id);
  return next && pick ? pick : next;
}
// 選中的票若在使用者收起的分枝裡：把它的祖先（含自己）從收合清單移掉；沒記錄（undefined）就不動
export function revealPath(collapsed, doc, nodeId) {
  if (!collapsed) return collapsed;
  const up = new Set();
  for (let cur = doc.nodes.get(nodeId), hop = 0; cur && hop < 100; cur = doc.nodes.get(cur.parent), hop++) up.add(cur.id);
  return collapsed.filter((id) => !up.has(id));
}
