"use strict";

// Work Tracker 6.19 — period disclosures share the canonical journal entries.
const wtExpandedPeriods = new Set();
const WT_TIER_LABELS={gray:'Обычный',green:'Необычный',blue:'Редкий',purple:'Эпический',orange:'Легендарный',mythic:'Мифический'};
function wtPeriodKey(kind,key){return `${kind}:${key}`;}
function wtPeriodOpen(kind,key){return wtExpandedPeriods.has(wtPeriodKey(kind,key));}
function wtPeriodTierLabel(group,kind){
  const unit={week:'week',month:'month',year:'year',all:'all'}[kind]||kind;
  const tier=wtSalaryRarityForEntries(group.earningEntries||[],unit).tier||'gray';
  return WT_TIER_LABELS[tier]||WT_TIER_LABELS.gray;
}
function wtPeriodSummaryMarkup(kind,key,group,heading,dateRange){
  const expanded=wtPeriodOpen(kind,key);
  const unit={week:'week',month:'month',year:'year',all:'all'}[kind]||kind;
  const badge={week:'НЕД',month:'МЕС',year:'ГОД',all:'ВСЁ'}[kind]||'ДАТ';
  const earnings=wtSumEarnings(group.earningEntries||[]);
  const shifts=settings.orderShiftsEnabled!==false && group.orderShifts>0;
  return `<button type="button" class="entry-summary wt-period-summary" data-wt-expand-kind="${escapeHtml(kind)}" data-wt-expand-key="${escapeHtml(key)}"
    aria-expanded="${expanded}" aria-controls="wt-period-days-${(kind+':'+key).replace(/[^a-zA-Z0-9:_-]/g,'')}"
    aria-label="${expanded?'Свернуть':'Раскрыть'} ${escapeHtml(heading)}">
      <div class="entry-summary-main">
        <div class="entry-summary-date"><span class="day-badge">${badge}</span><span class="day-date-text">${escapeHtml(heading)}</span></div>
        <span class="wt-history-disclosure"><span class="wt-period-tier-name">${wtPeriodTierLabel(group,kind)}</span><span class="entry-summary-caret" aria-hidden="true"><i></i></span></span>
      </div>
      <div class="wt-card-time-top"><span class="wt-card-time-value">${escapeHtml(dateRange)}</span></div>
      <div class="entry-summary-metrics">
        ${earnings>0?`<span class="entry-chip earnings">${wtMoneyEntriesMarkup(group.earningEntries||[])}</span>`:''}
        <span class="entry-chip hours">${formatHM(group.minutes)}</span>
        <span class="entry-chip orders">${group.orders} ${wtOrderWord(group.orders)}</span>
        ${shifts?`<span class="entry-chip order-shifts">${group.orderShifts} ${wtShiftWord(group.orderShifts)}</span>`:''}
      </div>
    </button>`;
}
function wtPeriodCard(kind,key,group,heading,dateRange){
  const unit={week:'week',month:'month',year:'year',all:'all'}[kind]||kind;
  const tier=wtSalaryRarityForEntries(group.earningEntries||[],unit).tier||'gray';
  return `<div class="swipe-row wt-agg-swipe" data-agg-kind="${escapeHtml(kind)}" data-agg-key="${escapeHtml(key)}">
    <div class="wt-period-delete" aria-hidden="true">Удалить</div>
    <div class="day-card agg-card wt-agg-swipe-card" data-dominant-tier="${tier}">
      ${wtPeriodSummaryMarkup(kind,key,group,heading,dateRange)}
      ${wtPeriodDetailsMarkup(kind,key)}
    </div>
  </div>`;
}
function wtPeriodDetailsMarkup(kind,key){
  const expanded=wtPeriodOpen(kind,key);
  const id='wt-period-days-'+(kind+':'+key).replace(/[^a-zA-Z0-9:_-]/g,'');
  return `<div class="wt-period-days" id="${id}" ${expanded?'':'hidden'}><div class="wt-period-days-inner"></div></div>`;
}
function wtRenderPeriodEntry(item, index, periodScope){
  const id=escapeHtml(item.id);
  const editorId='wt-period-edit-'+(periodScope+'-'+item.id).replace(/[^a-zA-Z0-9_-]/g,'-');
  const open=expandedEntryIds.has(item.id);
  const time=getMinutesWorked(item.start,item.end);
  const earning=wtEntryEarnings(item);
  const orders=wtEntryOrderCount(item);
  const hasTime=Boolean(item.start||item.end);
  const hasOrders=Boolean(item.hasOrder||orders>0);
  const off=!wtHasWorkingContent(item);
  const tier=off?'gray':wtEarningsTier(earning);
  const weekday=escapeHtml(getDayName(item.date));
  const today=item.date===formatDateLocal(new Date());
  const shifts=wtOrderShiftTotal(item);
  return `<div class="wt-period-entry wt-period-entry-${tier}${off?' wt-period-entry-off':''}" data-wt-period-entry="${id}">
    <button type="button" class="wt-period-entry-head entry-summary" data-wt-entry-expand="${id}" aria-expanded="${open}" aria-controls="${editorId}">
      <div class="entry-summary-main"><div class="entry-summary-date">
        <span class="day-badge ${isWeekend(item.date)?'weekend-day':''}">${weekday}</span>
        <span class="day-date-text">${escapeHtml(formatDisplayDate(item.date))}</span>
      </div><span class="wt-history-disclosure"><span class="wt-history-tier-name">${off?'Выходной':(WT_TIER_LABELS[tier]||'Обычный')}</span><span class="entry-summary-caret" aria-hidden="true"><i></i></span></span></div>
      ${hasTime?`<div class="wt-card-time-top"><span class="wt-card-time-value">${escapeHtml((item.start||'—')+' – '+(item.end||'—'))}</span></div>`:''}
      <div class="entry-summary-metrics">
        ${off?'<span class="entry-chip wt-day-off-label">выходной</span>':`${earning>0?`<span class="entry-chip earnings">${wtMoneyEntryMarkup(item)}</span>`:''}
        ${time>0?`<span class="entry-chip hours">${formatHM(time)}</span>`:''}
        ${hasOrders?`<span class="entry-chip orders">${orders} ${wtOrderWord(orders)}</span>`:''}
        ${settings.orderShiftsEnabled!==false&&shifts?`<span class="entry-chip order-shifts">${shifts} ${wtShiftWord(shifts)}</span>`:''}`}
      </div>
    </button>
    <div class="wt-period-entry-editor entry-details" id="${editorId}" ${open?'':'hidden'}>
      <div class="entry-details-inner wt-work-fields">
        <div class="date-stepper date-stepper-entry journal-nav">
          <button type="button" class="date-stepper-btn" data-entry-day="${id}" data-day-delta="-1" aria-label="На день раньше">−</button>
          <label class="date-stepper-center" aria-label="Изменить дату записи">
            <span class="date-stepper-date">${escapeHtml(formatCompactDate(item.date))}</span>
            <span class="date-stepper-weekday">${escapeHtml(wtRelativeDateLabel(item.date))}</span>
            <input type="date" data-date-input="${id}" value="${escapeHtml(item.date)}" aria-label="Дата записи">
          </label>
          <button type="button" class="date-stepper-btn" data-entry-day="${id}" data-day-delta="1" aria-label="На день позже">+</button>
        </div>
        <div class="entry-edit-switches" role="group" aria-label="Параметры записи">
          <label class="entry-edit-toggle"><span class="ios-switch"><input type="checkbox" data-entry-track-time="${id}" ${hasTime?'checked':''} aria-label="Учитывать время"><span class="slider"></span></span><span>Время</span></label>
          <label class="entry-edit-toggle"><span class="ios-switch"><input type="checkbox" data-entry-track-order="${id}" ${hasOrders?'checked':''} aria-label="Учитывать заказ"><span class="slider"></span></span><span>Заказ</span></label>
        </div>
        <div class="entry-edit-time-fields">
          <div class="wt-entry-time-part" ${hasTime?'':'hidden'}><div class="entry-edit-step-row"><label class="field-label">Начало</label>
            <div class="time-stepper"><button class="time-stepper-btn" type="button" data-step-id="${id}" data-step-field="start" data-minute-delta="-30">−</button>
              <input type="time" data-field="start" data-id="${id}" value="${escapeHtml(item.start||'')}" aria-label="Начало смены">
              <button class="time-stepper-btn" type="button" data-step-id="${id}" data-step-field="start" data-minute-delta="30">+</button></div>
          </div></div>
          <div class="wt-entry-time-part" ${hasTime?'':'hidden'}><div class="entry-edit-step-row"><label class="field-label">Конец</label>
            <div class="time-stepper"><button class="time-stepper-btn" type="button" data-step-id="${id}" data-step-field="end" data-minute-delta="-30">−</button>
              <input type="time" data-field="end" data-id="${id}" value="${escapeHtml(item.end||'')}" aria-label="Конец смены">
              <button class="time-stepper-btn" type="button" data-step-id="${id}" data-step-field="end" data-minute-delta="30">+</button></div>
          </div></div>
        </div>
        <div class="entry-edit-order-row entry-edit-step-row" ${hasOrders?'':'hidden'}><label class="field-label">Заказы</label>
          <div class="counter-wrap"><button class="counter-btn" type="button" data-entry-qty="${id}" data-qty-delta="-1">−</button>
          <input type="number" class="counter-input" min="1" inputmode="numeric" data-field="orderCount" data-id="${id}" value="${orders||1}" aria-label="Количество заказов">
          <button class="counter-btn" type="button" data-entry-qty="${id}" data-qty-delta="1">+</button></div>
        </div>
        ${settings.orderShiftsEnabled!==false?`<div class="entry-edit-order-shift-row entry-edit-step-row" ${hasOrders?'':'hidden'}>
          <label class="field-label">Смены</label><div class="counter-wrap">
          <button class="counter-btn" type="button" data-entry-order-shifts-qty="${id}" data-shift-delta="-1">−</button>
          <input type="number" class="counter-input" min="1" data-field="orderShiftCount" data-id="${id}" value="${wtOrderShiftsPerOrder(item)}" aria-label="Количество смен на заказ">
          <button class="counter-btn" type="button" data-entry-order-shifts-qty="${id}" data-shift-delta="1">+</button></div></div>`:''}
        <input type="text" class="note-inline-input entry-edit-description" data-field="notes" data-id="${id}" value="${escapeHtml(item.notes||'')}" placeholder="Описание" aria-label="Описание записи">
      </div>
    </div>
  </div>`;
}
function wtBindPeriodEntryControls(root){
  root.querySelectorAll('[data-wt-entry-expand]').forEach(btn=>btn.addEventListener('click',()=>{
    const id=btn.dataset.wtEntryExpand;
    if(expandedEntryIds.has(id))expandedEntryIds.delete(id);else expandedEntryIds.add(id);
    const open=expandedEntryIds.has(id);
    btn.setAttribute('aria-expanded',String(open));
    const body=btn.nextElementSibling;
    wtSetEntryDetailsVisible(body,open);
  }));
  root.querySelectorAll('input[data-field]').forEach(el=>el.addEventListener('change',()=>handleFieldChange(el.dataset.id,el.dataset.field,el.value)));
  root.querySelectorAll('[data-step-id]').forEach(btn=>btn.addEventListener('click',()=>adjustEntryTime(btn.dataset.stepId,btn.dataset.stepField,Number(btn.dataset.minuteDelta))));
  root.querySelectorAll('[data-entry-day]').forEach(btn=>btn.addEventListener('click',()=>adjustEntryDate(btn)));
  root.querySelectorAll('[data-date-input]').forEach(input=>input.addEventListener('change',()=>setEntryDate(input,input.value)));
  root.querySelectorAll('[data-entry-track-time]').forEach(input=>input.addEventListener('change',()=>toggleEntryTime(input.dataset.entryTrackTime,input.checked)));
  root.querySelectorAll('[data-entry-track-order]').forEach(input=>input.addEventListener('change',()=>setEntryOrder(input.dataset.entryTrackOrder,input.checked)));
  root.querySelectorAll('[data-entry-qty]').forEach(btn=>btn.addEventListener('click',()=>adjustEntryQty(btn.dataset.entryQty,Number(btn.dataset.qtyDelta))));
  root.querySelectorAll('[data-entry-order-shifts-qty]').forEach(btn=>btn.addEventListener('click',()=>adjustEntryOrderShifts(btn.dataset.entryOrderShiftsQty,Number(btn.dataset.shiftDelta))));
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
      inner.innerHTML=matches.length?matches.map((item,index)=>wtRenderPeriodEntry(item,index,wtPeriodKey(kind,key))).join(''):'<div class="wt-period-no-work">В этом периоде нет рабочих записей</div>';
      inner.dataset.loaded='true';
      wtBindPeriodEntryControls(inner);
    };
    if(wtPeriodOpen(kind,key))populate();
    button.addEventListener('click',()=>{
      const id=wtPeriodKey(kind,key),open=!wtExpandedPeriods.has(id);
      if(open){wtExpandedPeriods.add(id);populate();}else wtExpandedPeriods.delete(id);
      button.setAttribute('aria-expanded',String(open));
      button.setAttribute('aria-label',(open?'Свернуть':'Раскрыть')+' записи периода');
      wtSetVisible(details,open,{duration:275});
    });
  });
}
function wtFindActiveEntryEditor(id){
  const attr=CSS.escape(id);
  if(currentView==='periods'){
    const paneId={weekly:'viewWeekly',monthly:'viewMonthly',yearly:'viewYearly',alltime:'viewAllTime'}[currentPeriod];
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
  const monthNames = ['Январь','Февраль','Март','Апрель','Май','Июнь',
    'Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  return `${monthNames[month]} · ${weekNumber} неделя`;
}

function isoWeekStartDate(year,week){
  const fourth=new Date(year,0,4);
  const mondayOffset=(fourth.getDay()+6)%7;
  fourth.setDate(fourth.getDate()-mondayOffset+(week-1)*7);
  return formatDateLocal(fourth);
}
function renderWeekly() {
  const container=$('weeklyListContainer');
  const groups=aggregate(entries,'week');
  if(!groups.length){container.innerHTML='<div class="empty-state">Нет данных</div>';return;}
  container.innerHTML=groups.map(w=>{
    const [year,week]=w.key.split('-W');
    const periodStart=isoWeekStartDate(Number(year),Number(week));
    const periodEnd=addDaysLocal(periodStart,6);
    return wtPeriodCard('week',w.key,w,wtWeekHeading(periodStart),
      formatDisplayDate(periodStart)+' — '+formatDisplayDate(periodEnd));
  }).join('');
  wtSetupPeriodFullSwipe(container);
  wtSetupPeriodDisclosure(container);
  wtPrepareButtons(container);
}

function renderMonthly() {
  const container=$('monthlyListContainer');
  const groups=aggregate(entries,'month');
  const ruMonths=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  if(!groups.length){container.innerHTML='<div class="empty-state">Нет данных</div>';return;}
  container.innerHTML=groups.map(g=>{
    const [y,mo]=g.key.split('-');
    const label=ruMonths[Number(mo)-1]+' · '+y;
    const first=`${y}-${mo}-01`;
    const last=formatDateLocal(new Date(Number(y),Number(mo),0));
    return wtPeriodCard('month',g.key,g,label,formatDisplayDate(first)+' — '+formatDisplayDate(last));
  }).join('');
  wtSetupPeriodFullSwipe(container);
  wtSetupPeriodDisclosure(container);
  wtPrepareButtons(container);
}

function wtYearCard(group){
  const year=String(group.key);
  return wtPeriodCard('year',group.key,group,year,`01.01.${year} — 31.12.${year}`);
}
function renderYearly(){
  const container=$('yearlyListContainer');
  const groups=aggregate(entries,'year');
  container.innerHTML=groups.length?groups.map(wtYearCard).join(''):'<div class="empty-state">Нет данных</div>';
  wtSetupPeriodFullSwipe(container);
  wtSetupPeriodDisclosure(container);
  wtPrepareButtons(container);
}
function renderAllTime(){
  const container=$('allTimeListContainer');
  const groups=aggregate(entries,'all');
  if(!groups.length){container.innerHTML='<div class="empty-state">Нет данных</div>';return;}
  const g=groups[0];
  const dates=g.dates.slice().sort();
  const dateRange=`${formatDisplayDate(dates[0])} — ${formatDisplayDate(dates[dates.length-1])}`;
  container.innerHTML=wtPeriodCard('all','all',g,'Всё время',dateRange);
  wtSetupPeriodFullSwipe(container);
  wtSetupPeriodDisclosure(container);
  wtPrepareButtons(container);
}

// Compact confirm-before-delete gestures for all period summary cards.
// They move the matching records to the existing Trash; originals are not erased.
function wtAggregateMatches(entry,kind,key){
  if(!entry || entry.deletedAt || !entry.date)return false;
  if(kind==='all')return true;
  if(kind==='month')return entry.date.slice(0,7)===key;
  if(kind==='year')return entry.date.slice(0,4)===key;
  if(kind==='week'){
    const {isoYear,isoWeek}=getIsoWeek(entry.date);
    return `${isoYear}-W${String(isoWeek).padStart(2,'0')}`===key;
  }
  return false;
}
async function wtDeleteAggregate(kind,key){
  const affected=activeEntries().filter(e=>wtAggregateMatches(e,kind,key));
  if(!affected.length)return;
  const removedAt=Date.now();
  const before=affected.map(e=>({entry:e,deletedAt:e.deletedAt,updatedAt:e.updatedAt}));
  for(const e of affected){e.deletedAt=removedAt;e.updatedAt=removedAt;expandedEntryIds.delete(e.id);}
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
function initAggregateSwipeGestures(){
  const roots=[$('weeklyListContainer'),$('monthlyListContainer'),$('yearlyListContainer'),$('allTimeListContainer')].filter(Boolean);
  let gesture=null;
  let frame=0;
  let suppressClickUntil=0;
  const reduce=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const redraw=()=>{
    frame=0;
    if(!gesture||gesture.axis!=='x')return;
    const g=gesture;
    // Track the finger exactly; the whole card slides, including salary/metrics.
    g.rendered=g.target;
    g.card.style.setProperty('transform',`translate3d(${g.rendered.toFixed(2)}px,0,0)`,'important');
    g.row.classList.toggle('swipe-ready',g.ready);
  };
  const requestDraw=()=>{if(!frame)frame=requestAnimationFrame(redraw);};
  const begin=(x,y,target,kind,touchId)=>{
    if(!(target instanceof Element))return;
    const row=target.closest('.wt-agg-swipe');
    if(!row||!roots.some(root=>root.contains(row))||row.classList.contains('wt-swipe-returning'))return;
    if(target.closest('.wt-period-days')||target.closest('input,select,textarea,button:not(.wt-period-summary)')||!target.closest('.wt-agg-swipe-card'))return;
    const card=row.querySelector(':scope > .wt-agg-swipe-card');
    if(!card)return;
    if(gesture)finish(false);
    const width=row.getBoundingClientRect().width;
    gesture={row,card,kind,touchId,x0:x,y0:y,axis:'pending',threshold:width/3,rendered:0,target:0,ready:false};
  };
  const move=(x,y,event)=>{
    if(!gesture)return;
    const g=gesture;
    const dx=x-g.x0,dy=y-g.y0;
    if(g.axis==='pending'){
      if(Math.abs(dx)<10&&Math.abs(dy)<10)return;
      // Do not intercept vertical scrolling of the Periods list.
      if(Math.abs(dy)>Math.abs(dx)*.82 || dx>=0 || Math.abs(dx)<Math.abs(dy)*1.5){finish(false);return;}
      g.axis='x';
      g.row.classList.add('is-swiping');
      g.card.classList.add('swiping');
    }
    if(g.axis==='x'){
      if(event?.cancelable)event.preventDefault();
      g.target=Math.max(-g.threshold,Math.min(0,dx));
      g.ready=-g.target>=g.threshold-.5;
      requestDraw();
    }
  };
  const finish=(commit)=>{
    const g=gesture;if(!g)return;
    gesture=null;
    if(frame){cancelAnimationFrame(frame);frame=0;}
    if(g.axis==='pending')return;
    const ready=commit&&g.axis==='x'&&g.ready;
    suppressClickUntil=Date.now()+600;
    g.row.classList.add('wt-swipe-returning');
    g.card.classList.remove('swiping');
    g.row.classList.remove('swipe-ready','is-swiping');
    g.card.classList.add('swipe-return');
    // Animate the whole card back before showing the confirmation sheet.
    g.card.style.setProperty('transform','translate3d(0,0,0)','important');
    const clean=()=>{
      g.card.classList.remove('swipe-return');
      g.row.classList.remove('wt-swipe-returning');
      g.card.style.removeProperty('transform');
    };
    setTimeout(clean,reduce()?0:350);
    if(ready)wtConfirmAggregateDelete(g.row.dataset.aggKind,g.row.dataset.aggKey);
  };
  for(const root of roots){
    // No separate swipe-delete button; drag the card itself to reveal "Удалить".
    root.addEventListener('click',event=>{
      if(Date.now()<suppressClickUntil){event.preventDefault();event.stopImmediatePropagation();}
    },true);
    root.addEventListener('touchstart',e=>{
      if(e.touches.length!==1)return;
      const t=e.changedTouches[0];begin(t.clientX,t.clientY,e.target,'touch',t.identifier);
    },{passive:true});
    root.addEventListener('pointerdown',e=>{
      if(e.pointerType==='touch'||e.button!==0)return;
      begin(e.clientX,e.clientY,e.target,'mouse',null);
    });
  }
  document.addEventListener('touchmove',e=>{
    const g=gesture;if(!g||g.kind!=='touch')return;
    const t=Array.from(e.touches).find(t=>t.identifier===g.touchId);
    if(t)move(t.clientX,t.clientY,e);
  },{passive:false});
  document.addEventListener('touchend',e=>{
    const g=gesture;
    if(g?.kind==='touch'&&Array.from(e.changedTouches).some(t=>t.identifier===g.touchId))finish(true);
  },{passive:true});
  document.addEventListener('touchcancel',()=>{if(gesture?.kind==='touch')finish(false);});
  document.addEventListener('pointermove',e=>{if(gesture?.kind==='mouse')move(e.clientX,e.clientY,e);});
  document.addEventListener('pointerup',()=>{if(gesture?.kind==='mouse')finish(true);});
  document.addEventListener('pointercancel',()=>{if(gesture?.kind==='mouse')finish(false);});
}

