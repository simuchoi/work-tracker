"use strict";

// ---------- Состояние приложения ----------

let entries = [];          // все записи, включая помеченные как удалённые (deletedAt != null)
let settings = defaultSettings();
let currentView = 'main';
let currentPeriod = 'weekly';
let storageHealthy = true; // индикатор реального состояния сохранения

function defaultSettings() {
  return {
    theme: 'system',           // 'system' | 'light' | 'dark'
    weekStart: 'mon',          // 'mon' | 'sun' — влияет только на отображение в журнале
    defaultStart: '09:00',
    defaultEnd: '18:00',
    defaultTrackTime: true,
    defaultHasOrder: true,
    orderShiftsEnabled: true, // показывать необязательный счётчик смен внутри заказов
    hourlyRate: 0,              // сумма за час. 0 = ставка пока не указана
    orderPrice: 0,               // стоимость одного заказа/смены в заказе; 0 = не начислять
    hourlyRateEnabled: true,    // выключение скрывает заработок, но сохраняет введённую ставку
    currency: 'RUB',            // валюта суммы: нет автоматического пересчёта FX
    earningsColorThresholds: [4000,6000,8000,10000,12000],
    salaryRarityThresholds: {week:null,month:null,year:null}, // independent manual tier overrides
    workDaysPerWeek: 5,     // 5/2 by default; automatic rarity scale uses 4 weeks per month
    salaryPeriodUnit: 'all',    // all | day | week | month | year
    backupReminderDays: 0,     // 0 = выключено
    autoCleanTrashDays: 0,     // 0 = выключено
    lastBackupAt: null
  };
}

// ===== Интерфейс (app.js) =====



// Prevent unnecessary focus jumps for description / rate on mobile.
// WebKit may still scroll when the software keyboard would cover the field;
// that necessary keyboard-avoidance scroll is intentionally retained.
(function wtStabilizeEditableFocus(){
  const ids=new Set(['hourlyRateInput','wtEarningsGreen','wtEarningsBlue','wtEarningsPurple','wtEarningsOrange']);
  let pending=null;
  document.addEventListener('pointerdown',event=>{
    const el=event.target.closest?.('input');
    if(!el||!ids.has(el.id)||event.pointerType!=='touch')return;
    pending={el,top:window.scrollY,at:Date.now()};
    if(document.activeElement!==el){
      try{el.focus({preventScroll:true});}catch(_){/* native focus fallback */}
    }
  },{capture:true,passive:true});
  document.addEventListener('focusin',event=>{
    const el=event.target;
    if(!ids.has(el?.id)||!pending||pending.el!==el)return;
    const snapshot=pending;
    const tryPreservePosition=()=>{
      if(document.activeElement!==el||Date.now()-snapshot.at>650)return;
      const view=window.visualViewport;
      if(!view)return;
      const delta=window.scrollY-snapshot.top;
      if(Math.abs(delta)<10)return;
      const rect=el.getBoundingClientRect();
      const topIfRestored=rect.top+delta;
      const bottomIfRestored=rect.bottom+delta;
      const visibleTop=view.offsetTop+10;
      const visibleBottom=view.offsetTop+view.height-14;
      if(topIfRestored>=visibleTop&&bottomIfRestored<=visibleBottom){
        window.scrollTo({top:snapshot.top,behavior:'instant'});
      }
    };
    requestAnimationFrame(tryPreservePosition);
    window.setTimeout(tryPreservePosition,180);
    window.setTimeout(tryPreservePosition,350);
  },true);
})();


// Work Tracker 4.68 — bring the description into the visible viewport after
// a deliberate tap, including after Safari shrinks the viewport for keyboard.
// The existing touch guard still filters scrolling gestures before focusing.
(function wtKeepDescriptionReadable(){
  const input=document.getElementById('newNotes');
  if(!input)return;
  let frame=0;
  let followUp=0;
  const adjust=()=>{
    if(document.activeElement!==input||document.getElementById('viewMain')?.style.display==='none')return;
    const r=input.getBoundingClientRect();
    if(!r.height)return;
    const viewport=window.visualViewport;
    const visibleTop=(viewport?.offsetTop||0)+20;
    let visibleBottom=(viewport?.offsetTop||0)+(viewport?.height||window.innerHeight)-18;
    const dock=document.querySelector('.bottom-dock');
    if(dock && getComputedStyle(dock).display!=='none'){
      visibleBottom=Math.min(visibleBottom,dock.getBoundingClientRect().top-14);
    }
    // If the keyboard is open, ensure the text input is above it, not merely
    // above the permanent navigation bar in the layout viewport.
    const adjustment=r.bottom>visibleBottom ? r.bottom-visibleBottom
      : r.top<visibleTop ? r.top-visibleTop : 0;
    if(Math.abs(adjustment)>2){
      window.scrollBy({top:Math.round(adjustment),behavior:'smooth'});
    }
  };
  const schedule=()=>{
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(adjust);
  };
  input.addEventListener('focus',()=>{
    schedule();
    clearTimeout(followUp);
    // iOS keyboard has a short opening animation after focus.
    followUp=setTimeout(schedule,420);
  });
  window.visualViewport?.addEventListener('resize',()=>{
    if(document.activeElement===input)schedule();
  },{passive:true});
  window.addEventListener('resize',()=>{
    if(document.activeElement===input)schedule();
  },{passive:true});
  input.addEventListener('blur',()=>clearTimeout(followUp));
})();

// Work Tracker 4.65 — do not open the description keyboard on the first
// touch of a scrolling gesture. A true tap still focuses the native input.
(function wtGuardDescriptionDuringScroll(){
  const input=document.getElementById('newNotes');
  const guard=input?.parentElement?.querySelector('.wt-description-touch-guard');
  if(!input||!guard)return;
  let gesture=null;
  const movedTooFar=(x,y)=>gesture && (
    Math.hypot(x-gesture.x,y-gesture.y)>9 ||
    Math.abs(window.scrollY-gesture.scrollY)>4 ||
    gesture.moved
  );
  guard.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='touch'&&event.pointerType!=='pen'){
      input.focus({preventScroll:true});
      return;
    }
    gesture={id:event.pointerId,x:event.clientX,y:event.clientY,
      scrollY:window.scrollY,moved:false};
  },{passive:true});
  guard.addEventListener('pointermove',event=>{
    if(gesture?.id===event.pointerId&&movedTooFar(event.clientX,event.clientY)){
      gesture.moved=true;
    }
  },{passive:true});
  guard.addEventListener('pointercancel',()=>{gesture=null;},{passive:true});
  guard.addEventListener('pointerup',event=>{
    if(!gesture||gesture.id!==event.pointerId)return;
    const shouldFocus=!movedTooFar(event.clientX,event.clientY);
    gesture=null;
    if(shouldFocus){
      try{input.focus({preventScroll:true});}
      catch(_){input.focus();}
    }
  },{passive:true});
  // The guard never owns an activation: keep synthetic click from bubbling
  // into card gestures after a touch sequence.
  guard.addEventListener('click',event=>{
    event.preventDefault();
    event.stopPropagation();
  });
})();

// ---------- Утилиты DOM ----------

const $ = (id) => document.getElementById(id);

// 3.2: one consistent glyph-only motion for time, numbers and live statistics.
// Native iOS time and number controls paint their glyphs differently; a short-lived
// non-interactive text layer gives both the exact same spring without resizing inputs.
const WT_VALUE_FRAMES = [
  {transform:'scale(1)',opacity:1,offset:0},
  {transform:'scale(.86)',opacity:.96,offset:.22},
  {transform:'scale(1.10)',opacity:1,offset:.58},
  {transform:'scale(.985)',opacity:1,offset:.82},
  {transform:'scale(1)',opacity:1,offset:1}
];
const WT_VALUE_DURATION=620;
function wtShouldReduceMotion(){
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
function wtEnsureValueShell(el){
  if(!el || !el.isConnected || !el.matches('input[type="time"], input[type="number"]'))return null;
  let shell=el.parentElement;
  if(shell?.classList.contains('wt-value-shell')){
    if(typeof el._wtUpdateGhost==='function')el._wtUpdateGhost();
    return shell;
  }
  // Avoid re-entrant wrapping if moving a focused native input fires blur/focus.
  if(!el.parentElement || el._wtWrapping)return null;
  const parent=el.parentElement;
  el._wtWrapping=true;
  shell=document.createElement('span');
  shell.className='wt-value-shell wt-persistent';
  const ghost=document.createElement('span');
  ghost.className='wt-value-ghost';
  ghost.setAttribute('aria-hidden','true');
  try{
    parent.insertBefore(shell,el);
    if(el.parentElement===parent)shell.appendChild(el);
    else if(el.parentElement!==shell){shell.remove();return null;}
    shell.appendChild(ghost);
  }finally{el._wtWrapping=false;}
  function syncGhost(){
    // Typography is shared in CSS; changing a value never forces a style/layout read.
    ghost.textContent=el.value;
  }
  function cancelMotion(){
    const motion=el._wtValueAnim;
    el._wtValueAnim=null;
    if(motion){try{motion.cancel();}catch(_){}}
  }
  el._wtUpdateGhost=syncGhost;
  el.addEventListener('focus',()=>{cancelMotion();shell.classList.add('wt-editing');});
  el.addEventListener('blur',()=>{syncGhost();shell.classList.remove('wt-editing');});
  el.addEventListener('input',syncGhost);
  el.addEventListener('change',syncGhost);
  syncGhost();
  return shell;
}
function wtInitializeValueFields(root=document){
  root.querySelectorAll('.new-entry-card .time-stepper input[type="time"],.new-entry-card .counter-wrap input[type="number"],.entry-details:not([hidden]) .time-stepper input[type="time"],.entry-details:not([hidden]) .counter-wrap input[type="number"]').forEach(wtEnsureValueShell);
}
function wtAnimateValue(el){
  if(!el || !el.isConnected)return;
  if(el.matches('input[type="time"],input[type="number"]')){
    // The rarity editor is a grid of plain native inputs. A late animation
    // wrapper otherwise replaces a grid item and shrinks the control on change.
    if(el.closest('#wtEarningsThresholdFields'))return;
    const shell=wtEnsureValueShell(el);
    if(!shell)return;
    el._wtUpdateGhost?.();
    if(document.activeElement===el || wtShouldReduceMotion() || !shell.animate)return;
    const ghost=shell.querySelector('.wt-value-ghost');
    const old=el._wtValueAnim;
    if(old){try{old.cancel();}catch(_){}}
    try{
      const anim=ghost.animate(WT_VALUE_FRAMES,{duration:WT_VALUE_DURATION,easing:'cubic-bezier(.18,.78,.24,1)',fill:'none'});
      el._wtValueAnim=anim;
      anim.onfinish=()=>{if(el._wtValueAnim===anim)el._wtValueAnim=null;};
    }catch(_){/* Always keep the real value, even when animations are unsupported. */}
    return;
  }
  if(wtShouldReduceMotion() || !el.animate)return;
  // Animate an inner text layer, independent of fixed summary/field geometry.
  if(el.tagName!=='SELECT'){
    let glyph=el.querySelector(':scope > .wt-elastic-text');
    if(!glyph){glyph=document.createElement('span');glyph.className='wt-elastic-text';glyph.style.display='inline-block';while(el.firstChild)glyph.appendChild(el.firstChild);el.appendChild(glyph);}
    el=glyph;
  }
  if(el._wtValueAnim){try{el._wtValueAnim.cancel();}catch(_){}}
  try{
    const anim=el.animate(WT_VALUE_FRAMES,{duration:WT_VALUE_DURATION,easing:'cubic-bezier(.18,.78,.24,1)',fill:'none'});
    el._wtValueAnim=anim;
    anim.onfinish=()=>{if(el._wtValueAnim===anim)el._wtValueAnim=null;};
  }catch(_){/* Motion is decorative. */}
}
function wtAnimateDateCaption(el) {
  el._wtCaptionAnimation?.cancel();
  if (wtShouldReduceMotion() || !el.animate) return;
  el._wtCaptionAnimation = el.animate([{opacity: .65}, {opacity: 1}], {
    duration: 140, easing: 'ease-out'
  });
}
function setText(id, text) {
  const el=$(id);
  if(!el || el.textContent===String(text))return;
  el.textContent=String(text);
  if(id==='newDateWeekday')wtAnimateDateCaption(el);
  else if(/^(totalHoursDisplay|totalOrdersDisplay|totalOrderShiftsDisplay|totalEarningsDisplay|newDateText)$/.test(id))wtAnimateValue(el);
}

// ---------- Диалоги (bottom-sheet вместо alert/confirm/window.prompt) ----------

const sheetRoot = $('sheetRoot');

// Sheet lifecycle is shared by confirmation, actions, import and trash.
let wtSheetSession=null;
let wtSheetSerial=0;
function wtLockSheetBackground(){
  if(wtSheetSession)return;
  const body=document.body;
  const properties=['position','top','left','right','width','overflow'];
  const styles=Object.fromEntries(properties.map(key=>[key,body.style[key]]));
  const surfaces=[document.querySelector('.container'),document.querySelector('.bottom-dock')].filter(Boolean);
  wtSheetSession={focus:document.activeElement,y:window.scrollY,styles,surfaces:surfaces.map(el=>[el,el.inert])};
  surfaces.forEach(el=>el.inert=true);
  Object.assign(body.style,{position:'fixed',top:`-${wtSheetSession.y}px`,left:'0',right:'0',width:'100%',overflow:'hidden'});
}
function wtUnlockSheetBackground(restoreFocus=true){
  const session=wtSheetSession;
  if(!session)return;
  wtSheetSession=null;
  Object.assign(document.body.style,session.styles);
  session.surfaces.forEach(([el,inert])=>el.inert=inert);
  window.scrollTo({top:session.y,behavior:'instant'});
  if(restoreFocus && session.focus?.isConnected && !session.focus.closest('[hidden]')){
    session.focus.focus({preventScroll:true});
  }
}
function closeSheet(){
  const overlay=sheetRoot.querySelector('.modal-overlay');
  if(!overlay){wtUnlockSheetBackground();return;}
  if(overlay.classList.contains('wt-sheet-closing'))return;
  overlay.classList.add('wt-sheet-closing');
  overlay.querySelector('.modal-content')?.style.removeProperty('animation');
  overlay.inert=true;
  const token=++wtSheetSerial;
  const finish=()=>{
    overlay.remove();
    if(token===wtSheetSerial && !sheetRoot.firstElementChild)wtUnlockSheetBackground();
  };
  if(wtShouldReduceMotion()){finish();return;}
  const onEnd=event=>{
    if(event.target!==overlay || event.animationName!=='wt-ui-dim-out')return;
    overlay.removeEventListener('animationend',onEnd);finish();
  };
  overlay.addEventListener('animationend',onEnd);
  setTimeout(finish,230);
}
function wtPresentSheet(overlay){
  const replacing=Boolean(wtSheetSession);
  ++wtSheetSerial;
  wtLockSheetBackground();
  const content=overlay.querySelector('.modal-content');
  content.setAttribute('role','dialog');
  content.setAttribute('aria-modal','true');
  content.tabIndex=-1;
  const title=content.querySelector('.sheet-title,.trash-heading');
  if(title){title.id=`wt-dialog-title-${wtSheetSerial}`;content.setAttribute('aria-labelledby',title.id);}
  const text=content.querySelector('.sheet-text');
  if(text){text.id=text.id||`wt-dialog-text-${wtSheetSerial}`;content.setAttribute('aria-describedby',text.id);}
  const grabber=document.createElement('button');
  grabber.type='button';grabber.className='wt-sheet-grabber';grabber.setAttribute('aria-label','Закрыть окно');
  content.prepend(grabber);
  let drag=null,frame=0,blockClick=false;
  const reset=()=>{
    if(frame)cancelAnimationFrame(frame);frame=0;
    content.style.removeProperty('transform');content.style.animation='none';
    content.style.removeProperty('transition');content.style.removeProperty('will-change');
  };
  grabber.addEventListener('pointerdown',event=>{
    if(event.button!==0 || !event.isPrimary)return;
    blockClick=false;
    drag={id:event.pointerId,y:event.clientY,distance:0};
    grabber.setPointerCapture(event.pointerId);
  });
  grabber.addEventListener('pointermove',event=>{
    if(drag?.id!==event.pointerId)return;
    drag.distance=Math.min(160,Math.max(0,event.clientY-drag.y));
    if(drag.distance<4 || wtShouldReduceMotion())return;
    blockClick=true;
    content.style.animation='none';content.style.transition='none';content.style.willChange='transform';
    if(!frame)frame=requestAnimationFrame(()=>{
      frame=0;if(drag)content.style.transform=`translate3d(0,${drag.distance}px,0)`;
    });
  });
  const end=event=>{
    if(drag?.id!==event.pointerId)return;
    const dismiss=event.type==='pointerup' && drag.distance>=70;
    const distance=drag.distance;drag=null;
    if(frame)cancelAnimationFrame(frame);frame=0;
    if(dismiss){
      // A small compositor animation settles from the actual finger position.
      reset();
      if(content.animate && !wtShouldReduceMotion())content.animate(
        [{transform:`translate3d(0,${distance}px,0)`,opacity:1},{transform:`translate3d(0,${distance+32}px,0)`,opacity:0}],
        {duration:180,easing:'ease-in',fill:'forwards'});
      closeSheet();
    }else if(distance>4 && content.animate && !wtShouldReduceMotion()){
      reset();content.style.animation='none';
      const animation=content.animate([{transform:`translate3d(0,${distance}px,0)`},{transform:'translate3d(0,0,0)'}],
        {duration:260,easing:'cubic-bezier(.22,1.16,.36,1)'});
      animation.onfinish=reset;
    }else reset();
  };
  grabber.addEventListener('pointerup',end);
  grabber.addEventListener('pointercancel',end);
  grabber.addEventListener('click',()=>{if(!blockClick)closeSheet();blockClick=false;});
  overlay.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeSheet();return;}
    if(event.key!=='Tab')return;
    const focusable=Array.from(content.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),[tabindex="0"]'))
      .filter(el=>el.getClientRects().length && !el.closest('[hidden],[inert]'));
    const first=focusable[0],last=focusable[focusable.length-1];
    if(!first){event.preventDefault();content.focus();return;}
    if(event.shiftKey && (document.activeElement===first || document.activeElement===content)){
      event.preventDefault();last.focus();
    }else if(!event.shiftKey && (document.activeElement===last || document.activeElement===content)){
      event.preventDefault();first.focus();
    }
  });
  if(replacing){overlay.style.animation='none';content.style.animation='none';}
  wtPrepareButtons(overlay);
  sheetRoot.replaceChildren(overlay);
  // Keep the keyboard closed until an editable field is explicitly selected.
  content.focus({preventScroll:true});
}


/** Показ простого уведомления. */
// Компактное автоматическое уведомление, не закрывает экран и не мешает работе.
let wtNoticeTimer=null;
function showNotice(message,kind='success',duration=3200){
  const el=document.getElementById('wtNotice');
  if(!el)return;
  clearTimeout(wtNoticeTimer);
  el.textContent=message;
  el.className='wt-notice '+kind;
  wtShowMessage(el);
  wtNoticeTimer=setTimeout(()=>wtHideMessage(el),duration);
}

function showToast(message, kind = 'info') {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-content">
      <div class="sheet-title">${kind === 'error' ? '⚠ Ошибка' : 'Сообщение'}</div>
      <p class="sheet-text" id="toastText"></p>
      <button type="button" class="modal-item-btn" id="toastOkBtn">Понятно</button>
    </div>`;
  wtPresentSheet(overlay);
  overlay.querySelector('#toastText').textContent = message;
  overlay.querySelector('#toastOkBtn').addEventListener('click', closeSheet);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeSheet(); });
}

/** Диалог подтверждения. onConfirm вызывается только по явному нажатию кнопки подтверждения. */
function showConfirm({ title, text, confirmLabel = 'Подтвердить', danger = false, requireTypedWord = null, compact = false, onConfirm }) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-content${compact ? ' wt-compact-confirm' : ''}">
      <div class="sheet-title">${escapeHtml(title)}</div>
      <p class="sheet-text">${escapeHtml(text)}</p>
      ${requireTypedWord ? `<input type="text" id="confirmTypedInput" placeholder="Введите слово: ${escapeHtml(requireTypedWord)}" style="margin-bottom:10px;">` : ''}
      ${compact ? '<div class="wt-confirm-actions">' : ''}
      <button type="button" class="modal-item-btn ${danger ? 'danger' : ''}" id="confirmYesBtn">${escapeHtml(confirmLabel)}</button>
      <button type="button" class="modal-item-btn" id="confirmNoBtn">Отмена</button>
      ${compact ? '</div>' : ''}
    </div>`;
  wtPresentSheet(overlay);

  const yesBtn = overlay.querySelector('#confirmYesBtn');
  const typedInput = overlay.querySelector('#confirmTypedInput');

  if (requireTypedWord) {
    yesBtn.disabled = true;
    yesBtn.style.opacity = '0.5';
    typedInput.addEventListener('input', () => {
      const ok = typedInput.value.trim().toUpperCase() === requireTypedWord.toUpperCase();
      yesBtn.disabled = !ok;
      yesBtn.style.opacity = ok ? '1' : '0.5';
    });
  }

  yesBtn.addEventListener('click', () => {
    if (requireTypedWord && typedInput.value.trim().toUpperCase() !== requireTypedWord.toUpperCase()) return;
    closeSheet();
    onConfirm();
  });
  overlay.querySelector('#confirmNoBtn').addEventListener('click', closeSheet);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeSheet(); });
}

function showActionsSheet() {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-content">
      <div class="sheet-title">Действия</div>
      <button type="button" class="modal-item-btn" id="actSaveFiles">📁 Сохранить в «Файлы»</button>
      <button type="button" class="modal-item-btn" id="actExportJson">Экспорт JSON</button>
      <button type="button" class="modal-item-btn" id="actExportCsv">📊 Экспорт CSV (Excel)</button>
      <button type="button" class="modal-item-btn" id="actImport">Импорт JSON</button>
      <button type="button" class="modal-item-btn" id="actSettings">⚙️ Открыть настройки</button>
      <button type="button" class="modal-item-btn" id="actCancel" style="margin-top:4px;">Отмена</button>
    </div>`;
  wtPresentSheet(overlay);
  overlay.querySelector('#actSaveFiles').addEventListener('click', () => { closeSheet(); exportJson(); });
  overlay.querySelector('#actExportJson').addEventListener('click', () => { closeSheet(); exportJson(); });
  overlay.querySelector('#actExportCsv').addEventListener('click', () => { closeSheet(); exportCsv(); });
  overlay.querySelector('#actImport').addEventListener('click', () => { closeSheet(); $('importFile').click(); });
  overlay.querySelector('#actSettings').addEventListener('click', () => { closeSheet(); switchView('settings'); });
  overlay.querySelector('#actCancel').addEventListener('click', closeSheet);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeSheet(); });
}

// ---------- Тема оформления ----------

function applyTheme() {
  const isDark = settings.theme === 'dark' ||
    (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  $('themeColorMeta').setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
  try { localStorage.setItem('work_tracker_theme', settings.theme); } catch (e) { /* ignore */ }

  $('themeRadioSystem').checked = settings.theme === 'system';
  $('themeRadioLight').checked = settings.theme === 'light';
  $('themeRadioDark').checked = settings.theme === 'dark';
}

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (settings.theme === 'system') applyTheme();
});

// One synchronized motion system for optional journal fields, settings and card details.
// Height and opacity share a clock/easing: text never disappears ahead of the panel.
const wtReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let wtMotionReady = false;
const wtVisibilityAnimations = new WeakMap();
const WT_REVEAL_MS = 260;
function wtRevealEase(t){
  // Smooth acceleration and deceleration with no overshoot or last-frame jump.
  return 1-Math.pow(1-t,4);
}
function wtSetVisible(node, show, {duration=WT_REVEAL_MS, after}={}){
  if (!node) return Promise.resolve();
  const previous = wtVisibilityAnimations.get(node);
  if (previous && previous.target === show) return previous.finished;
  if (!previous && node.hidden === !show) {after?.();return Promise.resolve();}

  // Capture the visible geometry before cancelling a live motion. This allows
  // toggling mid-flight without resetting to fully open or fully closed.
  const interrupted = previous && !node.hidden ? {
    h:node.getBoundingClientRect().height,
    margin:parseFloat(getComputedStyle(node).marginBottom)||0,
    opacity:parseFloat(getComputedStyle(node).opacity)||0
  }:null;
  if (previous) previous.cancel();

  for(const property of ['height','margin-bottom','min-height','overflow','opacity'])
    node.style.removeProperty(property);
  node.hidden=false;
  const fullHeight=Math.max(0,node.getBoundingClientRect().height);
  const fullMargin=Math.max(0,parseFloat(getComputedStyle(node).marginBottom)||0);
  const from=interrupted||{h:show?0:fullHeight,margin:show?0:fullMargin,opacity:show?0:1};
  const to={h:show?fullHeight:0,margin:show?fullMargin:0,opacity:show?1:0};
  let done=false,frame=0,resolve;
  const finished=new Promise(r=>resolve=r);
  const record={target:show,finished,cancel(){
    if(done)return;
    done=true;cancelAnimationFrame(frame);node.style.removeProperty('will-change');
    if(wtVisibilityAnimations.get(node)===record)wtVisibilityAnimations.delete(node);
    resolve(false);
  }};
  wtVisibilityAnimations.set(node,record);
  const cleanup=()=>{
    for(const property of ['height','margin-bottom','min-height','overflow','opacity'])
      node.style.removeProperty(property);
    node.hidden=!show;
    after?.();
  };
  if(!wtMotionReady || wtReducedMotion() || typeof requestAnimationFrame!=='function' || !node.isConnected){
    wtVisibilityAnimations.delete(node);done=true;cleanup();resolve(true);return finished;
  }
  node.style.setProperty('min-height','0px','important');
  node.style.setProperty('overflow','hidden','important');
  // Height is layout work, not a composited layer: do not promote every editor.
  const setFrame=t=>{
    // A day group can grow while a nested entry opens. Keep the animated
    // parent's intrinsic target in sync; otherwise its fixed in-flight height
    // clips the child and makes adjacent history cards appear to overlap.
    if(show)to.h=Math.max(to.h,node.scrollHeight);
    const e=wtRevealEase(t);
    node.style.setProperty('height',(from.h+(to.h-from.h)*e)+'px','important');
    node.style.setProperty('margin-bottom',(from.margin+(to.margin-from.margin)*e)+'px','important');
    node.style.setProperty('opacity',String(from.opacity+(to.opacity-from.opacity)*e),'important');
  };
  setFrame(0);
  const began=performance.now();
  const step=now=>{
    if(done)return;
    if(!node.isConnected){record.cancel();return;}
    const t=Math.min(1,(now-began)/Math.max(1,duration));
    setFrame(t);
    if(t<1){frame=requestAnimationFrame(step);return;}
    done=true;
    wtVisibilityAnimations.delete(node);
    node.style.removeProperty('will-change');
    cleanup();resolve(true);
  };
  frame=requestAnimationFrame(step);
  return finished;
}

// Same reveal function for an expanded history card; only the moving content
// is clipped, while its heading and swipe handle keep their geometry.
function wtSetEntryDetailsVisible(node,show){
  const motion=wtSetVisible(node,show,{duration:260});
  if(show)wtInitializeValueFields(node);
  return motion;
}

// Keep the native summary visible, animate only its content. This avoids
// abrupt disclosure of help text and prevents a closing summary from jumping.
const wtNativeDetailsAnimations=new WeakMap();
function wtInstallSmoothDetails(){
  document.querySelectorAll('details > summary').forEach(summary=>{
    const parent=summary.parentElement;
    if(parent.dataset.wtRevealBound==='1')return;
    parent.dataset.wtRevealBound='1';
    const wrapper=document.createElement('div');
    wrapper.className='wt-native-details-content';
    while(summary.nextSibling)wrapper.appendChild(summary.nextSibling);
    parent.appendChild(wrapper);
    wrapper.hidden=!parent.open;
    summary.setAttribute('aria-expanded',String(parent.open));
    const toggleDetails=()=>{
      const previous=wtNativeDetailsAnimations.get(parent);
      const show=previous ? !previous.target : !parent.open;
      const token={target:show};
      wtNativeDetailsAnimations.set(parent,token);
      parent.open=true;
      summary.setAttribute('aria-expanded',String(show));
      wtSetVisible(wrapper,show,{duration:260}).then(completed=>{
        if(!completed || wtNativeDetailsAnimations.get(parent)!==token)return;
        wtNativeDetailsAnimations.delete(parent);
        if(!show)parent.open=false;
      });
    };
    summary.addEventListener('click',event=>{
      event.preventDefault();
      toggleDetails();
    });
    // Settings help cards close from any free space within their expanded body.
    // Interactive descendants retain their own actions; clicks during closing
    // must not reopen the card accidentally.
    if(parent.closest('#viewSettings')){
      parent.addEventListener('click',event=>{
        const target=event.target;
        if(summary.contains(target) || !parent.open || wrapper.hidden)return;
        if(target.closest?.('a,button,input,select,textarea,label,summary,[role="button"],[contenteditable="true"]'))return;
        if(wtNativeDetailsAnimations.get(parent)?.target===false)return;
        if(window.getSelection?.()?.toString().trim())return;
        toggleDetails();
      });
    }
  });
}

// A single sequencer for stacked controls: first row, then second row.
// Closing reverses order. A subsequent toggle invalidates old continuations;
// wtSetVisible() reverses a currently running row from its actual height.
const wtDisclosureSequences = new WeakMap();
const WT_SEQUENCE_MS = 170;
function wtRevealStack(first, second, open, secondEnabled=open, duration=WT_SEQUENCE_MS){
  const anchor=first||second;
  if(!anchor)return Promise.resolve(false);
  const token=(wtDisclosureSequences.get(anchor)||0)+1;
  wtDisclosureSequences.set(anchor,token);
  const isCurrent=()=>wtDisclosureSequences.get(anchor)===token;
  return (async()=>{
    if(open){
      await wtSetVisible(first,true,{duration});
      if(!isCurrent())return false;
      await wtSetVisible(second,Boolean(secondEnabled),{duration});
    }else{
      if(second && (!second.hidden || wtVisibilityAnimations.has(second))){
        await wtSetVisible(second,false,{duration});
        if(!isCurrent())return false;
      }
      await wtSetVisible(first,false,{duration});
    }
    return isCurrent();
  })();
}

// ---------- Навигация по вкладкам ----------
let wtRenderRevision=0;
let wtSettingsRevision=0;

const wtViewScroll=new Map();
function wtRestoreViewScroll(view){
  const top=wtViewScroll.get(view)||0;
  if(wtSheetSession){
    wtSheetSession.y=top;document.body.style.top=`-${top}px`;
  }else window.scrollTo({top,behavior:'instant'});
}
// Work Tracker 6.18 — horizontal full-screen navigation between main tabs.
// Card swipes to the left remain reserved for deleting Journal/Period entries.
// A right swipe on a card can navigate backwards; controls retain native gestures.
function wtInstallScreenTabSwipes(){
  // The original panels remain mounted in a permanent three-pane track.
  // We never clone or remove the touched DOM during a gesture: this avoids
  // duplicate IDs, transient blank cards, iOS touch cancellation and layout
  // stalls when sliding between large Journal/Periods lists.
  const names=['main','periods','settings'];
  const ids={main:'viewMain',periods:'viewPeriods',settings:'viewSettings'};
  const container=document.querySelector('body > .container');
  const summary=$('summaryGrid');
  const track=document.createElement('div');
  track.id='wt-section-track';
  track.setAttribute('aria-label','Содержимое разделов');
  container.insertBefore(track,summary);
  const panes={};
  for(const name of names){
    const pane=document.createElement('div');
    pane.className='wt-section-pane'+(name===currentView?' is-active':'');
    pane.dataset.view=name;
    if(name==='main')pane.appendChild(summary);
    pane.appendChild($(ids[name]));
    track.appendChild(pane);
    panes[name]=pane;
  }
  let gesture=null,settling=false;
  let clickBlock=null,clickBlockUntil=0;
  let preparedPeriodRevision=-1,preparedSettingsRevision='';
  const reduce=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isControl=el=>Boolean(el.closest(
    'input,textarea,select,a,label,[contenteditable],[role="slider"],'+
    '.date-stepper,.time-stepper,.counter-wrap,.wt-primary-tabs,.wt-period-tabs,'+
    '.wt-period-expand,.wt-period-entry-editor'
  ));
  function shouldIgnore(target){
    if(!(target instanceof Element)||settling||wtSheetSession||target.closest('.modal-overlay,[aria-modal="true"],.modal-content'))return true;
    if(isControl(target))return true;
    const button=target.closest('button');
    if(button&&!button.matches('.entry-summary,.wt-day-group-head,.wt-period-entry-head'))return true;
    for(let el=target;el&&el!==document.body;el=el.parentElement){
      if(el.scrollWidth<=el.clientWidth+8)continue;
      const overflow=getComputedStyle(el).overflowX;
      if(overflow==='auto'||overflow==='scroll')return true;
    }
    return false;
  }
  function prepareView(name){
    if(name==='periods'&&preparedPeriodRevision!==wtRenderRevision){
      wtRenderCurrentPeriod();
      preparedPeriodRevision=wtRenderRevision;
    }
    const settingsRevision=wtRenderRevision+':'+wtSettingsRevision;
    if(name==='settings'&&preparedSettingsRevision!==settingsRevision){
      renderSettings();
      preparedSettingsRevision=settingsRevision;
    }
    $(ids[name]).style.display='block';
    if(name==='main'){
      summary.style.display='grid';
      $('salarySummaryTile').hidden=settings.hourlyRateEnabled===false;
    }
  }
  // Warm the real, initially hidden panels right after the initial data render.
  // Subsequent edits invalidate only the affected cached view. The first
  // horizontal drag can therefore start without building an entire page.
  document.addEventListener('wt:sections-ready',()=>{
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(currentView!=='periods'){
        wtRenderCurrentPeriod();
        preparedPeriodRevision=wtRenderRevision;
      }
      if(currentView!=='settings'){
        renderSettings();
        preparedSettingsRevision=wtRenderRevision+':'+wtSettingsRevision;
      }
    }));
  },{once:true});
  function draw(g){
    if(!g.active||!g.neighbor)return;
    g.active.style.transform=`translate3d(${g.dx.toFixed(2)}px,0,0)`;
    g.neighbor.style.transform=`translate3d(${(g.direction*g.width+g.dx).toFixed(2)}px,${g.previewOffsetY||0}px,0)`;
    g.nav?.style.setProperty('--tab-index',String(g.startIndex-g.dx/g.width));
  }
  function beginSlide(g){
    // Read dimensions before switching the neighbors to absolute positioning.
    const active=panes[g.view],neighbor=panes[g.next];
    prepareView(g.next);
    g.width=Math.max(1,window.innerWidth);
    g.active=active;g.neighbor=neighbor;
    g.nav=document.querySelector('.wt-primary-tabs');
    g.startIndex=names.indexOf(g.view);
    const height=Math.ceil(active.getBoundingClientRect().height);
    track.style.height=`${Math.max(1,height)}px`;
    active.classList.add('wt-track-visible');
    neighbor.classList.add('wt-track-visible');
    track.classList.add('wt-section-dragging');
    // A destination can be far shorter than the current (scrolled) page.
    // Bound its preview to a real content area instead of revealing an empty
    // background until the release. Scroll to that matching position on commit
    // so the live content does not shift vertically at the hand-off.
    const trackTop=track.getBoundingClientRect().top+window.scrollY;
    const neighborHeight=neighbor.scrollHeight;
    const bodyBottom=parseFloat(getComputedStyle(document.body).paddingBottom)||0;
    const maxDestinationScroll=Math.max(0,trackTop+neighborHeight+bodyBottom-window.innerHeight);
    g.targetScroll=Math.min(window.scrollY,maxDestinationScroll);
    g.previewOffsetY=Math.round(window.scrollY-g.targetScroll);
    document.documentElement.classList.add('wt-screen-swiping');
    draw(g);
  }
  function start(x,y,target,kind,id){
    if(settling||gesture)return;
    if(shouldIgnore(target))return;
    const row=target.closest('#daysListContainer .swipe-row,#viewPeriods .wt-agg-swipe');
    gesture={x0:x,y0:y,x,y,axis:'pending',kind,id,row,origin:target,
      view:currentView,dx:0,active:null,neighbor:null,measure:[{x,t:performance.now()}]};
  }
  function move(x,y,event){
    const g=gesture;if(!g)return;
    g.x=x;g.y=y;
    const dx=x-g.x0,dy=y-g.y0;
    const now=performance.now();
    g.measure.push({x,t:now});
    g.measure=g.measure.filter(p=>now-p.t<130).slice(-8);
    if(g.axis==='pending'){
      if(Math.abs(dx)<10&&Math.abs(dy)<10)return;
      if(Math.abs(dy)>Math.abs(dx)*.8){g.axis='vertical';return;}
      if(Math.abs(dx)<Math.abs(dy)*1.4)return;
      // A leftward drag on a work card belongs to its delete gesture.
      if(g.row&&dx<0){g.axis='card-delete';return;}
      g.axis='horizontal';
      const position=names.indexOf(g.view);
      g.direction=dx<0?1:-1;
      g.next=names[position+g.direction];
      if(!g.next){g.axis='edge';return;}
      beginSlide(g);
    }
    if(g.axis==='horizontal'){
      if(event?.cancelable)event.preventDefault();
      g.dx=Math.min(g.width,Math.max(-g.width,dx));
      draw(g);
    }
    if(g.axis==='edge'&&event?.cancelable)event.preventDefault();
  }
  function velocity(g){
    const now=performance.now();
    const points=g.measure.filter(p=>now-p.t<120);
    if(points.length<2)return 0;
    return (points[points.length-1].x-points[0].x)/Math.max(1,points[points.length-1].t-points[0].t);
  }
  function end(accept,x,y){
    const g=gesture;if(!g)return;
    gesture=null;
    if(g.axis!=='horizontal'||!g.active)return;
    const dx=(x??g.x)-g.x0,dy=(y??g.y)-g.y0;
    const alignedVelocity=Math.sign(dx)*velocity(g);
    const complete=accept&&Math.abs(dx)>Math.abs(dy)*1.4&&
      (Math.abs(dx)>=g.width*.48||(Math.abs(dx)>=g.width*.13&&alignedVelocity>.52));
    clickBlock=g.origin;clickBlockUntil=Date.now()+650;
    settling=true;
    let finished=false;
    const finish=()=>{
      if(finished)return;finished=true;
      if(complete){
        // Keep the exact finger-positioned next panel until the hand-off.
        // Match the already-visible neighbor preview, even when the source
        // page is much taller and the destination needs a clamped scroll.
        wtViewScroll.set(g.next,g.targetScroll);
      }
      g.active.style.transition='';g.neighbor.style.transition='';
      g.active.style.transform='';g.neighbor.style.transform='';
      g.active.classList.remove('wt-track-visible');
      g.neighbor.classList.remove('wt-track-visible');
      track.classList.remove('wt-section-dragging');
      track.style.height='';
      document.documentElement.classList.remove('wt-screen-swiping');
      g.nav?.classList.remove('wt-screen-tab-settling');
      if(complete){
        // The target view was already fully rendered before the swipe began.
        // Do not run a second render or an opacity fade during the hand-off.
        switchView(g.next,{prepared:true,skipEntrance:true});
      }else{
        $(ids[g.next]).style.display='none';
        if(g.next==='main'){
          summary.style.display='none';
          $('salarySummaryTile').hidden=true;
        }
        g.nav?.style.setProperty('--tab-index',String(g.startIndex));
      }
      settling=false;
    };
    if(reduce()){finish();return;}
    const targetX=complete?-g.direction*g.width:0;
    const duration=complete?240:205;
    const easing='cubic-bezier(.20,.78,.25,1)';
    for(const pane of [g.active,g.neighbor])pane.style.transition=`transform ${duration}ms ${easing}`;
    g.nav?.classList.add('wt-screen-tab-settling');
    g.nav?.style.setProperty('--tab-index',String(complete?g.startIndex+g.direction:g.startIndex));
    g.active.style.transform=`translate3d(${targetX}px,0,0)`;
    g.neighbor.style.transform=`translate3d(${g.direction*g.width+targetX}px,${g.previewOffsetY||0}px,0)`;
    g.active.addEventListener('transitionend',event=>{
      if(event.target===g.active&&event.propertyName==='transform')finish();
    },{once:true});
    setTimeout(finish,duration+90);
  }
  function cancelGesture(){if(gesture)end(false,gesture.x,gesture.y);}
  document.addEventListener('touchstart',event=>{
    if(event.touches.length!==1){cancelGesture();return;}
    const touch=event.changedTouches[0];
    start(touch.clientX,touch.clientY,event.target,'touch',touch.identifier);
  },{passive:true});
  document.addEventListener('touchmove',event=>{
    const g=gesture;if(!g||g.kind!=='touch')return;
    const touch=Array.from(event.touches).find(item=>item.identifier===g.id);
    if(touch)move(touch.clientX,touch.clientY,event);
  },{passive:false});
  document.addEventListener('touchend',event=>{
    const g=gesture;if(!g||g.kind!=='touch')return;
    const touch=Array.from(event.changedTouches).find(item=>item.identifier===g.id);
    if(touch)end(true,touch.clientX,touch.clientY);
  },{passive:true});
  document.addEventListener('touchcancel',cancelGesture,{passive:true});
  document.addEventListener('pointerdown',event=>{
    if(event.pointerType==='touch'||event.button!==0)return;
    start(event.clientX,event.clientY,event.target,'pointer',event.pointerId);
  },{passive:true});
  document.addEventListener('pointermove',event=>{
    if(gesture?.kind==='pointer'&&gesture.id===event.pointerId)move(event.clientX,event.clientY,null);
  },{passive:true});
  document.addEventListener('pointerup',event=>{
    if(gesture?.kind==='pointer'&&gesture.id===event.pointerId)end(true,event.clientX,event.clientY);
  },{passive:true});
  document.addEventListener('pointercancel',()=>{if(gesture?.kind==='pointer')cancelGesture();},{passive:true});
  document.addEventListener('click',event=>{
    if(Date.now()>=clickBlockUntil||!clickBlock)return;
    if(event.target===clickBlock||clickBlock.contains?.(event.target)||event.target.contains?.(clickBlock)){
      event.preventDefault();event.stopImmediatePropagation();clickBlock=null;clickBlockUntil=0;
    }
  },true);
}

function wtInstallNavigation(){
  const topNames=['main','periods','settings'];
  const topIds=['viewMain','viewPeriods','viewSettings'];
  const tabs=Array.from(document.querySelectorAll('.wt-primary-tabs > .segment-btn'));
  tabs.forEach((tab,index)=>{
    const panel=$(topIds[index]);
    tab.setAttribute('aria-controls',panel.id);tab.tabIndex=index===0?0:-1;
    panel.setAttribute('aria-labelledby',tab.id);
    tab.addEventListener('keydown',event=>{
      let next=index;
      if(event.key==='ArrowRight')next=(index+1)%tabs.length;
      else if(event.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;
      else if(event.key==='Home')next=0;
      else if(event.key==='End')next=tabs.length-1;
      else return;
      event.preventDefault();switchView(topNames[next]);tabs[next].focus({preventScroll:true});
    });
  });
  const periodNames=['weekly','monthly','yearly','alltime'];
  const periodIds=['viewWeekly','viewMonthly','viewYearly','viewAllTime'];
  const periodTabs=Array.from(document.querySelectorAll('.wt-period-tabs > .segment-btn'));
  periodTabs.forEach((tab,index)=>{
    const panel=$(periodIds[index]);
    tab.setAttribute('aria-controls',panel.id);tab.tabIndex=index===0?0:-1;
    panel.setAttribute('aria-labelledby',tab.id);
    tab.addEventListener('keydown',event=>{
      let next=index;
      if(event.key==='ArrowRight')next=(index+1)%periodTabs.length;
      else if(event.key==='ArrowLeft')next=(index+periodTabs.length-1)%periodTabs.length;
      else if(event.key==='Home')next=0;
      else if(event.key==='End')next=periodTabs.length-1;
      else return;
      event.preventDefault();switchPeriod(periodNames[next]);periodTabs[next].focus({preventScroll:true});
    });
  });
  $('newNotes').setAttribute('aria-label','Описание новой записи');
}
function wtShowMessage(element){
  clearTimeout(element._wtMessageTimer);
  element.classList.remove('wt-ui-leaving');element.hidden=false;
}
function wtHideMessage(element){
  clearTimeout(element._wtMessageTimer);
  if(element.hidden)return;
  if(wtShouldReduceMotion()){element.hidden=true;return;}
  element.classList.add('wt-ui-leaving');
  element._wtMessageTimer=setTimeout(()=>{
    element.hidden=true;element.classList.remove('wt-ui-leaving');
  },170);
}

function wtRenderCurrentPeriod(){
  const periodNames=['weekly','monthly','yearly','alltime'];
  const periodIds=['viewWeekly','viewMonthly','viewYearly','viewAllTime'];
  const selected=periodNames.indexOf(currentPeriod);
  const control=document.querySelector('.wt-period-tabs');
  control?.style.setProperty('--tab-index',String(Math.max(0,selected)));
  for(let index=0;index<periodIds.length;index++){
    const visible=index===selected;
    $(periodIds[index]).style.display=visible?'block':'none';
    const tab=$( ['periodBtnWeekly','periodBtnMonthly','periodBtnYearly','periodBtnAllTime'][index] );
    tab.classList.remove('wt-pressed');
    tab.classList.toggle('active',visible);
    tab.setAttribute('aria-selected',String(visible));
    tab.tabIndex=visible?0:-1;
  }
  if(currentPeriod==='weekly')renderWeekly();
  else if(currentPeriod==='monthly')renderMonthly();
  else if(currentPeriod==='yearly')renderYearly();
  else renderAllTime();
}
function switchPeriod(period){
  if(!['weekly','monthly','yearly','alltime'].includes(period))return;
  if(currentPeriod===period)return;
  currentPeriod=period;
  wtRenderCurrentPeriod();
  if(currentView==='periods'){
    // Do not leave the user scrolled far down in the previous period list.
    wtViewScroll.set('periods',0);
    if(wtSheetSession){wtSheetSession.y=0;document.body.style.top='0px';}
    else window.scrollTo({top:0,behavior:'instant'});
  }
  const pane=$({weekly:'viewWeekly',monthly:'viewMonthly',yearly:'viewYearly',alltime:'viewAllTime'}[period]);
  if(pane && !wtShouldReduceMotion() && pane.animate){
    try{pane.animate([{opacity:.8},{opacity:1}],{duration:155,easing:'ease-out'});}catch(_){}
  }
}
function switchView(view, {prepared=false,skipEntrance=false}={}) {
  const ranks={main:0,periods:1,settings:2};
  if(!Object.prototype.hasOwnProperty.call(ranks,view))return;
  if(currentView===view)return;
  wtViewScroll.set(currentView,wtSheetSession?.y ?? window.scrollY);
  const paneIds={main:'viewMain',periods:'viewPeriods',settings:'viewSettings'};
  for(const id of Object.values(paneIds)){
    const panel=$(id);
    if(panel._wtTabAnimation){
      try{panel._wtTabAnimation.cancel();}catch(_){}
      panel._wtTabAnimation=null;
    }
    panel.classList.remove('wt-tab-enter');
  }
  currentView=view;
  $('salarySummaryTile').hidden=settings.hourlyRateEnabled===false || view!=='main';
  document.querySelector('.wt-primary-tabs')?.style.setProperty('--tab-index',String(ranks[view]));
  for(const [name,id] of Object.entries(paneIds))$(id).style.display=name===view?'block':'none';
  const track=document.getElementById('wt-section-track');
  if(track){
    for(const pane of track.querySelectorAll(':scope > .wt-section-pane'))
      pane.classList.toggle('is-active',pane.dataset.view===view);
  }
  $('summaryGrid').style.display=view==='main'?'grid':'none';
  for(const [id,name] of [['tabBtnMain','main'],['tabBtnPeriods','periods'],['tabBtnSettings','settings']]){
    const button=$(id);
    const selected=name===view;
    button.classList.remove('wt-pressed');
    if(button._wtReleaseTimer){clearTimeout(button._wtReleaseTimer);button._wtReleaseTimer=null;}
    button.classList.toggle('active',selected);
    button.setAttribute('aria-selected',String(selected));
    button.tabIndex=selected?0:-1;
  }
  if(!prepared){
    if(view==='periods')wtRenderCurrentPeriod();
    if(view==='settings')renderSettings();
  }
  wtRestoreViewScroll(view);
  const pane=$(paneIds[view]);
  if(pane && !wtShouldReduceMotion() && pane.animate){
    try{
      const animation=pane.animate([{opacity:.84},{opacity:1}],{
        duration:175,easing:'cubic-bezier(.22,.75,.3,1)',fill:'none'
      });
      pane._wtTabAnimation=animation;
      const clear=()=>{if(pane._wtTabAnimation===animation)pane._wtTabAnimation=null;};
      animation.onfinish=clear;
      animation.oncancel=clear;
    }catch(_){}
  }
}

