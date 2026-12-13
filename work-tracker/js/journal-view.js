"use strict";

/** @param {WorkEntry} a @param {WorkEntry} b */
function compareShifts(a, b) {
  const first = wtTimedInterval(a), second = wtTimedInterval(b);
  if (first && second) return first.from - second.from || first.to - second.to || a.createdAt - b.createdAt;
  if (first || second) return first ? -1 : 1;
  return a.createdAt - b.createdAt;
}

/**
 * A day is the smallest independent card. Editing a shift can change the
 * order, totals and day-off appearance of its siblings.
 * @param {HTMLElement} root
 * @param {WorkEntry[]} entries
 * @param {string} month
 * @param {string[]} dates Empty for a full refresh (settings, import, filter).
 * @param {(date: string, items: WorkEntry[]) => HTMLElement} renderDay
 */
function updateJournalDays(root, entries, month, dates, renderDay) {
  const full = !dates.length || root.dataset.month !== month;
  const dirty = new Set(dates);
  /** @type {Map<string, WorkEntry[]>} */
  const groups = new Map();
  for (const item of entries) {
    if (!full && !dirty.has(item.date)) continue;
    if (month !== 'all' && !item.date.startsWith(month)) continue;
    const group = groups.get(item.date);
    if (group) group.push(item);
    else groups.set(item.date, [item]);
  }

  const existing = new Map(Array.from(root.querySelectorAll(':scope > [data-date]'),
    row => [row.getAttribute('data-date'), row]));
  const fragment = document.createDocumentFragment();
  const changed = [];
  if (!full) {
    for (const date of dirty) if (!groups.has(date)) existing.get(date)?.remove();
    if (groups.size) root.querySelector(':scope > .empty-state')?.remove();
  }
  for (const date of [...groups.keys()].sort().reverse()) {
    const items = groups.get(date);
    if (!items) continue;
    const row = renderDay(date, items.sort(compareShifts));
    const previous = existing.get(date);
    if (full) fragment.append(row);
    else if (previous) previous.replaceWith(row);
    else {
      const next = Array.from(root.children).find(child => (child.getAttribute('data-date') || '') < date);
      root.insertBefore(row, next ?? null);
    }
    changed.push({ row, previous });
  }
  if (full) root.replaceChildren(fragment);
  root.dataset.month = month;
  if (!root.childElementCount) {
    root.innerHTML = '<div class="empty-state">Пока нет записей за этот период.<br>Добавь первую смену или заказ выше.</div>';
  }
  return changed;
}
