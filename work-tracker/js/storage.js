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

function tx(db, stores, mode) {
  return db.transaction(stores, mode);
}

async function idb_getAllEntries() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = tx(db, [STORE_ENTRIES], 'readonly');
    const req = t.objectStore(STORE_ENTRIES).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

// All requests, including clearing a journal and restoring settings, commit together.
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

async function idb_getSettings() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = tx(db, [STORE_SETTINGS], 'readonly');
    const req = t.objectStore(STORE_SETTINGS).get('main');
    req.onsuccess = () => resolve(req.result ? req.result.value : null);
    req.onerror = () => reject(req.error);
  });
}

async function idb_getMeta(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = tx(db, [STORE_META], 'readonly');
    const req = t.objectStore(STORE_META).get(key);
    req.onsuccess = () => resolve(req.result ? req.result.value : null);
    req.onerror = () => reject(req.error);
  });
}

async function idb_setMeta(key, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = tx(db, [STORE_META], 'readwrite');
    t.objectStore(STORE_META).put({ key, value });
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

/** Зеркало последнего снимка в localStorage — не основное хранилище, а страховка. */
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
function fallbackReadAll() {
  let raw = localStorage.getItem(SINGLE_FILE_KEY);
  if (!raw) return { entries: [], settings: null, meta: {} };
  const obj = JSON.parse(raw);
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.entries))
    throw new Error('Повреждено локальное хранилище; импортируйте JSON-бэкап');
  return { entries: obj.entries, settings: obj.settings ?? null, meta: obj.meta ?? {} };
}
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
async function getMeta(key) {
  const mode = await getStorageMode();
  if (mode === 'indexeddb') return idb_getMeta(key);
  if (mode === 'localstorage') return fallbackReadAll().meta[key] ?? null;
  return null;
}
async function setMeta(key, value) {
  const mode = await getStorageMode();
  if (mode === 'indexeddb') return idb_setMeta(key, value);
  if (mode === 'localstorage') return fallbackUpdate(s => { s.meta[key] = value; });
  throw new Error('Постоянное хранилище недоступно');
}

// ---------- Индикатор сохранения (честно отражает реальный результат) ----------

function setSaveIndicator(state) {
  const errorBanner=$('saveErrorBanner');
  if (wtFileWasPassed) {
    wtSetFileStatus(wtFileSavingIntent ? 'sent' : wtFileDirty ? 'dirty' : 'ok');
    return;
  }
  const el=$('saveIndicator');
  if(state==='saving'){
    el.className='save-pill save-pill-saving';
    el.textContent='Загрузка…';
    errorBanner.style.display='none';
  }else if(state==='ok'){
    el.className='save-pill save-pill-ok';
    el.textContent='Сохранено';
    errorBanner.style.display='none';
    tracker.storageHealthy=true;
  }else{
    el.className='save-pill save-pill-error';
    el.textContent='Не сохранено';
    errorBanner.style.display='flex';
    tracker.storageHealthy=false;
  }
}

// Edits are visible immediately. Keep a separate committed copy for rollback.
// A rejected older write must never undo a newer edit to the same entry.
let committedEntries = new Map();
let committedSettings;
let writeQueue = Promise.resolve();
const pendingEntries = new Map();

function rememberCommittedState() {
  committedEntries = new Map(tracker.entries.map(item => [item.id, structuredClone(item)]));
  committedSettings = structuredClone(tracker.settings);
}

function queueWrite(operation) {
  const result = writeQueue.then(operation);
  writeQueue = result.catch(() => {});
  return result;
}

function persistEntry(entry) {
  return persistEntries([entry]);
}

function persistEntries(list) {
  const items = structuredClone(list);
  for (const item of items) pendingEntries.set(item.id, item);
  return queueWrite(async () => {
    setSaveIndicator('saving');
    try {
      await writeChanges({ items });
      for (const item of items) committedEntries.set(item.id, item);
      if (!wtFileWasPassed) mirrorSave([...committedEntries.values()]);
      wtMarkFileDirty();
      setSaveIndicator('ok');
      return true;
    } catch (error) {
      console.error('Ошибка записи', error);
      if (await getStorageMode() !== 'memory') {
        const rollback = new Set(items.filter(item => pendingEntries.get(item.id) === item).map(item => item.id));
        tracker.entries = tracker.entries.flatMap(item => {
          if (!rollback.has(item.id)) return [item];
          const previous = committedEntries.get(item.id);
          return previous ? [structuredClone(previous)] : [];
        });
        renderAll();
      }
      setSaveIndicator('error');
      return false;
    } finally {
      for (const item of items) {
        if (pendingEntries.get(item.id) === item) pendingEntries.delete(item.id);
      }
    }
  });
}

function removeStoredEntries(ids) {
  return queueWrite(async () => {
    await writeChanges({ remove: ids });
    const removed = new Set(ids);
    tracker.entries = tracker.entries.filter(item => !removed.has(item.id));
    for (const id of ids) committedEntries.delete(id);
    if (!wtFileWasPassed) mirrorSave([...committedEntries.values()]);
    wtMarkFileDirty();
    setSaveIndicator('ok');
  });
}

// ---------- Загрузка данных при старте + самовосстановление ----------

async function loadInitialData() {
  let dbEntries = [];
  try {
    dbEntries = await getAllEntries();
  } catch (e) {
    console.error('IndexedDB недоступен', e);
    setSaveIndicator('error');
    showToast('Хранилище данных недоступно в этом браузере (например, режим "Частный доступ"). Данные будут жить только в памяти текущей вкладки — сделайте бэкап вручную после ввода данных.', 'error');
  }

  if (dbEntries.length === 0) {
    const mirror = mirrorRead();
    if (mirror && Array.isArray(mirror.entries) && mirror.entries.length > 0) {
      // IndexedDB пуст, а в зеркале что-то есть — предлагаем восстановление, не перезаписываем молча.
      showConfirm({
        title: 'Найдена резервная копия',
        text: `В локальном зеркале браузера найдено записей: ${mirror.entries.length}. Восстановить их в основное хранилище?`,
        confirmLabel: 'Восстановить',
        onConfirm: async () => {
          const migrated = mirror.entries.map(migrateEntry);
          if (migrated.some(item => !item)) {
            showToast('Не удалось восстановить повреждённую копию.', 'error');
            return;
          }
          freezeLegacyRates(migrated, tracker.settings);
          if (!await persistEntries(migrated)) return;
          tracker.entries = migrated;
          renderAll();
        }
      });
    }
  }

  tracker.entries = dbEntries;

  const savedSettings = await safeGetSettings();
  if (savedSettings) tracker.settings = { ...defaultSettings(), ...savedSettings };

  applyTheme();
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
      wtMarkFileDirty();
      setSaveIndicator('ok');
      return true;
    } catch (error) {
      console.error('Ошибка сохранения настроек', error);
      if (revision === tracker.settingsRevision && await getStorageMode() !== 'memory') {
        tracker.settings = structuredClone(committedSettings);
        applyTheme();
        renderAll();
      }
      setSaveIndicator('error');
      return false;
    }
  });
}
