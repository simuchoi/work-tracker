"use strict";

// Заполняется действием «Заменить текст» в команде WT Open.
// Не изменяй маркер в шаблоне.
const WT_FILE_BOOTSTRAP = 'WT_SEED_BASE64_REPLACE_ME';
let wtFileDirty = false;
let wtFileInitialized = false;
let wtFileWasPassed = false;
let wtFileSavingIntent = false;
let wtLastConfirmedAt = 0;
function wtGetSeed() {
  if (!WT_FILE_BOOTSTRAP || WT_FILE_BOOTSTRAP.startsWith('WT_' + 'SEED_')) return null;
  try {
    const bytes = Uint8Array.from(atob(WT_FILE_BOOTSTRAP), c => c.charCodeAt(0));
    const raw = new TextDecoder().decode(bytes);
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.entries)) throw new Error('Нет массива entries');
    return data;
  } catch (e) { console.error('Не удалось загрузить JSON из команды WT Open', e); return null; }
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
    const data={seed:key,at:Date.now(),dirty:wtFileDirty,pendingSave:wtFileSavingIntent,confirmedAt:wtLastConfirmedAt,snapshot:wtMakeSnapshot()};
    const raw=JSON.stringify(data);
    // sessionStorage подходит для обновления вкладки; localStorage — резервный вариант.
    try{sessionStorage.setItem(WT_DRAFT_KEY,raw);}catch(_){}
    try{localStorage.setItem(WT_DRAFT_KEY,raw);}catch(_){}
    // У локальных файлов iOS хранилища могут блокироваться; window.name переживает refresh той же вкладки.
    try{window.name='WT_V15:'+raw;}catch(_){}
  }catch(e){console.warn('Черновик недоступен',e);}
}
function wtReadDraft(){
  const key=wtSeedIdentity();if(!key)return null;
  for(const store of [(()=>{try{return sessionStorage;}catch(_){return null}})(),(()=>{try{return localStorage;}catch(_){return null}})()]){
    if(!store)continue;
    try {
      const raw=store.getItem(WT_DRAFT_KEY);if(!raw)continue;
      const data=JSON.parse(raw);
      if(data.seed===key && data.snapshot && Array.isArray(data.snapshot.entries))return data;
    }catch(e){console.warn('Ошибка чтения черновика',e);}
  }
  try {
    if(typeof window.name==='string' && window.name.startsWith('WT_V15:')){
      const data=JSON.parse(window.name.slice(7));
      if(data.seed===key && Array.isArray(data.snapshot?.entries))return data;
    }
  }catch(_){}
  return null;
}
window.addEventListener('pagehide',()=>wtRememberDraft());

function wtSetFileStatus(message, type = '') {
  // File mode: saved = current snapshot sent to WT SAVE or loaded from JSON;
  // the browser cannot independently verify Shortcuts wrote to disk.
  const dirty=type==='dirty'||type==='error';
  const loading=type==='pending';
  const el=document.getElementById('saveIndicator');
  if(el){
    el.className='save-pill '+(dirty?'save-pill-error':loading?'save-pill-saving':'save-pill-ok');
    el.textContent=dirty?'Не сохранено':loading?'Сохраняем…':'Сохранено';
  }
  const btn=document.getElementById('wtSaveShortcutBtn');
  if(btn){
    btn.classList.remove('needs-save','wt-save-needs','wt-save-saved','wt-save-confirmed');
    btn.classList.add(dirty?'wt-save-needs':'wt-save-saved');
    const label=btn.querySelector('.wt-save-label')||btn.querySelector('span:first-child');
    if(label)label.textContent=dirty?'Сохранить':loading?'Сохранение…':'Сохранено';
    btn.setAttribute('aria-label',dirty?'Сохранить изменения':'Сохранено. Сохранить ещё раз');
  }
}
function wtMarkFileDirty() {
  if (!wtFileInitialized) return;
  wtFileDirty = true;
  wtFileSavingIntent = false;
  wtLastConfirmedAt = 0;
  wtRememberDraft();
  wtSetFileStatus('Не сохранено','dirty');
}
function wtMakeSnapshot() {
  return {
    app:'work-tracker', schemaVersion:2,
    exportedAt:new Date().toISOString(),
    count:entries.length,
    entries:entries,
    settings:settings,
    trash:entries.filter(e=>e.deletedAt).map(e=>e.id)
  };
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
// No temporary save-label reset: button reflects the current dirty state.
function wtShowSaveConfirmation(){
  wtSetFileStatus('Сохранено','ok');
}
async function wtSaveThroughShortcuts() {
  // URL scheme официально принимает text или clipboard. Для большого JSON используем clipboard.
  const json=JSON.stringify(wtMakeSnapshot());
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
  // Команда вызывается действием пользователя. Успех записи в «Файлы»
  // здесь технически не проверяется — это краткий индикатор передачи в WT SAVE.
  wtFileSavingIntent = true;
  wtFileDirty = false;
  wtRememberDraft();
  wtSetFileStatus('Сохранено','ok');
  wtShowSaveConfirmation();
  window.location.href=url;
}

