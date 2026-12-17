"use strict";

/** @param {WorkEntry} a @param {WorkEntry} b */
function compareShifts(a, b) {
  const first = wtTimedInterval(a), second = wtTimedInterval(b);
  if (first && second) return first.from - second.from || first.to - second.to || a.createdAt - b.createdAt;
  if (first || second) return first ? -1 : 1;
  return a.createdAt - b.createdAt;
}

const HISTORY_BATCH_SIZE = 60;

/** @type {WeakMap<Element, () => void>} */
const historyObservers = new WeakMap();

/** @param {Element} root */
function stopHistoryLoading(root) {
  historyObservers.get(root)?.();
  historyObservers.delete(root);
}

/** @param {number} total @param {number} loaded */
function historyLimit(total, loaded) {
  return typeof IntersectionObserver === 'undefined' ? total :
    Math.min(total, Math.max(HISTORY_BATCH_SIZE, loaded));
}

/**
 * Keep mounted editors and focus intact. Observe the last real row so that
 * list spacing, swipe targets and keyboard navigation need no sentinel.
 * @param {Element} root
 * @param {number} total
 * @param {(start: number, end: number) => void} append
 */
function watchHistoryEnd(root, total, append) {
  const last = root.lastElementChild;
  const start = root.childElementCount;
  if (!last || start >= total) return;
  const more = () => {
    if (historyObservers.get(root) !== stop) return;
    stopHistoryLoading(root);
    if (!root.isConnected || last !== root.lastElementChild) return;
    append(start, Math.min(total, start + HISTORY_BATCH_SIZE));
    watchHistoryEnd(root, total, append);
  };
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) more();
  }, { rootMargin: '1200px 0px' });
  const stop = () => {
    observer.disconnect();
    last.removeEventListener('focusin', more);
  };
  historyObservers.set(root, stop);
  last.addEventListener('focusin', more);
  observer.observe(last);
}

/**
 * A day is the smallest independent card. Editing a shift can change the
 * order, totals and day-off appearance of its siblings.
 * @param {HTMLElement} root
 * @param {WorkEntry[]} entries
 * @param {string} month
 * @param {string[]} dates Empty for a full refresh (settings, import, filter).
 * @param {(date: string, items: WorkEntry[]) => HTMLElement} renderDay
 * @param {string[]} [undoDates] Keep a deleted day in layout without including it in totals.
 */
function updateJournalDays(root, entries, month, dates, renderDay, undoDates = []) {
  const full = !dates.length || root.dataset.month !== month;
  const dirty = new Set(dates);
  /** @type {Map<string, WorkEntry[]>} */
  const groups = new Map();
  for (const date of undoDates) {
    if (month === 'all' || date.startsWith(month)) groups.set(date, []);
  }
  for (const item of entries) {
    if (month !== 'all' && !item.date.startsWith(month)) continue;
    const group = groups.get(item.date);
    if (group) group.push(item);
    else groups.set(item.date, [item]);
  }

  stopHistoryLoading(root);
  if (full) disconnectSummaries(root);
  const days = [...groups].sort(([a], [b]) => a > b ? -1 : a < b ? 1 : 0);
  const existing = new Map(Array.from(root.querySelectorAll(':scope > [data-date]'),
    row => [row.getAttribute('data-date'), row]));
  const loaded = root.dataset.month === month ? existing.size : 0;
  let end = historyLimit(days.length, loaded);
  // A new day above the loaded range must not evict an editor at its edge.
  if (!full && loaded) {
    const last = root.lastElementChild?.getAttribute('data-date');
    if (last) end = Math.max(end, days.findIndex(([date]) => date === last) + 1);
  }
  const fragment = document.createDocumentFragment();
  const changed = [];
  if (!full) {
    for (const date of dirty) {
      const row = existing.get(date);
      if (row) unobserveSummary(root, row);
      if (!groups.has(date)) row?.remove();
    }
    if (groups.size) root.querySelector(':scope > .empty-state')?.remove();
  }
  for (let i = 0; i < end; i++) {
    const [date, items] = days[i];
    const previous = existing.get(date);
    if (!full && previous && !dirty.has(date)) continue;
    const row = renderDay(date, items.sort(compareShifts));
    if (full) fragment.append(row);
    else if (previous) previous.replaceWith(row);
    else root.insertBefore(row, root.children[i] ?? null);
    changed.push({ row, previous });
  }
  if (full) root.replaceChildren(fragment);
  root.dataset.month = month;
  if (!root.childElementCount) {
    root.innerHTML = '<div class="empty-state">Пока нет записей за этот период.<br>Добавь первую смену или заказ выше.</div>';
  }
  observeSummaries(root, changed.map(change => change.row));
  watchHistoryEnd(root, days.length, (start, end) => {
    const batch = document.createDocumentFragment();
    for (const [date, items] of days.slice(start, end)) {
      batch.append(renderDay(date, items.sort(compareShifts)));
    }
    const rows = Array.from(batch.children);
    root.append(batch);
    observeSummaries(root, rows);
    if (tracker.expandedEntries.size) rows.forEach(wtInitializeValueFields);
  });
  return changed;
}

// Keep the real button in the tab order. Only release the static markup of
// collapsed summaries far outside the viewport. Never move an editor.
/** @type {WeakMap<Element, IntersectionObserver>} */
const summaryObservers = new WeakMap();
/** @type {WeakMap<HTMLButtonElement, string>} */
const compactSummaries = new WeakMap();

/** @param {HTMLButtonElement} button */
function restoreSummary(button) {
  const markup = compactSummaries.get(button);
  if (!markup) return;
  compactSummaries.delete(button);
  button.innerHTML = markup;
  button.removeAttribute('aria-label');
  button.style.removeProperty('height');
  button.removeEventListener('focus', restoreFocusedSummary);
  button.removeEventListener('click', restoreFocusedSummary, true);
}

/** @param {Event} event */
function restoreFocusedSummary(event) {
  if (event.currentTarget instanceof HTMLButtonElement) restoreSummary(event.currentTarget);
}

/** @param {IntersectionObserverEntry[]} entries */
function updateSummaryVisibility(entries) {
  for (const { target, isIntersecting, boundingClientRect } of entries) {
    if (!(target instanceof HTMLButtonElement) || !target.isConnected) continue;
    if (isIntersecting) {
      restoreSummary(target);
      continue;
    }
    if (!boundingClientRect.height || target.hasAttribute('aria-label') ||
        target.getAttribute('aria-expanded') !== 'false' || target === document.activeElement ||
        target.closest('.is-swiping, .wt-swipe-returning, .wt-card-pressed, .wt-track-visible')) continue;
    compactSummaries.set(target, target.innerHTML);
    const label = Array.from(target.querySelectorAll('span, .entry-summary-note'),
      part => part.childElementCount ? '' : part.textContent?.trim()).filter(Boolean).join(' ');
    target.setAttribute('aria-label', label);
    target.style.height = boundingClientRect.height + 'px';
    target.replaceChildren();
    target.addEventListener('focus', restoreFocusedSummary);
    target.addEventListener('click', restoreFocusedSummary, true);
  }
}

/** @param {Element} root */
function disconnectSummaries(root) {
  summaryObservers.get(root)?.disconnect();
  summaryObservers.delete(root);
}

/** @param {Element} root @param {Element} row */
function unobserveSummary(root, row) {
  const button = row.querySelector('.entry-summary');
  if (button) summaryObservers.get(root)?.unobserve(button);
}

/** @param {Element} root @param {Element[]} rows */
function observeSummaries(root, rows) {
  if (typeof IntersectionObserver === 'undefined' || root.childElementCount <= 2 * HISTORY_BATCH_SIZE) return;
  let observer = summaryObservers.get(root);
  if (!observer) {
    observer = new IntersectionObserver(updateSummaryVisibility, { rootMargin: '2000px 0px' });
    summaryObservers.set(root, observer);
    rows = Array.from(root.children);
  }
  for (const row of rows) {
    const button = row.querySelector('.entry-summary');
    if (button) observer.observe(button);
  }
}
