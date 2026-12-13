"use strict";

function formatFullWeekday(dateStr) {
  const d=parseDate(dateStr);
  if(!d)return '—';
  return new Intl.DateTimeFormat('ru-RU',{weekday:'long'}).format(d);
}
function formatCompactDate(dateStr) {
  const d=parseDate(dateStr);
  if(!d)return 'Выберите дату';
  return new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'}).format(d).replace(/ г\.$/,'');
}
// Относительная дата по календарным дням, без ошибок перехода на летнее время.
// Склонение для количественных дат. Сначала проверяем календарные месяцы,
// затем точные недели, иначе показываем дни (без приближённых 30 дней/месяц).
function wtQuantity(n,one,few,many){
  const a=n%100,b=n%10;
  const word=(a>=11&&a<=14)?many:(b===1?one:(b>=2&&b<=4?few:many));
  return n+' '+word;
}
function wtCalendarDayStamp(d){return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate());}
function wtMonthShiftClamped(d,count){
  const year=d.getFullYear(),month=d.getMonth()+count,day=d.getDate();
  const last=new Date(year,month+1,0).getDate();
  return new Date(year,month,Math.min(day,last));
}
// Небольшие, последовательные единицы: дни < 7, недели < 28,
// далее месяцы и остаток в неделях. Вторая и последующие месячные
// границы берутся по реальному календарю — без раннего округления.
function wtRelativeDateLabel(dateStr, referenceDate){
  const selected=parseDate(dateStr);
  if(!selected)return 'выберите дату';
  const now=(referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime()))?referenceDate:new Date();
  const today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  const daysSigned=Math.round((wtCalendarDayStamp(selected)-wtCalendarDayStamp(today))/86400000);
  const fixedLabels={0:'сегодня',1:'завтра',2:'послезавтра','-1':'вчера','-2':'позавчера'};
  if(Object.prototype.hasOwnProperty.call(fixedLabels,daysSigned))return fixedLabels[daysSigned];
  const future=daysSigned>0;
  const days=Math.abs(daysSigned);
  const ending=future?'':' назад';
  const prefix=future?'через ':'';
  if(days<7)return prefix+wtQuantity(days,'день','дня','дней')+ending;
  if(days<28)return prefix+wtQuantity(Math.floor(days/7),'неделю','недели','недель')+ending;

  // Расстояние до календарных годовщин от текущей даты в нужную сторону.
  // 28 дней сразу отображаются как 1 месяц, но 2 месяца наступят только
  // после двух полных календарных месяцев (например, не через 42 дня).
  const direction=future?1:-1;
  const monthDifference=Math.abs((selected.getFullYear()-today.getFullYear())*12
    +selected.getMonth()-today.getMonth());
  let wholeMonths=Math.min(monthDifference,12000);
  while(wholeMonths>0 &&
    Math.abs(Math.round((wtCalendarDayStamp(wtMonthShiftClamped(today,direction*wholeMonths))-
      wtCalendarDayStamp(today))/86400000))>days){
    wholeMonths--;
  }
  const months=Math.max(1,wholeMonths);
  const boundary=wholeMonths<=1
    ?28
    :Math.abs(Math.round((wtCalendarDayStamp(wtMonthShiftClamped(today,direction*months))-
       wtCalendarDayStamp(today))/86400000));
  // До очередной календарной годовщины не пишем преждевременно «2 месяца».
  // Число недель внутри месяца не превышает трёх.
  const weeks=Math.min(3,Math.floor(Math.max(0,days-boundary)/7));
  const years=Math.floor(months/12);
  const remainingMonths=months%12;
  // Между частями относительной даты — средняя точка, как перед днём недели:
  // «через 1 год · 1 месяц · 1 неделю · пт».
  const parts=[];
  if(years){
    parts.push(wtQuantity(years,'год','года','лет'));
    if(remainingMonths)parts.push(wtQuantity(remainingMonths,'месяц','месяца','месяцев'));
  }else{
    parts.push(wtQuantity(months,'месяц','месяца','месяцев'));
  }
  if(weeks)parts.push(wtQuantity(weeks,'неделю','недели','недель'));
  const phrase=parts.join(' · ');
  return (prefix+phrase+ending).toLocaleLowerCase('ru-RU');
}
/* Work Tracker 6.10 — rarity of the date currently selected in the Journal.
   All shifts on the same calendar date form one day's earnings; an unrecorded
   date stays neutral, and an explicitly recorded day off stays red. */
function wtUpdateSelectedDateRarity(){
  const dateInput=$('newDate');
  const stepper=document.querySelector('#viewMain .new-entry-card .date-stepper.journal-nav');
  if(!stepper||!dateInput)return;
  const date=dateInput.value;
  const sameDay=date?activeEntries().filter(item=>item.date===date):[];
  const worked=sameDay.filter(wtHasWorkingContent);
  const tier=worked.length?wtEarningsTier(wtSumEarnings(worked)):(sameDay.length?'off':'empty');
  stepper.dataset.dayTier=tier;
}
// Short weekday appears to the RIGHT of the relative date in the
// Journal's main date selector: «сегодня · пт», «вчера · чт».
function wtShortWeekday(dateStr){
  const d=parseDate(dateStr);
  return d?['вс','пн','вт','ср','чт','пт','сб'][d.getDay()]:'';
}
function updateNewDateLabel(){
  const date=$('newDate').value;
  const isToday=date===formatDateLocal(new Date());
  setText('newDateText',formatCompactDate(date));
  const relative=wtRelativeDateLabel(date);
  const weekday=wtShortWeekday(date);
  setText('newDateWeekday',weekday?relative+' · '+weekday:relative);
  $('newDateWeekday').classList.toggle('is-today',isToday);
  document.querySelector('.new-entry-card .date-stepper-center')?.classList.toggle('is-today',isToday);
  document.querySelector('.new-entry-card .date-stepper')?.classList.toggle('is-today',isToday);
  wtUpdateSelectedDateRarity();
}
function shiftNewDate(delta){
  const input=$('newDate');
  input.value=addDaysLocal(input.value||formatDateLocal(new Date()),delta);
  updateNewDateLabel();
  wtAutofillNextShiftForDate();
  wtUpdateSalarySummary();
}
async function setEntryDate(input, date){
  const entry=entries.find(item=>item.id===input.dataset.dateInput && !item.deletedAt);
  if(!entry)return;
  const stepper=input.closest('.date-stepper-entry');
  const inner=stepper.closest('.entry-details-inner');
  inner.querySelector('.wt-date-conflict')?.remove();
  if(!parseDate(date))date=entry.date;
  input.value=date;

  if(date!==entry.date){
    const conflict=wtTimeConflict({...entry,date},entry.id);
    if(!conflict){
      entry.date=date;
      entry.updatedAt=Date.now();
      const filtered=$('monthFilterSelect').value!=='all';
      updateMonthFilterOptions();
      if(filtered)$('monthFilterSelect').value=date.slice(0,7);
      if(activeEntries().some(other=>other.id!==entry.id && other.date===date)){
        wtExpandedDayGroups.add(date);
      }
      const saving=persistEntry(entry);
      renderMain();
      if(!(await saving))showToast('Не удалось сохранить изменение. Проверьте место в хранилище и сделайте бэкап.', 'error');
      return;
    }
    const notice=document.createElement('div');
    notice.className='wt-entry-time-error wt-date-conflict';
    notice.setAttribute('role','status');
    const other=conflict.other;
    const reason=other
      ? `Занято сменой за ${formatDisplayDate(other.date)} (${other.start}–${other.end}).`
      : conflict.message+'.';
    notice.textContent=reason+' Выбери другую дату. Запись остаётся за '+formatDisplayDate(entry.date)+'.';
    stepper.after(notice);
  }

  // The picker and arrows share a transient selection on a busy date.
  // Reopening the editor starts from the actual saved date.
  const dayOff=inner.closest('.day-card').classList.contains('is-day-off');
  const today=!dayOff && date===formatDateLocal(new Date());
  stepper.querySelector('.date-stepper-date').textContent=formatCompactDate(date);
  const weekday=stepper.querySelector('.date-stepper-weekday');
  weekday.textContent=dayOff ? formatFullWeekday(date) : wtRelativeDateLabel(date);
  for(const el of [stepper,stepper.querySelector('.date-stepper-center'),weekday]){
    el.classList.toggle('is-today',today);
  }
}

function adjustEntryDate(button){
  const input=button.closest('.date-stepper-entry').querySelector('[data-date-input]');
  return setEntryDate(input,addDaysLocal(input.value,Number(button.dataset.dayDelta)));
}

// ---------- Активные (не удалённые) записи ----------

function activeEntries() {
  return entries.filter((e) => !e.deletedAt);
}

function trashEntries() {
  return entries.filter((e) => e.deletedAt);
}

// ---------- Форма добавления ----------

// For an already worked date, suggest the next shift immediately after the
// latest one: 11:00-17:00 -> 17:00-18:00. Date and clock values stay editable.
// Use absolute interval ends so overnight shifts are ordered correctly.
function wtNextShiftSuggestion(dateVal) {
  if(!parseDate(dateVal))return null;
  const intervals=activeEntries()
    .filter(item=>item.date===dateVal)
    .map(wtTimedInterval)
    .filter(Boolean);
  if(!intervals.length)return null;
  const latestEnd=Math.max(...intervals.map(interval=>interval.to));
  const [year,month,day]=dateVal.split('-').map(Number);
  const dayOrigin=Date.UTC(year,month-1,day)/60000;
  const endOfLastShift=latestEnd-dayOrigin;
  // When the latest shift has reached/passed the next midnight, do not
  // invent an overlapping shift at the beginning of the selected date.
  if(endOfLastShift>=1440)return {available:false};
  const clock=minutes=>{
    const normalized=((minutes%1440)+1440)%1440;
    return String(Math.floor(normalized/60)).padStart(2,'0')+':'+String(normalized%60).padStart(2,'0');
  };
  return {available:true,start:clock(endOfLastShift),end:clock(endOfLastShift+60)};
}
function wtAutofillNextShiftForDate() {
  if(!$('newTrackTime')?.checked)return;
  const suggestion=wtNextShiftSuggestion($('newDate').value);
  // A date without earlier shifts starts from the configured default times.
  // Reset both fields to avoid carrying a suggestion from a different date.
  $('newStart').value=!suggestion?(settings.defaultStart||'09:00'):(suggestion.available?suggestion.start:'');
  $('newEnd').value=!suggestion?(settings.defaultEnd||'18:00'):(suggestion.available?suggestion.end:'');
  $('newStart')._wtUpdateGhost?.();
  $('newEnd')._wtUpdateGhost?.();
}

function resetAddForm(nextDate,{keepMode=false}={}) {
  const oldTrackTime=keepMode?$('newTrackTime').checked:null;
  const oldHasOrder=keepMode?$('newHasOrder').checked:null;
  $('newDate').value = nextDate || formatDateLocal(new Date());
  updateNewDateLabel();
  $('newTrackTime').checked = keepMode?oldTrackTime:settings.defaultTrackTime !== false;
  $('newStart').value = $('newTrackTime').checked ? settings.defaultStart : '';
  $('newEnd').value = $('newTrackTime').checked ? settings.defaultEnd : '';
  $('newNotes').value = '';
  $('newHasOrder').checked = keepMode?oldHasOrder:settings.defaultHasOrder;
  // Keep one order as the default draft value, even when the switch is off.
  $('newOrderCount').value = 1;
  $('newOrderShiftCount').value=1;
  updateNewTimeUi();
  updateOrderToggleUi();
  wtInitializeValueFields(document);
}

function updateNewTimeUi() {
  const useTime = $('newTrackTime').checked;
  // Show both time fields as one panel, using the same height/opacity motion
  // as the salary configuration toggle in Settings (including rapid reversals).
  wtSetVisible($('newTimeReveal'),useTime,{duration:345});
  wtSetVisible($('noTimeHint'),!useTime && $('newHasOrder').checked,{duration:345});
  $('newStart').disabled = !useTime;
  $('newEnd').disabled = !useTime;
  if (!useTime) {
    $('newStart').value = '';
    $('newEnd').value = '';
  } else {
    if (!$('newStart').value) $('newStart').value = settings.defaultStart;
    if (!$('newEnd').value) $('newEnd').value = settings.defaultEnd;
    wtAutofillNextShiftForDate();
  }
  $('newStart')._wtUpdateGhost?.();
  $('newEnd')._wtUpdateGhost?.();
}

function updateOrderToggleUi() {
  const checked = $('newHasOrder').checked;
  const input = $('newOrderCount');
  // Disabling the order mode never changes the draft quantity. When enabling
  // without a valid previous quantity, initialize it to one.
  if (checked && (!Number.isFinite(Number(input.value)) || Number(input.value) < 1)) {
    input.value = '1';
  }
  $('orderToggleLabel').textContent = 'Заказ';
  $('orderCountLabel').textContent = 'Заказы';
  wtSetVisible($('noTimeHint'),!$('newTrackTime').checked && checked,{duration:345});
  input.disabled = !checked;
  input._wtUpdateGhost?.();
  updateOrderShiftsUi();
}

function updateOrderShiftsUi(){
  const featureEnabled=settings.orderShiftsEnabled!==false;
  const orderOn=$('newHasOrder').checked;
  const active=featureEnabled&&orderOn;
  const layout=$('newOrderFieldsReveal');
  const countRow=$('newOrderReveal');
  const shiftsRow=$('newOrderShiftReveal');
  const previouslyOpen=layout.dataset.wtOrderOpen==='1';
  // Mirror the Time toggle: one stable set of rows and exactly one animated
  // outer height. Never animate Shifts and the parent simultaneously.
  if(orderOn){
    countRow.hidden=false;
    if(!previouslyOpen || layout.hidden || wtVisibilityAnimations.has(layout)){
      // Prepare the full internal height BEFORE the parent starts expanding,
      // including rapid reversal of a still-closing disclosure.
      const shifting=wtVisibilityAnimations.get(shiftsRow);
      if(shifting)shifting.cancel();
      for(const name of ['height','margin-bottom','min-height','overflow','opacity'])
        shiftsRow.style.removeProperty(name);
      shiftsRow.hidden=!active;
    }else{
      const shiftMotion=wtVisibilityAnimations.get(shiftsRow);
      if(shiftMotion ? shiftMotion.target!==active : shiftsRow.hidden===active){
        // Optional Shifts setting changed while Orders remained open. Reverse
        // its own animation if needed, without simultaneously animating parent.
        wtSetVisible(shiftsRow,active,{duration:260});
      }
    }
    layout.dataset.wtOrderOpen='1';
    wtSetVisible(layout,true,{duration:345});
  }else{
    layout.dataset.wtOrderOpen='0';
    // Keep both existing rows in place until the outer panel reaches zero.
    // Removing Shifts early would change the measured height mid-animation.
    wtSetVisible(layout,false,{duration:345,after:()=>{
      if(!$('newHasOrder').checked)shiftsRow.hidden=true;
    }});
  }
  $('newOrderShiftCount').disabled=!active;
  if(active&&(!Number.isFinite(Number($('newOrderShiftCount').value)) || Number($('newOrderShiftCount').value)<1)){
    $('newOrderShiftCount').value=1;
  }
  $('newOrderShiftCount')._wtUpdateGhost?.();
}

function adjustOrderShifts(delta){
  const input=$('newOrderShiftCount');
  if(!input||input.disabled)return;
  const previous=input.value;
  const next=Math.max(1,Math.floor(Number(input.value)||1)+delta);
  input.value=String(next);
  if(previous!==input.value)wtAnimateValue(input);
}

// Timed intervals are half-open: touching at 18:00 does not count as a conflict.
// An end earlier than the start is on the next date (23:00–02:00).
// 00:00 at the END of a later-starting shift means midnight after that date.
function wtTimedInterval(item){
  if(!item || !item.date || !item.start || !item.end)return null;
  const day=/^(\d{4})-(\d{2})-(\d{2})$/.exec(item.date);
  if(!day)return null;
  const start=parseTimeToMinutes(item.start),end=parseTimeToMinutes(item.end);
  if(start===null||end===null||start===end)return null;
  const origin=Date.UTC(Number(day[1]),Number(day[2])-1,Number(day[3]))/60000;
  return {from:origin+start,to:origin+end+(end<start?1440:0)};
}
function wtTimeConflict(candidate,ignoreId=null){
  if(!candidate.start && !candidate.end)return null;
  if(!candidate.start || !candidate.end)return {message:'Укажи начало и конец смены'};
  if(candidate.start===candidate.end)return {message:'Начало и конец не должны совпадать'};
  const proposed=wtTimedInterval(candidate);
  if(!proposed)return {message:'Проверь дату и время смены'};
  for(const other of activeEntries()){
    if(other.id===ignoreId)continue;
    const occupied=wtTimedInterval(other);
    if(occupied && proposed.from<occupied.to && occupied.from<proposed.to){
      return {message:'Время пересекается',other};
    }
  }
  return null;
}
function wtShowEntryTimeError(id,conflict){
  const inner=wtFindActiveEntryEditor(id)?.querySelector('.entry-details-inner');
  if(!inner)return;
  inner.querySelector('.wt-entry-time-error')?.remove();
  const notice=document.createElement('div');
  notice.className='wt-entry-time-error';notice.setAttribute('role','alert');
  notice.textContent=conflict.other ? `${conflict.message}: ${conflict.other.start}–${conflict.other.end}` : conflict.message;
  inner.prepend(notice);
  setTimeout(()=>notice.remove(),3400);
}

// Separate records remain editable, but one calendar day has one journal card.
// Accidental exact duplicates and conflicting blank "weekend" markers are avoided.
function wtHasWorkingContent(item){
  return getMinutesWorked(item.start,item.end)>0 ||
    (item.hasOrder ? Math.max(1,Number(item.orderCount)||1) : Math.max(0,Number(item.orderCount)||0))>0;
}
function wtIsPlainDayOff(item){
  return !wtHasWorkingContent(item) &&
    (!String(item.notes||'').trim() || String(item.notes).trim().toLowerCase()==='выходной');
}
function wtEntrySignature(item){
  const orders=item.hasOrder ? Math.max(1,Math.floor(Number(item.orderCount)||1)) :
    Math.max(0,Math.floor(Number(item.orderCount)||0));
  return JSON.stringify([
    String(item.start||''),String(item.end||''),orders,
    orders ? Math.max(1,Math.floor(Number(item.orderShiftCount)||1)):0,
    String(item.notes||'').trim()
  ]);
}
function wtNewEntryDraft(dateVal){
  const hasOrder=$('newHasOrder').checked;
  return {
    date:dateVal,
    start:$('newTrackTime').checked?($('newStart').value||''):'',
    end:$('newTrackTime').checked?($('newEnd').value||''):'',
    hasOrder,
    orderCount:hasOrder?Math.max(1,Math.floor(Number($('newOrderCount').value)||1)):0,
    orderDraftCount:Math.max(1,Math.floor(Number($('newOrderCount').value)||1)),
    orderShiftCount:hasOrder?Math.max(1,Math.floor(Number($('newOrderShiftCount').value)||1)):0,
    notes:$('newNotes').value.trim()
  };
}
async function handleAddEntry() {
  wtClearAddConfirmation();
  const dateVal=$('newDate').value;
  if(!dateVal||!parseDate(dateVal)){
    showToast('Укажите корректную дату.');return;
  }
  const draft=wtNewEntryDraft(dateVal);
  const sameDay=activeEntries().filter(e=>e.date===dateVal);
  if(sameDay.some(e=>wtEntrySignature(e)===wtEntrySignature(draft))){
    wtShowAddError('Запись уже существует');return;
  }
  const conflict=wtTimeConflict(draft);
  if(conflict){wtShowAddError(conflict.message);return;}
  if(!wtHasWorkingContent(draft)){
    if(sameDay.some(wtHasWorkingContent)){
      wtShowAddError('На этот день уже добавлена работа');return;
    }
    if(sameDay.some(e=>!wtHasWorkingContent(e))){
      wtShowAddError('Выходной уже добавлен');return;
    }
  }
  // Reuse an empty day-off placeholder without deleting its entry ID.
  // Entries with user descriptions are never silently rewritten.
  const reusable=wtHasWorkingContent(draft)?sameDay.find(wtIsPlainDayOff):null;
  await createAndSaveEntry(dateVal,reusable?.id||null);
}

// Calm confirmation lives inside the existing Add button. It does NOT imply
// that WT SAVE has already written the separate JSON backup file.
let wtAddFeedbackTimer=null;
function wtClearAddConfirmation(){
  clearTimeout(wtAddFeedbackTimer);
  wtAddFeedbackTimer=null;
  const btn=$('addEntryBtn');
  if(!btn)return;
  btn.classList.remove('wt-add-confirmed','wt-add-error');
  btn.removeAttribute('aria-invalid');
  const label=btn.querySelector('.wt-press-label');
  if(label)label.textContent='Добавить';
}
function wtShowAddError(message){
  const btn=$('addEntryBtn');
  if(!btn)return;
  wtClearAddConfirmation();
  wtEnsurePressLabel(btn);
  const label=btn.querySelector('.wt-press-label');
  if(!label)return;
  label.textContent=message;
  btn.classList.add('wt-add-error');
  btn.setAttribute('aria-invalid','true');
  wtAddFeedbackTimer=setTimeout(wtClearAddConfirmation,1850);
}
function wtShowAddConfirmation(){
  const btn=$('addEntryBtn');
  if(!btn)return;
  clearTimeout(wtAddFeedbackTimer);
  wtEnsurePressLabel(btn);
  const label=btn.querySelector('.wt-press-label');
  if(!label)return;
  label.textContent='Добавлено';
  btn.classList.add('wt-add-confirmed');
  // Short confirmation, and always reset on a new submission/selection.
  // A previous timer can never leave the next action stuck on «Добавлено».
  wtAddFeedbackTimer=setTimeout(wtClearAddConfirmation,750);
}

async function createAndSaveEntry(dateVal, reuseId=null) {
  const draft=wtNewEntryDraft(dateVal);
  const now=Date.now();
  const existing=reuseId?entries.find(e=>e.id===reuseId&&!e.deletedAt):null;
  const entry={
    ...(existing||{}),
    id:existing?.id||generateId(),
    schemaVersion:SCHEMA_VERSION,
    ...draft,
    compensation:existing?.compensation||wtCompensationSnapshot(),
    hasOrderShifts:draft.hasOrder,
    createdAt:existing?.createdAt||now,
    updatedAt:now,
    deletedAt:null
  };
  if(existing)Object.assign(existing,entry);
  else entries.push(entry);
  const ok=await persistEntry(entry);
  if(!ok){
    showToast('Не удалось записать в хранилище. Сделай JSON-бэкап прямо сейчас.','error');
  }else{
    wtShowAddConfirmation();
  }
  // A second shift opens the date group; no new duplicate day header appears.
  wtExpandedDayGroups.add(dateVal);
  updateMonthFilterOptions();
  renderMain();
  if(ok){
    const added=Array.from(document.querySelectorAll('#daysListContainer .swipe-row'))
      .find(row=>row.dataset.entryId===entry.id);
    if(added&&!wtShouldReduceMotion())added.classList.add('wt-just-added');
  }
  resetAddForm(dateVal,{keepMode:true});
  wtUpdateSalarySummary();
  maybeShowBackupReminder();
}

// ---------- Фильтр месяцев ----------

function updateMonthFilterOptions() {
  const sel = $('monthFilterSelect');
  const current = sel.value;
  const monthsSet = new Set();
  activeEntries().forEach((e) => { if (e.date) monthsSet.add(e.date.substring(0, 7)); });
  const months = [...monthsSet].sort().reverse();
  const ruMonths = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

  sel.innerHTML = '<option value="all">Все месяцы</option>' + months.map((m) => {
    const [y, mo] = m.split('-');
    return `<option value="${m}">${ruMonths[parseInt(mo, 10) - 1]} ${y}</option>`;
  }).join('');

  if ([...sel.options].some((o) => o.value === current)) sel.value = current;
}

// ---------- Рендер журнала ----------

const expandedEntryIds = new Set();
let lastUndoneId = null;
let undoHideTimer = null;

function showUndoDelete(id) {
  lastUndoneId = id;
  const bar = $('undoBar');
  const count=Array.isArray(id)?id.length:1;
  $('undoText').textContent = count===1?'Запись в корзине':`${count} ${wtEntryWord(count)} в корзине`;
  wtShowMessage(bar);
  clearTimeout(undoHideTimer);
  undoHideTimer = setTimeout(() => { wtHideMessage(bar); lastUndoneId = null; }, 8500);
}

function hideUndoDelete() {
  wtHideMessage($('undoBar'));
  lastUndoneId = null;
  clearTimeout(undoHideTimer);
}

// Один обработчик на журнал вместо множества глобальных touchmove для каждой карточки.
// Трогать поля ввода можно без вмешательства в стандартные жесты iOS.
let journalGesture=null;
let swipeFrame=0;
let clickBlockUntil=0;
let clickBlockId=null;
// 6.38: The entire Journal card is the swipe face. Previously only the
// summary travelled while an expanded editor/group body stayed behind, so
// nested working shifts appeared to overlap and their red plane was split.
// Keep exactly one red backdrop underneath each complete day-card.
function wtSetupCompactSwipe(container){
  if(!container)return;
  container.querySelectorAll('.swipe-row').forEach(row=>{
    const card=row.querySelector(':scope > .day-card');
    if(!card)return;
    // Safely normalize legacy rows which still have a summary-only viewport.
    const viewport=card.querySelector(':scope > .wt-swipe-top');
    if(viewport){
      const face=viewport.querySelector(':scope > .wt-swipe-front');
      const nestedBack=viewport.querySelector(':scope > .swipe-back');
      if(face){face.classList.remove('wt-swipe-front');card.insertBefore(face,viewport);}
      if(nestedBack)row.insertBefore(nestedBack,card);
      viewport.remove();
    }
    const backdrop=row.querySelector(':scope > .swipe-back');
    if(backdrop){backdrop.setAttribute('aria-hidden','true');row.insertBefore(backdrop,card);}
    row.classList.add('wt-full-card-swipe');
  });
}
// Period cards are a single swipe face: unlike Journal entries, moving only
// the header would expose red behind the header while the values stayed fixed.
// Do not wrap the header or move the delete layer inside the card.
function wtSetupPeriodFullSwipe(container){
  if(!container)return;
  container.querySelectorAll(':scope > .wt-agg-swipe').forEach(row=>{
    const back=row.querySelector(':scope > :is(.wt-period-delete,.swipe-back)');
    const card=row.querySelector(':scope > .wt-agg-swipe-card');
    if(!card||!back)return;
    back.classList.replace('swipe-back','wt-period-delete');
    // Upgrade older pre-rendered markup if needed (no destructive data change).
    const viewport=card.querySelector(':scope > .wt-swipe-top');
    if(viewport){
      const heading=viewport.querySelector(':scope > .wt-agg-top');
      if(heading)card.insertBefore(heading,viewport);
      viewport.remove();
      row.prepend(back);
    }
  });
}
function initSwipeGestures(){
  const root=$('daysListContainer');
  const ignore='input,select,textarea,label,a,[contenteditable],button:not(.entry-summary),.date-stepper,.time-stepper,.counter-wrap,.wt-value-shell';
  const findRow=target=>target instanceof Element?target.closest('.swipe-row'):null;
  const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const queueDraw=()=>{if(!swipeFrame)swipeFrame=requestAnimationFrame(draw);};
  function begin(x,y,target,kind,touchId){
    const row=findRow(target);
    if(row?.classList.contains('wt-swipe-returning') || row?.classList.contains('swipe-completing'))return;
    if(!row||!root.contains(row)||target.closest(ignore)||row.dataset.deleting)return;
    // A fresh finger/tap is an explicit new action, not the synthetic click from touchend.
    clickBlockId=null;clickBlockUntil=0;
    if(journalGesture)finish(false);
    const width=row.getBoundingClientRect().width;
    const threshold=width/3;
    const movingCard=row.querySelector(':scope > .day-card');
    if(!movingCard||!row.querySelector(':scope > .swipe-back'))return;
    journalGesture={row,card:movingCard,id:row.dataset.entryId,kind,touchId,
      x0:x,y0:y,dx:0,targetDx:0,axis:'pending',width,threshold,ready:false};
  }
  function draw(){
    swipeFrame=0;
    const g=journalGesture;
    if(!g||g.axis!=='x')return;
    // Finger and summary share the same position; no low-pass lag or idle RAF loop.
    g.dx=g.targetDx;
    g.card.style.setProperty('transform',`translate3d(${g.dx.toFixed(2)}px,0,0)`,'important');
    g.row.style.setProperty('--swipe-progress',String(Math.min(1,-g.dx/g.threshold)));
    g.row.classList.toggle('swipe-ready',g.ready);
  }
  function move(x,y,event){
    const g=journalGesture;if(!g)return;
    const dx=x-g.x0,dy=y-g.y0;
    if(g.axis==='pending'){
      if(Math.abs(dx)<10&&Math.abs(dy)<10)return;
      // Vertical scrolling remains native; horizontal gesture claims the touch only once.
      if(Math.abs(dy)>Math.abs(dx)||dx>=10){finish(false);return;}
      if(dx>-10||Math.abs(dx)<Math.abs(dy)*1.5)return;
      g.axis='x';g.row.classList.add('is-swiping');g.card.classList.add('swiping');
      g.card.style.setProperty('transition','none','important');
    }
    if(g.axis==='x'){
      if(event?.cancelable)event.preventDefault();
      // Hard cap at one-third width, with zero overscroll while a finger is down.
      g.targetDx=Math.max(-g.threshold,Math.min(0,dx));
      // The commit threshold follows the finger.
      g.ready=(-g.targetDx)>=g.threshold-.5;
      queueDraw();
    }
  }
  function finish(shouldCommit){
    const g=journalGesture;if(!g)return;
    journalGesture=null;
    if(swipeFrame){cancelAnimationFrame(swipeFrame);swipeFrame=0;}
    const didSwipe=g.axis==='x';
    // An in-flight rAF may not yet have drawn the last touch sample.
    if(didSwipe){
      g.dx=g.targetDx;
      g.card.style.setProperty('transform',`translate3d(${g.dx.toFixed(2)}px,0,0)`,'important');
    }
    const del=shouldCommit&&didSwipe&&g.ready;
    if(didSwipe){clickBlockUntil=Date.now()+800;clickBlockId=g.id;}
    g.card.classList.remove('swiping');
    if(del){
      g.row.dataset.deleting='1';
      g.row.classList.add('is-swiping','swipe-ready','swipe-completing');
      // Start from the exact finger position; a separate flight continues after release.
      g.card.style.setProperty('transform',`translate3d(${g.dx.toFixed(2)}px,0,0)`,'important');
      if(reduced()){void handleSoftDelete(g.id);return;}
      g.card.classList.add('swipe-dismiss');
      g.card.style.setProperty('transition','transform 220ms cubic-bezier(.25,.75,.30,1)','important');
      const destination=-(g.width+36);
      const flightMs=220;
      let done=false;
      const collapse=()=>{
        if(done)return;done=true;
        g.card.removeEventListener('transitionend',onFlightEnd);
        clearTimeout(flightFallback);
        if(!g.row.isConnected){void handleSoftDelete(g.id);return;}
        const currentHeight=g.row.offsetHeight;
        g.row.style.height=`${currentHeight}px`;
        g.row.classList.add('swipe-collapse');
        requestAnimationFrame(()=>{g.row.style.height='0px';});
        let committed=false;
        const commit=()=>{
          if(committed)return;committed=true;
          clearTimeout(collapseFallback);
          g.row.removeEventListener('transitionend',onCollapseEnd);
          void handleSoftDelete(g.id);
        };
        const onCollapseEnd=e=>{if(e.target===g.row&&e.propertyName==='height')commit();};
        g.row.addEventListener('transitionend',onCollapseEnd);
        const collapseFallback=setTimeout(commit,270);
      };
      const onFlightEnd=e=>{if(e.target===g.card&&e.propertyName==='transform')collapse();};
      g.card.addEventListener('transitionend',onFlightEnd);
      const flightFallback=setTimeout(collapse,flightMs+90);
      requestAnimationFrame(()=>{g.card.style.setProperty('transform',`translate3d(${destination}px,0,0)`,'important');});
    }else if(didSwipe){
      g.row.classList.remove('is-swiping','swipe-ready');
      g.row.classList.add('wt-swipe-returning');
      g.card.classList.add('swipe-return');
      g.card.style.setProperty('transition','transform 320ms cubic-bezier(.22,.78,.25,1)','important');
      // Spring easing gives a slight sense of inertia with no forced deletion.
      g.card.style.setProperty('transform','translate3d(0,0,0)','important');
      let cleaned=false;
      const cleanup=()=>{
        if(cleaned)return;cleaned=true;
        g.card.removeEventListener('transitionend',onReturnEnd);
        g.card.classList.remove('swipe-return');
        g.row.classList.remove('wt-swipe-returning');
        g.card.style.removeProperty('transform');
        g.card.style.removeProperty('transition');
        g.row.style.removeProperty('--swipe-progress');
      };
      const onReturnEnd=e=>{if(e.target===g.card&&e.propertyName==='transform')cleanup();};
      g.card.addEventListener('transitionend',onReturnEnd);
      setTimeout(cleanup,reduced()?0:360);
    }else{
      g.row.classList.remove('is-swiping','swipe-ready');
    }
  }
  root.addEventListener('touchstart',e=>{
    if(e.touches.length!==1){finish(false);return;}
    const t=e.changedTouches[0];begin(t.clientX,t.clientY,e.target,'touch',t.identifier);
  },{passive:true});
  root.addEventListener('contextmenu',e=>{
    if(journalGesture?.kind==='touch' && journalGesture.row===findRow(e.target))e.preventDefault();
  });
  document.addEventListener('touchmove',e=>{
    const g=journalGesture;if(!g||g.kind!=='touch')return;
    const t=Array.from(e.touches).find(t=>t.identifier===g.touchId);
    if(t)move(t.clientX,t.clientY,e);
  },{passive:false});
  document.addEventListener('touchend',e=>{
    const g=journalGesture;
    if(g&&g.kind==='touch'&&Array.from(e.changedTouches).some(t=>t.identifier===g.touchId))finish(true);
  },{passive:true});
  document.addEventListener('touchcancel',()=>{if(journalGesture?.kind==='touch')finish(false);},{passive:true});
  root.addEventListener('pointerdown',e=>{
    if(e.pointerType==='touch'||e.button!==0)return;
    begin(e.clientX,e.clientY,e.target,'mouse',null);
  });
  document.addEventListener('pointermove',e=>{if(journalGesture?.kind==='mouse')move(e.clientX,e.clientY,e);});
  document.addEventListener('pointerup',()=>{if(journalGesture?.kind==='mouse')finish(true);});
  document.addEventListener('pointercancel',()=>{if(journalGesture?.kind==='mouse')finish(false);});
  root.addEventListener('click',e=>{
    const row=findRow(e.target);
    if(row&&row.dataset.entryId===clickBlockId&&Date.now()<clickBlockUntil){e.preventDefault();e.stopImmediatePropagation();}
  },true);
}

// Smoothly update re-rendered journal values without delaying persistence.
function wtCaptureCardValues(root){
  const values=new Map();
  if(!root)return values;
  root.querySelectorAll('.swipe-row[data-entry-id]').forEach(row=>{
    const key=row.dataset.entryId;
    const selectors=[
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
    selectors.forEach((selector,index)=>{
      const el=row.querySelector(selector);
      if(el)values.set(key+':'+index,el.matches('input')?el.value:el.textContent);
    });
  });
  return values;
}
function wtAnimateCardChanges(root,previousValues){
  if(!previousValues?.size)return;
  root.querySelectorAll('.swipe-row[data-entry-id]').forEach(row=>{
    const key=row.dataset.entryId;
    const selectors=[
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
    selectors.forEach((selector,index)=>{
      const el=row.querySelector(selector),k=key+':'+index;
      if(!el||!previousValues.has(k))return;
      const now=el.matches('input')?el.value:el.textContent;
      if(now!==previousValues.get(k))wtAnimateValue(el);
    });
  });
}

// One collapsed journal card per date, with separate editable records inside.
// Rendering is non-destructive: legacy duplicates remain in JSON until the user edits them.
const wtExpandedDayGroups=new Set();
function wtEntryWord(n){
  const k=n%10,t=n%100;
  return t>=11&&t<=14?'записей':k===1?'запись':k>=2&&k<=4?'записи':'записей';
}
function wtGroupEntriesByDay(container,list){
  const groups=new Map();
  for(const item of list){
    if(!groups.has(item.date))groups.set(item.date,[]);
    groups.get(item.date).push(item);
  }
  const rowById=new Map(Array.from(container.querySelectorAll(':scope > .swipe-row')).map(row=>[row.dataset.entryId,row]));
  for(const [date,items] of groups){
    if(items.length<2)continue;
    const rows=items.map(item=>rowById.get(item.id)).filter(Boolean);
    if(rows.length<2)continue;
    const dayHasWork=items.some(wtHasWorkingContent);
    const weekend=isWeekend(date),dayName=getDayName(date);
    const minutes=items.reduce((s,e)=>s+getMinutesWorked(e.start,e.end),0);
    const orders=items.reduce((s,e)=>s+(e.hasOrder?Math.max(1,Number(e.orderCount)||1):Math.max(0,Number(e.orderCount)||0)),0);
    const shifts=items.reduce((s,e)=>s+wtOrderShiftTotal(e),0);
    const intervals=items.filter(e=>e.start&&e.end&&getMinutesWorked(e.start,e.end)>0)
      .map(e=>`${e.start} – ${e.end}`);
    // A group is also a regular swipe card. Its drag deletes the entire day;
    // nested swipe cards delete only the selected record.
    const group=document.createElement('div');
    group.className='swipe-row wt-day-group'+(!dayHasWork?' wt-day-group-off':'');
    group.dataset.date=date;
    group.dataset.entryId='day:'+date;
    group.insertAdjacentHTML('afterbegin','<div class="swipe-back" aria-hidden="true">Удалить</div>');
    const card=document.createElement('div');
    card.className='day-card'+(weekend?' is-weekend':'')+(!dayHasWork?' is-day-off':'');
    if(dayHasWork)wtSetEarningsColor(card,wtSumEarnings(items));
    group.appendChild(card);
    const head=document.createElement('button');
    head.type='button';head.className='wt-day-group-head entry-summary';
    const opened=wtExpandedDayGroups.has(date);
    head.setAttribute('aria-expanded',String(opened));
    head.setAttribute('aria-label',`Записи за ${formatDisplayDate(date)}. ${items.length} ${wtEntryWord(items.length)}. ${opened?'Свернуть':'Раскрыть'}.`);
    head.innerHTML=`
      <div class="entry-summary-main"><div class="entry-summary-date">
        <span class="day-badge ${weekend||!dayHasWork?'weekend-day':''}">${escapeHtml(dayName)}</span>
        <span class="day-date-text">${escapeHtml(formatDisplayDate(date))}</span>
      </div><span class="wt-history-disclosure"><span class="wt-history-tier-name">${dayHasWork?(WT_TIER_LABELS[wtEarningsTier(wtSumEarnings(items))]||'Обычный'):'Выходной'}</span><span class="entry-summary-caret" aria-hidden="true"><i></i></span></span></div>
      ${intervals.length?`<div class="wt-card-time-top wt-group-time-top">${intervals.map(value=>`<span class="wt-card-time-value">${escapeHtml(value)}</span>`).join('')}</div>`:''}
      <div class="entry-summary-metrics ${!dayHasWork?'wt-day-off-metrics':''}">
        ${!dayHasWork?'<span class="entry-chip wt-day-off-label">выходной</span>':`
        ${wtSumEarnings(items)>0?`<span class="entry-chip earnings">${wtMoneyEntriesMarkup(items)}</span>`:''}
        ${minutes>0?`<span class="entry-chip hours">${escapeHtml(formatHM(minutes))}</span>`:''}
        ${orders>0?`<span class="entry-chip orders">${orders} ${wtOrderWord(orders)}</span>`:''}
        ${settings.orderShiftsEnabled!==false&&shifts>0?`<span class="entry-chip order-shifts">${shifts} ${wtShiftWord(shifts)}</span>`:''}`}
        <span class="entry-chip wt-group-count">${items.length} ${wtEntryWord(items.length)}</span>
      </div>`;
    const body=document.createElement('div');
    body.className='wt-day-group-body';body.hidden=!opened;
    body.id='wt-day-details-'+date;head.setAttribute('aria-controls',body.id);
    const inner=document.createElement('div');inner.className='wt-day-group-inner';body.appendChild(inner);
    container.insertBefore(group,rows[0]);
    card.append(head,body);
    const perKindCount=new Map();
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
          `Запись ${index+1} за ${formatDisplayDate(date)}. ${heading}. Раскрыть или свернуть. Для удаления смахните влево.`);
      }
      inner.appendChild(row);
    }
    head.addEventListener('click',()=>{
      const open=!wtExpandedDayGroups.has(date);
      if(open)wtExpandedDayGroups.add(date);else wtExpandedDayGroups.delete(date);
      head.setAttribute('aria-expanded',String(open));
      head.setAttribute('aria-label',`Записи за ${formatDisplayDate(date)}. ${items.length} ${wtEntryWord(items.length)}. ${open?'Свернуть':'Раскрыть'}.`);
      wtSetVisible(body,open,{duration:280});
    });
  }
}

function renderMain() {
  wtRenderRevision++;
  const container = $('daysListContainer');
  const previousValues=wtCaptureCardValues(container);
  const monthFilter = $('monthFilterSelect').value;
  container.replaceChildren();
  const list = activeEntries()
    .filter(e => monthFilter === 'all' || (e.date && e.date.startsWith(monthFilter)))
    .sort((a,b) => {
      const dates=(b.date||'').localeCompare(a.date||'');
      if(dates)return dates;
      const at=wtTimedInterval(a),bt=wtTimedInterval(b);
      if(at&&bt)return at.from-bt.from || at.to-bt.to || (a.createdAt||0)-(b.createdAt||0);
      if(at)return -1;
      if(bt)return 1;
      return (a.createdAt||0)-(b.createdAt||0);
    });
  let sumMin=0,sumOrders=0,sumOrderShifts=0;
  let detailIndex=0;
  const datesWithOrders=new Set();

  if(!list.length) container.innerHTML='<div class="empty-state">Пока нет записей за этот период.<br>Добавь первую смену или заказ выше.</div>';

  // If at least one entry contains hours or orders, the whole date is a workday.
  const datesWithWork=new Set(list.filter(e=>
    getMinutesWorked(e.start,e.end)>0 || (Number(e.orderCount)||((e.hasOrder)?1:0))>0
  ).map(e=>e.date));
  for(const item of list) {
    const min=getMinutesWorked(item.start,item.end);
    sumMin+=min;
    const ordCnt=Number(item.orderCount)||(item.hasOrder?1:0);
    if(item.hasOrder||ordCnt>0){sumOrders+=ordCnt;datesWithOrders.add(item.date);}
    const shiftsPerOrder=wtOrderShiftsPerOrder(item);
    const shiftQty=wtOrderShiftTotal(item);
    sumOrderShifts+=shiftQty;
    const weekend=isWeekend(item.date), dayOff=!datesWithWork.has(item.date);
    const dayName=getDayName(item.date);
    const isExpanded=expandedEntryIds.has(item.id);
    const swipeRow=document.createElement('div');
    swipeRow.className='swipe-row'+(dayOff?' wt-day-off':'');
    swipeRow.dataset.entryId=item.id;
    swipeRow.innerHTML='<div class="swipe-back" aria-hidden="true">Удалить</div>';
    const card=document.createElement('div');
    card.className='day-card'+(weekend?' is-weekend':'')+(dayOff?' is-day-off':'');
    if(!dayOff)wtSetEarningsColor(card,wtEntryEarnings(item));
    const summary=document.createElement('button');
    summary.className='entry-summary';summary.type='button';
    summary.setAttribute('aria-expanded',String(isExpanded));
    summary.setAttribute('aria-label','Запись за '+formatDisplayDate(item.date)+'. '+(item.start&&item.end?item.start+'–'+item.end+'. ':'')+(isExpanded?'Свернуть':'Раскрыть')+'. Для удаления смахни влево.');
    const timeLabel = item.start&&item.end ? item.start+' – '+item.end : 'Без времени';
    summary.innerHTML=`
      <div class="entry-summary-main"><div class="entry-summary-date">
        <span class="day-badge ${weekend||dayOff?'weekend-day':''}">${escapeHtml(dayName)}</span>
        <span class="day-date-text">${escapeHtml(formatDisplayDate(item.date))}</span>
      </div><span class="wt-history-disclosure"><span class="wt-history-tier-name">${dayOff?'Выходной':(WT_TIER_LABELS[wtEarningsTier(wtEntryEarnings(item))]||'Обычный')}</span><span class="entry-summary-caret" aria-hidden="true"><i></i></span></span></div>
      ${item.start&&item.end?`<div class="wt-card-time-top"><span class="wt-card-time-value">${escapeHtml(timeLabel)}</span></div>`:''}
      <div class="entry-summary-metrics ${dayOff?'wt-day-off-metrics':''}">
        ${dayOff?'<span class="entry-chip wt-day-off-label">выходной</span>':`
        ${wtEntryEarnings(item)>0?`<span class="entry-chip earnings">${wtMoneyEntryMarkup(item)}</span>`:''}
        ${min>0?`<span class="entry-chip hours">${escapeHtml(formatHM(min))}</span>`:''}
        ${item.hasOrder||ordCnt>0?`<span class="entry-chip orders">${ordCnt} ${wtOrderWord(ordCnt)}</span>`:''}
        ${settings.orderShiftsEnabled!==false&&shiftQty?`<span class="entry-chip order-shifts">${shiftQty} ${wtShiftWord(shiftQty)}</span>`:''}`}
      </div>
      ${item.notes&&!dayOff&&item.notes.trim().toLowerCase()!=='выходной'?'<div class="entry-summary-note">'+escapeHtml(item.notes)+'</div>':''}`;
    card.appendChild(summary);
    const details=document.createElement('div');
    details.className='entry-details';details.hidden=!isExpanded;
    details.id='wt-entry-details-'+detailIndex++;
    summary.setAttribute('aria-controls',details.id);
    const hasTime = Boolean(item.start || item.end);
    const hasOrders = Boolean(item.hasOrder || ordCnt>0);
    const todayClass = !dayOff && item.date===formatDateLocal(new Date()) ? ' is-today' : '';
    details.innerHTML=`
      <div class="entry-details-inner${dayOff?'':' wt-work-fields'}">
      <div class="date-stepper date-stepper-entry journal-nav${todayClass}">
        <button type="button" class="date-stepper-btn" data-entry-day="${escapeHtml(item.id)}" data-day-delta="-1" aria-label="На день раньше">−</button>
        <label class="date-stepper-center${todayClass}" aria-label="Изменить дату записи">
          <span class="date-stepper-date">${escapeHtml(formatCompactDate(item.date))}</span>
          <span class="date-stepper-weekday${todayClass}">${escapeHtml(dayOff ? formatFullWeekday(item.date) : wtRelativeDateLabel(item.date))}</span>
          <input type="date" value="${escapeHtml(item.date)}" data-date-input="${escapeHtml(item.id)}" aria-label="Дата записи">
        </label>
        <button type="button" class="date-stepper-btn" data-entry-day="${escapeHtml(item.id)}" data-day-delta="1" aria-label="На день позже">+</button>
      </div>
      <div class="entry-edit-switches" role="group" aria-label="Параметры записи">
        <label class="entry-edit-toggle">
          <span class="ios-switch"><input type="checkbox" data-entry-track-time="${escapeHtml(item.id)}" aria-label="Время записи" ${hasTime?'checked':''}><span class="slider"></span></span>
          <span>Время</span>
        </label>
        <label class="entry-edit-toggle">
          <span class="ios-switch"><input type="checkbox" data-entry-track-order="${escapeHtml(item.id)}" aria-label="Заказ записи" ${hasOrders?'checked':''}><span class="slider"></span></span>
          <span>Заказ</span>
        </label>
      </div>
      <div class="entry-edit-time-fields">
        <div class="wt-entry-time-part" ${hasTime?'':'hidden'}><div class="entry-edit-step-row">
          <label class="field-label">Начало</label>
          <div class="time-stepper">
            <button type="button" class="time-stepper-btn" data-step-id="${escapeHtml(item.id)}" data-step-field="start" data-minute-delta="-30" aria-label="Начало на 30 минут раньше">−</button>
            <input type="time" value="${escapeHtml(item.start||'')}" data-field="start" data-id="${escapeHtml(item.id)}" aria-label="Начало смены">
            <button type="button" class="time-stepper-btn" data-step-id="${escapeHtml(item.id)}" data-step-field="start" data-minute-delta="30" aria-label="Начало на 30 минут позже">+</button>
          </div>
        </div></div>
        <div class="wt-entry-time-part" ${hasTime?'':'hidden'}><div class="entry-edit-step-row">
          <label class="field-label">Конец</label>
          <div class="time-stepper">
            <button type="button" class="time-stepper-btn" data-step-id="${escapeHtml(item.id)}" data-step-field="end" data-minute-delta="-30" aria-label="Конец на 30 минут раньше">−</button>
            <input type="time" value="${escapeHtml(item.end||'')}" data-field="end" data-id="${escapeHtml(item.id)}" aria-label="Конец смены">
            <button type="button" class="time-stepper-btn" data-step-id="${escapeHtml(item.id)}" data-step-field="end" data-minute-delta="30" aria-label="Конец на 30 минут позже">+</button>
          </div>
        </div></div>
      </div>
      <div class="entry-edit-order-row entry-edit-step-row" ${hasOrders?'':'hidden'}>
        <label class="field-label">Заказы</label>
        <div class="counter-wrap">
          <button type="button" class="counter-btn" data-entry-qty="${escapeHtml(item.id)}" data-qty-delta="-1" aria-label="На один заказ меньше">−</button>
          <input type="number" class="counter-input" min="1" inputmode="numeric" value="${ordCnt||1}" data-field="orderCount" data-id="${escapeHtml(item.id)}" aria-label="Количество заказов">
          <button type="button" class="counter-btn" data-entry-qty="${escapeHtml(item.id)}" data-qty-delta="1" aria-label="На один заказ больше">+</button>
        </div>
      </div>
      ${settings.orderShiftsEnabled!==false?`
      <div class="entry-edit-order-shift-row entry-edit-step-row" ${hasOrders?'':'hidden'}>
        <label class="field-label">Смены</label>
        <div class="counter-wrap">
          <button type="button" class="counter-btn" data-entry-order-shifts-qty="${escapeHtml(item.id)}" data-shift-delta="-1" aria-label="На одну смену на заказ меньше">−</button>
          <input type="number" class="counter-input" min="1" inputmode="numeric" value="${shiftsPerOrder}" data-field="orderShiftCount" data-id="${escapeHtml(item.id)}" aria-label="Количество смен на один заказ">
          <button type="button" class="counter-btn" data-entry-order-shifts-qty="${escapeHtml(item.id)}" data-shift-delta="1" aria-label="На одну смену на заказ больше">+</button>
        </div>
      </div>`:''}
      <input type="text" class="note-inline-input entry-edit-description" placeholder="Описание" value="${escapeHtml(item.notes||'')}" data-field="notes" data-id="${escapeHtml(item.id)}" aria-label="Описание">
      </div>
      `;
    card.appendChild(details);
    summary.addEventListener('click',()=>{
      if(expandedEntryIds.has(item.id))expandedEntryIds.delete(item.id);
      else expandedEntryIds.add(item.id);
      const expanded=expandedEntryIds.has(item.id);
      // Анимируем только содержимое; ручка привязана к заголовку и не пересчитывается.
      if(!expanded && details.querySelector('.wt-date-conflict')){
        setEntryDate(details.querySelector('[data-date-input]'),item.date);
      }
      wtSetEntryDetailsVisible(details,expanded);
      summary.setAttribute('aria-expanded',String(expanded));
      summary.setAttribute('aria-label','Запись за '+formatDisplayDate(item.date)+'. '+(expanded?'Свернуть':'Раскрыть')+'. Для удаления смахни влево.');
    });
    swipeRow.appendChild(card);container.appendChild(swipeRow);
  }
  wtGroupEntriesByDay(container,list);
  wtSetupCompactSwipe(container);
  wtPrepareButtons(container);
  container.querySelectorAll('input[data-field]').forEach(el=>el.addEventListener('change',e=>handleFieldChange(e.target.dataset.id,e.target.dataset.field,e.target.value)));
  container.querySelectorAll('[data-step-id]').forEach(btn=>btn.addEventListener('click',()=>adjustEntryTime(btn.dataset.stepId,btn.dataset.stepField,Number(btn.dataset.minuteDelta))));
  container.querySelectorAll('[data-entry-day]').forEach(btn=>btn.addEventListener('click',()=>adjustEntryDate(btn)));
  container.querySelectorAll('[data-date-input]').forEach(input=>input.addEventListener('change',()=>setEntryDate(input,input.value)));
  container.querySelectorAll('[data-toggle-order]').forEach(el=>el.addEventListener('click',()=>handleToggleOrder(el.dataset.toggleOrder)));
  container.querySelectorAll('[data-entry-track-time]').forEach(el=>el.addEventListener('change',()=>toggleEntryTime(el.dataset.entryTrackTime,el.checked)));
  container.querySelectorAll('[data-entry-track-order]').forEach(el=>el.addEventListener('change',()=>setEntryOrder(el.dataset.entryTrackOrder,el.checked)));
  container.querySelectorAll('[data-entry-qty]').forEach(el=>el.addEventListener('click',()=>adjustEntryQty(el.dataset.entryQty,Number(el.dataset.qtyDelta))));
  container.querySelectorAll('[data-entry-order-shifts-qty]').forEach(el=>el.addEventListener('click',()=>adjustEntryOrderShifts(el.dataset.entryOrderShiftsQty,Number(el.dataset.shiftDelta))));
  container.querySelectorAll('[data-clear-time]').forEach(el=>el.addEventListener('click',()=>handleClearEntryTime(el.dataset.clearTime)));
  wtInitializeValueFields(container);
  wtAnimateCardChanges(container,previousValues);
  // Main dashboard metrics follow the same calendar period as the salary tile,
  // independent of the journal's month filter.
  wtUpdateDashboardPeriodMetrics();
  wtUpdateSalarySummary(sumMin);
  wtUpdateSelectedDateRarity();
  if(currentView==='periods')wtRenderCurrentPeriod();
}

async function handleFieldChange(id, field, rawValue) {
  const entry = entries.find((e) => e.id === id);
  if (!entry) return;
  if(['start','end'].includes(field)){
    const candidate={...entry,[field]:rawValue};
    const conflict=wtTimeConflict(candidate,id);
    if(conflict){
      // Recreate the original value in both native and mirrored inputs.
      renderMain();
      wtShowEntryTimeError(id,conflict);
      return;
    }
  }

  if (field === 'orderCount') {
    const n = Math.max(1, Math.floor(Number(rawValue) || 1));
    entry.orderCount = n;
    entry.orderDraftCount = n;
    entry.hasOrder = true;
  } else if (field==='orderShiftCount') {
    entry.orderShiftCount=Math.max(1,Math.floor(Number(rawValue)||1));
    entry.hasOrderShifts=true;
    entry.hasOrder=true;
  } else {
    entry[field] = rawValue;
  }
  entry.updatedAt = Date.now();

  const ok = await persistEntry(entry);
  if (!ok) showToast('Не удалось сохранить изменение. Проверьте место в хранилище и сделайте бэкап.', 'error');
  renderMain();
}

async function toggleEntryTime(id,enabled) {
  const entry=entries.find(e=>e.id===id&&!e.deletedAt);
  if(!entry)return;
  if(enabled){
    const start=entry.start||settings.defaultStart||'09:00';
    const end=entry.end||settings.defaultEnd||'18:00';
    const conflict=wtTimeConflict({...entry,start,end},id);
    if(conflict){
      renderMain();
      wtShowEntryTimeError(id,conflict);
      return;
    }
    entry.start=start;
    entry.end=end;
  }else{
    entry.start='';entry.end='';
  }
  entry.updatedAt=Date.now();
  const field=wtFindActiveEntryEditor(id)?.querySelector('.entry-edit-time-fields');
  if(field && enabled){
    field.querySelector('[data-field="start"]')?.setAttribute('value',entry.start);
    field.querySelector('[data-field="end"]')?.setAttribute('value',entry.end);
    const startField=field.querySelector('[data-field="start"]');
    const endField=field.querySelector('[data-field="end"]');
    if(startField)startField.value=entry.start;
    if(endField)endField.value=entry.end;
  }
  const rows=field?.querySelectorAll(':scope > .wt-entry-time-part');
  const motion=wtRevealStack(rows?.[0],rows?.[1],enabled);
  await Promise.all([persistEntry(entry),motion]);
  renderMain();
}
async function setEntryOrder(id,enabled) {
  const entry=entries.find(e=>e.id===id&&!e.deletedAt);
  if(!entry)return;
  if(enabled){
    entry.orderCount=Math.max(1,Math.floor(Number(entry.orderCount)||Number(entry.orderDraftCount)||1));
    entry.orderDraftCount=entry.orderCount;
  }else{
    entry.orderDraftCount=Math.max(1,Math.floor(Number(entry.orderCount)||Number(entry.orderDraftCount)||1));
    entry.orderCount=0; // off means no payment and no order statistics
  }
  entry.hasOrder=enabled;
  entry.updatedAt=Date.now();
  const details=wtFindActiveEntryEditor(id);
  const orderRow=details?.querySelector('.entry-edit-order-row');
  const shiftsRow=details?.querySelector('.entry-edit-order-shift-row');
  if(enabled){
    const qty=orderRow?.querySelector('[data-field="orderCount"]');
    if(qty)qty.value=entry.orderCount;
  }
  const motion=wtRevealStack(orderRow,shiftsRow,enabled,enabled&&settings.orderShiftsEnabled!==false);
  await Promise.all([persistEntry(entry),motion]);
  renderMain();
}
async function adjustEntryOrderShifts(id,delta){
  const entry=entries.find(e=>e.id===id&&!e.deletedAt);
  if(!entry||settings.orderShiftsEnabled===false||!entry.hasOrder)return;
  const previous=Math.max(1,Math.floor(Number(entry.orderShiftCount)||1));
  const next=Math.max(1,previous+delta);
  if(next===previous)return;
  entry.orderShiftCount=next;
  entry.updatedAt=Date.now();
  await persistEntry(entry);
  renderMain();
}

async function adjustEntryQty(id,delta) {
  const entry=entries.find(e=>e.id===id&&!e.deletedAt);
  if(!entry)return;
  const next=Math.max(1,(Number(entry.orderCount)||1)+delta);
  if(next===entry.orderCount)return;
  entry.hasOrder=true;entry.orderCount=next;entry.orderDraftCount=next;entry.updatedAt=Date.now();
  await persistEntry(entry);
  renderMain();
}

async function handleClearEntryTime(id) {
  const entry = entries.find((e) => e.id === id);
  if (!entry) return;
  entry.start = '';
  entry.end = '';
  entry.updatedAt = Date.now();
  const ok = await persistEntry(entry);
  if (!ok) showToast('Не удалось сохранить изменение. Сделайте JSON-бэкап.', 'error');
  renderMain();
}

async function handleToggleOrder(id) {
  const entry = entries.find((e) => e.id === id);
  if (!entry) return;
  entry.hasOrder = !entry.hasOrder;
  if(entry.hasOrder){
    entry.orderCount=Math.max(1,Math.floor(Number(entry.orderCount)||Number(entry.orderDraftCount)||1));
    entry.orderDraftCount=entry.orderCount;
  }else{
    entry.orderDraftCount=Math.max(1,Math.floor(Number(entry.orderCount)||Number(entry.orderDraftCount)||1));
    entry.orderCount=0;
  }
  entry.updatedAt = Date.now();
  await persistEntry(entry);
  renderMain();
}

// ---------- Корзина (мягкое удаление) ----------

async function handleSoftDelete(id) {
  if (typeof id==='string' && id.startsWith('day:')) {
    const date=id.slice(4);
    const toDelete=activeEntries().filter(e=>e.date===date);
    if(!toDelete.length)return;
    const now=Date.now();
    for(const entry of toDelete){
      entry.deletedAt=now;
      entry.updatedAt=now;
      expandedEntryIds.delete(entry.id);
    }
    const results=await Promise.all(toDelete.map(entry=>persistEntry(entry)));
    if(results.some(ok=>!ok)){
      showToast('Не удалось сохранить удаление. Сохрани резервную копию JSON.','error');
    }
    wtExpandedDayGroups.delete(date);
    updateMonthFilterOptions();renderMain();
    if(currentView==='periods')wtRenderCurrentPeriod();
    showUndoDelete(toDelete.map(e=>e.id));
    return;
  }
  const entry=entries.find(e=>e.id===id);
  if(!entry||entry.deletedAt)return;
  entry.deletedAt=Date.now();entry.updatedAt=Date.now();
  expandedEntryIds.delete(id);
  await persistEntry(entry);
  updateMonthFilterOptions();renderMain();
  if(currentView==='periods')wtRenderCurrentPeriod();
  showUndoDelete(id);
}

function restoreFromTrash(id) {
  const entry = entries.find((e) => e.id === id);
  if (!entry) return;
  entry.deletedAt = null;
  entry.updatedAt = Date.now();
  persistEntry(entry).then(() => {
    updateMonthFilterOptions();
    renderMain();
    showTrashSheet();
  });
}

function hardDeleteFromTrash(id) {
  showConfirm({
    title: 'Удалить окончательно?',
    text: 'Запись будет удалена без возможности восстановления.',
    confirmLabel: 'Удалить навсегда',
    danger: true,
    onConfirm: async () => {
      entries = entries.filter((e) => e.id !== id);
      try {
        await deleteEntryHard(id);
        wtMarkFileDirty();
        mirrorSave(entries);
      } catch (e) {
        showToast('Не удалось удалить запись из хранилища.', 'error');
      }
      showTrashSheet();
    }
  });
}

function emptyEntireTrash(){
  const ids=trashEntries().map(e=>e.id);
  if(!ids.length)return;
  showConfirm({
    title:'Очистить всю корзину?',
    text:`${ids.length} записей будут удалены навсегда. Отменить это действие нельзя.`,
    confirmLabel:`Удалить все (${ids.length})`,
    danger:true,
    onConfirm:async()=>{
      let removed=0;
      hideUndoDelete();
      // Удаляем только те записи, которые удалось удалить из основного хранилища.
      for(const id of ids){
        try{
          await deleteEntryHard(id);
          entries=entries.filter(e=>e.id!==id);
          removed++;
        }catch(e){console.error('Не удалось очистить корзину',e);}
      }
      if(removed){
        mirrorSave(entries);
        wtMarkFileDirty();
        renderAll();
      }
      showTrashSheet();
      showNotice(removed===ids.length?`Корзина очищена · ${removed}`:`Удалено ${removed} из ${ids.length}`,removed===ids.length?'success':'warning');
    }
  });
}

function showTrashSheet() {
  const trash = trashEntries().sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  const itemsHtml = trash.length === 0
    ? '<div class="trash-empty"><span class="trash-empty-icon">✓</span><strong>Корзина пуста</strong><span>Удалённых записей нет</span></div>'
    : trash.map(e => {
      const minutes=getMinutesWorked(e.start,e.end);
      const orders=Number(e.orderCount)||(e.hasOrder?1:0);
      const details=[minutes?formatHM(minutes):'',orders?orders+' зак.':''].filter(Boolean).join(' · ');
      return `<div class="trash-entry">
        <div class="trash-entry-main">
          <strong>${escapeHtml(formatDisplayDate(e.date))} <span>${escapeHtml(getDayName(e.date))}</span></strong>
          <div class="trash-entry-meta">${escapeHtml(e.notes || details || 'Без описания')}</div>
          ${e.notes&&details?`<div class="trash-entry-extra">${escapeHtml(details)}</div>`:''}
        </div>
        <div class="trash-entry-actions">
          <button type="button" data-restore="${escapeHtml(e.id)}" class="trash-action-restore" aria-label="Восстановить запись">Вернуть</button>
          <button type="button" data-hard-delete="${escapeHtml(e.id)}" class="trash-action-delete" aria-label="Удалить запись навсегда">×</button>
        </div>
      </div>`;
    }).join('');
  overlay.innerHTML = `
    <div class="modal-content trash-sheet" role="dialog" aria-modal="true" aria-label="Корзина">
      <div class="trash-header">
        <div class="trash-headline"><div class="trash-overline">УДАЛЁННЫЕ ЗАПИСИ</div><div class="trash-heading">Корзина <span>${trash.length}</span></div></div>
        <button type="button" id="trashCloseBtn" class="trash-close" aria-label="Закрыть">×</button>
        ${trash.length?`<button type="button" class="trash-clear-all" id="trashClearAllBtn">Очистить всё</button>`:''}
      </div>
      <div class="trash-list">${itemsHtml}</div>
      ${trash.length?'<div class="trash-footer">Удалённые записи не учитываются в статистике</div>':''}
    </div>`;
  wtPresentSheet(overlay);
  overlay.querySelectorAll('[data-restore]').forEach(b=>b.addEventListener('click',()=>restoreFromTrash(b.dataset.restore)));
  overlay.querySelectorAll('[data-hard-delete]').forEach(b=>b.addEventListener('click',()=>hardDeleteFromTrash(b.dataset.hardDelete)));
  overlay.querySelector('#trashClearAllBtn')?.addEventListener('click',emptyEntireTrash);
  overlay.querySelector('#trashCloseBtn').addEventListener('click',closeSheet);
  overlay.addEventListener('click',e=>{if(e.target===overlay)closeSheet();});
}

