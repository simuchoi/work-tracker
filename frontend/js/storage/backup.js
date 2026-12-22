"use strict";

/** Генерация уникального идентификатора записи с фолбэком для старых браузеров. */
function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return value !== null && typeof value === 'object';
}

// JSON exported from Settings and JSON passed to WT SAVE have the same schema.
function wtMakeSnapshot() {
  return {
    app: 'work-tracker',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    count: tracker.entries.length,
    entries: tracker.entries,
    settings: tracker.settings,
    trash: trashEntries().map(entry => entry.id)
  };
}

/** Проверка и нормализация одной записи при импорте/миграции. */
/** @param {unknown} raw @returns {{ok:true, entry:WorkEntry}|{ok:false, error:string}} */
function validateEntry(raw) {
  if (!isRecord(raw)) return { ok: false, error: 'Запись не является объектом' };
  if (typeof raw.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date) || !parseDate(raw.date)) {
    return { ok: false, error: 'Некорректная или отсутствующая дата' };
  }
  if (raw.schemaVersion != null && raw.schemaVersion !== 1 && raw.schemaVersion !== SCHEMA_VERSION) {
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
  const [start, end] = times.map(t => t ? String(t).trim().padStart(5, '0') : '');
  if (Boolean(start) !== Boolean(end) || (start && start === end)) {
    return { ok: false, error: 'Проверьте начало и конец смены' };
  }
  for (const key of ['orderCount', 'orderDraftCount', 'orderShiftCount', 'createdAt', 'updatedAt', 'deletedAt']) {
    const n = raw[key];
    if (n == null) continue;
    const value = typeof n === 'string' && /^\d+$/.test(n) ? Number(n) : n;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
      return { ok: false, error: 'Некорректное значение ' + key };
    }
  }
  const terms = raw.compensation;
  if (terms != null && !isRecord(terms)) return { ok: false, error: 'Повреждены условия оплаты' };
  if (terms != null) {
    const validRates = [terms.hourlyRate, terms.orderPrice].every(rate => {
      const value = typeof rate === 'string' && rate.trim() ? Number(rate) : rate;
      return typeof value === 'number' && Number.isFinite(value) && value >= 0;
    });
    if (!validRates ||
        (terms.orderShiftsEnabled != null && typeof terms.orderShiftsEnabled !== 'boolean') ||
        (terms.currency != null && (typeof terms.currency !== 'string' || !Object.hasOwn(WT_CURRENCY_SYMBOLS, terms.currency)))) {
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
  /** @type {WorkEntry} */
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
      currency: /** @type {Currency} */ (terms.currency ?? 'RUB'),
      orderShiftsEnabled: terms.orderShiftsEnabled !== false
    } : null,
    createdAt: Number(raw.createdAt ?? now),
    updatedAt: Number(raw.updatedAt ?? now),
    deletedAt: raw.deletedAt == null ? null : Number(raw.deletedAt)
  };
  return { ok: true, entry };
}

/** Миграция записи старой схемы (без доп. полей) к текущей. Возвращает null при явном мусоре. */
/** @param {unknown} raw */
function migrateEntry(raw) {
  const res = validateEntry(raw);
  return res.ok ? res.entry : null;
}

/** @param {unknown} raw */
function readBackupSettings(raw) {
  if (!isRecord(raw) || Array.isArray(raw)) {
    throw Error('Повреждены настройки резервной копии.');
  }
  const defaults = defaultSettings();
  const result = { ...defaults };
  /** @type {Record<string, readonly unknown[]>} */
  const choices = {
    theme: ['light', 'dark', 'system'],
    weekStart: ['mon', 'sun'],
    currency: Object.keys(WT_CURRENCY_SYMBOLS),
    salaryPeriodUnit: SALARY_UNITS,
    backupReminderDays: [0, 7, 14, 30],
    undoSeconds: [0, 1, 3, 5, 10],
    autoCleanTrashDays: [0, 1, 3, 7, 14, 30]
  };
  for (const [key, initial] of Object.entries(defaults)) {
    if (!Object.hasOwn(raw, key)) continue;
    const value = raw[key];
    let valid = typeof value === typeof initial;
    if (choices[key]) valid = choices[key].includes(value);
    else if (key === 'defaultStart' || key === 'defaultEnd') {
      valid = typeof value === 'string' && (!value || parseTimeToMinutes(value) !== null);
      if (valid && typeof value === 'string' && value) {
        result[key] = value.trim().padStart(5, '0');
        continue;
      }
    } else if (key === 'hourlyRate' || key === 'orderPrice') {
      valid = typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_RATE;
    } else if (key === 'workDaysPerWeek') {
      valid = typeof value === 'number' && validWorkDays(value);
    } else if (key === 'lastBackupAt') {
      valid = value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0);
    } else if (key === 'earningsColorThresholds') {
      valid = Array.isArray(value) && [4, 5].includes(value.length) &&
        value.every((n, i) => Number.isFinite(n) && n >= 0 && (!i || n > value[i - 1]));
    } else if (key === 'salaryRarityThresholds') {
      valid = isRecord(value) && !Array.isArray(value) &&
        Object.keys(defaults.salaryRarityThresholds).every(unit => {
          const tiers = value[unit];
          return tiers == null || (Array.isArray(tiers) && tiers.length === DEFAULT_THRESHOLDS.length && wtRarityOverridesValid(tiers));
        });
    }
    if (!valid) throw Error('Некорректная настройка «' + key + '».');
    Object.assign(result, { [key]: value });
  }
  return result;
}

/** @param {unknown} data */
function readBackup(data, { allowEmpty = false } = {}) {
  // Early exports were bare arrays. Their settings belong to the receiving journal.
  const source = Array.isArray(data) ? { entries: data } : isRecord(data) ? data : {};
  if (!Array.isArray(source?.entries) || (source.app != null && source.app !== 'work-tracker')) {
    throw Error('Ожидается резервная копия Work Tracker или массив записей.');
  }
  if (source.schemaVersion != null && source.schemaVersion !== 1 && source.schemaVersion !== SCHEMA_VERSION) {
    throw Error('Эта версия резервной копии не поддерживается.');
  }
  if (source.count != null && source.count !== source.entries.length) {
    throw Error('Количество записей не совпадает с указанным в копии.');
  }
  const restoredSettings = source.settings == null ? null : readBackupSettings(source.settings);
  if (!allowEmpty && !source.entries.length && !(source.app === 'work-tracker' && restoredSettings && source.count === 0)) {
    throw Error('В файле нет записей для импорта.');
  }
  const ids = new Set();
  const trash = source.trash ?? [];
  if (!Array.isArray(trash)) throw Error('Повреждён список корзины.');
  const deleted = new Set(trash);
  /** @type {unknown[]} */
  const rows = source.entries;
  const items = rows.map((raw, index) => {
    const result = validateEntry(raw);
    if (!result.ok) throw Error('Запись №' + (index + 1) + '. ' + result.error);
    const item = result.entry;
    if (ids.has(item.id)) throw Error('Повторяющийся идентификатор записи №' + (index + 1) + '.');
    ids.add(item.id);
    if (deleted.has(item.id) && !item.deletedAt) item.deletedAt = item.updatedAt || Date.now();
    return item;
  });
  if (trash.some(id => !ids.has(id))) throw Error('В корзине есть неизвестные записи.');
  return { entries: items, settings: restoredSettings };
}

/** @param {WorkEntry[]} items @param {Preferences} preferences */
function freezeLegacyRates(items, preferences) {
  const snapshot = wtCompensationSnapshot(preferences);
  const legacy = items.filter(item => !item.compensation);
  for (const item of legacy) item.compensation = { ...snapshot };
  return legacy;
}

/** @param {WorkEntry[]} current @param {WorkEntry[]} incoming */
function mergeBackup(current, incoming) {
  const byId = new Map(current.map(item => [item.id, item]));
  const changes = [];
  for (const item of incoming) {
    const existing = byId.get(item.id);
    if (!existing || item.updatedAt > existing.updatedAt) changes.push(item);
  }
  return changes;
}
