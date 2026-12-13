"use strict";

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
