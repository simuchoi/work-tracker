"use strict";

/* Rarity of the date currently selected in the Journal.
   All shifts on the same calendar date form one day's earnings; an unrecorded
   date stays neutral, and an explicitly recorded day off stays red. */
function wtUpdateSelectedDateRarity(){
  const dateInput=$('newDate');
  const stepper=document.querySelector('#viewMain .new-entry-card .date-stepper.journal-nav');
  if(!stepper||!dateInput)return;
  const date=dateInput.value;
  const sameDay=date?activeEntries().filter(item=>item.date===date):[];
  const worked=sameDay.filter(wtHasWorkingContent);
  const tier=worked.length?wtEarningsTier(worked.reduce((sum, item) => sum + wtEntryEarnings(item), 0)):(sameDay.length?'off':'empty');
  stepper.dataset.dayTier=tier;
}

function updateMonthFilterOptions() {
  const sel = $('monthFilterSelect');
  const current = sel.value;
  const monthsSet = new Set();
  activeEntries().forEach((e) => { if (e.date) monthsSet.add(e.date.substring(0, 7)); });
  const months = [...monthsSet].sort().reverse();

  sel.innerHTML = '<option value="all">Все месяцы</option>' + months.map((m) => {
    const [y, mo] = m.split('-');
    return `<option value="${m}">${MONTH_NAMES[parseInt(mo, 10) - 1]} ${y}</option>`;
  }).join('');

  if ([...sel.options].some((o) => o.value === current)) sel.value = current;
}

// Smoothly update re-rendered journal values without delaying persistence.
const CARD_VALUES=[
  '.entry-summary .day-badge',
  '.entry-summary .wt-card-time-value',
  '.entry-details .date-stepper-weekday',
  '.entry-summary .day-date-text',
  '.entry-summary .entry-chip.hours',
  '.entry-summary .entry-chip.orders',
  '.entry-details .date-stepper-date',
  '.entry-details input[data-field="start"]',
  '.entry-details input[data-field="end"]',
  '.entry-details input[data-field="orderCount"]',
  '.entry-details input[data-field="orderShiftCount"]'
];
function animateDayChanges(row, previous) {
  const values = new Map();
  for (const card of [previous, ...previous.querySelectorAll('.swipe-row')]) {
    values.set(card.dataset.entryId, CARD_VALUES.map(selector => {
      const field = card.querySelector(selector);
      return field?.value ?? field?.textContent;
    }));
  }
  for (const card of [row, ...row.querySelectorAll('.swipe-row')]) {
    const before = values.get(card.dataset.entryId);
    if (!before) continue;
    CARD_VALUES.forEach((selector, index) => {
      const field = card.querySelector(selector);
      if (field && before[index] !== undefined && before[index] !== (field.value ?? field.textContent)) {
        wtAnimateValue(field);
      }
    });
  }
}

// One collapsed journal card per date, with separate editable records inside.
// Rendering is non-destructive: legacy duplicates remain in JSON until the user edits them.

function groupDayRows(date, items, rows) {
  const weekend=isWeekend(date),dayName=getDayName(date);
  const totals = entryTotals(items, tracker.settings);
  const { minutes, orders, money } = totals;
  const dayHasWork = minutes > 0 || orders > 0;
  const tier = wtEarningsTier(money.reduce((sum, [, amount]) => sum + amount, 0));
  const intervals=items.filter(e=>e.start&&e.end&&getMinutesWorked(e.start,e.end)>0)
    .map(e=>`${e.start} – ${e.end}`);
  // A group is also a regular swipe card. Its drag deletes the entire day;
  // nested swipe cards delete only the selected record.
  const group=document.createElement('div');
  group.className='swipe-row wt-full-card-swipe wt-day-group'+(!dayHasWork?' wt-day-group-off':'');
  group.dataset.date=date;
  group.dataset.entryId='day:'+date;
  group.insertAdjacentHTML('afterbegin','<div class="swipe-back" aria-hidden="true">Удалить</div>');
  const card=document.createElement('div');
  card.className='day-card'+(weekend?' is-weekend':'')+(!dayHasWork?' is-day-off':'');
  if(dayHasWork)card.classList.add('wt-earnings-colored','wt-earnings-'+tier);
  group.appendChild(card);
  const head=document.createElement('button');
  head.type='button';head.className='wt-day-group-head entry-summary';
  const opened=tracker.expandedDays.has(date);
  head.setAttribute('aria-expanded',String(opened));
  head.setAttribute('aria-label',`Записи за ${formatDisplayDate(date)}. ${items.length} ${wtEntryWord(items.length)}. ${opened?'Свернуть':'Раскрыть'}.`);
  head.innerHTML=`
    ${summaryHeader(dayName, formatDisplayDate(date), tier, { weekend: weekend || !dayHasWork, off: !dayHasWork })}
    ${intervals.length?`<div class="wt-card-time-top wt-group-time-top">${intervals.map(value=>`<span class="wt-card-time-value">${escapeHtml(value)}</span>`).join('')}</div>`:''}
    <div class="entry-summary-metrics ${!dayHasWork?'wt-day-off-metrics':''}">
      ${summaryChips(totals, { off: !dayHasWork })}
      <span class="entry-chip wt-group-count">${items.length} ${wtEntryWord(items.length)}</span>
    </div>`;
  const body=document.createElement('div');
  body.className='wt-day-group-body';body.hidden=!opened;
  body.id='wt-day-details-'+date;head.setAttribute('aria-controls',body.id);
  const inner=document.createElement('div');inner.className='wt-day-group-inner';body.appendChild(inner);
  card.append(head,body);
  for(let index=0;index<rows.length;index++){
    const row=rows[index],item=items[index];
    row.classList.add('wt-day-subentry');
    // Keep the full ordinary card styling, including its disclosure arrow,
    // data chips and swipe handle. Only the repetitive date is replaced.
    const dateEl=row.querySelector('.entry-summary-date');
    if(dateEl){
      // A compact number plus time (or a type), without repeating «Смена 1».
      // The time is moved from the metric chip to the heading so the nested
      // cards have the same hierarchy as regular journal entries, but fit.
      const isTimed=Boolean(item.start && item.end);
      const heading=isTimed ? `${item.start} – ${item.end}` :
        (wtHasWorkingContent(item) ? 'заказ' : 'выходной');
      const headingHtml=isTimed
        ? `<span class="wt-card-time-value wt-subentry-interval">${escapeHtml(heading)}</span>`
        : `<span class="day-date-text wt-subentry-heading">${escapeHtml(heading)}</span>`;
      dateEl.innerHTML=`<span class="day-badge wt-subentry-badge">${index+1}</span>${headingHtml}`;
      // The time is part of the headline here; it must never repeat below.
      if(isTimed)row.querySelector('.wt-card-time-top')?.remove();
      row.querySelector('.entry-summary')?.setAttribute('aria-label',
        `Запись ${index+1} за ${formatDisplayDate(date)}. ${heading}.`);
    }
    inner.appendChild(row);
  }
  head.addEventListener('click',()=>{
    const open=!tracker.expandedDays.has(date);
    if(open)tracker.expandedDays.add(date);else tracker.expandedDays.delete(date);
    head.setAttribute('aria-expanded',String(open));
    head.setAttribute('aria-label',`Записи за ${formatDisplayDate(date)}. ${items.length} ${wtEntryWord(items.length)}. ${open?'Свернуть':'Раскрыть'}.`);
    wtSetVisible(body,open,{duration:280});
    syncUndoLocation();
  });
  return group;
}

function renderDay(date, items) {
  const slots = [...undoSlots].filter(slot => slot.date === date).sort((a,b) => a.index - b.index);
  if (!items.length && slots.length === 1) {
    slots[0].element.dataset.date = date;
    return slots[0].element;
  }
  const dayOff = !items.some(wtHasWorkingContent);
  const weekend = isWeekend(date), dayName = getDayName(date);
  const rows = items.map((item, index) => {
    const metrics = entryMetrics(item, tracker.settings);
    const tier = wtEarningsTier(metrics.earnings);
    const isExpanded=tracker.expandedEntries.has(item.id);
    const swipeRow=document.createElement('div');
    swipeRow.className='swipe-row wt-full-card-swipe'+(dayOff?' wt-day-off':'');
    swipeRow.dataset.entryId=item.id;
    swipeRow.innerHTML='<div class="swipe-back" aria-hidden="true">Удалить</div>';
    const card=document.createElement('div');
    card.className='day-card'+(weekend?' is-weekend':'')+(dayOff?' is-day-off':'');
    if(!dayOff)card.classList.add('wt-earnings-colored','wt-earnings-'+tier);
    const summary=document.createElement('button');
    summary.className='entry-summary';summary.type='button';
    summary.setAttribute('aria-description','Для удаления смахни влево.');
    summary.setAttribute('aria-expanded',String(isExpanded));
    const timeLabel = item.start&&item.end ? item.start+' – '+item.end : 'Без времени';
    summary.innerHTML=`
      ${summaryHeader(dayName, formatDisplayDate(date), tier, { weekend: weekend || dayOff, off: dayOff })}
      ${item.start&&item.end?`<div class="wt-card-time-top"><span class="wt-card-time-value">${escapeHtml(timeLabel)}</span></div>`:''}
      <div class="entry-summary-metrics ${dayOff?'wt-day-off-metrics':''}">
        ${summaryChips(metrics, { off: dayOff })}
      </div>
      ${item.notes&&!dayOff&&item.notes.trim().toLowerCase()!=='выходной'?'<div class="entry-summary-note">'+escapeHtml(item.notes)+'</div>':''}`;
    card.appendChild(summary);
    const details=document.createElement('div');
    details.className='entry-details';details.hidden=!isExpanded;
    details.id='wt-entry-details-'+date+'-'+index;
    summary.setAttribute('aria-controls',details.id);
    if(isExpanded)mountEntryEditor(details, item, { dayOff });
    card.appendChild(details);
    summary.addEventListener('click',()=>{
      if(tracker.expandedEntries.has(item.id))tracker.expandedEntries.delete(item.id);
      else tracker.expandedEntries.add(item.id);
      // The report may still contain the same entry in its previous state.
      renderedReportKey = '';
      const expanded=tracker.expandedEntries.has(item.id);
      // Анимируем только содержимое; ручка привязана к заголовку и не пересчитывается.
      if(!expanded && details.querySelector('.wt-date-conflict')){
        setEntryDate(details.querySelector('[data-date-input]'),item.date);
      }
      if(expanded)mountEntryEditor(details, item, { dayOff });
      wtSetEntryDetailsVisible(details,expanded);
      summary.setAttribute('aria-expanded',String(expanded));
    });
    swipeRow.appendChild(card);
    return swipeRow;
  });
  const row = rows.length === 1 && !slots.length ? rows[0] : groupDayRows(date, items, rows);
  for (const slot of slots) {
    // Keep the old top-level placeholder in place until history replaces it.
    if (slot.element.dataset.date) slot.element = slot.element.cloneNode(false);
    delete slot.element.dataset.date;
    const inner = row.querySelector('.wt-day-group-inner');
    inner.insertBefore(slot.element, inner.children[slot.index] ?? null);
  }
  row.dataset.date = date;
  return row;
}

function renderJournalDays(dates) {
  const root = $('daysListContainer');
  const month = $('monthFilterSelect').value;
  const undoDates = [...undoSlots].map(slot => slot.date).filter(Boolean);
  const changed = updateJournalDays(root, activeEntries(), month, dates, renderDay, undoDates);
  syncUndoLocation();
  for (const { row, previous } of changed) {
    if (tracker.expandedEntries.size) wtInitializeValueFields(row);
    if (previous && !wtShouldReduceMotion()) animateDayChanges(row, previous);
  }
}

function renderMain(...dates) {
  tracker.renderRevision++;
  renderJournalDays(dates);
  // Main dashboard metrics follow the same calendar period as the salary tile,
  // independent of the journal's month filter.
  wtUpdateSalarySummary();
  wtUpdateSelectedDateRarity();
  if(tracker.currentView==='periods')wtRenderCurrentPeriod();
}
