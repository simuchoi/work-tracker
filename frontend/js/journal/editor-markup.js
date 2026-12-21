"use strict";

/**
 * @param {WorkEntry} item
 * @param {string} editorId
 * @param {{dayOff?:boolean, period?:boolean}} [options]
 */
function entryEditorMarkup(item, editorId, { dayOff = false, period = false } = {}) {
  const id = escapeHtml(item.id);
  const prefix = escapeHtml(editorId);
  const ordCnt = wtEntryOrderCount(item);
  const shiftsPerOrder = wtOrderShiftsPerOrder(item);
  const hasTime = Boolean(item.start || item.end);
  const hasOrders = Boolean(item.hasOrder || ordCnt>0);
  const todayClass = !period && !dayOff && item.date===formatDateLocal(new Date()) ? ' is-today' : '';
  /** @param {"start"|"end"} field @param {string} label */
  const timeRow = (field, label) => `
      <div class="entry-edit-step-row">
        <label class="field-label" for="${prefix}-${field}">${label}</label>
        <div class="time-stepper">
          <button type="button" class="time-stepper-btn" data-step-id="${id}" data-step-field="${field}" data-time-direction="-1" aria-label="${label} на ${TIME_STEP} минут раньше">−</button>
          <input type="time" id="${prefix}-${field}" value="${escapeHtml(item[field]||'')}" data-field="${field}" data-id="${id}" aria-label="${label} смены">
          <button type="button" class="time-stepper-btn" data-step-id="${id}" data-step-field="${field}" data-time-direction="1" aria-label="${label} на ${TIME_STEP} минут позже">+</button>
        </div>
      </div>`;
  return `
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
    <div class="entry-edit-fields entry-edit-time-fields" ${hasTime?'':'hidden'}>
      ${timeRow('start', 'Начало')}
      ${timeRow('end', 'Конец')}
    </div>
    <div class="entry-edit-fields entry-edit-order-fields" ${hasOrders?'':'hidden'}>
      <div class="entry-edit-order-row entry-edit-step-row">
        <label class="field-label" for="${prefix}-orderCount">Заказы</label>
        <div class="counter-wrap">
          <button type="button" class="counter-btn" data-entry-qty="${id}" data-qty-delta="-1" aria-label="На один заказ меньше">−</button>
          <input type="number" class="counter-input" min="1" inputmode="numeric" id="${prefix}-orderCount" value="${ordCnt||1}" data-field="orderCount" data-id="${id}" aria-label="Количество заказов">
          <button type="button" class="counter-btn" data-entry-qty="${id}" data-qty-delta="1" aria-label="На один заказ больше">+</button>
        </div>
      </div>
      ${tracker.settings.orderShiftsEnabled!==false?`
      <div class="entry-edit-order-shift-row entry-edit-step-row">
        <label class="field-label" for="${prefix}-orderShiftCount">Смены</label>
        <div class="counter-wrap">
          <button type="button" class="counter-btn" data-entry-order-shifts-qty="${id}" data-shift-delta="-1" aria-label="На одну смену на заказ меньше">−</button>
          <input type="number" class="counter-input" min="1" inputmode="numeric" id="${prefix}-orderShiftCount" value="${shiftsPerOrder}" data-field="orderShiftCount" data-id="${id}" aria-label="Количество смен на один заказ">
          <button type="button" class="counter-btn" data-entry-order-shifts-qty="${id}" data-shift-delta="1" aria-label="На одну смену на заказ больше">+</button>
        </div>
      </div>`:''}
    </div>
    <input type="text" class="entry-edit-description" placeholder="Описание" value="${escapeHtml(item.notes||'')}" data-field="notes" data-id="${id}" aria-label="Описание">
    </div>
    `;
}
