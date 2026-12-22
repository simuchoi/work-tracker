"use strict";

const VIEWS = {
  main: { pane: 'viewMain', button: 'tabBtnMain' },
  periods: { pane: 'viewPeriods', button: 'tabBtnPeriods' },
  settings: { pane: 'viewSettings', button: 'tabBtnSettings' }
};
const REPORTS = {
  weekly: { pane: 'viewWeekly', button: 'periodBtnWeekly', kind: 'week' },
  monthly: { pane: 'viewMonthly', button: 'periodBtnMonthly', kind: 'month' },
  yearly: { pane: 'viewYearly', button: 'periodBtnYearly', kind: 'year' },
  alltime: { pane: 'viewAllTime', button: 'periodBtnAllTime', kind: 'all' }
};

const wtViewScroll=new Map();
function wtRestoreViewScroll(view){
  const top=wtViewScroll.get(view)||0;
  if(wtSheetSession){
    wtSheetSession.y=top;document.body.style.top=`-${top}px`;
  }else window.scrollTo({top,behavior:'instant'});
}

function bindTabs(tabs, select) {
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(index));
    tab.addEventListener('keydown', event => {
      let next;
      switch (event.key) {
        case 'ArrowRight': next = (index + 1) % tabs.length; break;
        case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break;
        case 'Home': next = 0; break;
        case 'End': next = tabs.length - 1; break;
        default: return;
      }
      event.preventDefault();
      select(next);
      tabs[next].focus({ preventScroll: true });
    });
  });
}

// Preview a fractional position without switching panels or saving intermediate themes.
function createTabDrag() {
  let drag = null;
  let suppressClick = null;

  function start(x, y, target) {
    suppressClick = null;
    const bar = target.closest('.segmented-control');
    if (!bar || wtSheetSession) return;
    const items = bar.querySelectorAll('.segment-btn');
    const first = items[0].getBoundingClientRect();
    const step = items[1].getBoundingClientRect().left - first.left;
    const center = first.left + first.width / 2;
    const positionAt = clientX => Math.max(0, Math.min(items.length - 1, (clientX - center) / step));
    drag = { bar, items, x, y, positionAt, dragging: false };
  }

  function move(x, y, event) {
    if (!drag) return;
    const { bar } = drag;
    if (!drag.dragging) {
      const dx = Math.abs(x - drag.x), dy = Math.abs(y - drag.y);
      if (Math.max(dx, dy) < 8) return;
      if (dy >= dx) return end(false);
      drag.dragging = true;
      bar.classList.add('wt-tab-dragging');
    }
    if (event.cancelable) event.preventDefault();
    bar.style.setProperty('--tab-preview', String(drag.positionAt(x)));
  }

  function end(commit, x) {
    if (!drag) return;
    const { bar, items, dragging, positionAt } = drag;
    drag = null;
    if (!dragging && commit) return;
    suppressClick = bar;
    bar.classList.remove('wt-tab-dragging');
    bar.style.removeProperty('--tab-preview');
    if (!commit || !dragging) return;
    const item = items[Math.round(positionAt(x))];
    const control = item.querySelector('input') || item;
    control.click();
    control.focus({ preventScroll: true });
  }

  // Ignore the browser click after a drag. A fresh press clears the guard.
  document.addEventListener('click', event => {
    if (!event.detail || !suppressClick?.contains(event.target)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressClick = null;
  }, true);
  return { start, move, end };
}

function wtInstallNavigation() {
  for (const [panels, select] of [[VIEWS, switchView], [REPORTS, switchPeriod]]) {
    const names = Object.keys(panels);
    const tabs = names.map(name => $(panels[name].button));
    tabs.forEach((tab, index) => {
      const panel = $(panels[names[index]].pane);
      tab.setAttribute('aria-controls', panel.id);
      tab.tabIndex = index === 0 ? 0 : -1;
      panel.setAttribute('aria-labelledby', tab.id);
    });
    bindTabs(tabs, index => select(names[index]));
  }
}

function selectPanel(panels, current, selector) {
  const names = Object.keys(panels);
  document.querySelector(selector).style.setProperty('--tab-index', String(names.indexOf(current)));
  for (const name of names) {
    const { pane, button } = panels[name];
    const tab = $(button);
    const selected = name === current;
    $(pane).hidden = !selected;
    tab.classList.toggle('active', selected);
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
}

let renderedReportKey = '';

function currentReportKey() {
  return [tracker.currentPeriod, tracker.renderRevision, tracker.settingsRevision].join(':');
}

function wtRenderCurrentPeriod() {
  selectPanel(REPORTS, tracker.currentPeriod, '.wt-period-tabs');
  const key = currentReportKey();
  if (renderedReportKey === key) return;
  renderReport(REPORTS[tracker.currentPeriod]);
  renderedReportKey = key;
}

// Sections and reports share the visible area. Only the latest fade may run.
let panelFade = null;

function cancelPanelFade() {
  panelFade?.cancel();
  panelFade = null;
}

function fadePanel(pane, opacity, duration, easing) {
  if (wtShouldReduceMotion() || !pane?.animate) return;
  const animation = pane.animate([{ opacity }, { opacity: 1 }], { duration, easing });
  panelFade = animation;
  animation.onfinish = animation.oncancel = () => {
    if (panelFade === animation) panelFade = null;
  };
}

function switchPeriod(period){
  if (!Object.hasOwn(REPORTS, period)) return;
  if(tracker.currentPeriod===period)return;
  cancelPanelFade();
  tracker.currentPeriod=period;
  wtRenderCurrentPeriod();
  syncUndoLocation();
  if(tracker.currentView==='periods'){
    // Do not leave the user scrolled far down in the previous period list.
    wtViewScroll.set('periods',0);
    wtRestoreViewScroll('periods');
    fadePanel($(REPORTS[period].pane), .8, 155, 'ease-out');
  }
}
function switchView(view, {prepared=false}={}) {
  if (!Object.hasOwn(VIEWS, view)) return;
  if(tracker.currentView===view)return;
  wtViewScroll.set(tracker.currentView,wtSheetSession?.y ?? window.scrollY);
  cancelPanelFade();
  tracker.currentView=view;
  syncUndoLocation();
  $('salarySummaryTile').hidden=tracker.settings.hourlyRateEnabled===false || view!=='main';
  selectPanel(VIEWS, view, '.wt-primary-tabs');
  const track=document.getElementById('wt-section-track');
  if(track){
    for(const pane of track.querySelectorAll(':scope > .wt-section-pane'))
      pane.classList.toggle('is-active',pane.dataset.view===view);
  }
  $('summaryGrid').hidden=view!=='main';
  if(!prepared){
    if(view==='periods')wtRenderCurrentPeriod();
    if(view==='settings')renderSettings();
  }
  wtRestoreViewScroll(view);
  // A swipe has already brought the prepared pane into view.
  if (!prepared) fadePanel($(VIEWS[view].pane), .84, 175, 'cubic-bezier(.22,.75,.3,1)');
}
