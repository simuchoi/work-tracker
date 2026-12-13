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

function wtEntryEarnings(item) {
  return entryPay(item, item.compensation ?? wtCompensationSnapshot(tracker.settings));
}

function wtSumEarnings(list) {
  return Math.round(list.reduce((sum, item) => sum + wtEntryEarnings(item), 0) * 100) / 100;
}

function wtEarningsByCurrency(list) {
  const totals = new Map();
  for (const item of list) {
    const terms = item.compensation ?? wtCompensationSnapshot(tracker.settings);
    totals.set(terms.currency, (totals.get(terms.currency) || 0) + entryPay(item, terms));
  }
  return [...totals].filter(([, amount]) => Math.abs(amount) > 0.0001);
}

function wtFormatEarningsByCurrency(list){
  const totals=wtEarningsByCurrency(list);
  return totals.length?totals.map(([currency,amount])=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(amount)+'\u00a0'+(WT_CURRENCY_SYMBOLS[currency]||currency)).join(' + '):'0 '+wtCurrencySymbol();
}
function wtMoneyEntryMarkup(item){return escapeHtml(wtFormatEarningsByCurrency([item]));}
function wtMoneyEntriesMarkup(list){return escapeHtml(wtFormatEarningsByCurrency(list));}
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

/** Проверка и нормализация одной записи при импорте/миграции. */
function validateEntry(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Запись не является объектом' };
  if (typeof raw.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date) || !parseDate(raw.date)) {
    return { ok: false, error: 'Некорректная или отсутствующая дата' };
  }
  if (raw.schemaVersion != null && ![1, SCHEMA_VERSION].includes(raw.schemaVersion)) {
    return { ok: false, error: 'Неизвестная версия записи' };
  }
  if ((raw.id != null && typeof raw.id !== 'string') ||
      (raw.notes != null && typeof raw.notes !== 'string') ||
      ['hasOrder', 'hasOrderShifts'].some(key => raw[key] != null && typeof raw[key] !== 'boolean')) {
    return { ok: false, error: 'Повреждены поля записи' };
  }
  const times = [raw.start ?? '', raw.end ?? ''];
  if (times.some(t => typeof t !== 'string' || (t !== '' && parseTimeToMinutes(t) === null))) {
    return { ok: false, error: 'Некорректное время смены' };
  }
  const [start, end] = times.map(t => t ? t.trim().padStart(5, '0') : '');
  if (Boolean(start) !== Boolean(end) || (start && start === end)) {
    return { ok: false, error: 'Проверьте начало и конец смены' };
  }
  for (const key of ['orderCount', 'orderDraftCount', 'orderShiftCount', 'createdAt', 'updatedAt', 'deletedAt']) {
    const n = raw[key];
    if (n == null) continue;
    const value = typeof n === 'string' && /^\d+$/.test(n) ? Number(n) : n;
    if (!Number.isSafeInteger(value) || value < 0) {
      return { ok: false, error: 'Некорректное значение ' + key };
    }
  }
  const terms = raw.compensation;
  if (terms != null) {
    const validRates = [terms.hourlyRate, terms.orderPrice].every(rate => {
      const value = typeof rate === 'string' && rate.trim() ? Number(rate) : rate;
      return Number.isFinite(value) && value >= 0;
    });
    if (!validRates ||
        (terms.orderShiftsEnabled != null && typeof terms.orderShiftsEnabled !== 'boolean') ||
        (terms.currency != null && !Object.hasOwn(WT_CURRENCY_SYMBOLS, terms.currency))) {
      return { ok: false, error: 'Повреждены условия оплаты' };
    }
  }
  const notes = typeof raw.notes === 'string' ? raw.notes : '';
  const orderCountNum = Number(raw.orderCount);
  const orderCount = Number.isFinite(orderCountNum) ? Math.max(0, Math.floor(orderCountNum)) : 0;
  const hasOrder = Boolean(raw.hasOrder) || orderCount > 0;
  const draftCount=Number(raw.orderDraftCount);
  const orderDraftCount=Number.isFinite(draftCount)&&draftCount>=1
    ? Math.floor(draftCount) : (orderCount>0?orderCount:1);
  const rawShiftCount=Number(raw.orderShiftCount);
  const hasOrderShifts=typeof raw.hasOrderShifts==='boolean' ? raw.hasOrderShifts : (Number.isFinite(rawShiftCount)&&rawShiftCount>0);
  const orderShiftCount=(Number.isFinite(rawShiftCount)&&rawShiftCount>0) ? Math.max(1,Math.floor(rawShiftCount)) : (hasOrderShifts ? 1 : 0);
  const now = Date.now();
  const entry = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : generateId(),
    schemaVersion: SCHEMA_VERSION,
    date: raw.date,
    start,
    end,
    hasOrder,
    orderCount: hasOrder ? (orderCount || 1) : 0,
    // Draft quantity is not payable when the order switch is off.
    orderDraftCount,
    hasOrderShifts,
    orderShiftCount,
    notes,
    compensation: terms ? {
      hourlyRate: Number(terms.hourlyRate),
      orderPrice: Number(terms.orderPrice),
      currency: terms.currency ?? 'RUB',
      orderShiftsEnabled: terms.orderShiftsEnabled !== false
    } : null,
    createdAt: Number(raw.createdAt ?? now),
    updatedAt: Number(raw.updatedAt ?? now),
    deletedAt: raw.deletedAt == null ? null : Number(raw.deletedAt)
  };
  return { ok: true, entry };
}

/** Миграция записи старой схемы (без доп. полей) к текущей. Возвращает null при явном мусоре. */
function migrateEntry(raw) {
  const res = validateEntry(raw);
  return res.ok ? res.entry : null;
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
