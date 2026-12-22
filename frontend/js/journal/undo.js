"use strict";

const undoSlots = new Set();
const undoBar = $('undoBar');
const messageStack = undoBar.parentElement;

function syncUndoLocation() {
  for (const slot of undoSlots) {
    const { element, bar, kind } = slot;
    const group = element?.closest('.wt-day-group');
    const visible = kind
      ? tracker.currentView === 'periods' && REPORTS[tracker.currentPeriod].kind === kind
      : tracker.currentView === 'main' && (!group || tracker.expandedDays.has(group.dataset.date));
    const target = visible && element?.isConnected ? element : messageStack;
    if (bar.parentElement !== target) target.append(bar);
    if (target === element && slot.expandedHeight) {
      if (!wtShouldReduceMotion()) {
        const style = getComputedStyle(bar);
        bar.animate([{ height: slot.expandedHeight }, { height: style.height }], {
          duration: WT_REVEAL_MS, easing: style.getPropertyValue('--wt-decel').trim()
        });
      }
      slot.expandedHeight = null;
    }
  }
}

function updateUndoText({ bar, ids, kind, day }) {
  const subject = { week: 'неделю', month: 'месяц', year: 'год', all: 'все записи' }[kind];
  const target = subject || (day ? 'весь день' : ids.length > 1 ? 'записи' : 'запись');
  bar.querySelector('.undo-text').textContent = 'Удалить ' + target + '?';
}

function prepareUndoCard(slot, row) {
  const { bar } = slot;
  const card = row.querySelector(':scope > .day-card');
  const summary = card.querySelector(':scope > .entry-summary');
  const heading = bar.querySelector('.undo-heading');
  const main = summary.querySelector('.entry-summary-main').cloneNode(true);
  main.querySelector('.entry-summary-caret').replaceWith(bar.querySelector('.undo-countdown'));
  heading.append(main);
  const interval = summary.querySelector('.wt-card-time-top');
  if (interval) heading.append(interval.cloneNode(true));
  const note = summary.querySelector('.entry-summary-note');
  if (note) bar.querySelector('.undo-copy').append(note.cloneNode(true));

  slot.day = row.classList.contains('wt-day-group');
  slot.index = Array.from(row.parentElement.children).indexOf(row);
  // The summary excludes the editor, grouped entries and expanded period details.
  const frame = getComputedStyle(row);
  const collapsed = parseFloat(getComputedStyle(summary).height) +
    parseFloat(frame.borderTopWidth) + parseFloat(frame.borderBottomWidth);
  slot.height = collapsed + 'px';
  if (parseFloat(frame.height) > collapsed + .5) slot.expandedHeight = frame.height;
  slot.element = document.createElement('div');
  slot.element.className = 'wt-undo-slot';
  slot.element.classList.toggle('is-day-off', card.classList.contains('is-day-off'));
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
}

function showUndoDelete(id, row, location = {}) {
  const { undoSeconds } = tracker.settings;
  if (undoSeconds === 0) return;
  const busy = [...undoSlots].some(slot => slot.bar === undoBar);
  const bar = busy ? undoBar.cloneNode(true) : undoBar;
  if (bar !== undoBar) {
    resetUndoSwipe(bar);
    bar.removeAttribute('id');
    bar.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
  }
  const slot = { ...location, bar, undoSeconds, ids: Array.isArray(id) ? [...id] : [id] };
  const surface = bar.querySelector('.undo-copy');
  surface.classList.toggle('wt-period-summary', Boolean(slot.kind));
  surface.prepend(bar.querySelector('.undo-countdown'));
  surface.querySelector('.entry-summary-note')?.remove();
  surface.querySelector('.undo-heading').replaceChildren();
  if (row?.offsetHeight) prepareUndoCard(slot, row);
  undoSlots.add(slot);
  updateUndoText(slot);
  const label = surface.querySelector('.entry-summary-date')?.textContent.trim() || '';
  surface.setAttribute('aria-label', 'Отменить удаление. ' + label);
  // Native keyboard and assistive activation have no pointer click count.
  surface.onclick = event => {
    if (event.detail === 0) void undoDelete(slot);
  };
  startUndoTimer(slot);
  syncUndoLocation();
}

function startUndoTimer(slot) {
  const { bar, undoSeconds } = slot;
  const timer = bar.querySelector('.undo-countdown');
  timer.textContent = undoSeconds + ' с';
  wtShowMessage(bar, undoSeconds * 1000, () => expireUndo(slot), seconds => {
    timer.textContent = seconds + ' с';
  });
}

function discardUndo(slot, refresh = true) {
  if (!undoSlots.delete(slot)) return;
  const { bar, date, kind, element } = slot;
  if (!refresh && element?.offsetHeight) element.style.height = getComputedStyle(element).height;
  bar.hidden = true;
  bar.querySelector('.undo-copy').onclick = null;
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
  const { ids, bar } = slot;
  if (!ids.length || !undoSlots.has(slot) || slot.restoring) return;
  const restoring = new Set(ids);
  const selected = tracker.entries.filter(entry => entry.deletedAt && restoring.has(entry.id));
  if (!selected.length) return discardUndo(slot);

  slot.restoring = true;
  bar.inert = true;
  wtHoldMessage(bar, true);
  // Keep the entries in the trash until the write succeeds, even during a redraw.
  const now = Date.now();
  const saved = await persistEntries(selected.map(entry => ({ ...entry, deletedAt: null, updatedAt: now })));
  if (!saved) {
    if (!undoSlots.has(slot)) return;
    slot.restoring = false;
    resetUndoSwipe(bar);
    startUndoTimer(slot);
    showNotice('Не удалось отменить удаление. Повторите свайп.', 'error');
    return;
  }
  for (const entry of selected) {
    entry.deletedAt = null;
    entry.updatedAt = now;
  }
  const inline = undoSlots.has(slot) && slot.element === bar.parentElement;
  discardUndo(slot, false);
  updateMonthFilterOptions();
  renderMain(...new Set(selected.map(entry => entry.date)));
  if (inline && !wtShouldReduceMotion()) animateRestoredRow(slot, ids);
}
