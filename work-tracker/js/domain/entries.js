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

/** @param {WorkEntry} item @param {Compensation} fallback */
function entryMetrics(item, fallback) {
  const terms = item.compensation ?? fallback;
  const minutes = getMinutesWorked(item.start, item.end);
  const orders = wtEntryOrderCount(item);
  const orderShifts = orders * wtOrderShiftsPerOrder(item);
  const units = terms.orderShiftsEnabled === false ? orders : orderShifts;
  const earnings = Math.round((minutes * terms.hourlyRate / 60 + units * terms.orderPrice) * 100) / 100;
  return { minutes, orders, orderShifts, earnings, currency: terms.currency };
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

/** @param {WorkEntry[]} items @param {Compensation} preferences */
function entryTotals(items, preferences) {
  let minutes = 0, orders = 0, orderShifts = 0;
  const orderDates = new Set(), workMonths = new Set();
  /** @type {Map<Currency, number>} */
  const amounts = new Map();
  const fallback = wtCompensationSnapshot(preferences);
  for (const item of items) {
    const row = entryMetrics(item, fallback);
    if (row.orders) orderDates.add(item.date);
    if (row.orders || row.minutes) workMonths.add(item.date.slice(0, 7));
    minutes += row.minutes;
    orders += row.orders;
    orderShifts += row.orderShifts;
    amounts.set(row.currency, (amounts.get(row.currency) || 0) + row.earnings);
  }
  const money = [...amounts].filter(([, amount]) => amount > 0);
  return { minutes, orders, orderShifts, orderDays: orderDates.size, workMonths: workMonths.size, money };
}
