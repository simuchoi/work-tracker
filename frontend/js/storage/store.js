"use strict";

const storageEvents = new EventTarget();

function notifySaved(entriesChanged = false) {
  if (entriesChanged && !wtFileWasPassed) mirrorSave([...committedEntries.values()]);
  tracker.storageHealthy = true;
  if (entriesChanged) storageEvents.dispatchEvent(new Event('entries-saved'));
  storageEvents.dispatchEvent(new Event('saved'));
}

function notifyFailure(rollback = false) {
  tracker.storageHealthy = false;
  if (rollback) storageEvents.dispatchEvent(new Event('rollback'));
  storageEvents.dispatchEvent(new Event('failed'));
}

// Edits are visible immediately. Keep a separate committed copy for rollback.
// A rejected older write must never undo a newer edit to the same entry.
/** @type {Map<string, WorkEntry>} */
let committedEntries = new Map();
/** @type {Preferences} */
let committedSettings;
let writeQueue = Promise.resolve();
/** @type {Map<string, WorkEntry>} */
const pendingEntries = new Map();

function rememberCommittedState() {
  committedEntries = new Map(tracker.entries.map(item => [item.id, structuredClone(item)]));
  committedSettings = structuredClone(tracker.settings);
}

/** @template T @param {() => Promise<T>} operation */
function queueWrite(operation) {
  const result = writeQueue.then(operation);
  writeQueue = result.then(() => {}, () => {});
  return result;
}

/** @param {WorkEntry} entry */
function persistEntry(entry) {
  return persistEntries([entry]);
}

/** @param {WorkEntry[]} list */
function persistEntries(list) {
  const items = structuredClone(list);
  for (const item of items) pendingEntries.set(item.id, item);
  return queueWrite(async () => {
    storageEvents.dispatchEvent(new Event('saving'));
    try {
      await writeChanges({ items });
      for (const item of items) committedEntries.set(item.id, item);
      notifySaved(true);
      return true;
    } catch (error) {
      console.error('Ошибка записи', error);
      const restore = await getStorageMode() !== 'memory';
      if (restore) {
        const rollback = new Set(items.filter(item => pendingEntries.get(item.id) === item).map(item => item.id));
        tracker.entries = tracker.entries.flatMap(item => {
          if (!rollback.has(item.id)) return [item];
          const previous = committedEntries.get(item.id);
          return previous ? [structuredClone(previous)] : [];
        });
      }
      notifyFailure(restore);
      return false;
    } finally {
      for (const item of items) {
        if (pendingEntries.get(item.id) === item) pendingEntries.delete(item.id);
      }
    }
  });
}

/** @param {string[]} ids */
function removeStoredEntries(ids) {
  return queueWrite(async () => {
    await writeChanges({ remove: ids });
    const removed = new Set(ids);
    tracker.entries = tracker.entries.filter(item => !removed.has(item.id));
    for (const id of ids) committedEntries.delete(id);
    notifySaved(true);
  });
}

// ---------- Загрузка данных при старте + самовосстановление ----------

async function loadInitialData() {
  /** @type {WorkEntry[]} */
  let dbEntries = [];
  try {
    dbEntries = await getAllEntries();
  } catch (e) {
    console.error('IndexedDB недоступен', e);
    notifyFailure();
  }
  tracker.entries = dbEntries;
  const savedSettings = await safeGetSettings();
  if (savedSettings) tracker.settings = { ...defaultSettings(), ...savedSettings };
  const mirror = dbEntries.length ? null : mirrorRead();
  return Array.isArray(mirror?.entries) && mirror.entries.length ? mirror : null;
}

async function safeGetSettings() {
  try {
    return await getSettings();
  } catch (e) {
    console.warn('Не удалось прочитать настройки', e);
    return null;
  }
}

function persistSettings() {
  const revision = ++tracker.settingsRevision;
  const preferences = structuredClone(tracker.settings);
  return queueWrite(async () => {
    try {
      await writeChanges({ preferences });
      committedSettings = preferences;
      notifySaved();
      return true;
    } catch (error) {
      console.error('Ошибка сохранения настроек', error);
      const restore = revision === tracker.settingsRevision && await getStorageMode() !== 'memory';
      if (restore) {
        tracker.settings = structuredClone(committedSettings);
      }
      notifyFailure(restore);
      return false;
    }
  });
}

function flushWrites() {
  return writeQueue;
}

/** @param {ReturnType<typeof readBackup>} backup @param {boolean} replace */
async function storeBackup(backup, replace) {
  const preferences = replace ? backup.settings : null;
  const items = replace ? backup.entries : mergeBackup(tracker.entries, backup.entries);
  if (!replace && !items.length) return false;
  freezeLegacyRates(items, backup.settings ?? tracker.settings);
  await queueWrite(async () => {
    await writeChanges({ items, preferences, replace });
    if (replace) {
      tracker.entries = items;
    } else {
      const merged = new Map(tracker.entries.map(item => [item.id, item]));
      for (const item of items) merged.set(item.id, item);
      tracker.entries = [...merged.values()];
    }
    if (preferences) {
      tracker.settings = preferences;
      tracker.settingsRevision++;
    }
    rememberCommittedState();
    notifySaved(true);
  });
  return true;
}
