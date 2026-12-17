"use strict";

function applyTheme() {
  const isDark = tracker.settings.theme === 'dark' ||
    (tracker.settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  $('themeColorMeta').setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
  try { localStorage.setItem('work_tracker_theme', tracker.settings.theme); } catch (e) { /* ignore */ }

  $('themeRadioSystem').checked = tracker.settings.theme === 'system';
  $('themeRadioLight').checked = tracker.settings.theme === 'light';
  $('themeRadioDark').checked = tracker.settings.theme === 'dark';
}

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (tracker.settings.theme === 'system') applyTheme();
});

async function setTheme(theme) {
  tracker.settings.theme = theme;
  applyTheme();
  await persistSettings();
}

// ---------- Заполнить месяц ----------

async function fillCurrentMonth() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const totalDays = new Date(year, month + 1, 0).getDate();
  if (!getMinutesWorked(tracker.settings.defaultStart, tracker.settings.defaultEnd)) {
    showToast('Проверь начало и конец смены в настройках.', 'error');
    return;
  }
  const existingDates = new Set(activeEntries().map((e) => e.date));
  const toAdd = [];

  for (let d = 1; d <= totalDays; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (existingDates.has(dateStr)) continue;
    const weekend = isWeekend(dateStr);
    const now2 = Date.now();
    toAdd.push({
      id: generateId(),
      schemaVersion: SCHEMA_VERSION,
      date: dateStr,
      start: weekend ? '' : tracker.settings.defaultStart,
      end: weekend ? '' : tracker.settings.defaultEnd,
      hasOrder: false,
      orderCount: 0,
      notes: weekend ? 'Выходной' : '',
      compensation: wtCompensationSnapshot(tracker.settings),
      createdAt: now2,
      updatedAt: now2,
      deletedAt: null
    });
  }

  if (toAdd.length === 0) {
    showToast('Все дни текущего месяца уже есть в журнале.');
    return;
  }

  tracker.entries.push(...toAdd);
  const session = wtSheetSerial;
  const ok = await persistEntries(toAdd);
  updateMonthFilterOptions();
  renderMain();
  wtReportSheetResult(session, ok ? `Добавлено дней: ${toAdd.length}.` : 'Произошла ошибка при сохранении части дней — проверьте журнал и сделайте бэкап.', ok ? 'info' : 'error');
}

// ---------- Демо-данные (только по явному запросу, не автоматически) ----------

async function addSampleData() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const now = Date.now();
  const samples = [
    { date: `${y}-${m}-01`, start: '09:00', end: '18:00', hasOrder: true, orderCount: 2, notes: 'Пример: заказ №101, №102' },
    { date: `${y}-${m}-02`, start: '10:00', end: '19:30', hasOrder: true, orderCount: 1, notes: 'Пример: заказ №103' },
    { date: `${y}-${m}-03`, start: '09:00', end: '17:00', hasOrder: false, orderCount: 0, notes: 'Пример: смена без заказов' }
  ].map((s) => ({
    id: generateId(), schemaVersion: SCHEMA_VERSION, createdAt: now, updatedAt: now, deletedAt: null, compensation: wtCompensationSnapshot(tracker.settings), ...s
  }));

  tracker.entries.push(...samples);
  await persistEntries(samples);
  updateMonthFilterOptions();
  renderMain();
}

// ---------- Очистить все записи ----------

function handleClearAll() {
  if (activeEntries().length === 0) {
    showToast('Журнал уже пуст.', 'info', $('clearAllBtn'));
    return;
  }
  showConfirm({
    opener: $('clearAllBtn'),
    title: 'Очистить все записи',
    text: 'Это действие переместит ВСЕ записи в корзину. Рекомендуем сначала скачать бэкап. Для подтверждения введите слово УДАЛИТЬ.',
    confirmLabel: 'Очистить всё',
    danger: true,
    requireTypedWord: 'УДАЛИТЬ',
    onConfirm: async () => {
      if (!await exportJson()) return;
      const now = Date.now();
      const toUpdate = activeEntries().map((e) => ({ ...e, deletedAt: now, updatedAt: now }));
      for (const u of toUpdate) {
        const idx = tracker.entries.findIndex((e) => e.id === u.id);
        if (idx >= 0) tracker.entries[idx] = u;
      }
      if (!await persistEntries(toUpdate)) return;
      updateMonthFilterOptions();
      renderMain();
      showToast('Все записи перемещены в корзину. Их можно восстановить в разделе «Настройки → Корзина».');
    }
  });
}

// ---------- Экспорт JSON / CSV ----------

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

// ---------- Настройки ----------

/** @param {HTMLInputElement} input @param {string | number} value */
function displayRate(input, value) {
  input.value = String(value);
  input.toggleAttribute('data-long-rate', input.value.length > 7);
}

function renderSettings() {
  const salaryEnabled=tracker.settings.hourlyRateEnabled!==false;
  $('hourlyRateEnabledCheckbox').checked=salaryEnabled;
  $('hourlyRateReveal').hidden=!salaryEnabled;
  displayRate($('hourlyRateInput'), limitRate(tracker.settings.hourlyRate) || '');
  displayRate($('orderPriceInput'), limitRate(tracker.settings.orderPrice) || '');
  $('orderCurrencySelect').value = WT_CURRENCY_SYMBOLS[tracker.settings.currency] ? tracker.settings.currency : 'RUB';
  $('rateCurrencySelect').value = WT_CURRENCY_SYMBOLS[tracker.settings.currency] ? tracker.settings.currency : 'RUB';
  $('salaryPeriodUnitSelect').value=SALARY_UNITS.includes(tracker.settings.salaryPeriodUnit)?tracker.settings.salaryPeriodUnit:'all';
  $('salaryPeriodReveal').hidden=!salaryEnabled;
  $('weekStartSelect').value = tracker.settings.weekStart;
  $('defaultStartInput').value = tracker.settings.defaultStart;
  $('defaultEndInput').value = tracker.settings.defaultEnd;
  $('defaultTrackTimeCheckbox').checked = tracker.settings.defaultTrackTime !== false;
  $('defaultHasOrderCheckbox').checked = tracker.settings.defaultHasOrder;
  $('orderShiftsEnabledCheckbox').checked=tracker.settings.orderShiftsEnabled!==false;
  $('orderShiftsHint').hidden=tracker.settings.orderShiftsEnabled===false;
  wtRenderRarityEditor();
  $('backupReminderSelect').value = String(tracker.settings.backupReminderDays);
  $('autoCleanTrashSelect').value = String(tracker.settings.autoCleanTrashDays);
  setText('trashCountLabel', String(trashEntries().length));

  applyTheme();
  renderStorageStatus();
  renderInstallStatus();
  getStorageMode().then((mode) => {
    setText('storageModeLabel', mode === 'indexeddb' ? 'IndexedDB' : mode === 'localstorage' ? 'localStorage (резервный режим)' : 'недоступно (только память)');
  });
}

async function renderStorageStatus() {
  const persist = await requestPersistentStorage();
  setText('persistStatusLabel', persist.supported
    ? (persist.persisted ? 'разрешено' : 'не разрешено (браузер может очистить данные при нехватке места)')
    : 'не поддерживается этим браузером');

  const estimate = await getStorageEstimate();
  if (estimate && typeof estimate.usage === 'number') {
    const usedMb = (estimate.usage / (1024 * 1024)).toFixed(2);
    const quotaMb = (estimate.quota / (1024 * 1024)).toFixed(0);
    setText('storageEstimateLabel', `${usedMb} МБ из ${quotaMb} МБ`);
  } else {
    setText('storageEstimateLabel', 'недоступно в этом браузере');
  }
}

function renderInstallStatus() {
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  $('installHint').hidden = isStandalone;
  $('installedNote').hidden = !isStandalone;
}

// ---------- Напоминание о бэкапе ----------

function maybeShowBackupReminder() {
  if (!tracker.settings.backupReminderDays) { $('backupBanner').hidden = true; return; }
  const last = tracker.settings.lastBackupAt;
  const daysSince = last ? (Date.now() - last) / 86400000 : Infinity;
  if (daysSince >= tracker.settings.backupReminderDays) {
    setText('backupBannerText', last
      ? `Последний бэкап был ${Math.floor(daysSince)} дн. назад. Рекомендуем сделать новый.`
      : 'Вы ещё ни разу не делали бэкап. Рекомендуем сделать его сейчас.');
    $('backupBanner').hidden = false;
  } else {
    $('backupBanner').hidden = true;
  }
}

// ---------- Автоочистка корзины (если включена пользователем) ----------

async function autoCleanTrashIfNeeded() {
  if (!tracker.settings.autoCleanTrashDays) return;
  const thresholdMs = tracker.settings.autoCleanTrashDays * 86400000;
  const now = Date.now();
  const toHardDelete = trashEntries().filter((e) => (now - (e.deletedAt || 0)) > thresholdMs);
  if (toHardDelete.length === 0) return;
  try {
    await removeStoredEntries(toHardDelete.map(entry => entry.id));
    renderAll();
  } catch (error) {
    console.error('Ошибка автоочистки', error);
    showNotice('Не удалось очистить корзину. Записи сохранены.', 'error');
  }
}
