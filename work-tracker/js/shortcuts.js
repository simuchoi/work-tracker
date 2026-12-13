"use strict";

// Заполняется действием «Заменить текст» в команде WT Open.
// Не изменяй маркер в шаблоне.
const WT_FILE_BOOTSTRAP = 'WT_SEED_BASE64_REPLACE_ME';
let wtFileDirty = false;
let wtFileInitialized = false;
let wtFileWasPassed = false;
let wtFileSavingIntent = false;
function wtGetSeed() {
  if (!WT_FILE_BOOTSTRAP || WT_FILE_BOOTSTRAP.startsWith('WT_' + 'SEED_')) return null;
  const bytes = Uint8Array.from(atob(WT_FILE_BOOTSTRAP), c => c.charCodeAt(0));
  const data = JSON.parse(new TextDecoder().decode(bytes));
  if (!data || !Array.isArray(data.entries)) throw Error('Нет записей WT Open');
  return data;
}
// Черновик для перезагрузки ТЕКУЩЕЙ вкладки. Не заменяет JSON в «Файлах».
const WT_DRAFT_KEY='work_tracker_current_page_draft_v15';
function wtSeedIdentity(){
  if(!WT_FILE_BOOTSTRAP || WT_FILE_BOOTSTRAP.startsWith('WT_'+'SEED_'))return null;
  let hash=2166136261;
  for(let i=0;i<WT_FILE_BOOTSTRAP.length;i++) {
    hash^=WT_FILE_BOOTSTRAP.charCodeAt(i);
    hash=Math.imul(hash,16777619);
  }
  return WT_FILE_BOOTSTRAP.length.toString(36)+':'+(hash>>>0).toString(36);
}
function wtRememberDraft(){
  if(!wtFileInitialized || !wtFileWasPassed)return;
  const key=wtSeedIdentity();if(!key)return;
  try {
    const data={seed:key,at:Date.now(),dirty:wtFileDirty,pendingSave:wtFileSavingIntent,snapshot:wtMakeSnapshot()};
    const raw=JSON.stringify(data);
    // sessionStorage подходит для обновления вкладки; localStorage — резервный вариант.
    try{sessionStorage.setItem(WT_DRAFT_KEY,raw);}catch(_){}
    try{localStorage.setItem(WT_DRAFT_KEY,raw);}catch(_){}
    // У локальных файлов iOS хранилища могут блокироваться; window.name переживает refresh той же вкладки.
    try{window.name='WT_V15:'+raw;}catch(_){}
  }catch(e){console.warn('Черновик недоступен',e);}
}
function wtReadDraft() {
  const key = wtSeedIdentity();
  if (!key) return null;
  let latest = null;
  // A full sessionStorage can still contain an older draft than the other copies.
  const readers = [
    () => sessionStorage.getItem(WT_DRAFT_KEY),
    () => localStorage.getItem(WT_DRAFT_KEY),
    () => window.name.startsWith('WT_V15:') ? window.name.slice(7) : null
  ];
  for (const read of readers) {
    try {
      const draft = JSON.parse(read());
      if (draft?.seed === key && Array.isArray(draft.snapshot?.entries) &&
          (!latest || draft.at > latest.at)) latest = draft;
    } catch (error) {
      console.warn('Ошибка чтения черновика', error);
    }
  }
  return latest;
}
window.addEventListener('pagehide',()=>wtRememberDraft());

function wtSetFileStatus(state) {
  const sent = state === 'sent';
  const dirty = state === 'dirty';
  const indicator = document.getElementById('saveIndicator');
  if (wtFileWasPassed || sent) {
    indicator.className = 'save-pill ' + (sent ? 'save-pill-saving' : dirty ? 'save-pill-error' : 'save-pill-ok');
    indicator.textContent = sent ? 'Проверь файл' : dirty ? 'Не сохранено' : 'Сохранено';
  }
  const button = document.getElementById('wtSaveShortcutBtn');
  button.classList.toggle('wt-save-needs', dirty || sent);
  button.classList.toggle('wt-save-saved', !dirty && !sent);
  button.querySelector('.wt-save-label').textContent = sent ? 'Повторить' : dirty ? 'Сохранить' : 'Сохранено';
  button.setAttribute('aria-label', sent ? 'Повторить передачу в WT SAVE' :
    dirty ? 'Сохранить изменения' : 'Сохранено. Сохранить ещё раз');
}

function wtMarkFileDirty() {
  wtFileDirty = true;
  wtFileSavingIntent = false;
  wtRememberDraft();
  wtSetFileStatus('dirty');
}

function wtCopyViaTextarea(str) {
  const node=document.createElement('textarea');
  node.value=str;
  node.setAttribute('readonly','');
  node.style.cssText='position:fixed;top:0;left:-10000px;opacity:0';
  document.body.appendChild(node);
  node.focus(); node.select(); node.setSelectionRange(0,str.length);
  let ok=false;
  try { ok=!!document.execCommand('copy'); } catch(_){ }
  document.body.removeChild(node);
  return ok;
}
async function wtSaveThroughShortcuts() {
  // URL scheme официально принимает text или clipboard. Для большого JSON используем clipboard.
  const json=JSON.stringify(wtMakeSnapshot());
  const revision = tracker.renderRevision + ':' + tracker.settingsRevision;
  const name='WT SAVE';
  let url='';
  if (encodeURIComponent(json).length <= 12000) {
    url='shortcuts://run-shortcut?name='+encodeURIComponent(name)+'&input=text&text='+encodeURIComponent(json);
  } else {
    let ok=wtCopyViaTextarea(json);
    if (!ok && navigator.clipboard && navigator.clipboard.writeText) {
      try { await navigator.clipboard.writeText(json); ok=true; } catch(_){ }
    }
    if (!ok) {
      showToast('Браузер запретил копирование в буфер. Сделай экспорт JSON в настройках; либо попробуй Safari. Данные текущей вкладки не удалены.', 'error');
      return;
    }
    url='shortcuts://run-shortcut?name='+encodeURIComponent(name)+'&input=clipboard';
  }
  // The URL scheme has no acknowledgement of a successful write to Files.
  if (revision !== tracker.renderRevision + ':' + tracker.settingsRevision) {
    showNotice('Данные изменились. Нажми «Сохранить» ещё раз.', 'error');
    return;
  }
  wtFileSavingIntent = true;
  wtRememberDraft();
  wtSetFileStatus('sent');
  showNotice('Запрошена передача в WT SAVE. Проверь сохранение в «Файлах».');
  launchShortcut(url);
}

function launchShortcut(url) {
  window.location.href = url;
}
