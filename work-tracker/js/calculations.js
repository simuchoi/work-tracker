"use strict";

// ===== Расчёты (calc.js) =====
// calc.js
// Чистые функции расчётов и валидации. Никакого обращения к DOM и хранилищу —
// благодаря этому модуль можно тестировать и в Node (node --test), и в браузере.

const SCHEMA_VERSION = 2;

/** Генерация уникального идентификатора записи с фолбэком для старых браузеров. */
function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function parseTimeToMinutes(t) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(t ?? '').trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/** Количество отработанных минут между start и end (HH:MM), с учётом перехода через полночь. */
function getMinutesWorked(start, end) {
  if (!start || !end) return 0;
  const sm = parseTimeToMinutes(start);
  const em = parseTimeToMinutes(end);
  if (sm === null || em === null) return 0;
  let diff = em - sm;
  if (diff < 0) diff += 24 * 60;
  return diff > 0 ? diff : 0;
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

// Доход: время × почасовая ставка + оплачиваемые заказы/смены × стоимость заказа.
// Ставка за заказ общая. Когда включены «Смены в заказах», каждая смена
// внутри заказа считается одной оплачиваемой единицей, а не дополнительным заказом.
function wtConfiguredHourlyRate(preferences = settings){
  const rate=Number(preferences.hourlyRate);
  return Number.isFinite(rate)&&rate>0 ? Math.min(rate,10000000) : 0;
}
function wtConfiguredOrderPrice(preferences = settings){
  const price=Number(preferences.orderPrice);
  return Number.isFinite(price)&&price>0 ? Math.min(price,10000000) : 0;
}
function wtHourlyRate(){
  return settings.hourlyRateEnabled === false ? 0 : wtConfiguredHourlyRate();
}
function wtOrderPrice(){
  return settings.hourlyRateEnabled === false ? 0 : wtConfiguredOrderPrice();
}
function wtHasCompensation(){
  return wtHourlyRate()>0 || wtOrderPrice()>0;
}
function wtEntryOrderCount(item){
  if(!item?.hasOrder && !(Number(item?.orderCount)>0))return 0;
  return Math.max(1,Math.floor(Number(item.orderCount)||1));
}
function wtPaidOrderUnits(orderCount,orderShiftCount){
  return settings.orderShiftsEnabled===false ? Math.max(0,orderCount||0) : Math.max(0,orderShiftCount||0);
}
// 5.03: per-entry immutable compensation terms; edits to duration/quantity use the original terms.
function wtCompensationSnapshot(preferences = settings) {
  return {
    hourlyRate: wtConfiguredHourlyRate(preferences),
    orderPrice: wtConfiguredOrderPrice(preferences),
    currency: Object.hasOwn(WT_CURRENCY_SYMBOLS, preferences.currency) ? preferences.currency : 'RUB',
    orderShiftsEnabled: preferences.orderShiftsEnabled !== false
  };
}
function wtEntryCompensation(item){return item?.compensation || wtCompensationSnapshot();}
function wtEntryEarnings(item){
  const c=wtEntryCompensation(item);
  const minutes=getMinutesWorked(item.start,item.end);
  const orders=wtEntryOrderCount(item);
  const shifts=wtOrderShiftTotal(item);
  const units=c.orderShiftsEnabled===false?orders:shifts;
  return Math.round((minutes*(Number(c.hourlyRate)||0)/60+units*(Number(c.orderPrice)||0))*100)/100;
}
function wtSumEarnings(list){return Math.round(list.reduce((sum,item)=>sum+wtEntryEarnings(item),0)*100)/100;}
function wtEarningsByCurrency(list){
  const totals=new Map();
  for(const item of list){
    const currency=wtEntryCompensation(item).currency||'RUB';
    totals.set(currency,(totals.get(currency)||0)+wtEntryEarnings(item));
  }
  return [...totals].filter(([,amount])=>Math.abs(amount)>0.0001);
}
function wtFormatEarningsByCurrency(list){
  const totals=wtEarningsByCurrency(list);
  return totals.length?totals.map(([currency,amount])=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(amount)+'\u00a0'+(WT_CURRENCY_SYMBOLS[currency]||currency)).join(' + '):'0 '+wtCurrencySymbol();
}
function wtMoneyEntryMarkup(item){return escapeHtml(wtFormatEarningsByCurrency([item]));}
function wtMoneyEntriesMarkup(list){return escapeHtml(wtFormatEarningsByCurrency(list));}
function wtEarningsAmount(minutes,orderCount=0,orderShiftCount=0){
  const hours=Math.max(0,minutes||0)*wtHourlyRate()/60;
  const orders=wtPaidOrderUnits(orderCount,orderShiftCount)*wtOrderPrice();
  return Math.round((hours+orders)*100)/100;
}
const WT_CURRENCY_SYMBOLS={RUB:'₽',USD:'$',EUR:'€',KZT:'₸',BYN:'Br',AMD:'֏'};
function wtCurrencySymbol(){return WT_CURRENCY_SYMBOLS[settings.currency]||'₽';}
function wtMoney(minutes,orderCount=0,orderShiftCount=0){
  const amount=wtEarningsAmount(minutes,orderCount,orderShiftCount);
  return new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(amount)+' '+wtCurrencySymbol();
}
// Amount stays regular-weight; only the currency glyph gets a bold weight.
function wtMoneyMarkup(minutes,orderCount=0,orderShiftCount=0){
  const money=wtMoney(minutes,orderCount,orderShiftCount);
  const symbol=wtCurrencySymbol();
  const amount=money.slice(0,-symbol.length);
  return escapeHtml(amount)+'<b class="wt-currency-glyph">'+escapeHtml(symbol)+'</b>';
}

function formatDisplayDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  return `${d}.${m}.${y}`;
}

const DAY_NAMES = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

/** Разбор YYYY-MM-DD в локальные компоненты без сдвигов часового пояса (без toISOString!). */
function parseDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return dt;
}

function formatDateLocal(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysLocal(dateStr, days) {
  const dt = parseDate(dateStr);
  if (!dt) return dateStr;
  dt.setDate(dt.getDate() + days);
  return formatDateLocal(dt);
}

function getDayName(dateStr) {
  const dt = parseDate(dateStr);
  if (!dt) return '';
  return DAY_NAMES[dt.getDay()];
}

function isWeekend(dateStr) {
  const name = getDayName(dateStr);
  return name === 'Сб' || name === 'Вс';
}

/** ISO-8601 номер недели и ISO-год (может отличаться от календарного года для 29-31 дек. и 1-3 янв.). */
function getIsoWeek(dateStr) {
  const dt = parseDate(dateStr);
  if (!dt) return { isoYear: 0, isoWeek: 0 };
  const target = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  const dayNr = (target.getDay() + 6) % 7; // Пн=0 ... Вс=6
  target.setDate(target.getDate() - dayNr + 3); // переходим на четверг этой ISO-недели
  const firstThursday = new Date(target.getFullYear(), 0, 4);
  const firstDayNr = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - firstDayNr + 3);
  const diffWeeks = Math.round((target - firstThursday) / (7 * 24 * 3600 * 1000));
  return { isoYear: target.getFullYear(), isoWeek: diffWeeks + 1 };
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

/**
 * Агрегация по ISO-неделям, месяцам, годам или всему времени. kind: week | month | year | all.
 * Записи из корзины (deletedAt !== null) в сводки не включаются.
 */
function aggregate(entries, kind) {
  const groups = new Map();
  for (const item of entries) {
    if (item.deletedAt) continue;
    if (!item.date) continue;
    let key, meta;
    if (kind === 'week') {
      const { isoYear, isoWeek } = getIsoWeek(item.date);
      key = `${isoYear}-W${String(isoWeek).padStart(2, '0')}`;
      meta = { isoYear, isoWeek };
    } else if (kind === 'year') {
      key = item.date.slice(0, 4);
      meta = { year: key };
    } else if (kind === 'all') {
      key = 'all';
      meta = {};
    } else {
      key = item.date.substring(0, 7);
      meta = { month: key };
    }
    if (!groups.has(key)) {
      groups.set(key, { key, ...meta, dates: [], minutes: 0, orders: 0, shifts: 0, orderShifts: 0 });
    }
    const g = groups.get(key);
    const min = getMinutesWorked(item.start, item.end);
    if (min > 0) {
      g.shifts += 1;
      g.minutes += min;
    }
    const ord = Number(item.orderCount) || (item.hasOrder ? 1 : 0);
    if (item.hasOrder || ord > 0) g.orders += ord;
    g.orderShifts+=wtOrderShiftTotal(item);
    (g.earningEntries??=[]).push(item);
    g.dates.push(item.date);
  }
  return [...groups.values()].sort((a, b) => b.key.localeCompare(a.key));
}

