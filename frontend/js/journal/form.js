"use strict";

function refreshDateAtMidnight() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  setTimeout(() => {
    updateNewDateLabel();
    refreshDateAtMidnight();
  }, next - now);
}

function bindEntryForm() {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateNewDateLabel();
  });
  window.addEventListener('focus', updateNewDateLabel);
  refreshDateAtMidnight();
  $('newHasOrder').addEventListener('change', updateOrderToggleUi);
  // Normalize only on commit. Clearing a draft must not disable orders.
  for (const id of ['newOrderCount', 'newOrderShiftCount']) {
    const input = $(id);
    input.addEventListener('change', () => {
      input.value = String(Math.max(1, Math.floor(Number(input.value) || 1)));
      syncValue(input);
    });
  }
  $('shiftMinusBtn').addEventListener('click', () => adjustOrderShifts(-1));
  $('shiftPlusBtn').addEventListener('click', () => adjustOrderShifts(1));
  $('newTrackTime').addEventListener('change', updateNewTimeUi);
  $('newDate').addEventListener('change', () => changeNewDate(0));
  $('datePrevBtn').addEventListener('click', () => changeNewDate(-1));
  $('dateNextBtn').addEventListener('click', () => changeNewDate(1));
  document.querySelectorAll('[data-new-time]').forEach(btn => {
    btn.setAttribute('aria-label', btn.getAttribute('aria-label') + ' на ' + TIME_STEP + ' минут');
    btn.addEventListener('click', () => adjustNewTime(btn.dataset.newTime, Number(btn.dataset.timeDirection)));
  });
  $('qtyMinusBtn').addEventListener('click', () => adjustQty(-1));
  $('qtyPlusBtn').addEventListener('click', () => adjustQty(1));
  $('addEntryBtn').addEventListener('click', handleAddEntry);
}

function updateNewDateLabel(){
  const date=$('newDate').value;
  const isToday=date===formatDateLocal(new Date());
  setText('newDateText',formatCompactDate(date));
  const relative=wtRelativeDateLabel(date);
  const parsed = parseDate(date);
  const weekday = parsed ? ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'][parsed.getDay()] : '';
  setText('newDateWeekday',weekday?relative+' · '+weekday:relative);
  $('newDateWeekday').classList.toggle('is-today',isToday);
  document.querySelector('.new-entry-card .date-stepper-center')?.classList.toggle('is-today',isToday);
  document.querySelector('.new-entry-card .date-stepper')?.classList.toggle('is-today',isToday);
  wtUpdateSelectedDateRarity();
}

function changeNewDate(delta) {
  wtClearAddConfirmation();
  if (delta) {
    const input = $('newDate');
    input.value = addDaysLocal(input.value || formatDateLocal(new Date()), delta);
  }
  updateNewDateLabel();
  wtAutofillNextShiftForDate();
  wtUpdateSalarySummary();
}

function wtAutofillNextShiftForDate() {
  if(!$('newTrackTime')?.checked)return;
  const suggestion=wtNextShiftSuggestion(tracker.entries, $('newDate').value);
  // A date without earlier shifts starts from the configured default times.
  // Reset both fields to avoid carrying a suggestion from a different date.
  $('newStart').value=!suggestion?(tracker.settings.defaultStart || DEFAULT_START):(suggestion.available?suggestion.start:'');
  $('newEnd').value=!suggestion?(tracker.settings.defaultEnd || DEFAULT_END):(suggestion.available?suggestion.end:'');
  syncValue($('newStart'));
  syncValue($('newEnd'));
}

function resetAddForm(nextDate,{keepMode=false}={}) {
  const oldTrackTime=keepMode?$('newTrackTime').checked:null;
  const oldHasOrder=keepMode?$('newHasOrder').checked:null;
  $('newDate').value = nextDate || formatDateLocal(new Date());
  updateNewDateLabel();
  $('newTrackTime').checked = keepMode?oldTrackTime:tracker.settings.defaultTrackTime !== false;
  $('newStart').value = $('newTrackTime').checked ? tracker.settings.defaultStart : '';
  $('newEnd').value = $('newTrackTime').checked ? tracker.settings.defaultEnd : '';
  $('newNotes').value = '';
  $('newHasOrder').checked = keepMode?oldHasOrder:tracker.settings.defaultHasOrder;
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
  $('newStart').disabled = !useTime;
  $('newEnd').disabled = !useTime;
  if (!useTime) {
    $('newStart').value = '';
    $('newEnd').value = '';
  } else {
    if (!$('newStart').value) $('newStart').value = tracker.settings.defaultStart;
    if (!$('newEnd').value) $('newEnd').value = tracker.settings.defaultEnd;
    wtAutofillNextShiftForDate();
  }
  syncValue($('newStart'));
  syncValue($('newEnd'));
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
  input.disabled = !checked;
  syncValue(input);
  updateOrderShiftsUi();
}

function updateOrderShiftsUi(){
  const featureEnabled=tracker.settings.orderShiftsEnabled!==false;
  const orderOn=$('newHasOrder').checked;
  const active=featureEnabled&&orderOn;
  const layout=$('newOrderFieldsReveal');
  const shiftsRow=$('newOrderShiftReveal');
  const previouslyOpen=layout.dataset.wtOrderOpen==='1';
  // Mirror the Time toggle: one stable set of rows and exactly one animated
  // outer height. Never animate Shifts and the parent simultaneously.
  if(orderOn){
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
  syncValue($('newOrderShiftCount'));
}

function adjustNewTime(id,delta) {
  const input=$(id);
  if(!input || input.disabled)return;
  const prev=input.value;
  input.value=shiftTime(input.value,delta,id==='newStart'?tracker.settings.defaultStart:tracker.settings.defaultEnd);
  if(input.value!==prev)wtAnimateValue(input);
}

function adjustQty(delta) {
  const input = $('newOrderCount');
  const prev=input.value;
  // Minimum one order; only the dedicated switch disables the mode.
  const val = Math.max(1, (Number(input.value) || 1) + delta);
  input.value = val;
  updateOrderToggleUi();
  if(input.value!==prev){
    if(document.activeElement===input)input.blur();
    wtAnimateValue(input);
  }
}

function adjustOrderShifts(delta){
  const input=$('newOrderShiftCount');
  if(!input||input.disabled)return;
  const previous=input.value;
  const next=Math.max(1,Math.floor(Number(input.value)||1)+delta);
  input.value=String(next);
  if(previous!==input.value)wtAnimateValue(input);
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
  const conflict=wtTimeConflict(tracker.entries, draft);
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
  const existing=reuseId?tracker.entries.find(e=>e.id===reuseId&&!e.deletedAt):null;
  const entry={
    ...(existing||{}),
    id:existing?.id||generateId(),
    schemaVersion:SCHEMA_VERSION,
    ...draft,
    compensation:existing?.compensation||wtCompensationSnapshot(tracker.settings),
    hasOrderShifts:draft.hasOrder,
    createdAt:existing?.createdAt||now,
    updatedAt:now,
    deletedAt:null
  };
  if(existing)Object.assign(existing,entry);
  else tracker.entries.push(entry);
  const ok=await persistEntry(entry);
  if(!ok){
    if (await getStorageMode() === 'memory') {
      resetAddForm(dateVal, { keepMode: true });
      renderAll();
      showToast('Запись осталась в памяти. Сохрани копию JSON до закрытия страницы.', 'error');
      return;
    }
    showToast('Не удалось сохранить запись. Проверь хранилище и повтори попытку.', 'error');
    return;
  }else{
    wtShowAddConfirmation();
  }
  // A second shift opens the date group; no new duplicate day header appears.
  tracker.expandedDays.add(dateVal);
  updateMonthFilterOptions();
  renderMain(dateVal);
  if(ok){
    const added=Array.from(document.querySelectorAll('#daysListContainer .swipe-row'))
      .find(row=>row.dataset.entryId===entry.id);
    if(added&&!wtShouldReduceMotion())added.classList.add('wt-just-added');
  }
  resetAddForm(dateVal,{keepMode:true});
  maybeShowBackupReminder();
}

// Do not open the description keyboard on the first
// touch of a scrolling gesture. A true tap still focuses the native input.
(function wtGuardDescriptionDuringScroll(){
  const input=document.getElementById('newNotes');
  const guard=input?.parentElement?.querySelector('.wt-description-touch-guard');
  if(!input||!guard)return;
  let gesture=null;
  const movedTooFar=(x,y)=>gesture && (
    Math.hypot(x-gesture.x,y-gesture.y)>9 ||
    Math.abs(window.scrollY-gesture.scrollY)>4 ||
    gesture.moved
  );
  guard.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='touch'&&event.pointerType!=='pen'){
      input.focus({preventScroll:true});
      return;
    }
    gesture={id:event.pointerId,x:event.clientX,y:event.clientY,
      scrollY:window.scrollY,moved:false};
  },{passive:true});
  guard.addEventListener('pointermove',event=>{
    if(gesture?.id===event.pointerId&&movedTooFar(event.clientX,event.clientY)){
      gesture.moved=true;
    }
  },{passive:true});
  guard.addEventListener('pointercancel',()=>{gesture=null;},{passive:true});
  guard.addEventListener('pointerup',event=>{
    if(!gesture||gesture.id!==event.pointerId)return;
    const shouldFocus=!movedTooFar(event.clientX,event.clientY);
    gesture=null;
    if(shouldFocus){
      try{input.focus({preventScroll:true});}
      catch(_){input.focus();}
    }
  },{passive:true});
  // The guard never owns an activation: keep synthetic click from bubbling
  // into card gestures after a touch sequence.
  guard.addEventListener('click',event=>{
    event.preventDefault();
    event.stopPropagation();
  });
})();
