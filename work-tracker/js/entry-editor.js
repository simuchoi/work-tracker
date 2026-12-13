"use strict";

function mountEntryEditor(details, item, { dayOff = false, period = false } = {}) {
  if (details.firstElementChild) return;
  const id = escapeHtml(item.id);
  const ordCnt = wtEntryOrderCount(item);
  const shiftsPerOrder = wtOrderShiftsPerOrder(item);
  const hasTime = Boolean(item.start || item.end);
  const hasOrders = Boolean(item.hasOrder || ordCnt>0);
  const todayClass = !period && !dayOff && item.date===formatDateLocal(new Date()) ? ' is-today' : '';
  const timeRow = (field, label) => `
      <div class="wt-entry-time-part" ${hasTime?'':'hidden'}><div class="entry-edit-step-row">
        <label class="field-label">${label}</label>
        <div class="time-stepper">
          <button type="button" class="time-stepper-btn" data-step-id="${id}" data-step-field="${field}" data-time-direction="-1" aria-label="${label} на ${TIME_STEP} минут раньше">−</button>
          <input type="time" value="${escapeHtml(item[field]||'')}" data-field="${field}" data-id="${id}" aria-label="${label} смены">
          <button type="button" class="time-stepper-btn" data-step-id="${id}" data-step-field="${field}" data-time-direction="1" aria-label="${label} на ${TIME_STEP} минут позже">+</button>
        </div>
      </div></div>`;
  details.innerHTML=`
    <div class="entry-details-inner${dayOff?'':' wt-work-fields'}">
    <div class="date-stepper date-stepper-entry journal-nav${todayClass}">
      <button type="button" class="date-stepper-btn" data-entry-day="${id}" data-day-delta="-1" aria-label="На день раньше">−</button>
      <label class="date-stepper-center${todayClass}" aria-label="Изменить дату записи">
        <span class="date-stepper-date">${escapeHtml(formatCompactDate(item.date))}</span>
        <span class="date-stepper-weekday${todayClass}">${escapeHtml(dayOff ? formatFullWeekday(item.date) : wtRelativeDateLabel(item.date))}</span>
        <input type="date" value="${escapeHtml(item.date)}" data-date-input="${id}" aria-label="Дата записи">
      </label>
      <button type="button" class="date-stepper-btn" data-entry-day="${id}" data-day-delta="1" aria-label="На день позже">+</button>
    </div>
    <div class="entry-edit-switches" role="group" aria-label="Параметры записи">
      <label class="entry-edit-toggle">
        <span class="ios-switch"><input type="checkbox" data-entry-track-time="${id}" aria-label="Время записи" ${hasTime?'checked':''}><span class="slider"></span></span>
        <span>Время</span>
      </label>
      <label class="entry-edit-toggle">
        <span class="ios-switch"><input type="checkbox" data-entry-track-order="${id}" aria-label="Заказ записи" ${hasOrders?'checked':''}><span class="slider"></span></span>
        <span>Заказ</span>
      </label>
    </div>
    <div class="entry-edit-time-fields">
      ${timeRow('start', 'Начало')}
      ${timeRow('end', 'Конец')}
    </div>
    <div class="entry-edit-order-row entry-edit-step-row" ${hasOrders?'':'hidden'}>
      <label class="field-label">Заказы</label>
      <div class="counter-wrap">
        <button type="button" class="counter-btn" data-entry-qty="${id}" data-qty-delta="-1" aria-label="На один заказ меньше">−</button>
        <input type="number" class="counter-input" min="1" inputmode="numeric" value="${ordCnt||1}" data-field="orderCount" data-id="${id}" aria-label="Количество заказов">
        <button type="button" class="counter-btn" data-entry-qty="${id}" data-qty-delta="1" aria-label="На один заказ больше">+</button>
      </div>
    </div>
    ${tracker.settings.orderShiftsEnabled!==false?`
    <div class="entry-edit-order-shift-row entry-edit-step-row" ${hasOrders?'':'hidden'}>
      <label class="field-label">Смены</label>
      <div class="counter-wrap">
        <button type="button" class="counter-btn" data-entry-order-shifts-qty="${id}" data-shift-delta="-1" aria-label="На одну смену на заказ меньше">−</button>
        <input type="number" class="counter-input" min="1" inputmode="numeric" value="${shiftsPerOrder}" data-field="orderShiftCount" data-id="${id}" aria-label="Количество смен на один заказ">
        <button type="button" class="counter-btn" data-entry-order-shifts-qty="${id}" data-shift-delta="1" aria-label="На одну смену на заказ больше">+</button>
      </div>
    </div>`:''}
    <input type="text" class="note-inline-input entry-edit-description" placeholder="Описание" value="${escapeHtml(item.notes||'')}" data-field="notes" data-id="${id}" aria-label="Описание">
    </div>
    `;
  bindEntryControls(details);
  wtPrepareButtons(details);
}

function bindEntryControls(root) {
  root.querySelectorAll('input[data-field]').forEach(el=>el.addEventListener('change',()=>handleFieldChange(el.dataset.id,el.dataset.field,el.value)));
  root.querySelectorAll('[data-step-id]').forEach(btn=>btn.addEventListener('click',()=>adjustEntryTime(btn.dataset.stepId,btn.dataset.stepField,Number(btn.dataset.timeDirection))));
  root.querySelectorAll('[data-entry-day]').forEach(btn=>btn.addEventListener('click',()=>adjustEntryDate(btn)));
  root.querySelectorAll('[data-date-input]').forEach(input=>input.addEventListener('change',()=>setEntryDate(input,input.value)));
  root.querySelectorAll('[data-entry-track-time]').forEach(input=>input.addEventListener('change',()=>toggleEntryTime(input.dataset.entryTrackTime,input.checked)));
  root.querySelectorAll('[data-entry-track-order]').forEach(input=>input.addEventListener('change',()=>setEntryOrder(input.dataset.entryTrackOrder,input.checked)));
  root.querySelectorAll('[data-entry-qty]').forEach(btn=>btn.addEventListener('click',()=>adjustEntryQty(btn.dataset.entryQty,Number(btn.dataset.qtyDelta))));
  root.querySelectorAll('[data-entry-order-shifts-qty]').forEach(btn=>btn.addEventListener('click',()=>adjustEntryOrderShifts(btn.dataset.entryOrderShiftsQty,Number(btn.dataset.shiftDelta))));
}
