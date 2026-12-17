"use strict";

function triggerDownload(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

async function exportJson({ recordBackup = true } = {}) {
  const json = JSON.stringify(wtMakeSnapshot(), null, 2);
  const filename = `backup_work_tracker_${formatDateLocal(new Date())}.json`;
  const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });

  let exported = false;
  let cancelled = false;
  if (navigator.canShare && navigator.share && typeof File !== 'undefined') {
    try {
      const file = new File([blob], filename, { type: 'application/json' });
      if (navigator.canShare({ files: [file] })) {
        // Вызов должен исходить непосредственно от нажатия пользователя.
        await navigator.share({ files: [file], title: 'Резервная копия Work Tracker' });
        exported = true;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') cancelled = true;
      else console.warn('Системный обмен файлами не сработал', e);
    }
  }
  if (cancelled) return false;
  if (!exported) {
    // Safari/Quick Look могут не поддерживать share(files). Скачивание — запасной вариант,
    // место назначения пользователь выбирает в настройках Safari или в приложении «Файлы».
    triggerDownload(blob, filename);
    exported = true; // запуск скачивания, но не подтверждение записи на диск
  }
  if (exported && recordBackup) {
    tracker.settings.lastBackupAt = Date.now();
    await persistSettings();
    maybeShowBackupReminder();
    if (tracker.currentView === 'settings') renderSettings();
  }
  return exported;
}

function exportCsv() {
  const csv = buildCsv(tracker.entries);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `Смены_и_заказы_${formatDateLocal(new Date())}.csv`);
}
