"use strict";

function wtPeriodKey(kind,key){return `${kind}:${key}`;}
function wtPeriodOpen(kind,key){return tracker.expandedPeriods.has(wtPeriodKey(kind,key));}
function wtPeriodSummaryMarkup(kind,key,group,heading,dateRange,tier){
  const expanded=wtPeriodOpen(kind,key);
  const badge={week:'НЕД',month:'МЕС',year:'ГОД',all:'ВСЁ'}[kind]||'ДАТ';
  return `<button type="button" class="entry-summary wt-period-summary" data-wt-expand-kind="${escapeHtml(kind)}" data-wt-expand-key="${escapeHtml(key)}"
    aria-expanded="${expanded}" aria-controls="wt-period-days-${(kind+':'+key).replace(/[^a-zA-Z0-9:_-]/g,'')}">
      ${summaryHeader(badge, heading, tier, { period: true })}
      <div class="wt-card-time-top"><span class="wt-card-time-value">${escapeHtml(dateRange)}</span></div>
      <div class="entry-summary-metrics">
        ${summaryChips(group, { period: true })}
      </div>
    </button>`;
}
function wtPeriodCard(kind,key,group,heading,dateRange){
  const tier=salaryRarity(group, kind, tracker.settings).tier||'gray';
  return `<div class="swipe-row wt-agg-swipe" data-agg-kind="${escapeHtml(kind)}" data-agg-key="${escapeHtml(key)}">
    <div class="swipe-back" aria-hidden="true">Удалить</div>
    <div class="day-card agg-card wt-agg-swipe-card" data-dominant-tier="${tier}">
      ${wtPeriodSummaryMarkup(kind,key,group,heading,dateRange,tier)}
      ${wtPeriodDetailsMarkup(kind,key)}
    </div>
  </div>`;
}
function wtPeriodDetailsMarkup(kind,key){
  const expanded=wtPeriodOpen(kind,key);
  const id='wt-period-days-'+(kind+':'+key).replace(/[^a-zA-Z0-9:_-]/g,'');
  return `<div class="wt-period-days" id="${id}" ${expanded?'':'hidden'}><div class="wt-period-days-inner"></div></div>`;
}
function wtRenderPeriodEntry(item, periodScope, index){
  const id=escapeHtml(item.id);
  const editorId='wt-period-edit-'+(periodScope+'-'+index).replace(/[^a-zA-Z0-9_-]/g,'-');
  const open=tracker.expandedEntries.has(item.id);
  const metrics = entryMetrics(item, tracker.settings);
  const hasTime = Boolean(item.start || item.end);
  const off = !metrics.orders && !metrics.minutes;
  const tier = off ? 'gray' : wtEarningsTier(metrics.earnings);
  return `<div class="wt-period-entry wt-period-entry-${tier}${off?' wt-period-entry-off':''}" data-wt-period-entry="${id}">
    <button type="button" class="wt-period-entry-head entry-summary" data-wt-entry-expand="${id}" aria-expanded="${open}" aria-controls="${editorId}">
      ${summaryHeader(getDayName(item.date), formatDisplayDate(item.date), tier, { weekend: isWeekend(item.date), off })}
      ${hasTime?`<div class="wt-card-time-top"><span class="wt-card-time-value">${escapeHtml((item.start||'—')+' – '+(item.end||'—'))}</span></div>`:''}
      <div class="entry-summary-metrics">
        ${summaryChips(metrics, { off })}
      </div>
    </button>
    <div class="wt-period-entry-editor entry-details" id="${editorId}" ${open?'':'hidden'}>
    </div>
  </div>`;
}
function wtBindPeriodEntryControls(root, items) {
  root.querySelectorAll('[data-wt-entry-expand]').forEach((btn, index) => {
    const item = items[index];
    const body = btn.nextElementSibling;
    if (!body.hidden) mountEntryEditor(body, item, { period: true });
    btn.addEventListener('click', () => {
      const open = !tracker.expandedEntries.has(item.id);
      if (open) {
        tracker.expandedEntries.add(item.id);
        mountEntryEditor(body, item, { period: true });
      } else tracker.expandedEntries.delete(item.id);
      btn.setAttribute('aria-expanded', String(open));
      wtSetEntryDetailsVisible(body, open);
    });
  });
  wtPrepareButtons(root);
}
// Bind each new batch once, without traversing already mounted editors.
function renderPeriodRows(root, items, loaded, markup, bind) {
  stopHistoryLoading(root);
  disconnectSummaries(root);
  root.replaceChildren();
  const append = (start, end) => {
    const batch = document.createElement('div');
    const rows = items.slice(start, end);
    batch.innerHTML = rows.map((item, index) => markup(item, start + index)).join('');
    bind(batch, rows);
    const elements = [...batch.children];
    root.append(...elements);
    observeSummaries(root, elements);
    // Native value mirrors require connected inputs, including nested editors.
    if (root.isConnected && tracker.expandedEntries.size) elements.forEach(wtInitializeValueFields);
  };
  append(0, historyLimit(items.length, loaded));
  watchHistoryEnd(root, items.length, append);
}

// Keep the same entry references as the lazy loader, scoped to this mounted list.
const periodGroups = new WeakMap();

function refreshPeriodMetrics(entry, field, input) {
  const row = input.closest('.wt-period-entry');
  const group = periodGroups.get(row.closest('.wt-agg-swipe'));
  if (!group || !group.earningEntries.includes(entry) || !wtHasWorkingContent(entry)) return false;
  // Changing the start can reorder multiple shifts on the same day.
  if (field === 'start' && group.earningEntries.some(other =>
    other !== entry && other.date === entry.date && wtHasWorkingContent(other))) return false;

  const card = row.closest('.wt-agg-swipe-card');
  const kind = card.parentElement.dataset.aggKind;
  const totals = entryTotals(group.earningEntries, tracker.settings);
  const batch = document.createElement('div');
  batch.innerHTML = reportCard(kind, { ...group, ...totals }) + wtRenderPeriodEntry(entry, kind, 0);
  const nextCard = batch.querySelector('.wt-agg-swipe-card');
  const nextRow = batch.querySelector('.wt-period-entry');
  // Keep the observed buttons, their disclosure listeners and all live editors.
  card.dataset.dominantTier = nextCard.dataset.dominantTier;
  row.className = nextRow.className;
  for (const [current, next] of [[card, nextCard], [row, nextRow]]) {
    const button = current.querySelector('.entry-summary');
    restoreSummary(button);
    button.replaceChildren(...next.querySelector('.entry-summary').childNodes);
  }
  input.closest('.entry-details').querySelector('.wt-entry-time-error')?.remove();
  return true;
}

function wtSetupPeriodDisclosure(container, groups, loadedEntries){
  if(!container)return;
  container.querySelectorAll(':scope > .wt-agg-swipe').forEach((row,index)=>{
    const button=row.querySelector(':scope > .wt-agg-swipe-card .wt-period-summary');
    const details=row.querySelector(':scope > .wt-agg-swipe-card > .wt-period-days');
    if(!button||!details)return;
    const {wtExpandKind:kind,wtExpandKey:key}=button.dataset;
    const inner=details.querySelector('.wt-period-days-inner');
    periodGroups.set(row, groups[index]);
    const populate=()=>{
      if(inner.dataset.loaded==='true')return;
      const matches = groups[index].earningEntries.filter(wtHasWorkingContent)
        .sort((a,b)=>b.date.localeCompare(a.date)||((a.start||'').localeCompare(b.start||'')));
      const scope = wtPeriodKey(kind,key);
      if (matches.length) {
        renderPeriodRows(inner, matches, loadedEntries.get(key) || 0,
          (item, index) => wtRenderPeriodEntry(item, scope, index), wtBindPeriodEntryControls);
      } else {
        inner.innerHTML = '<div class="wt-period-no-work">В этом периоде нет рабочих записей</div>';
      }
      inner.dataset.loaded='true';
    };
    if(wtPeriodOpen(kind,key))populate();
    button.addEventListener('click',()=>{
      const id=wtPeriodKey(kind,key),open=!tracker.expandedPeriods.has(id);
      if(open){tracker.expandedPeriods.add(id);populate();}else tracker.expandedPeriods.delete(id);
      button.setAttribute('aria-expanded',String(open));
      wtSetVisible(details,open);
    });
  });
}

// ---------- Недели / Месяцы ----------

// Краткое имя недели в пределах того месяца, которому принадлежит её четверг.
// Это согласовано с ISO-неделями: переход через границу месяца и года
// не разрывает неделю на две части и не создаёт двух «первых недель».
function wtWeekHeading(periodStart) {
  const start = parseDate(periodStart);
  if (!start) return 'Неделя';
  const thursday = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 3);
  const year = thursday.getFullYear();
  const month = thursday.getMonth();
  const firstDay = new Date(year, month, 1);
  const firstThursday = 1 + (4 - firstDay.getDay() + 7) % 7;
  const weekNumber = 1 + Math.floor((thursday.getDate() - firstThursday) / 7);
  return `${MONTH_NAMES[month]} · ${weekNumber} неделя`;
}

function isoWeekStartDate(year,week){
  const fourth=new Date(year,0,4);
  const mondayOffset=(fourth.getDay()+6)%7;
  fourth.setDate(fourth.getDate()-mondayOffset+(week-1)*7);
  return formatDateLocal(fourth);
}
function reportCard(kind, group) {
  const { key } = group;
  let heading, start, end;
  if (kind === 'week') {
    const [year, week] = key.split('-W').map(Number);
    start = isoWeekStartDate(year, week);
    end = addDaysLocal(start, 6);
    heading = wtWeekHeading(start);
  } else if (kind === 'month') {
    const [year, month] = key.split('-');
    start = key + '-01';
    end = formatDateLocal(new Date(Number(year), Number(month), 0));
    heading = MONTH_NAMES[Number(month) - 1] + ' · ' + year;
  } else if (kind === 'year') {
    start = key + '-01-01';
    end = key + '-12-31';
    heading = key;
  } else {
    const dates = group.earningEntries.map(item => item.date).sort();
    start = dates[0];
    end = dates[dates.length - 1];
    heading = 'Всё время';
  }
  return wtPeriodCard(kind, key, group, heading, formatDisplayDate(start) + ' — ' + formatDisplayDate(end));
}

function periodRow(kind, key) {
  return Array.from(document.querySelectorAll('.wt-agg-swipe'))
    .find(row => row.dataset.aggKind === kind && row.dataset.aggKey === key);
}

function renderReport({ pane, kind }) {
  const container = $(pane).querySelector('.wt-period-list');
  const groups = aggregate(tracker.entries, kind, tracker.settings);
  const loadedEntries = new Map();
  for (const inner of container.querySelectorAll('.wt-period-days-inner[data-loaded]')) {
    stopHistoryLoading(inner);
    disconnectSummaries(inner);
    loadedEntries.set(inner.closest('.wt-agg-swipe').dataset.aggKey, inner.childElementCount);
  }
  const slots = [...undoSlots].filter(slot => slot.kind === kind).sort((a,b) => a.index - b.index);
  if (!groups.length && !slots.length) {
    stopHistoryLoading(container);
    disconnectSummaries(container);
    container.innerHTML = '<div class="empty-state">Нет данных</div>';
    return;
  }
  renderPeriodRows(container, groups, container.childElementCount,
    group => reportCard(kind, group), (batch, rows) => {
      wtSetupPeriodDisclosure(batch, rows, loadedEntries);
      wtPrepareButtons(batch);
    });
  for (const slot of slots) container.insertBefore(slot.element, container.children[slot.index] ?? null);
  syncUndoLocation();
}

// A previous swipe can replace every report row while this gesture is in flight.
function capturePeriodDeletion(row) {
  const { aggKind: kind, aggKey: key } = row.dataset;
  return { kind, key, entries: periodGroups.get(row).earningEntries };
}

// Include the redraw in the queue so each undo card gets its own current position.
let periodDeletion = Promise.resolve();

function deletePeriod(deletion) {
  const result = periodDeletion.then(() => commitPeriodDeletion(deletion));
  periodDeletion = result.catch(() => {});
  return result;
}

async function commitPeriodDeletion({ kind, key, entries }) {
  const affected = tracker.entries.filter(entry => wtAggregateMatches(entry, kind, key));
  const original = new Set(entries);
  if (!affected.length || affected.length !== original.size || affected.some(entry => !original.has(entry))) {
    return renderAll();
  }

  const before = affected.map(entry => ({ entry, deletedAt: entry.deletedAt, updatedAt: entry.updatedAt }));
  const now = Date.now();
  for (const entry of affected) entry.deletedAt = entry.updatedAt = now;
  if (!await persistEntries(affected)) {
    for (const { entry, deletedAt, updatedAt } of before) {
      entry.deletedAt = deletedAt;
      entry.updatedAt = updatedAt;
    }
    renderAll();
    showToast('Не удалось переместить записи в корзину.', 'error');
    return;
  }
  tracker.expandedPeriods.delete(wtPeriodKey(kind, key));
  for (const entry of affected) tracker.expandedEntries.delete(entry.id);
  const row = periodRow(kind, key);
  showUndoDelete(affected.map(entry => entry.id), row, row?.offsetHeight ? { kind, key } : {});
  renderAll();
}
