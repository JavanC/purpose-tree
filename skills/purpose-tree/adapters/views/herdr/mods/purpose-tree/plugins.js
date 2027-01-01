// The panel's extension point. A plugin is another herdr mod (mods cannot import each other's files,
// so the only channel is herdr's shared state):
//   shared("purpose-tree.cards")    { [plugin]: { at, seen, cards: Card[], notices?: Notice[], error? } }
//     The plugin writes its own entry and refreshes `at` (ms) at least every STALE_MS / 2; a stale entry
//     (its mod no longer loaded) is ignored. `seen` is the last request seq it has handled.
//     Card   { uid, id?, rev?, title, ticket?, project?, text?, buttons: [{ label, desc?, star? }], reply?, note?,
//              details?: string[], links?: [{ label, path, machine? }], state?: "sent" | "waiting", error?,
//              fallback?: string[], unplaced?: "hide", agent?, node?, nodeProject? }
//            `node` names a purpose: a card with no task in a tree hangs under it, in the tree of `nodeProject`, or else
//            of `project` or a `fallback` name (or the only tree that has it, when the card names no project).
//            `agent` is the terminal address of the agent waiting on this card: it gets a "Talk" button.
//            `fallback` names projects to try, in order, when neither ticket nor project places the card. A card
//            that still fits nowhere is listed at the bottom, unless `unplaced` is "hide".
//            `rev` changes whenever what the card says changes. A link is read as given (readTextFile with
//            { on: machine }): the plugin decides which files a card may open.
//     Notice { id, text, action? }   a line above the panel's footer; `action` is a button label
//   shared("purpose-tree.requests")  [{ seq, at, plugin, uid?, rev?, button?, index?, text?, notice? }]
//     The panel appends a press, then run("<plugin>.request") wakes the plugin, which handles its own
//     requests (seq above the last one it saw), sets `seen`, and updates its cards (e.g. state "sent").
//     A plugin acts on `button` (the label the person pressed; `index` is where it was), refuses a
//     press whose `rev` is not the card's current one, and ignores a press on a card it is already
//     acting on. Until `seen` reaches the press, the panel hides that card; no answer within ACK_MS
//     shows an error and brings the card back (a slow plugin may still finish the first press then).
// Pure functions only (no herdr import), so node --test covers them.
import { address } from "./talk.js";

export const CARDS_KEY = "purpose-tree.cards", REQUESTS_KEY = "purpose-tree.requests";
export const STALE_MS = 60000, REQUEST_KEEP_MS = 10 * 60000, ACK_MS = 5000;

const str = (v) => (typeof v === "string" ? v : "");
const entries = (shared, now) =>
  Object.entries(shared && typeof shared === "object" ? shared : {})
    .filter(([name, e]) => name && e && typeof e === "object" && typeof e.at === "number" && now - e.at <= STALE_MS);
const list = (a) => (Array.isArray(a) ? a : []);

function button(b) {
  if (!b || typeof b !== "object" || !str(b.label)) return null;
  return { label: b.label, desc: str(b.desc), star: b.star === true };
}
function link(l) {
  if (!l || typeof l !== "object" || !str(l.path)) return null;
  return { label: str(l.label) || l.path, path: l.path, machine: str(l.machine) || null };
}

// A plugin card in the panel's shape, or null when it cannot be drawn.
export function normalizeCard(plugin, c) {
  if (!c || typeof c !== "object" || !str(c.uid) || !str(c.title)) return null;
  return {
    key: `${plugin}:${c.uid}`, plugin, uid: c.uid, id: str(c.id), title: c.title,
    ticket: str(c.ticket), project: str(c.project), text: str(c.text),
    buttons: list(c.buttons).map(button).filter(Boolean),
    reply: c.reply === true, note: str(c.note),
    details: list(c.details).filter((d) => str(d)), links: list(c.links).map(link).filter(Boolean),
    state: c.state === "waiting" ? "waiting" : "", error: str(c.error), rev: str(c.rev),
    fallback: list(c.fallback).filter((f) => str(f)), unplaced: c.unplaced === "hide" ? "hide" : "",
    ...(str(c.node) ? { node: c.node, nodeProject: str(c.nodeProject) } : {}),
    ...(address(c.agent) ? { agent: c.agent } : {}),
  };
}

// Every fresh plugin's cards that are still open (a "sent" card is answered: not shown).
export const pluginCards = (shared, now) =>
  entries(shared, now).flatMap(([name, e]) => list(e.cards).filter((c) => c?.state !== "sent").map((c) => normalizeCard(name, c)).filter(Boolean));

export const pluginNotices = (shared, now) =>
  entries(shared, now).flatMap(([name, e]) => list(e.notices)
    .filter((n) => n && str(n.id) && str(n.text))
    .map((n) => ({ key: `${name}:${n.id}`, plugin: name, id: n.id, text: n.text, action: str(n.action) })));

export const pluginErrors = (shared, now) => entries(shared, now).map(([, e]) => str(e.error)).filter(Boolean);

// Append a press. Only known fields are kept; requests older than REQUEST_KEEP_MS are dropped
// (a plugin that was not loaded never answers them). seq keeps rising across drops.
// floor = maxSeen(cards): numbers never fall below one a plugin has already seen, even if the list was reset.
export function addRequest(requests, req, now, floor = 0) {
  const all = list(requests);
  if (!req || !str(req.plugin)) return all;
  const seq = all.reduce((m, r) => Math.max(m, Number(r?.seq) || 0), Number(floor) || 0) + 1;
  const out = { seq, at: now, plugin: req.plugin };
  for (const k of ["uid", "rev", "button", "text", "notice"]) if (str(req[k])) out[k] = req[k];
  if (Number.isInteger(req.index)) out.index = req.index;
  return [...all.filter((r) => r && now - (Number(r.at) || 0) <= REQUEST_KEEP_MS), out];
}

// Presses waiting for their plugin: { [card key]: { plugin, seq, at } }. A press is settled once the plugin's
// `seen` reaches its seq; one older than ACK_MS is dropped and its plugin reported (not loaded, or stuck).
// The highest `seen` of any plugin entry, stale ones included (their numbers were used).
export const maxSeen = (shared) =>
  Object.values(shared && typeof shared === "object" ? shared : {}).reduce((m, e) => Math.max(m, Number(e?.seen) || 0), 0);

export function settlePending(pending, shared, now) {
  const next = {}, expired = [];
  const fresh = Object.fromEntries(entries(shared, now));
  for (const [key, p] of Object.entries(pending ?? {})) {
    const seen = Number(fresh[p.plugin]?.seen);
    if (Number.isFinite(seen) && seen >= p.seq) continue;
    if (now - p.at > ACK_MS) { if (!expired.includes(p.plugin)) expired.push(p.plugin); continue; }
    next[key] = p;
  }
  return { pending: next, expired };
}
