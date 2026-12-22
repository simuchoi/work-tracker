"use strict";

// Imported entry IDs are opaque and can look like dates or former group keys.
async function deleteJournalEntry(id, row) {
  const entry = tracker.entries.find(item => item.id === id);
  if (!entry || entry.deletedAt) return;
  entry.deletedAt = entry.updatedAt = Date.now();
  if (!await persistEntry(entry)) return;
  tracker.expandedEntries.delete(id);
  showDeletedRow(id, entry.date, row);
}

async function deleteJournalDay(date, row) {
  const entries = activeEntries().filter(entry => entry.date === date);
  if (!entries.length) return;
  const now = Date.now();
  for (const entry of entries) entry.deletedAt = entry.updatedAt = now;
  if (!await persistEntries(entries)) {
    showToast('Не удалось сохранить удаление.', 'error');
    return;
  }
  for (const entry of entries) tracker.expandedEntries.delete(entry.id);
  tracker.expandedDays.delete(date);
  showDeletedRow(entries.map(entry => entry.id), date, row);
}

function restoreFromTrash(id) {
  const entry = tracker.entries.find((e) => e.id === id);
  if (!entry) return;
  entry.deletedAt = null;
  entry.updatedAt = Date.now();
  const session = wtSheetSerial;
  persistEntry(entry).then(saved => {
    if (saved) removePendingUndo(id);
    updateMonthFilterOptions();
    renderMain(entry.date);
    if (session === wtSheetSerial) showTrashSheet();
  });
}

function hardDeleteFromTrash(id) {
  showConfirm({
    title: 'Удалить окончательно?',
    text: 'Запись будет удалена без возможности восстановления.',
    confirmLabel: 'Удалить навсегда',
    danger: true,
    onConfirm: async () => {
      const session = wtSheetSerial;
      try {
        await removeStoredEntries([id]);
        removePendingUndo(id);
      } catch (e) {
        wtReportSheetResult(session, 'Не удалось удалить запись из хранилища.', 'error');
        return;
      }
      if (session === wtSheetSerial) showTrashSheet();
    }
  });
}

function emptyEntireTrash(){
  const ids=trashEntries().map(e=>e.id);
  if(!ids.length)return;
  showConfirm({
    title:'Очистить всю корзину?',
    text:`${ids.length} записей будут удалены навсегда. Отменить это действие нельзя.`,
    confirmLabel:`Удалить все (${ids.length})`,
    danger:true,
    onConfirm:async()=>{
      hideUndoDelete();
      const session = wtSheetSerial;
      try {
        await removeStoredEntries(ids);
      } catch {
        wtReportSheetResult(session, 'Не удалось очистить корзину.', 'error');
        return;
      }
      renderAll();
      if (session === wtSheetSerial) showTrashSheet();
      showNotice('Корзина очищена — ' + ids.length);
    }
  });
}

function showTrashSheet(opener) {
  const trash = trashEntries().sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
  const overlay = createSheetOverlay();
  const itemsHtml = trash.length === 0
    ? '<div class="trash-empty"><span class="trash-empty-icon">✓</span><strong>Корзина пуста</strong><span>Удалённых записей нет</span></div>'
    : trash.map((e, index) => {
      const minutes=getMinutesWorked(e.start,e.end);
      const orders=wtEntryOrderCount(e);
      const details=[minutes?formatHM(minutes):'',orders?orders+' зак.':''].filter(Boolean).join(' · ');
      const label = `запись №${index + 1} за ${escapeHtml(formatDisplayDate(e.date))}`;
      return `<div class="trash-entry">
        <div class="trash-entry-main">
          <strong>${escapeHtml(formatDisplayDate(e.date))} <span>${escapeHtml(getDayName(e.date))}</span></strong>
          <div class="trash-entry-meta">${escapeHtml(e.notes || details || 'Без описания')}</div>
          ${e.notes&&details?`<div class="trash-entry-extra">${escapeHtml(details)}</div>`:''}
        </div>
        <div class="trash-entry-actions">
          <button type="button" data-restore="${escapeHtml(e.id)}" class="trash-action-restore" aria-label="Вернуть ${label}">Вернуть</button>
          <button type="button" data-hard-delete="${escapeHtml(e.id)}" class="trash-action-delete" aria-label="Удалить ${label} навсегда">×</button>
        </div>
      </div>`;
    }).join('');
  overlay.innerHTML = `
    <div class="modal-content trash-sheet" role="dialog" aria-modal="true" aria-label="Корзина">
      <div class="trash-header">
        <div class="trash-headline"><div class="trash-overline">УДАЛЁННЫЕ ЗАПИСИ</div><div class="trash-heading">Корзина <span>${trash.length}</span></div></div>
        <button type="button" id="trashCloseBtn" class="trash-close" aria-label="Закрыть">×</button>
        ${trash.length?`<button type="button" class="trash-clear-all" id="trashClearAllBtn">Очистить всё</button>`:''}
      </div>
      <div class="trash-list">${itemsHtml}</div>
      ${trash.length?'<div class="trash-footer">Удалённые записи не учитываются в статистике</div>':''}
    </div>`;
  wtPresentSheet(overlay, opener);
  overlay.querySelectorAll('[data-restore]').forEach(b=>b.addEventListener('click',()=>restoreFromTrash(b.dataset.restore)));
  overlay.querySelectorAll('[data-hard-delete]').forEach(b=>b.addEventListener('click',()=>hardDeleteFromTrash(b.dataset.hardDelete)));
  overlay.querySelector('#trashClearAllBtn')?.addEventListener('click',emptyEntireTrash);
  overlay.querySelector('#trashCloseBtn').addEventListener('click',closeSheet);
}
