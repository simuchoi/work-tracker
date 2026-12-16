"use strict";

function mountEntryEditor(details, item, options) {
  if (details.firstElementChild) return;
  details.innerHTML = entryEditorMarkup(item, details.id, options);
  wtPrepareButtons(details);
  details.addEventListener('change', ({target}) => {
    if (!(target instanceof HTMLInputElement)) return;
    const data = target.dataset;
    if (data.field) handleFieldChange(item.id, data.field, target.value);
    else if (data.dateInput) setEntryDate(target, target.value);
    else if (data.entryTrackTime) toggleEntryTime(item.id, target.checked);
    else if (data.entryTrackOrder) setEntryOrder(item.id, target.checked);
  });
  details.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const data = button.dataset;
    if (data.stepField) adjustEntryTime(item.id, data.stepField, Number(data.timeDirection));
    else if (data.entryDay) adjustEntryDate(button);
    else if (data.entryQty) adjustEntryQty(item.id, Number(data.qtyDelta));
    else if (data.entryOrderShiftsQty) adjustEntryOrderShifts(item.id, Number(data.shiftDelta));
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

async function setEntryDate(input, date){
  const entry=tracker.entries.find(item=>item.id===input.dataset.dateInput && !item.deletedAt);
  if(!entry)return;
  const stepper=input.closest('.date-stepper-entry');
  const inner=stepper.closest('.entry-details-inner');
  inner.querySelector('.wt-date-conflict')?.remove();
  if(!parseDate(date))date=entry.date;
  input.value=date;

  if(date!==entry.date){
    const conflict=wtTimeConflict(tracker.entries, {...entry,date},entry.id);
    if(!conflict){
      const previousDate=entry.date;
      entry.date=date;
      entry.updatedAt=Date.now();
      const filtered=$('monthFilterSelect').value!=='all';
      updateMonthFilterOptions();
      if(filtered)$('monthFilterSelect').value=date.slice(0,7);
      if(activeEntries().some(other=>other.id!==entry.id && other.date===date)){
        tracker.expandedDays.add(date);
      }
      const saving=persistEntry(entry);
      renderMain(previousDate, date);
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

async function adjustEntryTime(id,field,delta){
  const entry=tracker.entries.find(e=>e.id===id&&!e.deletedAt);
  if(!entry || (field!=='start'&&field!=='end'))return;
  const fallback=field==='start'?tracker.settings.defaultStart:tracker.settings.defaultEnd;
  const next=shiftTime(entry[field],delta,fallback);
  await handleFieldChange(id,field,next);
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

function refreshEditedField(entry, field) {
  if (tracker.currentView === 'periods' && renderedReportKey === currentReportKey()) {
    const input = $(REPORTS[tracker.currentPeriod].pane)
      .querySelector(`[data-field="${field}"][data-id="${CSS.escape(entry.id)}"]`);
    const before = input?.getBoundingClientRect();
    if (field === 'notes' || (input && refreshPeriodMetrics(entry, field, input))) {
      if (input && input.value !== String(entry[field])) {
        input.value = entry[field];
        syncValue(input);
      }
      tracker.renderRevision++;
      renderJournalDays([entry.date]);
      if (field !== 'notes') {
        wtUpdateSalarySummary();
        wtUpdateSelectedDateRarity();
      }
      renderedReportKey = currentReportKey();
      restoreEditorPosition(before, () => input);
      return;
    }
  }

  renderAtEditorControl(entry, `[data-field="${field}"]`);
}

function renderAtEditorControl(entry, selector) {
  const findField = () => wtFindActiveEntryEditor(entry.id)?.querySelector(selector);
  const before = findField()?.getBoundingClientRect();
  renderMain(entry.date);
  restoreEditorPosition(before, findField);
}

function restoreEditorPosition(before, findField) {
  if (!before?.height || before.bottom <= 0 || before.top >= innerHeight || wtSheetSession) return;
  const after = findField()?.getBoundingClientRect();
  if (after?.height) window.scrollBy({ top: after.top - before.top, behavior: 'instant' });
}

async function handleFieldChange(id, field, rawValue) {
  const entry = tracker.entries.find((e) => e.id === id);
  if (!entry) return;
  if(['start','end'].includes(field)){
    const candidate={...entry,[field]:rawValue};
    const conflict=wtTimeConflict(tracker.entries, candidate,id);
    if(conflict){
      // Recreate the original value in both native and mirrored inputs.
      renderMain(entry.date);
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
  refreshEditedField(entry, field);
}

// Both toggles share one editor. A superseded sequence must not replace
// the controls while the other sequence is still measuring their heights.
const pendingEditorToggles = new WeakMap();
async function saveEditorToggle(entry, motion) {
  const pending = (pendingEditorToggles.get(entry) || 0) + 1;
  pendingEditorToggles.set(entry, pending);
  try {
    await Promise.all([persistEntry(entry), motion]);
  } finally {
    const remaining = pendingEditorToggles.get(entry) - 1;
    if (remaining) pendingEditorToggles.set(entry, remaining);
    else {
      pendingEditorToggles.delete(entry);
      renderAtEditorControl(entry, '.entry-edit-switches');
    }
  }
}

async function toggleEntryTime(id,enabled) {
  const entry=tracker.entries.find(e=>e.id===id&&!e.deletedAt);
  if(!entry)return;
  if(enabled){
    const start=entry.start||tracker.settings.defaultStart || DEFAULT_START;
    const end=entry.end||tracker.settings.defaultEnd || DEFAULT_END;
    const conflict=wtTimeConflict(tracker.entries, {...entry,start,end},id);
    if(conflict){
      renderMain(entry.date);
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
    for (const input of field.querySelectorAll('input[data-field]')) {
      input.value = entry[input.dataset.field];
      syncValue(input);
    }
  }
  const rows=field?.querySelectorAll(':scope > .wt-entry-time-part');
  const motion=wtRevealStack(rows?.[0],rows?.[1],enabled);
  await saveEditorToggle(entry, motion);
}
async function setEntryOrder(id,enabled) {
  const entry=tracker.entries.find(e=>e.id===id&&!e.deletedAt);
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
    if(qty) {
      qty.value=entry.orderCount;
      syncValue(qty);
    }
  }
  const motion=wtRevealStack(orderRow,shiftsRow,enabled,enabled&&tracker.settings.orderShiftsEnabled!==false);
  await saveEditorToggle(entry, motion);
}
async function adjustEntryOrderShifts(id,delta){
  const entry=tracker.entries.find(e=>e.id===id&&!e.deletedAt);
  if(!entry||tracker.settings.orderShiftsEnabled===false||!entry.hasOrder)return;
  const previous=Math.max(1,Math.floor(Number(entry.orderShiftCount)||1));
  const next=Math.max(1,previous+delta);
  if(next===previous)return;
  entry.orderShiftCount=next;
  entry.updatedAt=Date.now();
  await persistEntry(entry);
  refreshEditedField(entry, 'orderShiftCount');
}

async function adjustEntryQty(id,delta) {
  const entry=tracker.entries.find(e=>e.id===id&&!e.deletedAt);
  if(!entry)return;
  const next=Math.max(1,(Number(entry.orderCount)||1)+delta);
  if(next===entry.orderCount)return;
  entry.hasOrder=true;entry.orderCount=next;entry.orderDraftCount=next;entry.updatedAt=Date.now();
  await persistEntry(entry);
  refreshEditedField(entry, 'orderCount');
}
