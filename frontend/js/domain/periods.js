"use strict";

/** Calendar salary ranges follow the configured week start. Reports use ISO weeks.
 * @param {ReturnType<typeof defaultSettings>} preferences @param {number} offset @param {Date} today
 * @returns {{unit:'all', from:null, to:null} | {unit:Exclude<SalaryUnit,'all'>, from:string, to:string}} */
function salaryPeriod(preferences, offset, today) {
  const unit = preferences.salaryPeriodUnit;
  const y = today.getFullYear(), m = today.getMonth(), d = today.getDate();
  let from, to;
  if (unit === 'day') {
    from = to = new Date(y, m, d + offset);
  } else if (unit === 'week') {
    const first = preferences.weekStart === 'sun' ? 0 : 1;
    const start = d + 7 * offset - (today.getDay() - first + 7) % 7;
    from = new Date(y, m, start);
    to = new Date(y, m, start + 6);
  } else if (unit === 'month') {
    from = new Date(y, m + offset, 1);
    to = new Date(y, m + offset + 1, 0);
  } else if (unit === 'year') {
    from = new Date(y + offset, 0, 1);
    to = new Date(y + offset, 11, 31);
  } else {
    return { unit: 'all', from: null, to: null };
  }
  return { unit, from: formatDateLocal(from), to: formatDateLocal(to) };
}

/** @param {string} date @param {string} kind */
function periodKey(date, kind) {
  if (kind === 'all') return 'all';
  if (kind === 'year') return date.slice(0, 4);
  if (kind === 'month') return date.slice(0, 7);
  const { isoYear, isoWeek } = getIsoWeek(date);
  return `${isoYear}-W${String(isoWeek).padStart(2, '0')}`;
}

/** @param {WorkEntry} entry @param {string} kind @param {string} key */
function wtAggregateMatches(entry, kind, key) {
  return !entry.deletedAt && !!entry.date && periodKey(entry.date, kind) === key;
}

/** @param {WorkEntry[]} entries @param {string} kind @param {Compensation} preferences */
function aggregate(entries, kind, preferences) {
  /** @type {Map<string, WorkEntry[]>} */
  const groups = new Map();
  for (const entry of entries) {
    if (entry.deletedAt || !entry.date) continue;
    const key = periodKey(entry.date, kind);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return [...groups].map(([key, earningEntries]) => ({
    key, earningEntries, ...entryTotals(earningEntries, preferences)
  })).sort((a, b) => b.key.localeCompare(a.key));
}
