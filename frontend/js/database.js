"use strict";

// ===== Хранилище (storage.js) =====
// storage.js
// Слой хранения. Основное хранилище — IndexedDB (живёт отдельно от обычных cookies/кэша
// и переживает очистку истории браузера на большинстве платформ).
// localStorage используется только как "зеркало" последнего снимка — для мгновенного
// определения темы при старте и как источник восстановления, если IndexedDB вдруг пуст.
//
// Важно: ни один слой хранения в браузере не может пережить удаление иконки приложения,
// полную очистку данных сайта пользователем или сброс устройства. Поэтому бизнес-логика
// (app.js) обязательно должна предлагать пользователю регулярный экспорт JSON-бэкапа.

const DB_NAME = 'work_tracker_db';
const DB_VERSION = 1;
const STORE_ENTRIES = 'entries';
const STORE_SETTINGS = 'settings';
const STORE_META = 'meta';

const MIRROR_KEY = 'work_tracker_mirror_v2';

/** @type {Promise<IDBDatabase> | null} */
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB недоступен в этом окружении (например, режим "Частный доступ" Safari)'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ENTRIES)) {
        const store = db.createObjectStore(STORE_ENTRIES, { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Не удалось открыть IndexedDB'));
  });
  return dbPromise;
}

/** @returns {Promise<WorkEntry[]>} */
async function idb_getAllEntries() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction([STORE_ENTRIES], 'readonly');
    const req = t.objectStore(STORE_ENTRIES).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

// All requests, including clearing a journal and restoring settings, commit together.
/** @param {Required<StorageChanges>} changes @returns {Promise<void>} */
async function idbWrite({ items, remove, preferences, replace }) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_ENTRIES, STORE_SETTINGS], 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || Error('Запись отменена'));
    try {
      const store = transaction.objectStore(STORE_ENTRIES);
      if (replace) store.clear();
      for (const id of remove) store.delete(id);
      for (const item of items) store.put(item);
      if (preferences) {
        transaction.objectStore(STORE_SETTINGS).put({ key: 'main', value: preferences });
      }
    } catch (error) {
      // A synchronous error (e.g. DataCloneError) does not abort earlier requests.
      transaction.abort();
      reject(error);
    }
  });
}

/** @returns {Promise<Preferences | null>} */
async function idb_getSettings() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction([STORE_SETTINGS], 'readonly');
    const req = t.objectStore(STORE_SETTINGS).get('main');
    req.onsuccess = () => resolve(req.result ? req.result.value : null);
    req.onerror = () => reject(req.error);
  });
}

/** Зеркало последнего снимка в localStorage — не основное хранилище, а страховка. */
/** @param {WorkEntry[]} entries */
function mirrorSave(entries) {
  try {
    localStorage.setItem(MIRROR_KEY, JSON.stringify({ savedAt: Date.now(), entries }));
  } catch (e) {
    // Never offer a stale copy after a successful replacement or permanent deletion.
    try { localStorage.removeItem(MIRROR_KEY); } catch { /* Storage is unavailable. */ }
    console.warn('Не удалось сохранить зеркало в localStorage (не критично, основное хранилище — IndexedDB)', e);
  }
}

function mirrorRead() {
  try {
    const raw = localStorage.getItem(MIRROR_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

/** Запрос постоянного (persistent) хранилища у браузера, чтобы снизить риск автоочистки при нехватке места. */
async function requestPersistentStorage() {
  if (!(navigator.storage && navigator.storage.persist)) {
    return { supported: false, persisted: false };
  }
  try {
    const already = await navigator.storage.persisted();
    if (already) return { supported: true, persisted: true };
    const granted = await navigator.storage.persist();
    return { supported: true, persisted: granted };
  } catch (e) {
    return { supported: true, persisted: false };
  }
}

async function getStorageEstimate() {
  if (!(navigator.storage && navigator.storage.estimate)) return null;
  try {
    return await navigator.storage.estimate();
  } catch (e) {
    return null;
  }
}


// ----- Файловая версия: IndexedDB -> localStorage -> RAM -----
// «Файлы»/Quick Look на iOS может использовать временный origin и вообще не запускать JS.
// Даже при удачной записи браузерное хранилище не является резервной копией.
const SINGLE_FILE_KEY = 'work_tracker_single_file_store_v2';
/** @type {Promise<string> | null} */
let storageModePromise = null;
function getStorageMode() {
  if (!storageModePromise) storageModePromise = (async () => {
    try {
      // Именно открытие проверяет разрешение на IndexedDB, а не наличие свойства.
      await openDb();
      return 'indexeddb';
    } catch (error) {
      console.warn('IndexedDB в этом окружении недоступен; пробуем localStorage', error);
    }
    try {
      const probe = '__work_tracker_storage_test__';
      localStorage.setItem(probe, '1');
      if (localStorage.getItem(probe) !== '1') throw new Error('localStorage не сохраняет данные');
      localStorage.removeItem(probe);
      return 'localstorage';
    } catch (error) {
      console.warn('Постоянное локальное хранилище недоступно; только оперативная память', error);
      return 'memory';
    }
  })();
  return storageModePromise;
}
/** @returns {StoredData} */
function fallbackReadAll() {
  let raw = localStorage.getItem(SINGLE_FILE_KEY);
  if (!raw) return { entries: [], settings: null, meta: {} };
  const obj = JSON.parse(raw);
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.entries))
    throw new Error('Повреждено локальное хранилище; импортируйте JSON-бэкап');
  return { entries: obj.entries, settings: obj.settings ?? null, meta: obj.meta ?? {} };
}
/** @param {(snapshot: StoredData) => void} edit */
function fallbackUpdate(edit) {
  const snapshot = fallbackReadAll();
  edit(snapshot);
  // Записываем одну полную копию — ошибка квоты не уничтожает прежний снимок.
  localStorage.setItem(SINGLE_FILE_KEY, JSON.stringify(snapshot));
}
async function getAllEntries() {
  const mode = await getStorageMode();
  if (mode === 'indexeddb') return idb_getAllEntries();
  if (mode === 'localstorage') return fallbackReadAll().entries;
  return [];
}
/** @param {StorageChanges} changes */
async function writeChanges({ items = [], remove = [], preferences = null, replace = false }) {
  // A file opened with WT Open has its own draft and must not overwrite the web journal.
  if (wtFileWasPassed) return;
  const mode = await getStorageMode();
  if (mode === 'indexeddb') return idbWrite({ items, remove, preferences, replace });
  if (mode === 'localstorage') {
    fallbackUpdate(snapshot => {
      const byId = new Map(replace ? [] : snapshot.entries.map(item => [item.id, item]));
      for (const id of remove) byId.delete(id);
      for (const item of items) byId.set(item.id, item);
      snapshot.entries = [...byId.values()];
      if (preferences) snapshot.settings = preferences;
    });
    return;
  }
  throw Error('Постоянное хранилище недоступно');
}

async function getSettings() {
  const mode = await getStorageMode();
  if (mode === 'indexeddb') return idb_getSettings();
  if (mode === 'localstorage') return fallbackReadAll().settings;
  return null;
}
