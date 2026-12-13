"use strict";

function wtPeriodKey(kind,key){return `${kind}:${key}`;}
function wtPeriodOpen(kind,key){return tracker.expandedPeriods.has(wtPeriodKey(kind,key));}
function wtPeriodSummaryMarkup(kind,key,group,heading,dateRange,tier){
  const expanded=wtPeriodOpen(kind,key);
  const badge={week:'НЕД',month:'МЕС',year:'ГОД',all:'ВСЁ'}[kind]||'ДАТ';
  const shifts=tracker.settings.orderShiftsEnabled!==false && group.orderShifts>0;
  return `<button type="button" class="entry-summary wt-period-summary" data-wt-expand-kind="${escapeHtml(kind)}" data-wt-expand-key="${escapeHtml(key)}"
    aria-expanded="${expanded}" aria-controls="wt-period-days-${(kind+':'+key).replace(/[^a-zA-Z0-9:_-]/g,'')}"
    aria-label="${expanded?'Свернуть':'Раскрыть'} ${escapeHtml(heading)}">
      <div class="entry-summary-main">
        <div class="entry-summary-date"><span class="day-badge">${badge}</span><span class="day-date-text">${escapeHtml(heading)}</span></div>
        <span class="wt-history-disclosure"><span class="wt-period-tier-name">${WT_TIER_LABELS[tier]}</span><span class="entry-summary-caret" aria-hidden="true"><i></i></span></span>
      </div>
      <div class="wt-card-time-top"><span class="wt-card-time-value">${escapeHtml(dateRange)}</span></div>
      <div class="entry-summary-metrics">
        ${group.money.length?`<span class="entry-chip earnings">${escapeHtml(formatTotals(group.money))}</span>`:''}
        <span class="entry-chip hours">${formatHM(group.minutes)}</span>
        <span class="entry-chip orders">${group.orders} ${wtOrderWord(group.orders)}</span>
        ${shifts?`<span class="entry-chip order-shifts">${group.orderShifts} ${wtShiftWord(group.orderShifts)}</span>`:''}
      </div>
    </button>`;
}
function wtPeriodCard(kind,key,group,heading,dateRange){
  const tier=salaryRarity(group, kind, tracker.settings).tier||'gray';
  return `<div class="swipe-row wt-agg-swipe" data-agg-kind="${escapeHtml(kind)}" data-agg-key="${escapeHtml(key)}">
    <div class="wt-period-delete" aria-hidden="true">Удалить</div>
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
function wtRenderPeriodEntry(item, periodScope){
  const id=escapeHtml(item.id);
  const editorId='wt-period-edit-'+(periodScope+'-'+item.id).replace(/[^a-zA-Z0-9_-]/g,'-');
  const open=tracker.expandedEntries.has(item.id);
  const { minutes: time, earnings: earning, orders, orderShifts: shifts, currency } = entryMetrics(item, tracker.settings);
  const hasTime=Boolean(item.start||item.end);
  const hasOrders=Boolean(item.hasOrder||orders>0);
  const off=!orders && !time;
  const tier=off?'gray':wtEarningsTier(earning);
  const weekday=escapeHtml(getDayName(item.date));
  return `<div class="wt-period-entry wt-period-entry-${tier}${off?' wt-period-entry-off':''}" data-wt-period-entry="${id}">
    <button type="button" class="wt-period-entry-head entry-summary" data-wt-entry-expand="${id}" aria-expanded="${open}" aria-controls="${editorId}">
      <div class="entry-summary-main"><div class="entry-summary-date">
        <span class="day-badge ${isWeekend(item.date)?'weekend-day':''}">${weekday}</span>
        <span class="day-date-text">${escapeHtml(formatDisplayDate(item.date))}</span>
      </div><span class="wt-history-disclosure"><span class="wt-history-tier-name">${off?'Выходной':(WT_TIER_LABELS[tier]||'Обычный')}</span><span class="entry-summary-caret" aria-hidden="true"><i></i></span></span></div>
      ${hasTime?`<div class="wt-card-time-top"><span class="wt-card-time-value">${escapeHtml((item.start||'—')+' – '+(item.end||'—'))}</span></div>`:''}
      <div class="entry-summary-metrics">
        ${off?'<span class="entry-chip wt-day-off-label">выходной</span>':`${earning>0?`<span class="entry-chip earnings">${escapeHtml(formatMoney(earning, currency))}</span>`:''}
        ${time>0?`<span class="entry-chip hours">${formatHM(time)}</span>`:''}
        ${hasOrders?`<span class="entry-chip orders">${orders} ${wtOrderWord(orders)}</span>`:''}
        ${tracker.settings.orderShiftsEnabled!==false&&shifts?`<span class="entry-chip order-shifts">${shifts} ${wtShiftWord(shifts)}</span>`:''}`}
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
  wtInitializeValueFields(root);
  wtPrepareButtons(root);
}
function wtSetupPeriodDisclosure(container){
  if(!container)return;
  container.querySelectorAll(':scope > .wt-agg-swipe').forEach(row=>{
    const button=row.querySelector(':scope > .wt-agg-swipe-card .wt-period-summary');
    const details=row.querySelector(':scope > .wt-agg-swipe-card > .wt-period-days');
    if(!button||!details)return;
    const {wtExpandKind:kind,wtExpandKey:key}=button.dataset;
    const inner=details.querySelector('.wt-period-days-inner');
    const populate=()=>{
      if(inner.dataset.loaded==='true')return;
      const matches=activeEntries().filter(item=>wtAggregateMatches(item,kind,key) && wtHasWorkingContent(item))
        .sort((a,b)=>b.date.localeCompare(a.date)||((a.start||'').localeCompare(b.start||'')));
      inner.innerHTML=matches.length?matches.map(item=>wtRenderPeriodEntry(item,wtPeriodKey(kind,key))).join(''):'<div class="wt-period-no-work">В этом периоде нет рабочих записей</div>';
      inner.dataset.loaded='true';
      wtBindPeriodEntryControls(inner, matches);
    };
    if(wtPeriodOpen(kind,key))populate();
    button.addEventListener('click',()=>{
      const id=wtPeriodKey(kind,key),open=!tracker.expandedPeriods.has(id);
      if(open){tracker.expandedPeriods.add(id);populate();}else tracker.expandedPeriods.delete(id);
      button.setAttribute('aria-expanded',String(open));
      button.setAttribute('aria-label',(open?'Свернуть':'Раскрыть')+' записи периода');
      wtSetVisible(details,open,{duration:275});
    });
  });
}
function wtFindActiveEntryEditor(id){
  const attr=CSS.escape(id);
  if(tracker.currentView==='periods'){
    const paneId=REPORTS[tracker.currentPeriod].pane;
    const editor=paneId?document.querySelector(`#${paneId} .wt-period-entry-editor:not([hidden]) [data-entry-track-time="${attr}"]`)?.closest('.wt-period-entry-editor'):null;
    if(editor)return editor;
  }
  return document.querySelector(`#daysListContainer [data-entry-track-time="${attr}"]`)?.closest('.entry-details');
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

function renderReport({ pane, kind }) {
  const container = $(pane).querySelector('.wt-period-list');
  const groups = aggregate(tracker.entries, kind, tracker.settings);
  container.innerHTML = groups.length ? groups.map(group => reportCard(kind, group)).join('') :
    '<div class="empty-state">Нет данных</div>';
  wtSetupPeriodDisclosure(container);
  wtPrepareButtons(container);
}

// Compact confirm-before-delete gestures for all period summary cards.
// They move the matching records to the existing Trash; originals are not erased.
async function wtDeleteAggregate(kind,key){
  const affected=activeEntries().filter(e=>wtAggregateMatches(e,kind,key));
  if(!affected.length)return;
  const removedAt=Date.now();
  const before=affected.map(e=>({entry:e,deletedAt:e.deletedAt,updatedAt:e.updatedAt}));
  for(const e of affected){e.deletedAt=removedAt;e.updatedAt=removedAt;tracker.expandedEntries.delete(e.id);}
  const ok=await persistEntries(affected);
  if(!ok){
    for(const old of before){old.entry.deletedAt=old.deletedAt;old.entry.updatedAt=old.updatedAt;}
    showToast('Не удалось переместить записи в корзину.','error');return;
  }
  updateMonthFilterOptions();
  renderAll();
}
function wtConfirmAggregateDelete(kind,key){
  const count=activeEntries().filter(e=>wtAggregateMatches(e,kind,key)).length;
  if(!count)return;
  showConfirm({
    title:kind==='all'?'Удалить все записи?':kind==='week'?'Удалить неделю?':kind==='month'?'Удалить месяц?':'Удалить год?',
    text:kind==='all'?`Все ${count} ${wtEntryWord(count)} будут перемещены в корзину. Это действие затронет весь журнал.`:`В корзину: ${count} ${wtEntryWord(count)}`,
    confirmLabel:'Удалить',danger:true,compact:true,
    onConfirm:()=>{void wtDeleteAggregate(kind,key);}
  });
}
