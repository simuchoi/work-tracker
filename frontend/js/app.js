"use strict";

function bindFileActions() {
  const useShortcuts = wtFileWasPassed || location.protocol === 'file:';
  $('wtSaveShortcutBtn').addEventListener('click', useShortcuts ? wtSaveThroughShortcuts : exportJson);
  for (const id of ['saveErrorExportBtn', 'backupBannerBtn', 'saveToFilesBtn', 'exportJsonBtn']) {
    $(id).addEventListener('click', exportJson);
  }
  $('exportCsvBtn').addEventListener('click', exportCsv);
  $('importBtn').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', ({ target }) => {
    const file = target.files[0];
    if (file) handleImportFile(file);
    target.value = '';
  });
}

function bindEvents() {
  wtInstallNavigation();
  installSwipeInput();
  wtInstallSmoothDetails();
  wtInstallTactileFeedback();
  bindEntryForm();
  bindFileActions();
  bindDataActions();
  bindSettingsControls();
  bindRarityControls();

  for (const [id, delta] of [['salaryPrevBtn', -1], ['salaryNextBtn', 1]]) {
    $(id).addEventListener('click', () => {
      tracker.salaryOffset += delta;
      wtUpdateSalarySummary();
    });
  }
  $('monthFilterSelect').addEventListener('change', () => renderMain());
  $('dockActions').addEventListener('click', event => showActionsSheet(event.currentTarget));
}

function renderAll() {
  updateMonthFilterOptions();
  renderMain();
  if (tracker.currentView === 'settings') renderSettings();
}

// ---------- Индикатор сохранения (честно отражает реальный результат) ----------

function setSaveIndicator(state) {
  const errorBanner=$('saveErrorBanner');
  if (wtFileWasPassed) {
    wtSetFileStatus(wtFileSavingIntent ? 'sent' : wtFileDirty ? 'dirty' : 'ok');
    return;
  }
  const el = $('saveIndicator');
  const labels = { saving: 'Загрузка…', ok: 'Сохранено', error: 'Не сохранено' };
  el.className = 'save-pill save-pill-' + state;
  el.textContent = labels[state];
  errorBanner.hidden = state !== 'error';
}

storageEvents.addEventListener('saving', () => setSaveIndicator('saving'));
storageEvents.addEventListener('entries-saved', () => {
  if (tracker.currentView === 'settings') renderTrashCount();
});
storageEvents.addEventListener('saved', () => {
  wtMarkFileDirty();
  setSaveIndicator('ok');
});
storageEvents.addEventListener('failed', () => setSaveIndicator('error'));
storageEvents.addEventListener('rollback', () => {
  applyTheme();
  renderAll();
});

function offerRecovery(mirror) {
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

function loadShortcutData(seed) {
  let source = readBackup(seed, { allowEmpty: true });
  const draft = wtReadDraft();
  if (draft) {
    try {
      source = readBackup(draft.snapshot);
      wtFileDirty = Boolean(draft.dirty);
      wtFileSavingIntent = Boolean(draft.pendingSave);
    } catch {
      showNotice('Черновик повреждён. Загружен исходный JSON.', 'error');
    }
  }
  tracker.entries = source.entries;
  tracker.settings = source.settings ?? defaultSettings();
  wtFileWasPassed = true;
}

function showStorageStatus(mode) {
  setSaveIndicator(tracker.storageHealthy && mode !== 'memory' ? 'ok' : 'error');
  if ((location.protocol === 'file:' || mode !== 'indexeddb') && !wtFileWasPassed) {
    $('localFileBanner').hidden = false;
    const notes = [];
    if (location.protocol === 'file:') notes.push('Локальный HTML: данные могут исчезнуть при смене способа открытия файла или очистке браузера.');
    if (mode === 'localstorage') notes.push('Используется запасное локальное хранилище.');
    if (mode === 'memory') notes.push('Хранилище недоступно: записи не переживут закрытие страницы.');
    notes.push('Для сохранения в файл нажми «Сохранить».');
    setText('localFileBannerText', notes.join(' '));
  }
}

async function init() {
  setSaveIndicator('saving');
  try {
    const wtSeed = wtGetSeed();
    if (wtSeed) {
      loadShortcutData(wtSeed);
    } else {
      const mirror = await loadInitialData();
      if (!tracker.storageHealthy) {
        showToast('Хранилище данных недоступно в этом браузере (например, режим "Частный доступ"). Данные будут жить только в памяти текущей вкладки — сделайте бэкап вручную после ввода данных.', 'error');
      }
      if (mirror) offerRecovery(mirror);
    }
    applyTheme();
  } catch (error) {
    console.error('Ошибка инициализации', error);
    setSaveIndicator('error');
    $('saveErrorBanner').textContent = 'Не удалось прочитать данные. Проверь файл и открой его заново.';
    $('wtSaveShortcutBtn').disabled = true;
    return;
  }
  rememberCommittedState();
  resetAddForm();
  showStorageStatus(await getStorageMode());

  // Legacy entries have no financial snapshot. Freeze their currently configured
  // compensation once, without changing dates, time, or order counts.
  const legacy = freezeLegacyRates(tracker.entries, tracker.settings);
  if (legacy.length) {
    if (wtFileWasPassed) wtMarkFileDirty();
    else await persistEntries(legacy);
  }
  bindEvents();
  renderAll();
  document.dispatchEvent(new Event('wt:sections-ready'));
  maybeShowBackupReminder();
  await autoCleanTrashIfNeeded();
  wtFileInitialized = true;
  wtMotionReady = true;
  if (wtFileWasPassed) {
    wtSetFileStatus(wtFileSavingIntent ? 'sent' : wtFileDirty ? 'dirty' : 'ok');
    wtRememberDraft();
  } else {
    wtSetFileStatus('dirty');
  }
}

document.addEventListener('DOMContentLoaded', init, { once: true });
