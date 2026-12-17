"use strict";

function bindDataActions() {
  $('openTrashBtn').addEventListener('click', event => showTrashSheet(event.currentTarget));
  $('fillMonthBtn').addEventListener('click', event => {
    showConfirm({
      opener: event.currentTarget,
      title: 'Заполнить текущий месяц',
      text: 'Будут добавлены записи на все дни текущего месяца, которых ещё нет в журнале: будни — с рабочим временем по умолчанию, выходные — пустые.',
      confirmLabel: 'Заполнить',
      onConfirm: fillCurrentMonth
    });
  });
  $('addSamplesBtn').addEventListener('click', event => {
    showConfirm({
      opener: event.currentTarget,
      title: 'Добавить примеры',
      text: 'Будут добавлены 3 демонстрационные записи текущего месяца, чтобы посмотреть, как работает журнал.',
      confirmLabel: 'Добавить',
      onConfirm: addSampleData
    });
  });
  $('clearAllBtn').addEventListener('click', handleClearAll);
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
