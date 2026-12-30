'use strict';
// manual.cjs — how a manual health check stands. The one place that decides it: the review, the terminal view and
// (through the view's JSON) the Herdr panel must say the same about one check.

const DAY_MS = 86400000;
const DEFAULT_EVERY_DAYS = 30;

// YYYY-MM-DD and a day that exists. Date.parse alone reads 02-30 as March 2nd.
function isDate(s) {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(`${s}T00:00:00Z`) : NaN;
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}
// `last_run: never`: nobody has run it yet, which is not the same as late.
const isNever = (hc) => hc.last_run === 'never';
const reminderOf = (hc) => (['string', 'number'].includes(typeof hc.reminded_by) && String(hc.reminded_by).trim()) || null;
// last_run is the date a person wrote from their own calendar, so "today" is the local day, not the UTC one. Both as
// UTC midnights, so that a day with a clock change is still one day.
const today = (now) => { const d = new Date(now); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };

// → { status, every_days, days_since_run, reminded_by }. A date that is wrong or in the future is never manual_ok.
function manualCheck(hc, now) {
  const every = Number(hc.every_days) > 0 ? Number(hc.every_days) : DEFAULT_EVERY_DAYS;
  const last = String(hc.last_run || '');
  const age = isDate(last) ? Math.floor((today(now) - Date.parse(`${last}T00:00:00Z`)) / DAY_MS) : null;
  const status = isNever(hc) ? 'manual_never_run' : age !== null && age >= 0 && age <= every ? 'manual_ok' : 'manual_overdue';
  return { status, every_days: every, days_since_run: age, reminded_by: reminderOf(hc) };
}

module.exports = { isDate, isNever, reminderOf, manualCheck };
