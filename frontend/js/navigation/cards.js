"use strict";

function setSwipeOffset(card, offset) {
  card.style.transform = `translate3d(${offset.toFixed(2)}px,0,0)`;
}

function returnSwipeCard({ row, card }) {
  row.classList.remove('is-swiping', 'swipe-ready');
  row.classList.add('wt-swipe-returning');
  card.style.removeProperty('transform');

  // Follow the transitions that actually started, including short reversals.
  const transitions = [...row.getAnimations(), ...card.getAnimations()]
    .filter(animation => animation.transitionProperty === 'transform');
  const finish = () => row.classList.remove('wt-swipe-returning');
  if (!transitions.length) finish();
  else Promise.allSettled(transitions.map(animation => animation.finished)).then(finish);
}

async function completeCardSwipe({ row, card, width, targetDx, undo, period }) {
  setSwipeOffset(card, targetDx);
  if (!undo) row.dataset.deleting = '1';
  row.classList.add('swipe-ready', 'swipe-completing');
  row.inert = true;
  if (!wtShouldReduceMotion()) {
    // Start at the final finger position, even if its RAF has not run yet.
    const flight = card.animate([
      { transform: 'translateX(' + targetDx + 'px)' },
      { transform: 'translateX(' + (-width - 4) + 'px)' }
    ], { duration: 360, easing: 'cubic-bezier(.22,.62,.32,1)', fill: 'forwards' });
    await Promise.allSettled([flight.finished]);
    if (undo) flight.cancel();
  }
  if (undo) return undoDelete(undo);
  if (period) return deletePeriod(period);
  if (row.classList.contains('wt-day-group')) await deleteJournalDay(row.dataset.date, row);
  else await deleteJournalEntry(row.dataset.entryId, row);
  // A failed write or a stale gesture must not leave the original row inert.
  if (row.isConnected) renderJournalDays([row.closest('[data-date]').dataset.date]);
}

function createCardSwipes() {
  const journal = $('daysListContainer');
  const controls = '.wt-undo-slot,input,select,textarea,label,a,[contenteditable],button:not(.entry-summary),.date-stepper,.time-stepper,.counter-wrap,.wt-value-shell';
  const suppressed = new WeakMap();
  let gesture = null;
  let frame = 0;

  function start(x, y, target, touch) {
    const row = target.closest('.undo-bar, .swipe-row');
    if (!row) return;
    // A new contact is not the synthetic click following the previous swipe.
    suppressed.delete(row);
    if (row.matches('.wt-swipe-returning,.swipe-completing,[data-deleting]')) return;
    let undo;
    const period = row.classList.contains('wt-agg-swipe') && capturePeriodDeletion(row);
    if (row.matches('.undo-bar')) {
      undo = [...undoSlots].find(slot => slot.bar === row);
      if (!undo?.ids.length) return;
    } else {
      if (target.closest(controls)) return;
      if (period) {
        if (target.closest('.wt-period-days') || !target.closest('.wt-agg-swipe-card')) return;
      } else if (!journal.contains(row)) return;
    }
    const card = row.querySelector(undo ? '.undo-copy' : ':scope > .day-card');
    if (!card) return;
    if (undo) wtHoldMessage(row, true);
    const width = row.getBoundingClientRect().width;
    gesture = { row, card, period, undo, touch, x, y, width,
      threshold: width / 3, targetDx: 0, dragging: false, ready: false };
  }

  function draw() {
    frame = 0;
    if (gesture.undo && !undoSlots.has(gesture.undo)) return;
    setSwipeOffset(gesture.card, gesture.targetDx);
    gesture.row.classList.toggle('swipe-ready', gesture.ready);
  }

  function move(x, y, event) {
    const g = gesture;
    if (!g || (g.undo && !undoSlots.has(g.undo))) return;
    const dx = x - g.x, dy = Math.abs(y - g.y);
    if (!g.dragging) {
      if (Math.abs(dx) < 10 && dy < 10) return;
      if (dx >= 0 || dy > Math.abs(dx)) return end(false);
      // Period lists give diagonal movement to scrolling immediately.
      if (-dx < dy * 1.5) {
        if (g.period) end(false);
        return;
      }
      g.dragging = true;
      g.row.classList.add('is-swiping');
    }
    if (event.cancelable) event.preventDefault();
    g.targetDx = Math.max(-g.threshold, Math.min(0, dx));
    g.ready = -g.targetDx >= g.threshold - .5;
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function end(commit) {
    const g = gesture;
    gesture = null;
    if (!g) return;
    cancelAnimationFrame(frame);
    frame = 0;
    const ready = commit && g.ready && (g.row.isConnected ||
      (g.period && periodRow(g.period.kind, g.period.key)?.offsetHeight));
    if (g.undo) {
      // The same bar can be reused for a different deletion during a gesture.
      if (!undoSlots.has(g.undo)) return;
      if (!ready) wtHoldMessage(g.row, false);
    } else if (g.dragging) {
      suppressed.set(g.row, Date.now() + 800);
    }
    if (!g.dragging) return;
    if (ready) void completeCardSwipe(g);
    else returnSwipeCard(g);
  }

  journal.addEventListener('contextmenu', event => {
    if (gesture?.touch && gesture.row === event.target.closest('.swipe-row')) event.preventDefault();
  });
  document.addEventListener('click', event => {
    if (!event.detail || !(event.target instanceof Element)) return;
    const row = event.target.closest('.swipe-row');
    if (Date.now() < suppressed.get(row)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  return { start, move, end };
}
