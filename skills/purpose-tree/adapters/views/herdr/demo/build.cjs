#!/usr/bin/env node
'use strict';
// build.cjs — the demo data for the herdr panel: eight made-up projects, written as the real thing
// (a purpose-tree.yaml, a task snapshot, check results, decision cards) and run through view.cjs --json.
// One project (cabin) has a full tree; the rest are a root purpose with a few tasks.
// Red means a task waits on a person, so the whole demo keeps two (CB-14, IS-9), each with its card — the
// panel turns a project name red only for a card on one of its tasks: a demo full of red hides what the color is for. The small projects carry the rest of the states.
// Usage: node build.cjs            rewrite demo/en and demo/zh-TW
//        node build.cjs --check    exit 1 if the committed files differ from a fresh build
// Dates are fixed (NOW below): the panel judges overdue against the real date, so the colors drift as time passes.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildView } = require(path.join(__dirname, '..', '..', 'cli', 'view.cjs'));

const NOW = new Date('2026-12-19T09:00:00+08:00');
const LANGS = ['en', 'zh-TW'];
const T = (en, zh) => ({ en, 'zh-TW': zh });

// ---- cabin: the full tree -------------------------------------------------------------------
const CABIN = {
  root: T('Guests book a stay and arrive to a room that is ready.', '客人訂得到房，到的時候房間已經準備好。'),
  find_stay: T('Guests find a room that fits their dates and budget.', '客人找得到符合日期和預算的房間。'),
  search_fast: T('Search answers in under a second.', '搜尋一秒內回應。'),
  prices_right: T('The price shown is the price charged.', '顯示的價格就是收的價格。'),
  book_stay: T('A paid booking is never lost.', '付過款的訂單不會遺失。'),
  pay_once: T('A guest is charged once per booking.', '每筆訂單只扣一次款。'),
  refunds_fast: T('A refund reaches the guest within five days.', '退款五天內回到客人手上。'),
  confirm_mail: T('The guest gets a confirmation within a minute.', '客人一分鐘內收到確認信。'),
  room_ready: T('The room is ready when the guest arrives.', '客人抵達時房間已經準備好。'),
  cleaning_plan: T('Cleaning is planned around check-ins.', '打掃依入住時間排程。'),
  keys_work: T('Door codes work on arrival day.', '入住當天門鎖密碼可用。'),
  owners_paid: T('Owners are paid on time.', '屋主準時收到款項。'),
  keys_reason: T('After the lock vendor is chosen.', '選定門鎖廠商之後開始。'),
  owners_reason: T('Paused until the new bank account is open.', '暫停，等新的銀行帳戶開好。'),
};
const cabinTree = (l) => `version: "3.0"
root:
  id: root
  purpose: ${q(CABIN.root[l])}
  realized_by:
    - id: find_stay
      purpose: ${q(CABIN.find_stay[l])}
      realized_by:
        - id: search_fast
          purpose: ${q(CABIN.search_fast[l])}
          realized_by: [src/search.ts]
          health_check:
            command: npm run check:search-latency
            fails_when: "SEARCH_DELAY_MS=1500"
        - id: prices_right
          purpose: ${q(CABIN.prices_right[l])}
          realized_by: [src/pricing.ts]
          health_check:
            command: npm run check:prices
            fails_when: ": > data/fees.json"
    - id: book_stay
      purpose: ${q(CABIN.book_stay[l])}
      realized_by:
        - id: pay_once
          purpose: ${q(CABIN.pay_once[l])}
          realized_by:
            - src/payments.ts
            - id: refunds_fast
              purpose: ${q(CABIN.refunds_fast[l])}
              realized_by: [src/refunds.ts]
        - id: confirm_mail
          purpose: ${q(CABIN.confirm_mail[l])}
          realized_by: [src/mail.ts]
          health_check:
            kind: manual
            owner: ops
            last_run: 2026-10-01
            every_days: 30
            reminded_by: ${q(T('the monthly on-call handover', '每月值班交接')[l])}
    - id: room_ready
      purpose: ${q(CABIN.room_ready[l])}
      realized_by:
        - id: cleaning_plan
          purpose: ${q(CABIN.cleaning_plan[l])}
          realized_by: [src/cleaning.ts]
          health_check:
            kind: manual
            owner: ops
            last_run: never
            reminded_by: ${q(T('the Monday meeting', '每週一的會議')[l])}
        - id: keys_work
          purpose: ${q(CABIN.keys_work[l])}
          status: planned
          paused_reason: ${q(CABIN.keys_reason[l])}
    - id: owners_paid
      purpose: ${q(CABIN.owners_paid[l])}
      status: paused
      paused_reason: ${q(CABIN.owners_reason[l])}
      realized_by: [src/payouts.ts]
`;
const CABIN_TASKS = [
  ['CB-5', 'root', 'idle', '2026-12-23', T('Write the on-call guide', '寫值班手冊')],
  ['CB-12', 'search_fast', 'active', '2026-12-22', T('Cache availability by date range', '依日期區間快取空房')],
  ['CB-14', 'prices_right', 'waiting', '2026-12-22', T('Include the cleaning fee in search prices', '搜尋價格含清潔費')],
  ['CB-15', 'prices_right', 'idle', '2026-12-21', T('Round prices per currency', '依幣別四捨五入價格')],
  ['CB-20', 'pay_once', 'active', null, T('Retry the payment webhook safely', '安全重試付款 webhook')],
  ['CB-21', 'refunds_fast', 'idle', '2026-12-30', T('Refund the double charges from November', '退還十一月重複扣款')],
  ['CB-22', 'confirm_mail', 'idle', '2026-12-22', T("Send the confirmation in the guest's language", '確認信用客人的語言寄出')],
  ['CB-30', 'cleaning_plan', 'active', '2026-12-19', T("Show tomorrow's check-ins to cleaners", '讓清潔人員看到明天的入住')],
  ['CB-31', 'cleaning_plan', 'idle', null, T('Let cleaners mark a room done', '清潔人員可標記房間完成')],
  ['CB-33', 'keys_work', 'idle', '2027-01-08', T('Compare three smart lock vendors', '比較三家智慧門鎖廠商')],
  ['CB-40', 'owners_paid', 'idle', null, T('Monthly payout report', '每月撥款報表')],
  ['CB-50', null, 'idle', '2026-12-22', T('Upgrade the build tool', '升級建置工具')],
  ['CB-51', 'map_view', 'idle', null, T('Try a map on the search page', '搜尋頁試用地圖')],
];
const CABIN_DECISIONS = (l) => `decisions:
  - id: "D-1"
    node: "prices_right"
    task: "CB-14"
    asked: "2026-12-18"
    question: ${q(T('Show the cleaning fee inside the nightly price?', '清潔費要算進每晚的價格嗎？')[l])}
    options:
      - label: ${q(T('Inside the nightly price', '算進每晚價格')[l])}
        cost: ${q(T('Search prices look higher than other sites', '搜尋結果看起來比別家貴')[l])}
      - label: ${q(T('A separate line at checkout', '結帳時另列一行')[l])}
        cost: ${q(T('Guests see a bigger total at the last step', '客人到最後一步才看到總價變高')[l])}
`;
const CABIN_CHECKS = { generated_at: '2026-12-19T00:30:00Z', health_checks: [
  { id: 'search_fast', status: 'ok' },
  { id: 'prices_right', status: 'failing' },
] };

// ---- the other seven: a root purpose and a few tasks ----------------------------------------
const SMALL = [
  ['beacon', T('Visitors to the shop find what they came for.', '逛商店的人找得到想買的東西。'), [
    ['BC-3', 'active', '2026-12-22', T('Fix the size filter on mobile', '修手機版的尺寸篩選')],
    ['BC-4', 'idle', '2026-12-21', T('Add the winter collection page', '新增冬季系列頁面')]]],
  ['cinder', T('Nightly backups can be restored within an hour.', '每晚的備份一小時內還原得回來。'), []],
  ['drift', T('The newsletter goes out every Friday.', '電子報每週五寄出。'), [
    ['DR-8', 'idle', '2026-12-19', T('Approve the holiday issue', '核准節日特刊')]]],
  ['ember', T('The team bot answers on-call questions.', '團隊機器人回答值班問題。'), [
    ['EM-2', 'idle', '2026-12-22', T('Teach the bot the new runbook', '讓機器人學會新的處理手冊')],
    ['EM-6', 'idle', '2026-12-21', T('Log questions the bot could not answer', '記錄機器人答不出的問題')]]],
  ['fern', T('Garden sensors report soil moisture every hour.', '花園感測器每小時回報土壤濕度。'), []],
  ['grove', T('Invoices go out on the first of the month.', '每月一號寄出發票。'), [
    ['GR-11', 'idle', '2026-12-17', T('Fix the tax line on invoices', '修正發票上的稅額')]]],
  ['isle', T('The mobile app opens in under two seconds.', '手機 App 兩秒內開啟。'), [
    ['IS-7', 'active', null, T('Load the home screen lazily', '首頁延後載入')],
    ['IS-9', 'waiting', '2026-12-22', T('Drop support for old phones?', '停止支援舊手機？')]]],
];
const SMALL_DECISIONS = { isle: (l) => `decisions:
  - id: "D-2"
    node: "root"
    task: "IS-9"
    asked: "2026-12-19"
    question: ${q(T('Stop supporting phones older than five years?', '停止支援五年以上的舊手機嗎？')[l])}
    options:
      - label: ${q(T('Stop now', '現在停')[l])}
        cost: ${q(T('About 3% of users can no longer open the app', '約 3% 的使用者打不開 App')[l])}
      - label: ${q(T('Keep for one more year', '再撐一年')[l])}
        cost: ${q(T('The two-second goal stays out of reach on old phones', '舊手機上兩秒內開啟做不到')[l])}
` };
const smallTree = (purpose) => `version: "3.0"\nroot:\n  id: root\n  purpose: ${q(purpose)}\n  realized_by: [src/]\n`;

// ---- build -----------------------------------------------------------------------------------
function q(s) { return JSON.stringify(String(s)); }
const snapshot = (tasks, l) => ({ updated: '2026-12-19T00:45:00Z', source: 'linear',
  tasks: tasks.map(([id, node, state, due, title]) => ({ id, title: title[l], node, state, ...(due ? { due } : {}), url: `https://tracker.example.com/${id}` })) });

function viewOf({ tree, tasks, checks, decisions }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-herdr-demo-'));
  try {
    fs.writeFileSync(path.join(dir, 'purpose-tree.yaml'), tree);
    fs.writeFileSync(path.join(dir, 'tasks.json'), JSON.stringify(tasks));
    if (checks) fs.writeFileSync(path.join(dir, 'checks.json'), JSON.stringify(checks));
    if (decisions) fs.writeFileSync(path.join(dir, 'purpose-tree.work.yaml'), decisions);
    const v = buildView({ root: dir, treeFile: path.join(dir, 'purpose-tree.yaml'), tasksFile: path.join(dir, 'tasks.json'),
      checksFile: checks ? path.join(dir, 'checks.json') : null, now: NOW, all: true });
    return JSON.stringify(v, null, 2) + '\n';
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// lang → { "<project>.json": text }
function build(l) {
  const out = { 'cabin.json': viewOf({ tree: cabinTree(l), tasks: snapshot(CABIN_TASKS, l), checks: CABIN_CHECKS, decisions: CABIN_DECISIONS(l) }) };
  for (const [slug, purpose, tasks] of SMALL) {
    out[`${slug}.json`] = viewOf({ tree: smallTree(purpose[l]), tasks: snapshot(tasks.map(([id, state, due, title]) => [id, 'root', state, due, title]), l), decisions: SMALL_DECISIONS[slug]?.(l) });
  }
  return out;
}

function main() {
  const check = process.argv.includes('--check');
  let diff = 0;
  for (const l of LANGS) {
    const dir = path.join(__dirname, l);
    const files = build(l);
    if (!check) fs.mkdirSync(dir, { recursive: true });
    for (const [name, text] of Object.entries(files)) {
      const f = path.join(dir, name);
      if (check) { if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== text) { console.error(`differs: ${l}/${name}`); diff++; } }
      else fs.writeFileSync(f, text);
    }
  }
  if (check && diff) process.exit(1);
}

if (require.main === module) main();
module.exports = { build, LANGS, NOW, trees: (l) => [cabinTree(l), ...SMALL.map(([, purpose]) => smallTree(purpose[l]))] };
