// 目的樹面板（右側 panel 的一頁）：讀資料夾裡每個專案的 view.cjs --json（<專案>.json），畫成縮排樹。資料層在 view-data.js。
// 每個專案是一個 root，一次只展開一個。右上三個開關（每個 space 各自記，兩個分頁、所有專案共用），文字顯示現在狀態：「折疊／展開」展開＝有票的目的自動列出票、折疊＝只列目的；之後每個節點仍可各自點開收合。
// 「今日→近期→全期」輪流：近期＝只列近期票（逾期、N+2 個工作日內到期、進行中、待決策、今天完成），今日＝同一套但到期日只算到今天，數字只算列出的票；「分枝／全樹」：分枝＝沒票的目的不列。
// 圓點：實心底＋白字是子樹票數；外圈在轉＝有進行中；沒票的整列灰；planned 虛線圈。點圓點收合。
// 點目的或票＝選擇它（同時一個）：根到它的路徑線變前景色、路徑上每個目的的說明展開、被選的那列加底色；點空白處取消。
// 票尾的連結圖示才開 Linear（審查清單的票仍整列可點）。卡在某人決定的票標色。
// 最下面固定兩區：沒掛到目的的卡（整個分頁合一區）、目的要整理的票（展開的專案）；沒有就不畫。
// 不打 API；資料夾變動（watchFolder）自動重畫。格式：references/contract.md「The view json」。
// layout 可傳 props.dir 換資料夾、props.lang 選 en／zh-TW。
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { theme, home, appHome, readTextFile, watchFolder, exec, props, spaces, shared, setShared, run } from "herdr";
// An older Herdr lacks these three, and a named import it cannot satisfy stops the whole panel from loading
import * as herdr from "herdr";
import { CARDS_KEY, REQUESTS_KEY, ACK_MS, pluginCards, pluginNotices, pluginErrors, addRequest, settlePending, maxSeen } from "./plugins.js";
import { docFromView, todayFromViews, cardsFromView, takingFromView, takingKey, answerHint, answerRun, answerResult, tellRun, tellResult, refreshRun, refreshResult, recordFile, recordOf, backFromViews, MAX_TAKING, RUN_MS, VIEW_SRC } from "./view-data.js";
import { talkFile, talkRecordOf, talkRun, backRun, topicOf, agentOf, showBack } from "./talk.js";
import { W, setLang } from "./words.js";
import { dot, ticketDot, visibleRows, ticketLabel, groupCards, flaggedNodes, scopeDoc, parseSpaceViews, spaceView, oldView, pressView, withFold, treeState, viewLabel, ticketBucket, toggleNode, reviewList, parseNames, looseCards, projectFlagged, firstTabCard, projectsFrom, pickProject, projectLabel, spaceColor, projectDotColor, projectNameTone, nodeTone, cardTitle, dedupeTicket, orderTickets, ticketSpinTone, TICKET_MARK, selectNode, selectTicket, pathMarks, shortDate, ticketTail, FLOW, flowFrames, cellFrames, cellsFor, ROW, LINE, CORNER_H, SEG_START, decideCard, switchStyle, tabTicketCount,statusColors, cardsVisible, parseOrder, applyOrder, reorder, dropLine, tabFlagged, decideTicket, projectCards, nextStop, autoPick,firstPickTicket, pickInNode, clickPurpose, revealPath, buttonText, wrapUnits, OTHER, shortIds, dragNext, dropOn, parseSpaceMap, parseKept, detailsOpen, parseColorMap, projectFills } from "./logic.js";
import { ymd, bucket, tabFor, parseTabs, projectInTab, isPersonalSource, parseTabMap, parsePanel } from "./today.js";

// Talk and Back need all of them; without, neither button is drawn
const CAN_TALK = ["agents", "focused", "nextCommand"].every((n) => typeof herdr[n] === "function");

const DIR = "purpose-tree"; // 在 herdr 的 app 資料夾底下
const CONFIG = "projects.json"; // 在資料夾裡：專案的 tab（指定分頁）與 space 欄位；跟樹資料一起重讀，沒有也行
const COL = 22; // 每層樹線欄寬＝轉圈的直徑；子節點的轉角線對齊父節點圓點中心
const DOT = 16; // ROW、LINE 在 logic.js（flow 的相位跟著列高算）
// 樹線與所有圓點＝專案在 herdr spaces 的顏色（spaceColor，跟 Spaces 側欄同色；不再深一階，接受白字對比較低）；
// 沒有對應 space 的專案用中性灰（12/14：中藍看起來像某個 space 的色，會被誤認）。不用 theme 的 accent：深色主題太淡，白字對比不到 3:1。
const FILL = "#7a8190", FILL_PAUSED = "#6b7280";

const ASK = OTHER; // 「其他…」：最後一個按鈕，開輸入框；送出的文字交給卡片的 plugin
// 待你決定與進行中的顏色不在這裡定義：statusColors(t) 取主題 token（t.blocked／t.working），跟左下 agents 清單同來源
const DOC_LINES = 300, DOC_LIMIT_MS = 12000;
const one = (s) => (s ?? "").replace(/\s+/g, " ").trim();
// Herdr 對一段腳本有時限，超過就砍掉而且接不住：finally 不跑，自己接自己的迴圈也不會再回來。
// 所以更新走 timer.every（被砍一次，下一次照常呼叫），鎖有期限
const TICK_MS = 1000, LOAD_MS = 20000, RETRY_MS = 5000, LOAD_LIMIT_MS = 60000, LOCK_MS = 5 * 60 * 1000;

export default class PurposeTree extends View {
  init(_p, cx) {
    setLang(props()?.lang);
    this.dir = (props()?.dir || `${appHome()}/${DIR}`).replace(/^~(?=\/)/, home());
    this.projects = [];
    this.docs = {}; // 專案 → { doc } 或 { err }，壞檔時 { doc: 上一份, stale }
    this.loading = true;
    this.sel = null;
    // 測試用（跟 props.dir 一樣只給 layout）：props.select＝"目的 id" 或 "目的 id|票號"，啟動時就選好，截圖用
    const pre = props()?.select;
    if (typeof pre === "string" && pre) { const [node, ticket] = pre.split("|"); this.sel = ticket ? { node, ticket } : { node }; }
    this.looseSel = null; // 自動選到的卡在最下面那區時，它的 key（標出來）；跟 this.sel 同時只有一個
    this.looseShut = false; this.reviewOpen = false; this.noPurposeOpen = false;
    this.names = new Map(); this.panel = parsePanel(null); // projects.json 的專案別名、分頁名稱、預設個人分頁的 space
    const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
    this.open = get("project") ?? "";
    this.tabs = parseTabs(get("tabs")); // 每個 space 各自記公司／個人
    this.order = parseOrder(get("order")); // 每個分頁各自的專案順序（拖曳專案列改）
    if (props()?.order) this.order = parseOrder(JSON.stringify(props().order)); // 截圖用：預設順序
    this.drag = props()?.drag ? { ...props().drag, active: true } : null; // dragNext 的狀態 { from, over, y0, active }；props.drag 只給截圖
    this.tabMap = {}; // purpose-projects.json 指定的分頁
    this.spaceMap = {}; // purpose-projects.json 指定的 space（圓點、樹線顏色跟 Spaces 側欄同色）
    this.config = props()?.config || `${this.dir}/${CONFIG}`;
    this.today = { items: [] }; // 進行中／等人處理：load() 從各專案的 task state 算
    this.viewCards = []; // 決策卡：load() 從各專案的 decisions[] 讀
    this.taking = []; // 答了、還沒有 agent 接手的：load() 從各專案的 to_take[] 讀
    this.busy = {}; // 正在記下答案或通知的卡：key → 上鎖時間，跑完（或過期）才能再按
    this.failed = {}; // 沒記成的卡：key → 原因；this.said：通知的結果，key → 一句話
    this.said = {};
    this.asking = null; this.err = ""; this.hint = "";
    this.drafts = {}; // 「其他…」打到一半的字：卡片 key → 文字
    this.pending = {}; // 按了、plugin 還沒看到的卡（藏起來，連按不會送兩次）：卡片 key → { plugin, seq, at }
    this.listScroll = ScrollHandle.new(); this.looseScroll = ScrollHandle.new(); // 專案清單、最下面那區
    this.input = InputState.new({ placeholder: W.otherPlaceholder });
    this.input.on("submit", (_e, cx) => this.submitAsk(cx));
    this.back = ""; // view json 的 back：「回主管」回到哪個位址
    cx.timer.every(60000, (cx) => cx.notify()); // 跨午夜重判逾期
    // 快捷鍵（keys.json："<鍵>": "purpose-tree.back"）。在另一段跑：這個等指令的迴圈不能被砍
    const back = (cx) => { cx.spawn((cx) => this.goBack(cx)); };
    if (CAN_TALK) cx.spawn(async (cx) => { for (;;) { if ((await herdr.nextCommand()) === "back") cx.timer.after(0, back); } });
    this.colorKept = parseKept(get("colors")); // 沒有同名 space 的專案分到的顏色（fallbackColors），存著讓同名永遠同色
    this.views = parseSpaceViews(get("spaceViews")); // space → 三個開關與手動收合
    // 升級後第一次開：還沒有 spaceViews，舊記錄等 load() 知道打開的是哪個專案再遷移
    this.old = get("spaceViews") == null ? { views: get("views"), collapsed: get("collapsed"), hideEmpty: get("hideEmpty"), tkOpen: get("tkOpen") } : null;
    this.refresh(cx);
    cx.timer.every(TICK_MS, (cx) => this.tick(cx));
  }

  tick(cx) {
    const now = Date.now();
    const expired = Object.keys(this.busy).filter((k) => now - this.busy[k] >= LOCK_MS);
    for (const k of expired) delete this.busy[k];
    if (expired.length) cx.notify();
    if (this.reading && now - this.reading < LOAD_LIMIT_MS) return; // 一次讀一輪；太久沒回＝被砍了
    if (this.woke || now >= this.due) this.refresh(cx);
  }

  // 讀一次並重畫。資料夾有變動就提早讀，另外定時讀：監看會丟錯（資料夾不存在）、也可能不再醒來
  refresh(cx) {
    const now = (this.reading = Date.now());
    this.woke = false;
    this.due = now + LOAD_MS;
    this.watching?.cancel?.();
    let watch = null;
    try { watch = watchFolder(this.dir); } catch { this.due = now + RETRY_MS; } // 先監看再讀：讀的期間的變動才不會漏
    this.watching = watch;
    watch?.then(() => { if (this.watching === watch) this.woke = true; }, () => { if (this.watching === watch) this.due = now + RETRY_MS; });
    cx.spawn(async (cx) => {
      try {
        await this.load();
        cx.notify();
        await this.preview(cx);
      } finally { if (this.reading === now) this.reading = 0; }
    });
  }

  async preview(cx) {
    // props.click：截圖用（跟 props.select 一樣只給 layout），第一次畫完後模擬點一下這個專案
    if (props()?.click && !this.clicked) {
      this.clicked = true;
      // 可給陣列依序點（例：["homunculus","homunculus"]＝先收起、再點紅字專案名稱跳第一張票，回饋 9 截圖用）
      for (const p of [props().click].flat()) {
        await new Promise((res) => cx.timer.after(800, () => res()));
        // "tab:work"／"tab:personal"＝點分頁
        if (p.startsWith("tab:")) this.openTab(p.slice(4), this.sid, cx); else this.openProject(p, cx);
      }
    }
    // props.pick＝"<卡片編號>|<按鈕>"：截圖／端到端用，模擬按卡片按鈕（"<編號>|" 後面接文字＋"?" 結尾＝送「其他…」的文字），
    // 走跟真按鈕同一條路（view json 的卡跑 decide.cjs；plugin 的卡寫請求給 plugin）
    if (props()?.pick && !this.picked) {
      this.picked = true;
      await new Promise((res) => cx.timer.after(1500, () => res()));
      const [id, label] = props().pick.split("|");
      const c = this.allCards?.find((x) => x.id === id);
      if (c && label.endsWith("?")) { this.asking = c.key; this.input.set_value(label.slice(0, -1)); this.submitAsk(cx); }
      else if (c) this.pick(c, label, c.buttons.findIndex((b) => b.label === label), cx);
      cx.notify();
    }
  }

  // 讀資料夾裡每個專案；較晚開始的那次為準，較早的讀完就丟掉
  async load() {
    const g = (this.gen = (this.gen ?? 0) + 1);
    const ls = await exec("ls", [this.dir]).catch(() => null);
    if (g !== this.gen) return;
    const projects = projectsFrom(ls?.stdout?.split("\n")).filter((p) => `${p}.json` !== CONFIG);
    const cfg = await readTextFile(this.config).catch(() => null);
    const tabMap = parseTabMap(cfg), spaceMap = parseSpaceMap(cfg);
    if (g !== this.gen) return;
    const docs = {}, texts = {};
    for (const p of projects) {
      const text = await readTextFile(`${this.dir}/${p}.json`).catch(() => null);
      const next = docFromView(text, p);
      if (g !== this.gen) return;
      // 檔案壞了但有上一份好的：照舊顯示上一份，加一行提醒
      const prev = this.docs[p]?.doc;
      docs[p] = next.err && prev ? { doc: prev, stale: W.staleFile(p) } : next;
      if (!next.err) texts[p] = text; else if (prev) texts[p] = this.texts?.[p];
    }
    this.projects = projects;
    this.docs = docs;
    this.texts = texts;
    this.today = todayFromViews(texts);
    this.viewCards = Object.entries(texts).flatMap(([p, text]) => cardsFromView(text, p));
    this.taking = Object.entries(texts).flatMap(([p, text]) => takingFromView(text, p));
    this.back = backFromViews(texts);
    this.tabMap = tabMap;
    this.spaceMap = spaceMap;
    this.colorMap = parseColorMap(cfg);
    this.names = parseNames(cfg);
    this.panel = parsePanel(cfg);
    this.loading = false;
    const last = this.open;
    if (this.open && !projects.includes(this.open)) this.open = pickProject(projects, "");
    if (this.open === "" && !this.closedByUser) this.open = pickProject(projects, "");
    if (this.old) {
      const gone = !projects.includes(last);
      this.start = oldView(this.old, gone ? this.open : last, gone ? projects : []);
      this.old = null;
    }
  }

  save() {
    try {
      localStorage.setItem("project", this.open);
      if (!this.start) localStorage.setItem("spaceViews", JSON.stringify(this.views)); // 還沒遷移就寫，下次會以為遷移過了
      localStorage.setItem("tabs", JSON.stringify(this.tabs));
      localStorage.setItem("order", JSON.stringify(this.order));
    } catch {}
  }

  // 舊記錄當起點，只給此刻已有的 space；之後新開的 space 用預設
  seed(ids) {
    if (!this.start) return;
    for (const id of ids) this.views[id] ??= this.start;
    this.start = null;
    this.save();
  }

  // 目前 space 的記錄（三個開關＋手動收合）
  record() { return this.start ?? spaceView(this.views, this.sid); }
  setRecord(rec) { if (this.start) this.start = rec; else this.views[this.sid] = rec; } // 還沒有 space：先改起點，等第一個 space 出現

  // 畫面用的記錄；props.far：截圖用，看全期的票（不存）
  view() { return props()?.far ? { ...this.record(), scope: "all" } : this.record(); }

  // 畫面用的 doc：依範圍按鈕過濾票，數字由留下的票重算（圓點、子樹加總都跟畫面一致）
  viewDoc(p) {
    const doc = this.docs[p]?.doc;
    if (!doc) return null;
    const hasCard = (tk) => Boolean(this.group?.byTicket.has(`${p}|${tk.id}`));
    return scopeDoc(doc, { today: ymd(new Date()), info: (id) => this.todayById?.get(id) ?? null, hasCard, scope: this.view().scope });
  }

  // 點圓點：收起、打開，或（分枝時）列出底下沒票的目的
  toggleNode(id, cx) {
    const p = this.cur, doc = this.viewDoc(p);
    if (!doc) return;
    const was = treeState(doc, this.view(), p), st = toggleNode(doc, was, id), shown = this.record().folds[p]?.shown ?? [];
    this.setRecord(withFold(this.record(), p, { collapsed: [...st.collapsed], shown: st.hideEmpty.size < was.hideEmpty.size ? [...shown, id] : shown }));
    this.save();
    cx.notify();
  }

  // 要選的票在收起的分枝裡：打開它的祖先
  revealNode(p, nodeId) {
    const doc = this.docs[p]?.doc, shut = this.record().folds[p]?.collapsed;
    if (doc && shut?.length) this.setRecord(withFold(this.record(), p, { collapsed: revealPath(shut, doc, nodeId) }));
  }

  // 一次只展開一個專案：點另一個就收起前一個；點已展開的那個就收起
  openProject(p, cx) {
    this.regroup();
    const wasOpen = this.cur === p;
    this.closedByUser = wasOpen;
    this.open = wasOpen ? "" : p;
    this.sel = null; this.looseSel = null;
    // 點還沒展開的紅字或轉圈中專案：先選讓它變紅的第一張卡（跟點分頁同一條規則），再來是等人但沒有卡的票，最後第一張轉圈票
    const vdoc = this.viewDoc(p);
    if (autoPick({ wasOpen, flagged: this.projFlag?.(p), busy: Boolean(vdoc && dot(vdoc.nodes.get(vdoc.root)).busy) })) {
      const info = (id) => this.todayById?.get(id) ?? null, order = (l) => orderTickets(l, info);
      const hit = this.group && projectCards(this.group, p, vdoc, order)[0];
      const pick = !hit && vdoc && firstPickTicket(vdoc, (tk) => decideTicket(tk, info(tk.id), false), (tk) => !(tk.done || info(tk.id)?.done) && info(tk.id)?.working === true, order);
      if (hit) this.goTo({ project: p, ...hit });
      else if (pick) this.goTo({ project: p, ...pick });
    }
    this.save();
    cx.notify();
  }

  // 展開中的紅字專案再點名稱：換下一張讓它變紅的卡（樹裡的票，再來最下面那區的），最後一張之後取消選取
  stepCards(cx) {
    this.regroup(); // 同 openTab：剛被答掉、還沒重畫的卡不走到
    const p = this.cur, info = (id) => this.todayById?.get(id) ?? null;
    const next = nextStop(projectCards(this.group, p, this.viewDoc(p), (l) => orderTickets(l, info)), this.sel, this.looseSel);
    if (next) this.goTo({ project: p, ...next });
    else { this.sel = null; this.looseSel = null; }
    this.save();
    cx.notify();
  }

  // 選到一張卡（firstTabCard 的結果）：在樹裡＝展開那個專案、選那張票、收起的祖先打開；在最下面那區＝打開那區、標出那張。
  // reveal：下一次畫的時候把它捲進畫面，只捲一次（之後使用者自己捲，重畫不拉回來）
  goTo(hit) {
    this.reveal = true;
    if (hit.card) {
      this.sel = null; this.looseSel = hit.card; this.looseShut = false;
      return;
    }
    const p = hit.project;
    this.open = p; this.closedByUser = false;
    this.sel = { node: hit.node, ticket: hit.ticket }; this.selProj = p; this.looseSel = null;
    this.revealNode(p, hit.node);
  }

  // 點分頁：切過去，再選那一頁由上到下第一張等人的卡；沒有就只切頁，不動選取
  openTab(id, sid, cx) {
    this.regroup(); // 用此刻的卡：剛被答掉、還沒重畫的卡不會被選到
    this.tabs[sid] = id;
    const info = (tid) => this.todayById?.get(tid) ?? null;
    const hit = firstTabCard(this.group, this.tabProjects(id), (p) => this.viewDoc(p), (l) => orderTickets(l, info));
    if (hit) this.goTo(hit);
    this.save();
    cx.notify();
  }

  // 一個分頁的專案，照畫面順序
  tabProjects(tab) { return applyOrder(this.projects.filter((p) => this.inTab(p, tab)), this.order[tab]); }

  // 決策卡掛到票：全部專案一起分，兩個分頁各取自己的（分頁紅、專案紅、最下面那區用同一份）
  regroup() {
    const cards = this.openCards();
    const docsOf = (ps) => Object.fromEntries(ps.filter((p) => this.docs[p]?.doc).map((p) => [p, this.docs[p].doc]));
    this.allCards = cards;
    // 長數字票號的短號：整個面板一份對照表，撞號判斷涵蓋所有專案的樹上票與審查清單；卡片寫的短號也用同一份反查
    this.short = shortIds(Object.values(docsOf(this.projects)).flatMap((d) => [...[...d.nodes.values()].flatMap((n) => n.tickets.map((x) => x.id)), ...Object.values(d.review ?? {}).flat().map((x) => x.id)]));
    const done = new Set((this.today.items ?? []).filter((i) => i.done).map((i) => i.id));
    this.group = groupCards(cards, docsOf(this.projects), this.short, this.names, (id) => done.has(id));
  }

  // 按右上三個開關之一：這個 space 的所有專案一起換
  setView(key, cx) {
    this.setRecord(pressView(this.record(), key));
    this.save();
    cx.notify();
  }

  // 點目的名稱：選中／取消選中（同時只選一個）。票是「展開」開關自動展開的：第一次點照常選中，再點取消選中並一併收起票。
  toggleSel(id, cx) {
    // 點目的時，子樹有紅字票就選第一張紅字票、沒有就第一張轉圈票；都沒有維持選目的。再點取消，收起的祖先打開
    const p = this.cur, doc = this.viewDoc(p);
    const info = (tid) => this.todayById?.get(tid) ?? null;
    // 目的自己掛著卡：選的就是這個目的（卡展開在它底下），不跳去子樹的票
    const pick = doc && !this.group?.byNode.has(`${p}|${id}`) && pickInNode(doc, id,(tk) => decideTicket(tk, info(tk.id), Boolean(this.group?.byTicket.has(`${p}|${tk.id}`))), (tk) => !(tk.done || info(tk.id)?.done) && info(tk.id)?.working === true, (l) => orderTickets(l, info), (n) => Boolean(this.group?.byNode.has(`${p}|${n}`)));
    const next = clickPurpose(this.sel, id, pick);
    if (!next && doc && treeState(doc, this.view(), p).tkOpen.has(id)) this.setRecord(withFold(this.record(), p, { shut: [...(this.record().folds[p]?.shut ?? []), id] }));
    this.sel = next; this.selProj = this.cur; this.looseSel = null;
    if (next && pick && next === pick) {
      this.revealNode(p, pick.node);
      this.reveal = true;
    }
    this.save();
    cx.notify();
  }

  // 點票本身＝選中這張票（開 Linear 只走票尾的連結圖示）；再點取消
  toggleTicketSel(nodeId, ticketId, cx) {
    this.sel = selectTicket(this.sel, nodeId, ticketId); this.selProj = this.cur; this.looseSel = null;
    cx.notify();
  }

  render() {
    const t = theme();
    const shell = () => v_flex().id("purpose-tree").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.chrome);
    const note = (text, color) => div().px(14).py(10).text_size(11).text_color(color).child(text);
    if (this.loading) return shell().child(note(W.loading, t.dim));
    const sp = spaces(), colors = shared("space.colors");
    const sid = sp.find((x) => x.active)?.id ?? "";
    const tab = props()?.tab === "personal" || props()?.tab === "work" ? props().tab : tabFor(this.tabs, sid, this.panel.personalSpaces); // props.tab：截圖用，跟 props.select 一樣只給 layout
    const shown = this.tabProjects(tab);
    this.sid = sid; this.tab = tab; this.shown = shown; // 拖曳放開時用
    if (sid) this.seed(sp.map((x) => x.id));
    // 目前展開的專案不屬於這個分頁：改展開分頁裡的第一個（不寫回記憶，切回來又是原本那個）
    const openP = this.open === "" || shown.includes(this.open) ? this.open : shown[0] ?? "";
    this.cur = openP; // 目前實際顯示的專案（this.open 只記使用者的選擇，不被分頁篩選改寫）
    const cur = this.docs[openP];
    if (this.sel && this.selProj === undefined) this.selProj = openP; // props.select 預選的那個
    // 換專案（各專案的根都叫 root，只看節點在不在不夠）或節點不在了：清掉選擇
    if (this.sel && (this.selProj !== openP || !cur?.doc?.nodes.has(this.sel.node))) this.sel = null;
    // 等 plugin 的按鍵：plugin 看到了就不再藏；太久沒回應就把卡放回來並顯示錯誤
    const settled = settlePending(this.pending, this.plugins(), Date.now());
    this.pending = settled.pending;
    if (settled.expired.length) this.err = settled.expired.map(W.noAnswer).join(" ");
    this.regroup();
    const loose = looseCards(this.group, shown);
    if (this.looseSel && !loose.some((g) => g.cards.some((c) => c.key === this.looseSel))) this.looseSel = null;
    const keys = (m, p) => new Set([...m.keys()].filter((k) => k.startsWith(`${p}|`)).map((k) => k.slice(p.length + 1)));
    this.flagged = this.docs[openP]?.doc ? flaggedNodes(this.docs[openP].doc, keys(this.group.byTicket, openP), keys(this.group.byNode, openP)) : new Set();
    this.todayById = new Map((this.today.items ?? []).map((i) => [i.id, i]));
    // props.working：截圖用（同 props.plugins），把這幾張票當成有 agent 在做
    for (const id of props()?.working ?? []) this.todayById.set(id, { id, title: "", due: "", flags: [], ...this.todayById.get(id), working: true });
    this.live = new Set(CAN_TALK ? herdr.agents().map((a) => a.address) : []); // 「去談」只給畫面上還在的 agent
    this.projFlag = (p) => projectFlagged(this.group, p);
    // 樹線（同 Spaces 側欄的 space 色）；沒有同名 space：設定檔的 color，再沒有就照側欄分配新 space 的規則給色
    const spaceFills = Object.fromEntries(this.projects.flatMap((p) => { const c = spaceColor(p, sp, colors, { name: this.spaceMap[p], theme: t }); return c ? [[p, c]] : []; }));
    const { fills, kept } = projectFills(this.projects, spaceFills, this.colorMap, this.colorKept);
    if (JSON.stringify(kept) !== JSON.stringify(this.colorKept)) {
      this.colorKept = kept;
      try { localStorage.setItem("colors", JSON.stringify(kept)); } catch { /* 存不了：這次照算，下次再存 */ }
    }
    this.fill = Object.fromEntries(this.projects.map((p) => [p, fills[p] ?? FILL]));
    const blocks = shown.map((p) => this.projectBlock(p, t, openP, shown)), looseArea = this.looseFooter(shown, t);
    if (this.reveal) {
      // scroll_to_item 只認捲動區的直接子元素：展開的專案在被選的那列切開（projectBlock），那列是它的第二塊
      if (this.sel && this.selRow > 0) this.listScroll.scroll_to_item(blocks.slice(0, shown.indexOf(openP)).flat().length + 1);
      else if (this.looseSel && this.looseRow > 0) this.looseScroll.scroll_to_item(this.looseRow);
      this.reveal = false;
    }
    return shell()
      .child(this.modeBar(t, tab, sid, Boolean(cur?.doc)))
      .child(v_flex().id("pt-list").flex_1().min_h(0).pb(8).overflow_y_scroll().track_scroll(this.listScroll)
        .on_click((_e, cx) => {
          if (this.dropped) { this.dropped = false; return; } // 剛放開拖曳：這次點擊不算點空白
          if (this.sel || this.looseSel) { this.sel = null; this.looseSel = null; cx.notify(); } // 點空白處取消選擇（各列的點擊都有 stop_propagation）
        })
        // 在專案以外的地方放開、或拖出面板：取消拖曳
        .on_mouse_up("left", (_e, cx) => { if (this.drag) { this.drag = null; cx.notify(); } })
        .on_hover((hovered, cx) => { if (!hovered && this.drag) { this.drag = null; cx.notify(); } })
        .children([...(this.projects.length ? [] : W.noProjects).map((x) => note(x, t.muted)), ...blocks.flat()]))
      .children([this.err, ...pluginErrors(this.plugins(), Date.now())].filter(Boolean).map((m) => div().px(14).py(6).text_size(11).text_color(t.blocked).child(m)))
      // 不知道專案在哪（沒有安裝紀錄）：這裡顯示記下答案的指令
      .when(Boolean(this.hint), (el) => el.child(h_flex().id("pt-hint").px(14).py(6).flex_wrap().text_size(11).text_color(t.muted).cursor_pointer()
        .on_click((_e, cx) => { this.hint = ""; cx.notify(); }).children(wrapUnits(this.hint).map((u) => div().flex_none().child(u)))))
      // plugin 的提示列：一則一行，有 action 就多一顆按鈕（按了交給那個 plugin）
      .children(pluginNotices(this.plugins(), Date.now()).map((n) => h_flex().id(`pt-notice-${n.key}`).px(14).py(6).gap(8).items_center().text_size(11).text_color(t.blocked)
        .child(div().flex_1().child(n.text))
        .when(Boolean(n.action), (el) => el.child(div().id(`pt-notice-act-${n.key}`).px(6).rounded(4).bg(t.hover).cursor_pointer().child(n.action)
          .on_click((_e, cx) => { cx.stop_propagation(); this.pressNotice(n, cx); })))))
      .children(this.takingRows(shown, t))
      .children(looseArea)
      .children(cur?.doc ? [...this.reviewFooter(cur.doc, t), ...this.noPurposeFooter(cur.doc, t)] : []);
  }

  // ───── 決策卡片 ─────
  // 兩種來源：view json 的 decisions[]（面板自己回答：跑 decide.cjs），和 plugin mod 發佈在 shared 的卡（plugins.js）。
  // plugin 的卡按了只寫一筆請求、叫醒那個 plugin；面板不替它執行指令、不送訊息。
  // props.plugins：截圖用，代替 shared 的 plugin 卡片（{ [plugin]: { cards, notices, error } }，at 自動補上）
  plugins() {
    const fake = props()?.plugins;
    if (fake && typeof fake === "object") return Object.fromEntries(Object.entries(fake).map(([k, v]) => [k, { ...v, at: Date.now() }]));
    return shared(CARDS_KEY);
  }

  // 還沒回答的卡片；分頁由 groupCards 對到的專案決定。view json 的卡在前，plugin 的卡接後
  openCards() {
    const own = this.viewCards.map((c) => ({ ...c, note: this.busy[c.key] ? W.recording : c.note, error: this.failed[c.key] ?? "" }));
    return [...own, ...pluginCards(this.plugins(), Date.now()).filter((c) => !this.pending[c.key])];
  }

  // 一筆請求給 plugin：寫進 shared，再用 run 叫醒它（mod 的 nextCommand 只收得到名稱，內容放 shared）。回傳這筆的 seq
  request(req) {
    const list = addRequest(shared(REQUESTS_KEY), req, Date.now(), maxSeen(shared(CARDS_KEY)));
    setShared(REQUESTS_KEY, list);
    run(`${req.plugin}.request`);
    return list.at(-1)?.seq ?? 0;
  }

  // 按了 plugin 的卡：卡先藏起來，等 plugin 的 seen 追上這筆；ACK_MS 後重畫一次，沒回應就在那時報錯
  press(c, req, cx) {
    if (this.pending[c.key]) return; // 還在等上一下（藏起來之前又點到）：不送第二筆
    this.err = "";
    const seq = this.request({ plugin: c.plugin, uid: c.uid, rev: c.rev, ...req });
    this.pending = { ...this.pending, [c.key]: { plugin: c.plugin, seq, at: Date.now() } };
    cx.timer.after(ACK_MS + 200, () => cx.notify());
    cx.notify();
  }

  // 這個專案的安裝紀錄（/pt-plant 寫在家目錄）；沒有＝null
  async recordFor(p) { return recordOf(await readTextFile(recordFile(home(), p)).catch(() => null)); }

  // 跑一支程式：回 exec 的結果；起不來＝{ code: -1, error }；太久沒回＝null（可能已經做了）
  async runProgram({ command, args, cwd }, cx) {
    const late = new Promise((res) => cx.timer.after(RUN_MS, () => res(null)));
    const ran = exec(command, args, { cwd, timeout: RUN_MS + 5000 }).catch((e) => ({ code: -1, stdout: "", stderr: "", error: one(String(e?.message ?? e)) }));
    return Promise.race([ran, late]);
  }

  // 回答 view json 的卡：記下 → 重寫資料檔 → 重讀。沒記成：卡片留著、寫原因，「其他…」打的字也還在輸入框
  answer(c, given, cx) {
    if (this.busy[c.key]) return; // 還在記上一下
    delete this.failed[c.key]; this.hint = "";
    this.during(c.key, cx, async (cx, held) => {
      const rec = await this.recordFor(c.project);
      if (!held()) return; // 鎖過期了、可能已經重按：舊的這次不做
      if (rec === null) { this.hint = answerHint(c, c.buttons[given.index]?.label, given.text); this.closeAsk(c.key); }
      else if (!rec) this.failed[c.key] = W.notRecorded(W.rerun);
      else {
        const r = answerResult(await this.runProgram(answerRun(rec, c, given), cx));
        if (r.ok) this.closeAsk(c.key);
        if (r.note && r.ok) this.said[takingKey(c.project, c.id, c.rev, r.answer)] = r.note;
        // 沒記成也重寫：可能在別處答了，或逾時但其實記下了，卡就會消失
        const old = await this.rewrite(rec, c.project, cx);
        if (!r.ok) this.failed[c.key] = r.note;
        else if (old) this.failed[c.key] = W.notShown(old);
      }
    });
  }
  // 做這件事時 key 不能再按；中途丟錯也要放開，不然那張卡到面板重開前都按不動（被砍掉的靠期限放開）。
  // held()＝鎖還是自己那把：晚醒的舊動作在送出前要看它，才不會跟重按的那次各做一次
  during(key, cx, work) {
    const mine = (this.busy[key] = Date.now());
    const held = () => this.busy[key] === mine;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await work(cx, held); } finally { if (held()) delete this.busy[key]; cx.notify(); }
    });
  }
  // 重寫這個專案的資料檔再重讀；回畫面沒更新的原因，成了＝""
  async rewrite(rec, slug, cx) {
    const old = refreshResult(await this.runProgram(refreshRun(rec, { dir: this.dir, home: home(), slug }), cx));
    const unread = await this.load().then(() => "", (e) => one(String(e?.message ?? e)));
    return old || unread;
  }
  // 輸入框只有一個：開另一張卡的「其他…」時，這張打到一半的字先收進 drafts
  openAsk(key) {
    if (this.asking) this.drafts[this.asking] = this.input.value();
    this.asking = key; this.input.set_value(this.drafts[key] ?? ""); this.input.focus();
  }
  closeAsk(key) {
    delete this.drafts[key];
    if (this.asking === key) { this.asking = null; this.input.set_value(""); }
  }

  // ───── 去談／回主管 ─────
  // 有指定程式（talk.json，見 talk.js）就只跑它：切畫面、要不要跟 agent 講一聲都由它決定；沒有就只切到那個 agent
  // topic＝null：回主管（to＝view json 的 back）
  async go(cx, to, topic, task) {
    this.err = "";
    const rec = talkRecordOf(await readTextFile(talkFile(home())).catch(() => null));
    if (rec === null) { if (to) run("agent.focus", { terminal: to }); return; }
    const r = rec && await (topic === null
      ? this.runProgram(backRun(rec), cx)
      : this.runProgram(talkRun(rec, to, topic, task), cx));
    if (!rec || (r && r.code !== 0)) this.err = W.talkFailed(one(r?.error || r?.stderr || r?.stdout) || talkFile(home()));
    cx.notify();
  }
  talk(agent, topic, task, cx) { return this.go(cx, agent, topic, task); }
  goBack(cx) { return this.go(cx, this.back, null); }
  talkButton(id, agent, topic, task, t) {
    return div().id(id).flex_none().px(6).rounded(4).text_size(11).line_height("17px").text_color(t.foreground).bg(t.hover).cursor_pointer()
      .hover((s) => s.bg(t.selected)).child(W.talk)
      .on_click((_e, cx) => { cx.stop_propagation(); cx.spawn((cx) => this.talk(agent, topic, task, cx)); });
  }

  // 「等接手」那行：再通知一次
  tell(d, cx) {
    if (this.busy[d.key]) return;
    this.during(d.key, cx, async (cx, held) => {
      const rec = await this.recordFor(d.project);
      if (!held()) return;
      if (!rec) this.said[d.key] = W.notTold(W.rerun);
      else {
        this.said[d.key] = tellResult(await this.runProgram(tellRun(rec, d), cx));
        await this.rewrite(rec, d.project, cx); // 通知不了也可能是剛被接手：重讀一次就知道
      }
    });
  }

  // 答了、還沒有 agent 接手的：一題一行，按了再通知一次。接手後（資料檔重寫）就不見。有話要說的排前面，不會被「還有 N 題」蓋掉
  takingRows(shown, t) {
    const says = (d) => Boolean(this.busy[d.key] || this.said[d.key]);
    const all = this.taking.filter((d) => shown.includes(d.project)).sort((a, b) => says(b) - says(a));
    const more = all.length - MAX_TAKING;
    return [...all.slice(0, MAX_TAKING).map((d) => h_flex().id(`pt-taking-${d.key}`).px(14).py(5).gap(8).items_start().text_size(11).text_color(t.muted).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); this.tell(d, cx); })
      .child(h_flex().flex_1().min_w(0).flex_wrap().children(wrapUnits([d.text, this.busy[d.key] ? "" : this.said[d.key]].filter(Boolean).join(" · ")).map((u) => div().flex_none().child(u))))
      .child(div().flex_none().text_color(t.foreground).child(this.busy[d.key] ? W.telling : W.tellAgain))),
    ...(more > 0 ? [div().px(14).py(5).text_size(11).text_color(t.dim).child(W.moreTaking(more))] : [])];
  }

  // 按了卡片的按鈕：「其他…」開輸入框；view json 的卡記下答案；plugin 的卡交給 plugin
  pick(c, label, i, cx) {
    if (label === ASK) { this.openAsk(c.key); cx.notify(); return; }
    if (c.plugin === VIEW_SRC) { this.answer(c, { index: i }, cx); return; }
    this.press(c, { button: label, index: i }, cx);
  }

  // 卡片提示列的按鈕（例如重送）：交給發出提示的 plugin
  pressNotice(n, cx) {
    this.request({ plugin: n.plugin, notice: n.id });
    cx.notify();
  }

  submitAsk(cx) {
    const text = this.input.value().trim();
    const it = this.allCards.find((c) => c.key === this.asking);
    if (!text) return;
    if (it?.plugin === VIEW_SRC) { this.answer(it, { text }, cx); return; } // 記下了才收起輸入框
    this.closeAsk(this.asking);
    if (!it) { this.err = W.gone; cx.notify(); return; }
    this.press(it, { text }, cx);
  }

  // 卡片的連結（plugin 給的檔案）：點了在卡片裡展開檔案內容（readTextFile，本機與遠端都行），再點收起。只顯示前 DOC_LINES 行。
  openDoc(c, l, cx) {
    const key = `${c.key}|${l.path}`;
    if (this.doc === key) { this.doc = null; cx.notify(); return; }
    this.doc = key; this.mdDocs ??= {};
    const seq = (this.docSeq = (this.docSeq ?? 0) + 1);
    this.mdDocs[key] = { loading: true, seq };
    const commit = (v) => { if (this.mdDocs[key]?.seq === seq) { this.mdDocs[key] = { ...v, seq }; return true; } return false; };
    cx.spawn(async (cx) => {
      const TIMEOUT = {};
      try {
        const r = await Promise.race([readTextFile(l.path, { on: l.machine ?? null }), new Promise((res) => cx.timer.after(DOC_LIMIT_MS, () => res(TIMEOUT)))]);
        commit(r === TIMEOUT ? { err: W.readTimeout } : r == null ? { err: W.noFile } : { text: r });
      } catch { commit({ err: W.unreadable }); }
      cx.notify();
    });
    cx.notify();
  }

  // 一張決策卡：無框、底色區隔；問題一行 → 選項按鈕一行「A：選了會發生什麼」
  // （所有選項同底色，star 那顆只換成強調色文字）→ 其他…（卡片允許回覆時）→ 細節（預設收起）
  card(c, t, ticketId = "", ticketTitle = "") {
    const dc = decideCard(t.chrome, t.foreground, statusColors(t).decide, t.accent) ?? { fill: t.hover, border: t.border, title: statusColors(t).decide, dim: t.dim, rec: t.accent }; // 面板底色是 t.chrome
    const para = (txt) => div().text_size(12).text_color(dc.dim).child(txt);
    const details = c.details;
    const btns = c.buttons;
    const asking = this.asking === c.key;
    const note = c.state === "waiting" ? W.waitingReply : c.note;
    const links = c.links;
    const agent = agentOf(this.live ?? new Set(), c.agent, this.todayById?.get(ticketId || c.ticket)?.agent);
    const shown = this.doc?.startsWith(`${c.key}|`) ? this.doc.slice(c.key.length + 1) : null;
    const dd = shown ? this.mdDocs?.[this.doc] : null;
    const lines = dd?.text != null ? dd.text.split("\n") : [];
    const open = detailsOpen(this.detailOpen, c.key, props()?.details);
    const hasDetail = details.length > 0 || links.length > 0;
    return v_flex().id(`pc-${c.key}`).gap(4).py(6).pl(8).pr(6).my(2).rounded(8).bg(dc.fill)
      .border_1().border_color(this.looseSel === c.key ? dc.title : dc.fill) // 最下面那區被選到的卡：框線標出；平常框線同底色，版面不跳
      .on_click((_e, cx) => cx.stop_propagation()) // 卡片空白處不當作「點空白取消選擇」
      .child(h_flex().flex_wrap().text_size(12.5).font_semibold().text_color(dc.title) // 跟按鈕同一套折行，標點不落行首
        .children(wrapUnits(cardTitle(c, ticketId, ticketTitle)).map((u) => div().flex_none().child(u))))
      .when(Boolean(note), (el) => el.child(para(note)))
      .when(Boolean(c.error), (el) => el.child(div().text_size(11.5).text_color(t.blocked).child(c.error)))
      .children(btns.map((b, i) => h_flex().id(`pco-${c.key}-${i}`).min_h(26).px(8).py(4).items_start().rounded(6).text_size(12.5).cursor_pointer()
        .bg(dc.opt ?? t.hover).hover((s) => s.bg(t.selected))
        .on_click((_e, cx) => { cx.stop_propagation(); this.pick(c, b.label, i, cx); })
        // 一段一段 flex_wrap：只在段之間折行，標點不會單獨落到行首（wrapUnits）
        .child(h_flex().flex_1().min_w(0).flex_wrap().text_color(b.star ? dc.rec : t.foreground).when(b.star, (el) => el.font_medium())
          .children(wrapUnits(buttonText(b)).map((u) => div().flex_none().child(u))))))
      // 回饋 7：「其他…」與「▸ 細節」同一行小字（左其他、右細節）；按其他…時左邊換成輸入框
      .child(h_flex().min_h(24).px(8).gap(8).items_center().text_size(11.5).text_color(dc.dim)
        .when(asking, (el) => el.child(div().flex_1().min_w(0).child(Input.new(this.input).h(24).px(8).rounded(6).border_1().border_color(t.accent).bg(t.background).text_size(12).text_color(t.foreground))))
        .when(!asking && c.reply, (el) => el.child(div().id(`pco-${c.key}-ask`).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.pick(c, ASK, -1, cx); }).child(W.other)))
        .when(!asking, (el) => el.child(div().flex_1()))
        .when(Boolean(agent), (el) => el.child(this.talkButton(`pc-talk-${c.key}`, agent, topicOf(c.id, c.title), agent === c.agent ? "" : ticketId || c.ticket, t)))
        .when(hasDetail, (el) => el.child(div().id(`pcx-${c.key}`).flex_none().cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.detailOpen = { ...(this.detailOpen ?? {}), [c.key]: !open }; cx.notify(); })
          .child(`${W.details} ${open ? "▾" : "▸"}`)))) // 回饋 8：箭頭在字的右邊
      .when(open && hasDetail, (el) => el.child(v_flex().gap(3).pl(8).pb(2)
        .children(details.map((d) => para(d)))
        .children(links.map((l, i) => div().id(`pcd-${c.key}-${i}`).text_size(12).text_color(t.accent).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.openDoc(c, l, cx); }).child(`${shown === l.path ? "▾" : "▸"} ${l.label}`)))
        .when(Boolean(dd?.loading), (e2) => e2.child(para(W.loading)))
        .when(Boolean(dd?.err), (e2) => e2.child(div().text_size(11.5).text_color(t.blocked).child(dd.err)))
        .when(dd?.text != null, (e2) => e2.child(v_flex().gap(2).px(8).py(8).rounded(8).bg(t.background).text_size(11.5).text_color(t.dim)
          .children(lines.slice(0, DOC_LINES).map((l) => div().min_h(14).child(l || " ")))
          .when(lines.length > DOC_LINES, (e3) => e3.child(div().text_color(t.muted).child(W.firstLines(DOC_LINES, lines.length))))))));
  }

  // 分頁與右上三個開關
  modeBar(t, tab, sid, hasDoc) {
    const count = (tabId) => tabTicketCount(this.projects.filter((p) => this.inTab(p, tabId)).map((p) => this.viewDoc(p)));
    // 分頁裡有專案紅，或最下面那區有卡：標籤字用 statusColors(t).decide
    const flagged = (id) => tabFlagged(this.group, this.tabProjects(id));
    const pill = (id, label, n) => {
      const on = tab === id;
      return h_flex().id(`pt-tab-${id}`).h(26).px(10).gap(6).items_center().rounded(7).text_size(12.5).cursor_pointer()
        .when(on, (el) => el.bg(t.selected).text_color(t.foreground).font_medium())
        .when(!on, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover)))
        .child(flagged(id) ? div().text_color(statusColors(t).decide).child(label) : label).when(n > 0, (el) => el.child(div().text_size(11).text_color(t.dim).child(String(n))))
        .on_click((_e, cx) => { cx.stop_propagation(); this.openTab(id, sid, cx); });
    };
    const v = this.view();
    const sw = (key) => { const sty = switchStyle(v[key]); return div().id(`pt-sw-${key}`).h(24).px(8).flex().items_center().rounded(6).text_size(11.5).cursor_pointer()
      .bg(t[sty.bg]).text_color(t[sty.fg]).hover((s) => s.bg(t[sty.hoverBg]))
      .on_click((_e, cx) => this.setView(key, cx)).child(viewLabel(key, v[key])); };
    // 面板窄到放不下（英文、280px）時，三顆按鈕整組換到第二行靠右，不被切掉
    const front = CAN_TALK ? herdr.focused() : null;
    const back = showBack(front?.agent ?? front?.terminal, this.live ?? new Set(), this.back);
    return h_flex().min_h(40).py(6).flex_none().flex_wrap().px(8).gap(4).items_center()
      .children(["work", "personal"].map((id) => pill(id, this.panel.tabNames[id] ?? W.tabs[id], count(id))))
      .when(back, (el) => el.child(div().id("pt-back").h(24).px(8).flex().items_center().rounded(6).text_size(11.5).cursor_pointer()
        .bg(t.hover).text_color(t.foreground).hover((s) => s.bg(t.selected)).child(W.back)
        .on_click((_e, cx) => { cx.stop_propagation(); cx.spawn((cx) => this.goBack(cx)); })))
      .when(hasDoc, (el) => el.child(h_flex().ml_auto().gap(4).child(sw("tickets")).child(sw("scope")).child(sw("empty"))));
  }

  // 一個專案：收著＝一列；展開＝整棵樹（根那列顯示專案名）
  inTab(p, tab) { return projectInTab(this.docs[p]?.doc?.source, tab, this.tabMap[p]); }

  // 一個專案的整塊（收著一列、展開整棵樹）＝拖曳的目標。手感照 herdr 的 Spaces 側欄：
  // 按住專案列開始、移到別的專案上換目標、放開才換位；被拖的半透明，目標畫 2px 線（往下拖在底、往上拖在頂）
  // 回傳 1–3 塊：有選到票就在那列切開（前、那列、後），捲動才找得到它
  projectBlock(p, t, openP, shown) {
    const line = dropLine(shown, this.drag, p);
    const rows = this.projectRows(p, t, openP), at = p === openP ? this.selRow : 0;
    const parts = (at > 0 ? [rows.slice(0, at), [rows[at]], rows.slice(at + 1)] : [rows]).filter((r) => r.length);
    return parts.map((part, i) => v_flex().id(`pt-blk-${p}-${i}`).relative().flex_none()
      .when(Boolean(this.drag?.active) && this.drag.from === p && this.drag.over !== p, (el) => el.opacity(0.5))
      .when((line === "top" && i === 0) || (line === "bottom" && i === parts.length - 1), (el) => el.child(div().absolute().left(0).right(0).h(2).bg(t.accent)
        .when(line === "bottom", (l) => l.bottom(0)).when(line === "top", (l) => l.top(0))))
      .on_mouse_move((e, cx) => {
        const prev = this.drag, next = dragNext(prev, { type: "move", p, y: e.position.y });
        this.drag = next;
        if (next?.active !== prev?.active || next?.over !== prev?.over) cx.notify(); // 只在畫面會變時重畫
      })
      .on_mouse_up("left", (_e, cx) => {
        const d = this.drag;
        this.drag = dragNext(d, { type: "up" });
        if (dropOn(d, p)) {
          this.order[this.tab] = reorder(this.shown, d.from, p);
          this.dropped = true;
          this.save();
        }
        cx.notify();
      })
      .children(part));
  }

  projectRows(p, t, openP = this.cur) {
    const raw = this.docs[p] ?? {};
    const vd = this.viewDoc(p);
    const d = vd ? { ...raw, doc: vd } : raw;
    if (p === openP) this.selRow = 0; // 被選的票排在這些列的第幾個（0＝沒選到票：第一列一定是專案列）
    if (p !== openP || !d.doc) {
      const n = d.doc?.nodes.get(d.doc.root);
      const head = this.rootRow(p, n, false, t, null, p === openP);
      if (p !== openP || !d.err) return [head];
      const missing = d.err === W.noData;
      return [head, div().px(14).pb(6).text_size(11).text_color(missing ? t.dim : t.blocked)
        .child(missing ? d.err : W.brokenFile(p, d.err))];
    }
    const order = (l) => orderTickets(l, (id) => this.todayById?.get(id) ?? null);
    const { collapsed, hideEmpty, tkOpen } = treeState(d.doc, this.view(), p);
    const plain = visibleRows(d.doc, collapsed, hideEmpty, this.sel?.node ?? null, { tkOpen, order, keep: this.flagged });
    const marks = pathMarks(plain, this.sel);
    const rows = plain.map((r, i) => ({ ...r, mark: marks[i] }));
    const at = this.sel?.ticket ? plain.findIndex((r) => r.kind === "ticket" && r.node.id === this.sel.node && r.ticket.id === this.sel.ticket)
      : plain.findIndex((r) => r.kind === "node" && r.node.id === this.sel?.node && this.group?.byNode.has(`${p}|${r.node.id}`));
    const notes = [...(d.stale ? [d.stale] : []), ...(d.doc.notes ?? [])];
    if (at > 0) this.selRow = at + notes.length;
    return [
      ...notes.map((s) => div().px(14).pb(4).text_size(11).text_color(t.muted).child(s)),
      ...rows.flatMap((r) => (r.depth === 0
        ? [this.rootRow(p, r.node, true, t, r)]
        : [r.kind === "ticket" ? this.ticketNode(r, t) : this.row(r, t)])),
    ];
  }

  // 面板最下面的一區：標題列＋數字（紅＝有事要做），點標題收合；沒東西就不畫
  footer(id, label, n, open, toggle, rows, t, scroll = null, color = statusColors(t).decide) {
    if (!n) return [];
    const head = h_flex().id(`pt-ft-${id}`).h(28).flex_none().px(14).gap(8).items_center().text_size(12).text_color(open ? t.foreground : t.muted).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { toggle(); cx.notify(); })
      .child(div().w(10).flex_none().text_size(11).child(open ? "▾" : "▸"))
      .child(div().flex_1().child(label))
      .child(div().text_size(11).font_semibold().text_color(color).child(String(n)));
    return [v_flex().flex_none().border_t(1).border_color(t.border).child(head)
      .when(open, (el) => el.child(v_flex().id(`pt-ft-list-${id}`).max_h(320).overflow_y_scroll().when(Boolean(scroll), (l) => l.track_scroll(scroll)).px(14).pb(6).children(rows())))];
  }

  // 對不到樹上票的待決卡（票沒標目的、節點不存在，卡只寫了專案，或哪裡都對不到）：整個分頁合一區，前面寫是哪個專案
  looseFooter(shown, t) {
    const gs = looseCards(this.group, shown);
    this.looseRow = gs.flatMap((g) => [null, ...g.cards]).findIndex((c) => c && c.key === this.looseSel); // 同下面那串的順序：專案名、它的卡
    return this.footer("cards", W.orphans, gs.reduce((n, g) => n + g.cards.length, 0), !this.looseShut, () => { this.looseShut = !this.looseShut; },
      () => gs.flatMap((g) => [div().flex_none().pt(2).text_size(11).text_color(t.muted).child(g.label), ...g.cards.map((c) => this.card(c, t))]), t, this.looseScroll);
  }

  // 專案列上所有點擊都走這裡：stop_propagation 會讓放開事件到不了區塊與清單的 on_mouse_up，
  // 所以先清拖曳狀態（12/14 藍線 bug）。tests/round-v.test.mjs 的結構測試確保 rootRow 沒有漏網的 on_click
  rowClick(fn) {
    return (_e, cx) => { cx.stop_propagation(); this.drag = dragNext(this.drag, { type: "click" }); fn(cx); };
  }

  // 直接掛在目的上的決策卡：同票列，沒選中時列上寫卡片編號，選中才展開
  nodeCards(p, n) { return (n && this.group?.byNode.get(`${p}|${n.id}`)) || []; }
  nodeCardList(el, cs, t) { return el.child(v_flex().gap(4).pb(4).pr(10).children(cs.map((c) => this.card(c, t)))); }

  // 專案那列：點圓點或名稱切換展開（一次一個）；展開時再點名稱看專案使命
  rootRow(p, n, isOpen, t, r, errOpen = false) {
    const sel = isOpen && n && this.sel?.node === n.id && !this.sel.ticket; // 底色只給被選的那一個
    const onPath = Boolean(isOpen && r?.mark?.on); // 路徑上的目的說明都展開
    const lc = this.fill?.[p] ?? FILL;
    const below = isOpen && r?.expanded;
    const cs = isOpen ? this.nodeCards(p, n) : [];
    const dotCol = v_flex().w(COL).flex_none().self_stretch().items_center()
      .child(h_flex().h(ROW + 4).flex_none().items_center().justify_center().child(div().id(`pt-pdot-${p}`).size(COL).flex_none()
        .flex().items_center().justify_center().cursor_pointer().child(n ? this.dot(n, t, p, projectDotColor(p, this.fill, FILL)) : div().size(6).rounded_full().bg(t.dim))
        .on_click(this.rowClick((cx) => this.openProject(p, cx)))))
      .child(div().w_full().flex_1().when(below, (el) => el.child(vline(r?.mark?.dotBelow ? t.foreground : lc, Boolean(r?.mark?.dotBelow), SEG_START.rootBelow, true))));
    const title = h_flex().id(`pt-p-${p}`).h(ROW + 4).flex_none().gap(6).items_center().min_w(0).pr(10).cursor_pointer()
      .child(div().text_size(13.5).font_semibold().text_color(({ decide: statusColors(t).decide, muted: t.muted, foreground: t.foreground })[projectNameTone({ flagged: this.projFlag?.(p), empty: Boolean(n && dot(n).total === 0) })]).child([...(sel ? [] : cs.map((c) => c.id)), projectLabel(p)].filter(Boolean).join(" ")))
      .children((n?.manual ?? []).map((k) => tag(W[k], t))) // 根目的沒有自己的列，標籤放專案列
      // 回饋 10：名稱旁不畫箭頭（展開與否看樹本身）；被藏的沒票子目的由右上「分枝／全樹」開關控制
      .on_click(this.rowClick((cx) => {
        if (!isOpen || !n) return this.openProject(p, cx);
        if (this.projFlag?.(p)) return this.stepCards(cx);
        this.toggleSel(n.id, cx);
      }));
    return h_flex().id(`pt-pr-${p}`).flex_none().px(8).items_start().when(sel, (el) => el.bg(t.raised))
      .on_mouse_down("left", (e) => { this.drag = dragNext(this.drag, { type: "down", p, y: e.position.y }); this.dropped = false; }) // 按住專案列；移動超過門檻才算拖曳（不 notify：畫面不變）
      .child(dotCol)
      .child(v_flex().flex_1().min_w(0).pl(4).child(title).when(onPath, (el) => el.child(this.detail(n, t)))
        .when(Boolean(sel) && cs.length > 0, (el) => this.nodeCardList(el, cs, t)));
  }

  // 一列：[祖先直線欄…][轉角欄][圓點欄][名稱＋展開內容]。直線欄 self_stretch，展開時跟著拉長。
  row(r, t) {
    const lc = this.fill?.[this.cur] ?? FILL;
    const n = r.node, sel = this.sel?.node === n.id && !this.sel.ticket, paused = n.status === "paused", planned = n.status === "planned";
    const m = r.mark, pc = t.foreground; // 路徑上的線用前景色，跟專案色的其他線明顯不同
    const guide = (on, i) => guideCol(on, m?.cols[i + 1] ? pc : lc, Boolean(m?.cols[i + 1])), elbow = () => elbowCol(r.last, lc, pc, m, r.depth);
    const below = r.expanded; // 有展開的子節點：圓點下方接直線到子節點的轉角
    const dotCol = v_flex().w(COL).flex_none().self_stretch().items_center()
      // 點擊範圍固定一欄大小（小點只有 6px，不包一層很難點到）
      .child(h_flex().h(ROW).flex_none().items_center().justify_center().child(div().id(`pt-dot-${n.id}`).size(COL).flex_none()
        .flex().items_center().justify_center().child(this.dot(n, t, this.cur))
        .when(r.hasChildren, (el) => el.cursor_pointer().on_click((_e, cx) => { cx.stop_propagation(); this.toggleNode(n.id, cx); }))))
      .child(div().w_full().flex_1().when(below, (el) => el.child(vline(m?.dotBelow ? pc : lc, Boolean(m?.dotBelow), SEG_START.dotBelow, true))));
    // 沒有票的目的整列灰；暫停、計畫的字降一階
    const empty = dot(n).total === 0, cs = this.nodeCards(this.cur, n);
    const tone = nodeTone({ flagged: this.flagged?.has(n.id), sel, empty, paused, planned }); // dim 在淺色主題對比不到 3:1，灰列用 muted
    const fg = tone === "decide" ? statusColors(t).decide : tone === "muted" ? t.muted : t.foreground;
    const title = h_flex().id(`pt-n-${n.id}`).h(ROW).flex_none().gap(6).items_center().min_w(0).pr(10).cursor_pointer()
      .child(div().min_w(0).overflow_hidden().whitespace_nowrap().text_ellipsis().text_size(12.5).text_color(fg)
        .when(sel, (el) => el.font_semibold()).child([...(sel ? [] : cs.map((c) => c.id)), n.id].filter(Boolean).join(" ")))
      .when(paused, (el) => el.child(tag(W.paused, t)))
      .when(planned, (el) => el.child(tag(W.planned, t)))
      .children(n.manual.map((k) => tag(W[k], t)))
      .on_click((_e, cx) => { cx.stop_propagation(); this.toggleSel(n.id, cx); });
    return h_flex().id(`pt-r-${n.id}`).flex_none().px(8).items_start().when(sel, (el) => el.bg(t.raised))
      .children(r.guides.map(guide))
      .child(elbow())
      .child(dotCol)
      .child(v_flex().flex_1().min_w(0).pl(4).child(title).when(Boolean(m?.on), (el) => el.child(this.detail(n, t)))
        .when(sel && cs.length > 0, (el) => this.nodeCardList(el, cs, t)));
  }

  // 票節點（目的展開後的子節點）：同樣的樹線，圓點不放數字；決策卡縮排在票底下
  ticketNode(r, t) {
    const lc = this.fill?.[this.cur] ?? FILL;
    const tk = r.ticket, n = r.node, m = r.mark, pc = t.foreground;
    const sel = this.sel?.ticket === tk.id && this.sel.node === n.id;
    const cs = this.group?.byTicket.get(`${this.cur}|${tk.id}`) ?? [];
    const cardsOpen = cardsVisible(this.sel, n.id, tk.id);
    // 別的 mod 的卡在別處（例如團隊的 board）也用同一個編號，沒選中也要找得到；view json 的卡照舊
    const named = cardsOpen ? [] : cs.filter((c) => c.plugin !== VIEW_SRC);
    const ti = this.todayById?.get(tk.id) ?? null;
    const agent = agentOf(this.live ?? new Set(), ti?.agent);
    const tone = ticketTone(tk, t, cs.length > 0, ti, true);
    const d = ticketDot({ ...tk, done: Boolean(tone.isDone) }, { decide: tone.decide, working: Boolean(ti?.working) });
    const col = d.kind === "decide" ? statusColors(t).decide : n.status === "paused" ? FILL_PAUSED : projectDotColor(this.cur, this.fill, FILL);
    const M = TICKET_MARK;
    const mark = div().size(M.box).flex_none().flex().items_center().justify_center().child(d.busy
      ? svg(M.spinner).size(M.ring).flex_none().text_color({ decide: statusColors(t).decide, muted: t.muted, working: statusColors(t).working }[ticketSpinTone(d.kind, n.status === "paused")]).spin(M.spinMs)
      : div().size(M.dot).flex_none().rounded_full().bg(d.kind === "done" ? t.dim : col));
    const dotCol = v_flex().w(COL).flex_none().self_stretch().items_center()
      .child(h_flex().h(ROW).flex_none().items_center().justify_center().child(div().id(`pt-td-${tk.id}`).size(COL).flex_none().flex().items_center().justify_center().child(mark)
        .on_click((_e, cx) => { cx.stop_propagation(); this.toggleTicketSel(n.id, tk.id, cx); })));
    const tail = ticketTail(tk, ti);
    const open = (_e, cx) => { cx.stop_propagation(); exec("open", [tk.url]).catch(() => {}); };
    const tailEl = tail.kind === "none" ? null : tail.kind === "date"
      ? div().id(`pt-tl-${tk.id}`).flex_none().text_size(10).line_height("17px").text_color(tone.b === 0 ? t.blocked : t.muted)
          .when(tail.link, (e) => e.cursor_pointer().hover((s) => s.text_color(tone.b === 0 ? t.blocked : t.foreground).underline()).on_click(open)).child(tail.text)
      : div().id(`pt-tl-${tk.id}`).flex_none().h(17).flex().items_center().cursor_pointer().text_color(t.dim).hover((s) => s.text_color(t.foreground))
          .on_click(open).child(svg("mods/purpose-tree/link.svg").size(9).flex_none());
    const body = v_flex().id(`pt-t-${tk.id}`).flex_1().min_w(0).pl(4).pt(3).pb(3).pr(10).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); this.toggleTicketSel(n.id, tk.id, cx); })
      .child(h_flex().items_start().gap(6).text_size(12)
        .when(Boolean(ti?.flags?.length), (el) => el.child(div().flex_none().text_size(11).line_height("17px").font_semibold().text_color(t.accent).child(ti.flags.join(" "))))
        .child(div().flex_1().min_w(0).line_height("17px").max_h(51).overflow_hidden().text_color(tone.c).when(tone.isDone, (el) => el.line_through()).child(ticketLabel(tk, this.short, named)))
        .when(Boolean(agent), (el) => el.child(this.talkButton(`pt-talk-${tk.id}`, agent, topicOf(tk.id, tk.title), tk.id, t)))
        // 票尾只放一個：有 due＝小一階的日期，日期本身就是 Linear 連結（hover 才加底線）；沒 due＝更小的連結圖示。點票本身是選擇
        .when(tail.kind !== "none", (el) => el.child(tailEl)));
    return h_flex().id(`pt-tr-${tk.id}`).flex_none().px(8).items_start().when(sel, (el) => el.bg(t.raised))
      .children(r.guides.map((on, i) => guideCol(on, m?.cols[i + 1] ? pc : lc, Boolean(m?.cols[i + 1]))))
      .child(elbowCol(r.last, lc, pc, m, r.depth))
      .child(dotCol)
      // 決策卡只在選中這張票時展開；沒選時票列的紅字（tone.decide）和卡片編號就是提示
      .child(v_flex().flex_1().min_w(0).child(body).when(cs.length > 0 && cardsOpen,(el) => el.child(v_flex().gap(4).pb(4).pr(10).children(cs.map((c) => this.card(c, t, tk.id, tk.title))))));
  }

  // 有票：實心底＋白字的票數，有進行中再加一圈轉動的弧；沒票：小灰點；planned：虛線圈
  dot(n, t, p, color) {
    const d = dot(n), paused = n.status === "paused";
    if (n.status === "planned") {
      return div().size(DOT).rounded_full().flex().items_center().justify_center().text_size(9.5).font_semibold()
        .border(1.2).border_dashed().border_color(t.muted).text_color(t.muted).child(d.total ? String(d.total) : "");
    }
    if (!d.total) return div().size(6).rounded_full().bg(color && !paused ? color : t.dim);
    const fill = div().size(DOT).flex_none().rounded_full().flex().items_center().justify_center().text_size(9.5).font_semibold()
      .bg(paused ? FILL_PAUSED : color ?? projectDotColor(p, this.fill, FILL)).text_color("#ffffff").child(String(d.total));
    if (!d.busy) return fill;
    return div().relative().size(COL).flex_none().flex().items_center().justify_center()
      .child(fill)
      .child(svg("mods/purpose-tree/ring.svg").absolute().inset_0().size(COL).text_color(paused ? t.muted : t.working).spin(1200));
  }

  detail(n, t) {
    return v_flex().gap(4).pb(8).pr(10)
      .child(div().text_size(12).text_color(t.muted).child(n.purpose));
  }

  noPurposeFooter(doc, t) {
    const list = doc.review.no_purpose ?? [];
    return this.footer("none", W.noPurpose, list.length, this.noPurposeOpen, () => { this.noPurposeOpen = !this.noPurposeOpen; },
      () => list.map((ticket) => ticketRow(ticket, "", t, false, null, this.short)), t, null, t.muted);
  }

  reviewFooter(doc, t) {
    const list = reviewList(doc);
    return this.footer("review", W.toSort, list.length, this.reviewOpen, () => { this.reviewOpen = !this.reviewOpen; },
      () => list.map(({ ticket, hint }) => ticketRow(ticket, hint, t, false, null, this.short)), t);
  }
}

function tag(text, t) {
  return div().flex_none().px(5).rounded(4).text_size(10).text_color(t.muted).bg(t.hover).child(text);
}

// 樹線：專案的 space 顏色，LINE＝2px
function line(el, color) {
  return el.border_l(LINE).border_color(color);
}
// 路徑上的線（flow＝true）：淡的軌道上疊一排 frames 輪播的亮格（logic.js FLOW），亮點沿路徑往下、轉角往右走。
// 沒有選擇就沒有 flow 的線，也就沒有動畫；frames 只在畫面上才跑、不重新 render。
// 列高不是 12px 倍數的列（展開說明、兩行票名）交界處相位會跳一格，直線段之間不知道彼此的實際高度。
// 亮格只畫到一段最長的長度，再長的部分只剩軌道：圓點下方（跨過展開說明）600px；其他段（一列高、含兩行票名或決策卡）160px
const TRACK = 0.35;
const FLOW_LONG = [0, 1, 2].map((s) => flowFrames(150, s)), FLOW_SHORT = [0, 1, 2].map((s) => flowFrames(40, s));
const flowText = (color, list) => div().absolute().top(0).left(0).text_size(FLOW.cell / 1.2).line_height(`${FLOW.cell}px`).text_color(color).frames(list, FLOW.ms);
const flowBar = (color, start, long = false) => div().relative().overflow_hidden()
  .child(div().absolute().inset_0().bg(color).opacity(TRACK))
  .child(flowText(color, (long ? FLOW_LONG : FLOW_SHORT)[start]));
// 橫線：每格一個元素（字比格大再裁），接在直線最後一格之後
const flowRow = (color, start, px) => div().relative().overflow_hidden().h(LINE).w_full()
  .child(div().absolute().inset_0().bg(color).opacity(TRACK))
  .child(div().absolute().inset_0().flex().children(Array.from({ length: cellsFor(px) }, (_, c) =>
    div().w(FLOW.cell).h(LINE).flex_none().relative().overflow_hidden()
      .child(div().absolute().top(-3).left(0).text_size(8).line_height("8px").text_color(color).frames(cellFrames(start + c), FLOW.ms)))));
const vline = (color, flow, start = 0, long = false) => flow
  ? flowBar(color, start, long).ml(COL / 2 - LINE / 2).w(LINE).h_full()
  : line(div().ml(COL / 2 - LINE / 2).h_full(), color);
const guideCol = (on, color, flow = false) => div().w(COL).flex_none().self_stretch().when(on, (el) => el.child(vline(color, flow)));
// 轉角欄：m＝這列的路徑標記（pathMarks）。上半直線亮＝路徑經過；橫線亮＝這列自己在路徑上；下半（通往之後的兄弟）只有路徑前的兄弟列才亮。
// 路徑沒經過：border_l＋border_b 畫轉角（最後一個兄弟圓角）。路徑經過：直線是 flow（沒有圓角）；橫線只有這列自己在路徑上才 flow，
// 否則是專案色。橫線從直線右邊開始，不壓到直線。
const CORNER_W = COL / 2 + LINE / 2;
const elbowCol = (last, lc, pc, m, depth) => {
  const top = Boolean(m?.cols[depth]), on = Boolean(m?.on);
  const box = () => div().ml(COL / 2 - LINE / 2).w(CORNER_W).h(CORNER_H).flex_none();
  const corner = top
    ? box().relative()
      .child(flowBar(pc, 0).absolute().top(0).left(0).w(LINE).h_full())
      .child(div().absolute().left(LINE).bottom(0).w(CORNER_W - LINE).child(on ? flowRow(pc, SEG_START.corner, CORNER_W - LINE) : div().h(LINE).w_full().bg(lc)))
    : line(box().border_b(LINE), lc).when(last, (el) => el.rounded_bl(6));
  return v_flex().w(COL).flex_none().self_stretch()
    .child(corner)
    .child(div().flex_1().when(!last, (el) => el.child(vline(top && !on ? pc : lc, top && !on, SEG_START.elbowBelow))));
};

// 票一列：號碼＋標題（左緣對齊目的說明）。顏色：逾期與今天白、下一工作天淺綠、下下工作天深綠、
// 其他灰、done 劃線、flags 在前、working 轉圈。標題的 t.blocked 只給待你決定（state 是 waiting 或有決策卡）；
// 逾期只紅尾端的日期，否則分不出哪張在等人。
// tree＝目的樹裡的票：due 先用 today 那筆、沒有就用票自己的，沒 due 的未完成票灰；審查清單（tree=false）不在 today 裡的票維持白字。
function ticketTone(tk, t, hasCard, ti, tree = false) {
  const today = ymd(new Date());
  const isDone = tk.done || ti?.done;
  const decide = decideTicket(tk, ti, hasCard);
  const b = isDone ? 4 : tree ? ticketBucket(tk, ti, today) : ti ? bucket(ti.due, today) : 1;
  const dueFg = isDone ? t.dim : !tree && !ti ? t.foreground : b === 2 ? "#a6e3a1" : b === 3 ? "#3fa55b" : b === 4 ? "#7f849c" : t.foreground;
  return { isDone, decide, b, c: decide ? statusColors(t).decide : dueFg };
}

function ticketRow(tk, hint, t, hasCard = false, ti = null, short = null) {
  const { isDone, b, c } = ticketTone(tk, t, hasCard, ti);
  const sub = hint;
  return v_flex().id(`pt-t-${tk.key ?? tk.id}`).py(2).rounded(5).cursor_pointer().hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => { cx.stop_propagation(); if (tk.url) exec("open", [tk.url]).catch(() => {}); })
    .child(h_flex().items_start().gap(6).text_size(12)
      .when(Boolean(ti?.working), (el) => el.child(div().h(17).flex_none().flex().items_center().child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(statusColors(t).working).spin(900))))
      .when(Boolean(ti?.flags?.length), (el) => el.child(div().flex_none().text_size(11).line_height("17px").font_semibold().text_color(t.accent).child(ti.flags.join(" "))))
      // 票號寫在標題前面同一段文字裡（折行時不佔一欄）；最多三行：同前綴的票（例「PostHog 減量：…」）截斷後分不出來
      .child(div().flex_1().min_w(0).line_height("17px").max_h(51).overflow_hidden().text_color(c).when(Boolean(isDone), (el) => el.line_through()).child(ticketLabel(tk, short)))
      .when(Boolean(ti) && b === 0, (el) => el.child(div().flex_none().text_size(11).line_height("17px").text_color(t.blocked).child(shortDate(ti.due)))))
    .when(Boolean(sub), (el) => el.child(div().text_size(11).text_color(c).child(sub)));
}
