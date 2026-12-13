"use strict";

/** @param {number} minutes */
function formatHM(minutes) {
  const min = Math.max(0, Math.round(minutes || 0));
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}ч ${String(m).padStart(2, '0')}м`;
}

/** @param {number} minutes */
function formatDec(minutes) {
  const min = Math.max(0, minutes || 0);
  return (min / 60).toFixed(2);
}

const moneyNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

/** @param {number} amount @param {Currency} currency */
function formatMoney(amount, currency) {
  return moneyNumber.format(amount) + '\u00a0' + (WT_CURRENCY_SYMBOLS[currency] || currency);
}

/** @param {ReturnType<typeof entryTotals>["money"]} money */
function formatTotals(money) {
  return money.length ? money.map(([currency, amount]) => formatMoney(amount, currency)).join(' + ') : '0 ' + wtCurrencySymbol();
}

function wtCurrencySymbol() {
  return WT_CURRENCY_SYMBOLS[tracker.settings.currency] || WT_CURRENCY_SYMBOLS.RUB;
}

const MONTH_NAMES = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

/** @param {string} dateStr */
function formatDisplayDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  return `${d}.${m}.${y}`;
}

/** @param {unknown} str */
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** @param {unknown} value */
function csvEscapeCell(value) {
  const str = String(value ?? '');
  if (/[";\n\r]/.test(str)) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

/** Построение CSV (UTF-8 с BOM, разделитель ";" для русской локали Excel) из списка записей. */
/** @param {WorkEntry[]} entries */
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

/** @param {number} n @param {string} one @param {string} few @param {string} many */
function quantityWord(n, one, few, many) {
  const last = n % 10, pair = n % 100;
  if (pair >= 11 && pair <= 14) return many;
  return last === 1 ? one : last >= 2 && last <= 4 ? few : many;
}

/** @param {number} n @param {string} one @param {string} few @param {string} many */
function wtQuantity(n, one, few, many) {
  return n + ' ' + quantityWord(n, one, few, many);
}

/** @param {number} n */
function wtEntryWord(n) { return quantityWord(n, 'запись', 'записи', 'записей'); }
/** @param {number} n */
function wtShiftWord(n) { return quantityWord(n, 'смена', 'смены', 'смен'); }
/** @param {number} n */
function wtOrderWord(n) { return quantityWord(n, 'заказ', 'заказа', 'заказов'); }

const weekdayFormat = new Intl.DateTimeFormat('ru-RU', { weekday: 'long' });
const compactFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

/** @param {string} dateStr */
function formatFullWeekday(dateStr) {
  const d=parseDate(dateStr);
  if(!d)return '—';
  return weekdayFormat.format(d);
}
/** @param {string} dateStr */
function formatCompactDate(dateStr) {
  const d=parseDate(dateStr);
  if(!d)return 'Выберите дату';
  return compactFormat.format(d).replace(/ г\.$/,'');
}
// Относительная дата по календарным дням, без ошибок перехода на летнее время.
// Склонение для количественных дат. Сначала проверяем календарные месяцы,
// затем точные недели, иначе показываем дни (без приближённых 30 дней/месяц).
/** @param {Date} d */
function wtCalendarDayStamp(d){return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate());}
/** @param {Date} d @param {number} count */
function wtMonthShiftClamped(d,count){
  const year=d.getFullYear(),month=d.getMonth()+count,day=d.getDate();
  const last=new Date(year,month+1,0).getDate();
  return new Date(year,month,Math.min(day,last));
}
// Небольшие, последовательные единицы: дни < 7, недели < 28,
// далее месяцы и остаток в неделях. Вторая и последующие месячные
// границы берутся по реальному календарю — без раннего округления.
/** @param {string} dateStr @param {Date} [referenceDate] */
function wtRelativeDateLabel(dateStr, referenceDate){
  const selected=parseDate(dateStr);
  if(!selected)return 'выберите дату';
  const now=(referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime()))?referenceDate:new Date();
  const today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  const daysSigned=Math.round((wtCalendarDayStamp(selected)-wtCalendarDayStamp(today))/86400000);
  /** @type {Record<number, string>} */
  const fixedLabels={0:'сегодня',1:'завтра',2:'послезавтра','-1':'вчера','-2':'позавчера'};
  if(Object.prototype.hasOwnProperty.call(fixedLabels,daysSigned))return fixedLabels[daysSigned];
  const future=daysSigned>0;
  const days=Math.abs(daysSigned);
  const ending=future?'':' назад';
  const prefix=future?'через ':'';
  if(days<7)return prefix+wtQuantity(days,'день','дня','дней')+ending;
  if(days<28)return prefix+wtQuantity(Math.floor(days/7),'неделю','недели','недель')+ending;

  // Расстояние до календарных годовщин от текущей даты в нужную сторону.
  // 28 дней сразу отображаются как 1 месяц, но 2 месяца наступят только
  // после двух полных календарных месяцев (например, не через 42 дня).
  const direction=future?1:-1;
  const monthDifference=Math.abs((selected.getFullYear()-today.getFullYear())*12
    +selected.getMonth()-today.getMonth());
  let wholeMonths=Math.min(monthDifference,12000);
  while(wholeMonths>0 &&
    Math.abs(Math.round((wtCalendarDayStamp(wtMonthShiftClamped(today,direction*wholeMonths))-
      wtCalendarDayStamp(today))/86400000))>days){
    wholeMonths--;
  }
  const months=Math.max(1,wholeMonths);
  const boundary=wholeMonths<=1
    ?28
    :Math.abs(Math.round((wtCalendarDayStamp(wtMonthShiftClamped(today,direction*months))-
       wtCalendarDayStamp(today))/86400000));
  // До очередной календарной годовщины не пишем преждевременно «2 месяца».
  // Число недель внутри месяца не превышает трёх.
  const weeks=Math.min(3,Math.floor(Math.max(0,days-boundary)/7));
  const years=Math.floor(months/12);
  const remainingMonths=months%12;
  // Между частями относительной даты — средняя точка, как перед днём недели:
  // «через 1 год · 1 месяц · 1 неделю · пт».
  const parts=[];
  if(years){
    parts.push(wtQuantity(years,'год','года','лет'));
    if(remainingMonths)parts.push(wtQuantity(remainingMonths,'месяц','месяца','месяцев'));
  }else{
    parts.push(wtQuantity(months,'месяц','месяца','месяцев'));
  }
  if(weeks)parts.push(wtQuantity(weeks,'неделю','недели','недель'));
  const phrase=parts.join(' · ');
  return (prefix+phrase+ending).toLocaleLowerCase('ru-RU');
}
