"use strict";

/** @param {string} badge @param {string} title @param {keyof typeof WT_TIER_LABELS} tier
 * @param {{weekend?:boolean, off?:boolean, period?:boolean}} [options] */
function summaryHeader(badge, title, tier, { weekend = false, off = false, period = false } = {}) {
  const name = off ? 'Выходной' : WT_TIER_LABELS[tier] || WT_TIER_LABELS.gray;
  return `<div class="entry-summary-main"><div class="entry-summary-date">
    <span class="day-badge${weekend ? ' weekend-day' : ''}">${escapeHtml(badge)}</span>
    <span class="day-date-text">${escapeHtml(title)}</span>
  </div><span class="wt-history-disclosure">
    <span class="${period ? 'wt-period-tier-name' : 'wt-history-tier-name'}">${name}</span>
    <span class="entry-summary-caret" aria-hidden="true"><i></i></span>
  </span></div>`;
}

/** @param {ReturnType<typeof entryMetrics> | ReturnType<typeof entryTotals>} metrics
 * @param {{off?:boolean, period?:boolean}} [options] */
function summaryChips(metrics, { off = false, period = false } = {}) {
  if (off) return '<span class="entry-chip wt-day-off-label">выходной</span>';
  const { minutes, orders, orderShifts } = metrics;
  const amount = 'money' in metrics
    ? metrics.money.length && formatTotals(metrics.money)
    : metrics.earnings > 0 && formatMoney(metrics.earnings, metrics.currency);
  const chips = [];
  if (amount) chips.push(`<span class="entry-chip earnings">${escapeHtml(amount)}</span>`);
  if (period || minutes) chips.push(`<span class="entry-chip hours">${formatHM(minutes)}</span>`);
  if (period || orders) chips.push(`<span class="entry-chip orders">${orders} ${wtOrderWord(orders)}</span>`);
  if (tracker.settings.orderShiftsEnabled !== false && orderShifts) {
    chips.push(`<span class="entry-chip order-shifts">${orderShifts} ${wtShiftWord(orderShifts)}</span>`);
  }
  return chips.join('');
}
