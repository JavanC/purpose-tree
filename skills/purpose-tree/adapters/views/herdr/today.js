// 今日區的純邏輯（不 import herdr，方便 node --test）。
// 內容與 mods/today/logic.js 相同（mod 不能 import 別的 mod）；today mod 移除後這份是唯一來源。
export const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// 從 today（YYYY-MM-DD）往後數第 n 個工作天；回 YYYY-MM-DD
export function nextWorkday(today, n = 1) {
  const [y, m, d] = today.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  let left = n;
  while (left > 0) {
    dt.setDate(dt.getDate() + 1);
    const w = dt.getDay();
    if (w !== 0 && w !== 6) left--;
  }
  return ymd(dt);
}

// todo 的 due 分級：0 逾期、1 今天、2 下一工作天、3 下下工作天、4 其他（沒 due 或更晚）
export function bucket(due, today) {
  if (!due) return 4;
  if (due < today) return 0;
  if (due === today) return 1;
  if (due === nextWorkday(today, 1)) return 2;
  if (due === nextWorkday(today, 2)) return 3;
  return 4;
}

// 組內排序：todo 依 bucket（穩定，同級保持原順序），再 done
export function sortGroup(rows, today) {
  const rank = (i) => (i.done ? 9 : bucket(i.due, today));
  return rows.map((r, k) => [r, k]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([r]) => r);
}

// 分頁記憶（每個 space 各自記）。沒記過的 space 預設工作分頁；space id 開頭在 personal 裡（parsePanel 的 personalSpaces）就預設個人分頁。
export const defaultTab = (spaceId, personal = []) => (personal.some((x) => String(spaceId ?? "").startsWith(x)) ? "personal" : "work");
export const tabFor = (map, spaceId, personal) => (map?.[spaceId] === "personal" || map?.[spaceId] === "work" ? map[spaceId] : defaultTab(spaceId, personal));
// projects config, panel-wide: `tab_names` { work, personal } renames the tabs; `personal_spaces` lists space id prefixes
// (a remote machine's spaces are "<machine>/…") that open on Personal until a tab is picked there.
export function parsePanel(text) {
  let j;
  try { j = JSON.parse(text ?? ""); } catch { j = null; }
  const text1 = (v) => typeof v === "string" && v !== "";
  return {
    tabNames: Object.fromEntries(["work", "personal"].filter((k) => text1(j?.tab_names?.[k])).map((k) => [k, j.tab_names[k]])),
    personalSpaces: (Array.isArray(j?.personal_spaces) ? j.personal_spaces : []).filter(text1),
  };
}
// 讀 localStorage "tabs" 的字串；壞掉或不是物件就當空。舊 key "tab"（全域單一值）不遷移，直接忽略
export function parseTabs(raw) {
  try { const o = JSON.parse(raw ?? "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch { return {}; }
}

// today.json item 的可選欄位 "working": true＝這張票正在處理，票沒收完就一直轉、agent 關掉不熄（面板標題前顯示轉圈圖示）。
// 只認 boolean true；已完成的票不顯示（done 優先）。
export const isWorking = (x) => x?.working === true && x?.status !== "done";

const PERSONAL = new Set(); // 個人分頁的資料來源（原本的私人面板按來源分）；view json 的 source 一律是 "view"，所以預設都在工作分頁
export const isPersonalSource = (s) => PERSONAL.has(s);
// 專案屬於哪個分頁：資料夾裡 projects.json 的 tab 指定（override）優先；
// 沒指定看 doc.source；沒有 source 的舊資料兩邊都顯示
export const projectInTab = (source, tab, override) =>
  override === "work" || override === "personal" ? override === tab : !source || (tab === "personal") === PERSONAL.has(source);
// purpose-projects.json 的 tab 欄位 → { slug: "work"|"personal" }；"company" 是 "work" 的別名，其他值忽略
const TAB_ALIAS = { company: "work", work: "work", personal: "personal" };
export function parseTabMap(text) {
  let j;
  try { j = JSON.parse(text ?? ""); } catch { return {}; }
  const out = {};
  for (const p of Array.isArray(j?.projects) ? j.projects : []) {
    if (typeof p?.slug === "string" && TAB_ALIAS[p.tab]) out[p.slug] = TAB_ALIAS[p.tab];
  }
  return out;
}

// 讀 today.json；回 { items, date } 或 { err }（err 是給人看的一行）
export function parseToday(text) {
  if (text == null) return { err: "today.json 還沒產生" };
  let j;
  try { j = JSON.parse(text); } catch { return { err: "today.json 格式壞了" }; }
  if (!j || !Array.isArray(j.items)) return { err: "today.json 缺 items" };
  const items = j.items.filter((x) => x && typeof x === "object" && x.id != null && x.title != null)
    .map((x) => ({ id: String(x.id), title: String(x.title), source: String(x.source ?? ""), project: x.project ? String(x.project) : "", due: typeof x.due === "string" ? x.due : "", done: x.status === "done", flags: Array.isArray(x.flags) ? x.flags.map(String) : [], working: isWorking(x) }));
  return { items, date: typeof j.date === "string" ? j.date : "" };
}
