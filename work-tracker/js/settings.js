"use strict";

// ---------- Заполнить месяц ----------

async function fillCurrentMonth() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const totalDays = new Date(year, month + 1, 0).getDate();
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
      start: weekend ? '' : settings.defaultStart,
      end: weekend ? '' : settings.defaultEnd,
      hasOrder: false,
      orderCount: 0,
      notes: weekend ? 'Выходной' : '',
      createdAt: now2,
      updatedAt: now2,
      deletedAt: null
    });
  }

  if (toAdd.length === 0) {
    showToast('Все дни текущего месяца уже есть в журнале.');
    return;
  }

  entries.push(...toAdd);
  const ok = await persistEntries(toAdd);
  updateMonthFilterOptions();
  renderMain();
  closeSheet();
  showToast(ok ? `Добавлено дней: ${toAdd.length}.` : 'Произошла ошибка при сохранении части дней — проверьте журнал и сделайте бэкап.', ok ? 'info' : 'error');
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
    id: generateId(), schemaVersion: SCHEMA_VERSION, createdAt: now, updatedAt: now, deletedAt: null, ...s
  }));

  entries.push(...samples);
  await persistEntries(samples);
  updateMonthFilterOptions();
  renderMain();
  closeSheet();
}

// ---------- Очистить все записи ----------

function handleClearAll() {
  if (activeEntries().length === 0) {
    showToast('Журнал уже пуст.');
    return;
  }
  showConfirm({
    title: 'Очистить все записи',
    text: 'Это действие переместит ВСЕ записи в корзину. Рекомендуем сначала скачать бэкап. Для подтверждения введите слово УДАЛИТЬ.',
    confirmLabel: 'Очистить всё',
    danger: true,
    requireTypedWord: 'УДАЛИТЬ',
    onConfirm: async () => {
      exportJson(); // автоматический бэкап перед массовым действием
      const now = Date.now();
      const toUpdate = activeEntries().map((e) => ({ ...e, deletedAt: now, updatedAt: now }));
      for (const u of toUpdate) {
        const idx = entries.findIndex((e) => e.id === u.id);
        if (idx >= 0) entries[idx] = u;
      }
      await persistEntries(toUpdate);
      updateMonthFilterOptions();
      renderMain();
      showToast('Все записи перемещены в корзину. Их можно восстановить в разделе «Настройки → Корзина».');
    }
  });
}

/** Полная и необратимая очистка — только из корзины, не используется напрямую из журнала. */
async function purgeDatabaseCompletely() {
  entries = [];
  await dbClearAllEntries();
  mirrorClear();
  updateMonthFilterOptions();
  renderMain();
}
void purgeDatabaseCompletely; // зарезервировано на будущее; не вызывается без явного UI-действия пользователя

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

async function exportJson() {
  const payload = {
    app: 'work-tracker',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    count: entries.length,
    entries,
    settings,
    trash: trashEntries().map((e) => e.id)
  };
  const json = JSON.stringify(payload, null, 2);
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
  if (exported) {
    settings.lastBackupAt = Date.now();
    await persistSettings();
    maybeShowBackupReminder();
    if (currentView === 'settings') renderSettings();
  }
  return exported;
}

function exportCsv() {
  const csv = buildCsv(entries);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `Смены_и_заказы_${formatDateLocal(new Date())}.csv`);
}

// ---------- Импорт JSON (с валидацией, предпросмотром и выбором режима) ----------

function parseImportFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (evt) => {
      try { resolve(JSON.parse(evt.target.result)); }
      catch (e) { reject(new Error('Файл повреждён или это не корректный JSON.')); }
    };
    reader.onerror = () => reject(new Error('Не удалось прочитать файл.'));
    reader.readAsText(file);
  });
}

async function handleImportFile(file) {
  let parsed;
  try {
    parsed = await parseImportFile(file);
  } catch (e) {
    showToast(e.message, 'error');
    return;
  }

  const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.entries) ? parsed.entries : null;
  if (!rawList) {
    showToast('Формат файла не распознан: ожидался массив записей или объект с полем "entries".', 'error');
    return;
  }

  const validEntries = [];
  let invalidCount = 0;
  for (const raw of rawList) {
    const res = validateEntry(raw);
    if (res.ok) validEntries.push(res.entry);
    else invalidCount += 1;
  }

  if (validEntries.length === 0) {
    showToast('В файле не найдено ни одной корректной записи. Текущие данные не изменены.', 'error');
    return;
  }

  const existingById = new Map(entries.map((e) => [e.id, e]));
  let newCount = 0, updatedCount = 0;
  for (const v of validEntries) {
    const existing = existingById.get(v.id);
    if (!existing) newCount += 1;
    else if ((v.updatedAt || 0) !== (existing.updatedAt || 0)) updatedCount += 1;
  }

  showImportPreviewSheet({ validEntries, invalidCount, newCount, updatedCount });
}

function showImportPreviewSheet({ validEntries, invalidCount, newCount, updatedCount }) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-content">
      <div class="sheet-title">Предпросмотр импорта</div>
      <p class="sheet-text">Найдено корректных записей: ${validEntries.length}${invalidCount ? ` (отклонено как некорректные: ${invalidCount})` : ''}.</p>
      <p class="sheet-text">Новых: ${newCount}. Потенциально изменённых (конфликт по id): ${updatedCount}.</p>
      <button type="button" class="modal-item-btn" id="importMergeBtn">🔀 Объединить с текущими данными</button>
      <button type="button" class="modal-item-btn danger" id="importReplaceBtn">♻️ Заменить все текущие данные</button>
      <button type="button" class="modal-item-btn" id="importCancelBtn">Отмена</button>
    </div>`;
  wtPresentSheet(overlay);

  overlay.querySelector('#importMergeBtn').addEventListener('click', async () => {
    closeSheet();
    // Слияние без дублей по id; конфликт решается по более свежему updatedAt.
    const map = new Map(entries.map((e) => [e.id, e]));
    for (const v of validEntries) {
      const existing = map.get(v.id);
      if (!existing || (v.updatedAt || 0) >= (existing.updatedAt || 0)) map.set(v.id, v);
    }
    entries = [...map.values()];
    const ok = await persistEntries(entries);
    updateMonthFilterOptions();
    renderMain();
    showToast(ok ? 'Данные объединены.' : 'Объединение выполнено, но при сохранении произошла ошибка — проверьте журнал.', ok ? 'info' : 'error');
  });

  overlay.querySelector('#importReplaceBtn').addEventListener('click', () => {
    showConfirm({
      title: 'Заменить все данные?',
      text: 'Перед заменой текущие данные будут автоматически сохранены в файл бэкапа. После подтверждения все текущие записи будут заменены импортированными.',
      confirmLabel: 'Заменить',
      danger: true,
      onConfirm: async () => {
        if (!(await exportJson())) {
          showToast('Замена отменена: резервная копия не была экспортирована.', 'error');
          return;
        }
        await dbClearAllEntries();
        entries = validEntries;
        const ok = await persistEntries(entries);
        updateMonthFilterOptions();
        renderMain();
        showToast(ok ? 'Данные заменены импортированными.' : 'Замена выполнена, но при сохранении произошла ошибка.', ok ? 'info' : 'error');
      }
    });
  });

  overlay.querySelector('#importCancelBtn').addEventListener('click', closeSheet);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeSheet(); });
}

// ---------- Настройки ----------

function renderSettings() {
  const salaryEnabled=settings.hourlyRateEnabled!==false;
  $('hourlyRateEnabledCheckbox').checked=salaryEnabled;
  $('hourlyRateReveal').hidden=!salaryEnabled;
  $('hourlyRateInput').value = wtConfiguredHourlyRate()?String(wtConfiguredHourlyRate()):'';
  $('orderPriceInput').value = wtConfiguredOrderPrice()?String(wtConfiguredOrderPrice()):'';
  $('orderCurrencySelect').value = WT_CURRENCY_SYMBOLS[settings.currency] ? settings.currency : 'RUB';
  $('rateCurrencySelect').value = WT_CURRENCY_SYMBOLS[settings.currency] ? settings.currency : 'RUB';
  $('salaryPeriodUnitSelect').value=['all','day','week','month','year'].includes(settings.salaryPeriodUnit)?settings.salaryPeriodUnit:'all';
  $('salaryPeriodReveal').hidden=!salaryEnabled;
  $('weekStartSelect').value = settings.weekStart;
  $('defaultStartInput').value = settings.defaultStart;
  $('defaultEndInput').value = settings.defaultEnd;
  $('defaultTrackTimeCheckbox').checked = settings.defaultTrackTime !== false;
  $('defaultHasOrderCheckbox').checked = settings.defaultHasOrder;
  $('orderShiftsEnabledCheckbox').checked=settings.orderShiftsEnabled!==false;
  $('orderShiftsHint').hidden=settings.orderShiftsEnabled===false;
  wtRenderRarityEditor();
  $('backupReminderSelect').value = String(settings.backupReminderDays);
  $('autoCleanTrashSelect').value = String(settings.autoCleanTrashDays);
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
  $('installHint').style.display = isStandalone ? 'none' : 'block';
  $('installedNote').style.display = isStandalone ? 'block' : 'none';
}

// ---------- Напоминание о бэкапе ----------

function maybeShowBackupReminder() {
  if (!settings.backupReminderDays) { $('backupBanner').style.display = 'none'; return; }
  const last = settings.lastBackupAt;
  const daysSince = last ? (Date.now() - last) / 86400000 : Infinity;
  if (daysSince >= settings.backupReminderDays) {
    setText('backupBannerText', last
      ? `Последний бэкап был ${Math.floor(daysSince)} дн. назад. Рекомендуем сделать новый.`
      : 'Вы ещё ни разу не делали бэкап. Рекомендуем сделать его сейчас.');
    $('backupBanner').style.display = 'flex';
  } else {
    $('backupBanner').style.display = 'none';
  }
}

// ---------- Автоочистка корзины (если включена пользователем) ----------

async function autoCleanTrashIfNeeded() {
  if (!settings.autoCleanTrashDays) return;
  const thresholdMs = settings.autoCleanTrashDays * 86400000;
  const now = Date.now();
  const toHardDelete = trashEntries().filter((e) => (now - (e.deletedAt || 0)) > thresholdMs);
  if (toHardDelete.length === 0) return;
  for (const e of toHardDelete) {
    entries = entries.filter((x) => x.id !== e.id);
    try { await deleteEntryHard(e.id); } catch (err) { /* не критично, попробуем в следующий раз */ }
  }
  mirrorSave(entries);
  wtMarkFileDirty();
}

