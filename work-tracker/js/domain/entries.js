"use strict";

/** @param {string | number} value */
function limitRate(value) {
  const rate = Number(value);
  return Number.isFinite(rate) ? Math.min(MAX_RATE, Math.max(0, rate)) : 0;
}

/** @param {string} value */
function parseRateInput(value) {
  return Math.round(limitRate(value.replace(',', '.')) * 100) / 100;
}

/** @param {Compensation} preferences @returns {Compensation} */
function wtCompensationSnapshot(preferences) {
  return {
    hourlyRate: limitRate(preferences.hourlyRate),
    orderPrice: limitRate(preferences.orderPrice),
    currency: Object.hasOwn(WT_CURRENCY_SYMBOLS, preferences.currency) ? preferences.currency : 'RUB',
    orderShiftsEnabled: preferences.orderShiftsEnabled !== false
  };
}

/** @param {WorkEntry} item */
function wtEntryOrderCount(item) {
  if (!item.hasOrder && !(item.orderCount > 0)) return 0;
  return Math.max(1, Math.floor(Number(item.orderCount) || 1));
}

/** @param {WorkEntry} item */
function wtOrderShiftsPerOrder(item) {
  return Math.max(1, Math.floor(Number(item.orderShiftCount) || 1));
}

/** @param {WorkEntry} item */
function wtOrderShiftTotal(item) {
  return wtEntryOrderCount(item) * wtOrderShiftsPerOrder(item);
}

/** @param {WorkEntry} item @param {Compensation} terms */
function entryPay(item, terms) {
  const minutes = getMinutesWorked(item.start, item.end);
  const units = terms.orderShiftsEnabled === false ? wtEntryOrderCount(item) : wtOrderShiftTotal(item);
  return Math.round((minutes * terms.hourlyRate / 60 + units * terms.orderPrice) * 100) / 100;
}

/** @param {WorkEntry} item */
function wtHasWorkingContent(item) {
  return getMinutesWorked(item.start, item.end) > 0 || wtEntryOrderCount(item) > 0;
}

/** @param {WorkEntry} item */
function wtIsPlainDayOff(item) {
  const notes = (item.notes || '').trim().toLowerCase();
  return !wtHasWorkingContent(item) && (!notes || notes === 'выходной');
}

/** @param {WorkEntry} item */
function wtEntrySignature(item) {
  const orders = wtEntryOrderCount(item);
  return JSON.stringify([item.start || '', item.end || '', orders,
    orders ? wtOrderShiftsPerOrder(item) : 0, (item.notes || '').trim()]);
}

/** @param {WorkEntry[]} items */
function entryTotals(items) {
  let minutes = 0, orders = 0, orderShifts = 0;
  const orderDates = new Set();
  for (const item of items) {
    minutes += getMinutesWorked(item.start, item.end);
    const count = wtEntryOrderCount(item);
    if (count) orderDates.add(item.date);
    orders += count;
    orderShifts += count * wtOrderShiftsPerOrder(item);
  }
  return { minutes, orders, orderShifts, orderDays: orderDates.size };
}
