"use strict";

// A late result must not replace a dialog opened during storage work.
function wtReportSheetResult(session, message, kind){
  if(session===wtSheetSerial)showToast(message,kind);
  else showNotice(message,kind);
}

function showToast(message, kind = 'info', opener) {
  const overlay = createSheetOverlay();
  overlay.innerHTML = `
    <div class="modal-content">
      <div class="sheet-title">${kind === 'error' ? '⚠ Ошибка' : 'Сообщение'}</div>
      <p class="sheet-text" id="toastText"></p>
      <button type="button" class="modal-item-btn" id="toastOkBtn">Понятно</button>
    </div>`;
  overlay.querySelector('#toastText').textContent = message;
  wtPresentSheet(overlay, opener);
  overlay.querySelector('#toastOkBtn').addEventListener('click', closeSheet);
}

/** Диалог подтверждения. onConfirm вызывается только по явному нажатию кнопки подтверждения. */
function showConfirm({ opener, title, text, confirmLabel = 'Подтвердить', danger = false, requireTypedWord = null, compact = false, onConfirm }) {
  const overlay = createSheetOverlay();
  overlay.innerHTML = `
    <div class="modal-content${compact ? ' wt-compact-confirm' : ''}">
      <div class="sheet-title">${escapeHtml(title)}</div>
      <p class="sheet-text">${escapeHtml(text)}</p>
      ${requireTypedWord ? `<input type="text" id="confirmTypedInput" class="wt-confirm-input" aria-label="Введите слово: ${escapeHtml(requireTypedWord)}" placeholder="Введите слово: ${escapeHtml(requireTypedWord)}">` : ''}
      ${compact ? '<div class="wt-confirm-actions">' : ''}
      <button type="button" class="modal-item-btn ${danger ? 'danger' : ''}" id="confirmYesBtn">${escapeHtml(confirmLabel)}</button>
      <button type="button" class="modal-item-btn" id="confirmNoBtn">Отмена</button>
      ${compact ? '</div>' : ''}
    </div>`;
  const yesBtn = overlay.querySelector('#confirmYesBtn');
  const typedInput = overlay.querySelector('#confirmTypedInput');

  if (requireTypedWord) {
    yesBtn.disabled = true;
    typedInput.addEventListener('input', () => {
      const ok = typedInput.value.trim().toUpperCase() === requireTypedWord.toUpperCase();
      yesBtn.disabled = !ok;
    });
  }

  wtPresentSheet(overlay, opener);
  yesBtn.addEventListener('click', () => {
    if (requireTypedWord && typedInput.value.trim().toUpperCase() !== requireTypedWord.toUpperCase()) return;
    closeSheet();
    onConfirm();
  });
  overlay.querySelector('#confirmNoBtn').addEventListener('click', closeSheet);
}

function showActionsSheet(opener) {
  const overlay = createSheetOverlay();
  overlay.innerHTML = `
    <div class="modal-content">
      <div class="sheet-title">Действия</div>
      <button type="button" class="modal-item-btn" id="actSaveFiles" aria-label="Сохранить в «Файлы»">📁 Сохранить в «Файлы»</button>
      <button type="button" class="modal-item-btn" id="actExportJson">Экспорт JSON</button>
      <button type="button" class="modal-item-btn" id="actExportCsv" aria-label="Экспорт CSV (Excel)">📊 Экспорт CSV (Excel)</button>
      <button type="button" class="modal-item-btn" id="actImport">Импорт JSON</button>
      <button type="button" class="modal-item-btn" id="actSettings" aria-label="Открыть настройки">⚙️ Открыть настройки</button>
      <button type="button" class="modal-item-btn wt-action-cancel" id="actCancel">Отмена</button>
    </div>`;
  wtPresentSheet(overlay, opener);
  overlay.querySelector('#actSaveFiles').addEventListener('click', () => { closeSheet(); exportJson(); });
  overlay.querySelector('#actExportJson').addEventListener('click', () => { closeSheet(); exportJson(); });
  overlay.querySelector('#actExportCsv').addEventListener('click', () => { closeSheet(); exportCsv(); });
  overlay.querySelector('#actImport').addEventListener('click', () => { closeSheet(); $('importFile').click(); });
  overlay.querySelector('#actSettings').addEventListener('click', () => {
    wtSheetSession.focus=$('tabBtnSettings');
    switchView('settings');
    closeSheet();
  });
  overlay.querySelector('#actCancel').addEventListener('click', closeSheet);
}
