"use strict";

/** Генерация уникального идентификатора записи с фолбэком для старых браузеров. */
function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function formatHM(minutes) {
  const min = Math.max(0, Math.round(minutes || 0));
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}ч ${String(m).padStart(2, '0')}м`;
}

function formatDec(minutes) {
  const min = Math.max(0, minutes || 0);
  return (min / 60).toFixed(2);
}

const moneyNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

function formatMoney(amount, currency) {
  return moneyNumber.format(amount) + '\u00a0' + (WT_CURRENCY_SYMBOLS[currency] || currency);
}

function formatTotals(money) {
  return money.length ? money.map(([currency, amount]) => formatMoney(amount, currency)).join(' + ') : '0 ' + wtCurrencySymbol();
}

function wtCurrencySymbol() {
  return WT_CURRENCY_SYMBOLS[tracker.settings.currency] || WT_CURRENCY_SYMBOLS.RUB;
}

const MONTH_NAMES = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

function formatDisplayDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  return `${d}.${m}.${y}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function csvEscapeCell(value) {
  const str = String(value ?? '');
  if (/[";\n\r]/.test(str)) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

/** Построение CSV (UTF-8 с BOM, разделитель ";" для русской локали Excel) из списка записей. */
function buildCsv(entries) {
  const header = ['Дата', 'День', 'ISO-неделя', 'Начало', 'Конец', 'Отработано (ЧЧ:ММ)', 'Десятичные часы', 'Был заказ', 'Кол-во заказов', 'Смен на заказ', 'Всего смен в заказах', 'Примечание'];
  const rows = [header];
  const sorted = [...entries].filter((e) => !e.deletedAt).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  for (const i of sorted) {
    const min = getMinutesWorked(i.start, i.end);
    const { isoWeek } = getIsoWeek(i.date);
    rows.push([
      i.date || '',
      getDayName(i.date),
      String(isoWeek),
      i.start || '',
      i.end || '',
      formatHM(min),
      formatDec(min),
      i.hasOrder ? 'Да' : 'Нет',
      String(i.orderCount || 0),
      String(i.hasOrder?wtOrderShiftsPerOrder(i):0),
      String(wtOrderShiftTotal(i)),
      i.notes || ''
    ]);
  }
  const csvBody = rows.map((r) => r.map(csvEscapeCell).join(';')).join('\r\n');
  return '\uFEFF' + csvBody;
}

function quantityWord(n, one, few, many) {
  const last = n % 10, pair = n % 100;
  if (pair >= 11 && pair <= 14) return many;
  return last === 1 ? one : last >= 2 && last <= 4 ? few : many;
}

function wtQuantity(n, one, few, many) {
  return n + ' ' + quantityWord(n, one, few, many);
}

function wtEntryWord(n) { return quantityWord(n, 'запись', 'записи', 'записей'); }
function wtShiftWord(n) { return quantityWord(n, 'смена', 'смены', 'смен'); }
function wtOrderWord(n) { return quantityWord(n, 'заказ', 'заказа', 'заказов'); }
