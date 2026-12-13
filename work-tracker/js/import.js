"use strict";

async function handleImportFile(file) {
  try {
    const text = await file.text();
    const backup = readBackup(JSON.parse(text));
    showImportPreviewSheet(backup);
  } catch (error) {
    const reason = error instanceof SyntaxError ? 'Файл содержит некорректный JSON.' : error.message;
    showToast(reason + ' Импорт отменён.', 'error');
  }
}

function mergeBackup(current, incoming) {
  const byId = new Map(current.map(item => [item.id, item]));
  const changes = [];
  for (const item of incoming) {
    const existing = byId.get(item.id);
    if (!existing || item.updatedAt > existing.updatedAt) changes.push(item);
  }
  return changes;
}

let importInProgress = false;

async function applyBackup(backup, replace) {
  if (importInProgress) return;
  importInProgress = true;
  document.body.inert = true;
  try {
    await writeQueue;
    if (replace && !await exportJson({ recordBackup: false })) {
      showToast('Замена отменена. Предыдущая копия не экспортирована.', 'error');
      return;
    }
    const preferences = replace ? backup.settings : null;
    const items = replace ? backup.entries : mergeBackup(tracker.entries, backup.entries);
    if (!replace && !items.length) {
      showToast('Новых записей и обновлений нет.');
      return;
    }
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
        tracker.salaryOffset = 0;
      }
      rememberCommittedState();
      if (!wtFileWasPassed) mirrorSave(tracker.entries);
      wtMarkFileDirty();
      setSaveIndicator('ok');
    });
  } catch (error) {
    console.error('Ошибка импорта', error);
    showToast('Не удалось импортировать копию. Прежние данные сохранены.', 'error');
    return;
  } finally {
    importInProgress = false;
    document.body.inert = false;
  }

  hideUndoDelete();
  if (replace) {
    tracker.expandedEntries.clear();
    tracker.expandedDays.clear();
    tracker.expandedPeriods.clear();
    $('monthFilterSelect').value = 'all';
    applyTheme();
    resetAddForm();
  }
  renderAll();
  maybeShowBackupReminder();
  const result = replace ? 'Резервная копия восстановлена.' : 'Записи объединены.';
  showToast(result + (wtFileWasPassed ? ' Нажми «Сохранить» для передачи в WT SAVE.' : ''));
}

function showImportPreviewSheet(backup) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  const changes = mergeBackup(tracker.entries, backup.entries);
  const deleted = backup.entries.filter(item => item.deletedAt).length;
  const scope = backup.settings ? 'записи, корзину и настройки' : 'записи и корзину';
  overlay.innerHTML = `
    <div class="modal-content">
      <div class="sheet-title">Предпросмотр импорта</div>
      <p class="sheet-text">Всего записей: ${backup.entries.length}, из них в корзине: ${deleted}.</p>
      <p class="sheet-text">При объединении добавятся новые и более свежие записи (${changes.length}). Текущие настройки сохранятся.</p>
      <button type="button" class="modal-item-btn" id="importMergeBtn">Объединить записи</button>
      <button type="button" class="modal-item-btn danger" id="importReplaceBtn">Заменить ${scope}</button>
      <button type="button" class="modal-item-btn" id="importCancelBtn">Отмена</button>
    </div>`;
  wtPresentSheet(overlay);
  overlay.querySelector('#importMergeBtn').addEventListener('click', () => {
    closeSheet();
    applyBackup(backup, false);
  });
  overlay.querySelector('#importReplaceBtn').addEventListener('click', () => {
    showConfirm({
      title: 'Восстановить копию?',
      text: 'Приложение предложит сохранить текущую копию, затем заменит ' + scope +
        '. В загружаемой копии записей: ' + backup.entries.length + '.',
      confirmLabel: 'Восстановить',
      danger: true,
      onConfirm: () => applyBackup(backup, true)
    });
  });
  overlay.querySelector('#importCancelBtn').addEventListener('click', closeSheet);
  overlay.addEventListener('click', event => { if (event.target === overlay) closeSheet(); });
}
