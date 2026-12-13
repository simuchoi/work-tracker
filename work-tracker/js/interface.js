"use strict";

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
