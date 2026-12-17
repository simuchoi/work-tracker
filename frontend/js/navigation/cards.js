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

async function dismissJournalRow({ row, card, id, width, targetDx }) {
  row.inert = true;
  if (!wtShouldReduceMotion()) {
    // Start at the final finger position, even if its RAF has not run yet.
    const flight = card.animate([
      { transform: 'translateX(' + targetDx + 'px)' },
      { transform: 'translateX(' + (-width - 4) + 'px)' }
    ], { duration: 360, easing: 'cubic-bezier(.22,.62,.32,1)', fill: 'forwards' });
    await Promise.allSettled([flight.finished]);
  }
  await handleSoftDelete(id, row);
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
    const row = target.closest('.swipe-row');
    if (!row) return;
    // A new contact is not the synthetic click following the previous swipe.
    suppressed.delete(row);
    if (row.matches('.wt-swipe-returning,.swipe-completing,[data-deleting]') || target.closest(controls)) return;
    const period = row.classList.contains('wt-agg-swipe');
    if (period) {
      if (target.closest('.wt-period-days') || !target.closest('.wt-agg-swipe-card')) return;
    } else if (!journal.contains(row)) return;
    const card = row.querySelector(':scope > .day-card');
    if (!card) return;
    const width = row.getBoundingClientRect().width;
    gesture = { row, card, period, touch, id: row.dataset.entryId, x, y, width,
      threshold: width / 3, targetDx: 0, dragging: false, ready: false };
  }

  function draw() {
    frame = 0;
    setSwipeOffset(gesture.card, gesture.targetDx);
    gesture.row.classList.toggle('swipe-ready', gesture.ready);
  }

  function move(x, y, event) {
    const g = gesture;
    if (!g) return;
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
    if (!g?.dragging) return;
    cancelAnimationFrame(frame);
    frame = 0;
    const ready = commit && g.ready && g.row.isConnected;
    suppressed.set(g.row, Date.now() + (g.period ? 600 : 800));
    if (ready && !g.period) {
      setSwipeOffset(g.card, g.targetDx);
      g.row.dataset.deleting = '1';
      g.row.classList.add('swipe-ready', 'swipe-completing');
      void dismissJournalRow(g);
    } else {
      returnSwipeCard(g);
      if (ready) wtConfirmAggregateDelete(g.row.dataset.aggKind, g.row.dataset.aggKey);
    }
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
