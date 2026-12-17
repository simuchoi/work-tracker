"use strict";

let pendingUndoIds = [];
let undoSlot = null;
const undoBar = $('undoBar');
const messageStack = undoBar.parentElement;

// Keep one live region and one button. A filtered-out day falls back to the stack.
function syncUndoLocation() {
  const slot = undoSlot?.element;
  const group = slot?.closest('.wt-day-group');
  const inline = slot?.isConnected && tracker.currentView === 'main' &&
    (!group || tracker.expandedDays.has(group.dataset.date));
  const target = inline ? slot : messageStack;
  if (undoBar.parentElement !== target) target.append(undoBar);
}

function updateUndoText() {
  const count = pendingUndoIds.length;
  $('undoText').textContent = count === 1 ? 'Запись в корзине' : `${count} ${wtEntryWord(count)} в корзине`;
}

function showUndoDelete(id) {
  pendingUndoIds = Array.isArray(id) ? [...id] : [id];
  updateUndoText();
  wtShowMessage(undoBar, 8500, expireUndo);
}

async function expireUndo() {
  pendingUndoIds = [];
  const slot = undoSlot;
  if (!slot) return;
  const el = slot.element;
  if (!wtShouldReduceMotion() && el?.offsetHeight) {
    const gap = getComputedStyle(el.parentElement).rowGap;
    const exit = el.animate([
      { height: el.offsetHeight + 'px', opacity: 1, marginBottom: '0px' },
      { height: '0px', opacity: 0, marginBottom: '-' + gap }
    ], { duration: 380, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' });
    await Promise.allSettled([exit.finished]);
  }
  if (slot === undoSlot) hideUndoDelete();
}

function hideUndoDelete(refresh = true) {
  const slot = undoSlot;
  undoSlot = null;
  pendingUndoIds = [];
  if (slot) {
    if (!refresh && slot.element?.offsetHeight) slot.element.style.height = slot.element.offsetHeight + 'px';
    undoBar.hidden = true;
  }
  wtHideMessage(undoBar);
  syncUndoLocation();
  if (slot && refresh) renderJournalDays([slot.date]);
}

function showDeletedRow(ids, date, row) {
  const previous = undoSlot?.date;
  const height = row?.offsetHeight;
  const index = row?.classList.contains('wt-day-subentry')
    ? Array.from(row.parentElement.children).indexOf(row) : 0;
  undoSlot = height ? { date, index, element: null } : null;
  updateMonthFilterOptions();
  renderMain(...new Set([date, previous].filter(Boolean)));
  showUndoDelete(ids);
  if (!undoSlot || wtShouldReduceMotion()) return;
  const el = undoSlot.element;
  if (!el?.offsetHeight) return;
  el.animate([{ height: height + 'px' }, { height: el.offsetHeight + 'px' }],
    { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
}

function removePendingUndo(id) {
  if (!pendingUndoIds.includes(id)) return;
  pendingUndoIds = pendingUndoIds.filter(item => item !== id);
  if (pendingUndoIds.length) updateUndoText();
  else hideUndoDelete();
}

async function undoDelete() {
  const ids = pendingUndoIds;
  if (!ids.length) return;
  hideUndoDelete(false);
  const selected = ids.map(id => tracker.entries.find(entry => entry.id === id)).filter(Boolean);
  if (!selected.length) return;
  const now = Date.now();
  for (const entry of selected) {
    entry.deletedAt = null;
    entry.updatedAt = now;
  }
  await persistEntries(selected);
  updateMonthFilterOptions();
  renderMain(...selected.map(entry => entry.date));
}

async function handleSoftDelete(id, row) {
  if (typeof id==='string' && id.startsWith('day:')) {
    const date=id.slice(4);
    const toDelete=activeEntries().filter(e=>e.date===date);
    if(!toDelete.length)return;
    const now=Date.now();
    for(const entry of toDelete){
      entry.deletedAt=now;
      entry.updatedAt=now;
      tracker.expandedEntries.delete(entry.id);
    }
    if (!await persistEntries(toDelete)) {
      showToast('Не удалось сохранить удаление.', 'error');
      return;
    }
    tracker.expandedDays.delete(date);
    showDeletedRow(toDelete.map(e=>e.id), date, row);
    return;
  }
  const entry=tracker.entries.find(e=>e.id===id);
  if(!entry||entry.deletedAt)return;
  entry.deletedAt=Date.now();entry.updatedAt=Date.now();
  tracker.expandedEntries.delete(id);
  if (!await persistEntry(entry)) return;
  showDeletedRow(id, entry.date, row);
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
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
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
  overlay.addEventListener('click',e=>{if(e.target===overlay)closeSheet();});
}
