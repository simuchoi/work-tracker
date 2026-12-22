"use strict";

const UNDO_SECONDS = 3;
const undoSlots = new Set();
const undoBar = $('undoBar');
const messageStack = undoBar.parentElement;

function syncUndoLocation() {
  for (const { element, bar, kind } of undoSlots) {
    const group = element?.closest('.wt-day-group');
    const visible = kind
      ? tracker.currentView === 'periods' && REPORTS[tracker.currentPeriod].kind === kind
      : tracker.currentView === 'main' && (!group || tracker.expandedDays.has(group.dataset.date));
    const target = visible && element?.isConnected ? element : messageStack;
    if (bar.parentElement !== target) target.append(bar);
  }
}

function updateUndoText({ bar, ids, kind, day }) {
  const subject = { week: 'неделю', month: 'месяц', year: 'год', all: 'все записи' }[kind];
  const target = subject || (day ? 'весь день' : ids.length > 1 ? 'записи' : 'запись');
  bar.querySelector('.undo-text').textContent = 'Удалить ' + target + '?';
}

function prepareUndoCard(slot, row) {
  const { bar, kind } = slot;
  const card = row.querySelector(':scope > .day-card');
  const heading = bar.querySelector('.undo-heading');
  const date = card.querySelector('.entry-summary-date');
  if (date) heading.append(date.cloneNode(true));
  if (kind) {
    const range = document.createElement('div');
    range.className = 'undo-range';
    range.textContent = card.querySelector('.wt-card-time-value').textContent;
    heading.append(range);
  }
  slot.day = row.classList.contains('wt-day-group');
  slot.index = Array.from(row.parentElement.children).indexOf(row);
  slot.height = getComputedStyle(row).height;
  slot.element = document.createElement('div');
  slot.element.className = 'wt-undo-slot';
  slot.element.style.setProperty('--undo-height', slot.height);
  const tier = card.dataset.dominantTier || TIER_NAMES.find(name => card.classList.contains('wt-earnings-' + name));
  if (tier) slot.element.dataset.dominantTier = tier;
  else slot.element.classList.add('wt-day-off');
}

function resetUndoSwipe(bar) {
  bar.inert = false;
  bar.classList.remove('is-swiping', 'swipe-ready', 'wt-swipe-returning', 'swipe-completing', 'wt-card-pressed');
  const surface = bar.querySelector('.undo-copy');
  surface.classList.remove('wt-pressed');
  surface.style.removeProperty('transform');
  surface.onclick = null;
}

function showUndoDelete(id, row, location = {}) {
  const busy = [...undoSlots].some(slot => slot.bar === undoBar);
  const bar = busy ? undoBar.cloneNode(true) : undoBar;
  if (bar !== undoBar) {
    resetUndoSwipe(bar);
    bar.removeAttribute('id');
    bar.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
  }
  const slot = { ...location, bar, ids: Array.isArray(id) ? [...id] : [id] };
  bar.querySelector('.undo-heading').replaceChildren();
  if (row?.offsetHeight) prepareUndoCard(slot, row);
  undoSlots.add(slot);
  updateUndoText(slot);
  const surface = bar.querySelector('.undo-copy');
  surface.setAttribute('aria-label', 'Отменить удаление. ' + bar.querySelector('.undo-heading').textContent.trim());
  // Native keyboard and assistive activation have no pointer click count.
  surface.onclick = event => {
    if (event.detail === 0) void undoDelete(slot);
  };
  const timer = bar.querySelector('.undo-countdown');
  timer.textContent = UNDO_SECONDS + ' с';
  wtShowMessage(bar, UNDO_SECONDS * 1000, () => expireUndo(slot), seconds => {
    timer.textContent = seconds + ' с';
  });
  syncUndoLocation();
}

function discardUndo(slot, refresh = true) {
  if (!undoSlots.delete(slot)) return;
  const { bar, date, kind, element } = slot;
  if (!refresh && element?.offsetHeight) element.style.height = getComputedStyle(element).height;
  bar.hidden = true;
  resetUndoSwipe(bar);
  wtHideMessage(bar);
  if (bar === undoBar) messageStack.append(bar);
  else bar.remove();
  if (!refresh) return;
  for (const other of undoSlots) {
    if (other.date === date && other.kind === kind && other.index > slot.index) other.index--;
  }
  if (date) renderJournalDays([date]);
  if (kind) {
    element?.remove();
    renderedReportKey = '';
    if (tracker.currentView === 'periods' && REPORTS[tracker.currentPeriod].kind === kind) wtRenderCurrentPeriod();
  }
}

function hideUndoDelete() {
  for (const slot of undoSlots) discardUndo(slot);
}

async function expireUndo(slot) {
  slot.ids = [];
  const el = slot.element;
  if (!wtShouldReduceMotion() && el?.offsetHeight) {
    const gap = getComputedStyle(el.parentElement).rowGap;
    const exit = el.animate([
      { height: el.offsetHeight + 'px', opacity: 1, marginBottom: '0px' },
      { height: '0px', opacity: 0, marginBottom: '-' + gap }
    ], { duration: 380, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' });
    await Promise.allSettled([exit.finished]);
  }
  discardUndo(slot);
}

function showDeletedRow(ids, date, row) {
  showUndoDelete(ids, row, row?.offsetHeight ? { date } : {});
  updateMonthFilterOptions();
  renderMain(date);
}

function removePendingUndo(id) {
  for (const slot of undoSlots) {
    if (!slot.ids.includes(id)) continue;
    slot.ids = slot.ids.filter(item => item !== id);
    if (slot.ids.length) updateUndoText(slot);
    else discardUndo(slot);
  }
}

function animateRestoredRow(slot, ids) {
  const day = slot.kind ? periodRow(slot.kind, slot.key)
    : Array.from($('daysListContainer').children).find(el => el.dataset.date === slot.date);
  if (!day) return;
  const row = ids.length > 1 ? day : Array.from(day.querySelectorAll('.wt-day-subentry'))
    .find(el => el.dataset.entryId === ids[0]) ?? day;
  if (!row.offsetHeight) return;
  row.classList.add('wt-restored');
  const height = getComputedStyle(row).height;
  if (height !== slot.height) {
    row.animate([{ height: slot.height }, { height }], {
      duration: 240, easing: getComputedStyle(row).getPropertyValue('--wt-decel').trim()
    });
  }
}

async function undoDelete(slot) {
  const { ids } = slot;
  if (!ids.length || !undoSlots.has(slot)) return;
  const inline = slot.element === slot.bar.parentElement;
  discardUndo(slot, false);
  const restoring = new Set(ids);
  const selected = tracker.entries.filter(entry => entry.deletedAt && restoring.has(entry.id));
  if (!selected.length) { renderAll(); return; }
  const now = Date.now();
  for (const entry of selected) {
    entry.deletedAt = null;
    entry.updatedAt = now;
  }
  await persistEntries(selected);
  updateMonthFilterOptions();
  renderMain(...new Set(selected.map(entry => entry.date)));
  if (inline && !wtShouldReduceMotion()) animateRestoredRow(slot, ids);
}
