"use strict";

// JSON exported from Settings and JSON passed to WT SAVE have the same schema.
function wtMakeSnapshot() {
  return {
    app: 'work-tracker',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    count: tracker.entries.length,
    entries: tracker.entries,
    settings: tracker.settings,
    trash: tracker.entries.filter(entry => entry.deletedAt).map(entry => entry.id)
  };
}

function readBackupSettings(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw Error('Повреждены настройки резервной копии.');
  }
  const defaults = defaultSettings();
  const result = { ...defaults };
  const choices = {
    theme: ['light', 'dark', 'system'],
    weekStart: ['mon', 'sun'],
    currency: Object.keys(WT_CURRENCY_SYMBOLS),
    salaryPeriodUnit: SALARY_UNITS,
    backupReminderDays: [0, 7, 14, 30],
    autoCleanTrashDays: [0, 1, 3, 7, 14, 30]
  };
  for (const key of Object.keys(defaults)) {
    if (!Object.hasOwn(raw, key)) continue;
    const value = raw[key];
    let valid = typeof value === typeof defaults[key];
    if (choices[key]) valid = choices[key].includes(value);
    else if (key === 'defaultStart' || key === 'defaultEnd') {
      valid = typeof value === 'string' && (!value || parseTimeToMinutes(value) !== null);
      if (valid && value) {
        result[key] = value.trim().padStart(5, '0');
        continue;
      }
    } else if (key === 'hourlyRate' || key === 'orderPrice') {
      valid = Number.isFinite(value) && value >= 0 && value <= MAX_RATE;
    } else if (key === 'workDaysPerWeek') {
      valid = Number.isInteger(value) && value >= 1 && value <= 7;
    } else if (key === 'lastBackupAt') {
      valid = value === null || (Number.isFinite(value) && value >= 0);
    } else if (key === 'earningsColorThresholds') {
      valid = Array.isArray(value) && [4, 5].includes(value.length) &&
        value.every((n, i) => Number.isFinite(n) && n >= 0 && (!i || n > value[i - 1]));
    } else if (key === 'salaryRarityThresholds') {
      valid = value && typeof value === 'object' && !Array.isArray(value) &&
        ['week', 'month', 'year'].every(unit => {
          const tiers = value[unit];
          return tiers == null || (Array.isArray(tiers) && tiers.length === 5 && wtRarityOverridesValid(tiers));
        });
    }
    if (!valid) throw Error('Некорректная настройка «' + key + '».');
    result[key] = value;
  }
  return result;
}

function readBackup(data, { allowEmpty = false } = {}) {
  // Early exports were bare arrays. Their settings belong to the receiving journal.
  const source = Array.isArray(data) ? { entries: data } : data;
  if (!Array.isArray(source?.entries) || (source.app != null && source.app !== 'work-tracker')) {
    throw Error('Ожидается резервная копия Work Tracker или массив записей.');
  }
  if (source.schemaVersion != null && ![1, SCHEMA_VERSION].includes(source.schemaVersion)) {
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
  const items = source.entries.map((raw, index) => {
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

function freezeLegacyRates(items, preferences) {
  const snapshot = wtCompensationSnapshot(preferences);
  const legacy = items.filter(item => !item.compensation);
  for (const item of legacy) item.compensation = { ...snapshot };
  return legacy;
}
