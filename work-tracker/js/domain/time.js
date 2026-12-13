"use strict";

const MINUTES_PER_DAY = 24 * 60;
const DAY_NAMES = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

/** @param {string} t */
function parseTimeToMinutes(t) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(t ?? '').trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/** Количество отработанных минут между start и end (HH:MM), с учётом перехода через полночь.
 * @param {string} start @param {string} end */
function getMinutesWorked(start, end) {
  if (!start || !end) return 0;
  const sm = parseTimeToMinutes(start);
  const em = parseTimeToMinutes(end);
  if (sm === null || em === null) return 0;
  let diff = em - sm;
  if (diff < 0) diff += MINUTES_PER_DAY;
  return diff > 0 ? diff : 0;
}

/** @param {string} dateStr */
function parseDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return dt;
}

/** @param {Date} dt */
function formatDateLocal(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** @param {string} dateStr @param {number} days */
function addDaysLocal(dateStr, days) {
  const dt = parseDate(dateStr);
  if (!dt) return dateStr;
  dt.setDate(dt.getDate() + days);
  return formatDateLocal(dt);
}

/** @param {string} dateStr */
function getDayName(dateStr) {
  const dt = parseDate(dateStr);
  if (!dt) return '';
  return DAY_NAMES[dt.getDay()];
}

/** @param {string} dateStr */
function isWeekend(dateStr) {
  const name = getDayName(dateStr);
  return name === 'Сб' || name === 'Вс';
}

/** ISO-8601 номер недели и ISO-год (может отличаться от календарного года для 29-31 дек. и 1-3 янв.).
 * @param {string} dateStr */
function getIsoWeek(dateStr) {
  const dt = parseDate(dateStr);
  if (!dt) return { isoYear: 0, isoWeek: 0 };
  const target = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  const dayNr = (target.getDay() + 6) % 7; // Пн=0 ... Вс=6
  target.setDate(target.getDate() - dayNr + 3); // переходим на четверг этой ISO-недели
  const firstThursday = new Date(target.getFullYear(), 0, 4);
  const firstDayNr = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - firstDayNr + 3);
  const diffWeeks = Math.round((target.getTime() - firstThursday.getTime()) / (7 * 24 * 3600 * 1000));
  return { isoYear: target.getFullYear(), isoWeek: diffWeeks + 1 };
}

/** @param {number} minutes */
function clockTime(minutes) {
  const value = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0');
}

/** @param {string} value @param {number} direction @param {string} fallback */
function shiftTime(value, direction, fallback) {
  const minutes = parseTimeToMinutes(value) ?? parseTimeToMinutes(fallback) ?? Number(parseTimeToMinutes(DEFAULT_START));
  return clockTime(minutes + direction * TIME_STEP);
}

/** @param {string} date */
function dayStartMinutes(date) {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 60000;
}

/** @typedef {Pick<WorkEntry, 'date' | 'start' | 'end'>} Shift */
/** @param {Shift} item */
function wtTimedInterval(item) {
  if (!item.date || !item.start || !item.end) return null;
  const start = parseTimeToMinutes(item.start);
  const duration = getMinutesWorked(item.start, item.end);
  if (start === null || !duration) return null;
  const from = dayStartMinutes(item.date) + start;
  return { from, to: from + duration };
}

/** @param {WorkEntry[]} items @param {string} date */
function wtNextShiftSuggestion(items, date) {
  if (!parseDate(date)) return null;
  const origin = dayStartMinutes(date);
  let latest = 0;
  for (const item of items) {
    if (item.date !== date || item.deletedAt) continue;
    const interval = wtTimedInterval(item);
    if (interval) latest = Math.max(latest, interval.to - origin);
  }
  if (!latest) return null;
  if (latest >= MINUTES_PER_DAY) return { available: false };
  return { available: true, start: clockTime(latest), end: clockTime(latest + 60) };
}

/** @param {WorkEntry[]} items @param {Shift} candidate @param {string | null} [ignoreId] */
function wtTimeConflict(items, candidate, ignoreId = null){
  if(!candidate.start && !candidate.end)return null;
  if(!candidate.start || !candidate.end)return {message:'Укажи начало и конец смены'};
  if(candidate.start===candidate.end)return {message:'Начало и конец не должны совпадать'};
  const proposed=wtTimedInterval(candidate);
  if(!proposed)return {message:'Проверь дату и время смены'};
  for(const other of items){
    if(other.deletedAt || other.id === ignoreId)continue;
    const occupied=wtTimedInterval(other);
    if(occupied && proposed.from<occupied.to && occupied.from<proposed.to){
      return {message:'Время пересекается',other};
    }
  }
  return null;
}
