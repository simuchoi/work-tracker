"use strict";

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

// ---------- Диалоги (bottom-sheet вместо alert/confirm/window.prompt) ----------

const sheetRoot = $('sheetRoot');

// Sheet lifecycle is shared by confirmation, actions, import and trash.
let wtSheetSession=null;
let wtSheetSerial=0;
function wtLockSheetBackground(opener=document.activeElement){
  if(wtSheetSession)return;
  const body=document.body;
  const surfaces=[document.querySelector('.container'),document.querySelector('.bottom-dock'),document.querySelector('.wt-messages')].filter(Boolean);
  wtSheetSession={focus:opener,y:window.scrollY,previousTop:body.style.top,surfaces:surfaces.map(el=>[el,el.inert,el.getAttribute('aria-hidden')])};
  wtPauseMessages();
  for(const el of surfaces){
    el.inert=true;
    el.setAttribute('aria-hidden','true');
  }
  body.classList.add('wt-sheet-open');
  body.style.top=`-${wtSheetSession.y}px`;
}
function wtUnlockSheetBackground(restoreFocus=true){
  const session=wtSheetSession;
  if(!session)return;
  wtSheetSession=null;
  document.body.classList.remove('wt-sheet-open');
  document.body.style.top=session.previousTop;
  for(const [el,inert,hidden] of session.surfaces){
    if(hidden===null)el.removeAttribute('aria-hidden');
    else el.setAttribute('aria-hidden',hidden);
    el.inert=inert;
  }
  wtResumeMessages();
  window.scrollTo({top:session.y,behavior:'instant'});
  if(!restoreFocus)return;
  const target=session.focus;
  if(target?.isConnected && target!==document.body && target.getClientRects().length &&
      !target.closest('[hidden],[inert],:disabled')){
    target.focus({preventScroll:true});
  }else{
    document.querySelector('.wt-primary-tabs [aria-selected="true"]')?.focus({preventScroll:true});
  }
}
function closeSheet(){
  const overlay=sheetRoot.querySelector('.modal-overlay');
  if(!overlay){wtUnlockSheetBackground();return;}
  if(overlay.classList.contains('wt-sheet-closing'))return;
  // Preserve the rendered frame when dismissal interrupts entry or snap-back.
  const content=overlay.querySelector('.modal-content');
  if(overlay.getAnimations().length)overlay.style.backgroundColor=getComputedStyle(overlay).backgroundColor;
  for(const animation of content.getAnimations()){
    if(animation.animationName==='wt-ui-sheet-in' || animation.id==='wt-sheet-return'){
      const style=getComputedStyle(content);
      content.style.transform=style.transform;
      content.style.opacity=style.opacity;
      animation.cancel();
    }
  }
  overlay.classList.add('wt-sheet-closing');
  overlay.inert=true;
  const token=++wtSheetSerial;
  const finish=()=>{
    overlay.remove();
    if(token===wtSheetSerial && !sheetRoot.firstElementChild)wtUnlockSheetBackground();
  };
  if(wtShouldReduceMotion()){finish();return;}
  // A replacement sheet skips the dim animation. Wait for whichever exits exist.
  const exits=overlay.getAnimations({subtree:true}).filter(animation=>
    animation.animationName==='wt-ui-dim-out' || animation.animationName==='wt-ui-sheet-out'
  );
  if(!exits.length){finish();return;}
  Promise.allSettled(exits.map(animation=>animation.finished)).then(finish);
}
function wtPresentSheet(overlay,opener){
  const replacing=Boolean(wtSheetSession);
  ++wtSheetSerial;
  wtLockSheetBackground(opener);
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
  let drag=null,frame=0,blockClick=false,returning=null;
  const reset=()=>{
    if(frame)cancelAnimationFrame(frame);frame=0;
    content.style.removeProperty('transform');
    content.classList.remove('wt-sheet-dragging');
    content.classList.add('wt-skip-intro');
  };
  grabber.addEventListener('pointerdown',event=>{
    if(event.button!==0 || !event.isPrimary)return;
    blockClick=false;
    drag={id:event.pointerId,y:event.clientY,distance:0,offset:0};
    grabber.setPointerCapture(event.pointerId);
  });
  grabber.addEventListener('pointermove',event=>{
    if(drag?.id!==event.pointerId)return;
    drag.distance=Math.min(160,Math.max(0,event.clientY-drag.y));
    if((!blockClick && drag.distance<4) || wtShouldReduceMotion())return;
    if(returning){
      const transform=getComputedStyle(content).transform;
      if(transform!=='none')drag.offset=new DOMMatrixReadOnly(transform).m42;
      returning.cancel();
      returning=null;
    }
    blockClick=true;
    content.classList.add('wt-sheet-dragging','wt-skip-intro');
    if(!frame)frame=requestAnimationFrame(()=>{
      frame=0;if(drag)content.style.transform=`translate3d(0,${drag.distance+drag.offset}px,0)`;
    });
  });
  const end=event=>{
    if(drag?.id!==event.pointerId)return;
    const dismiss=event.type==='pointerup' && drag.distance>=70;
    const distance=drag.distance+drag.offset;drag=null;
    if(frame)cancelAnimationFrame(frame);frame=0;
    if(dismiss){
      reset();
      content.style.transform=`translate3d(0,${distance}px,0)`;
      content.style.setProperty('--wt-sheet-offset',distance+'px');
      closeSheet();
    }else if(distance>4 && content.animate && !wtShouldReduceMotion()){
      reset();
      returning=content.animate([{transform:`translate3d(0,${distance}px,0)`},{transform:'translate3d(0,0,0)'}],
        {id:'wt-sheet-return',duration:260,easing:'cubic-bezier(.22,1.16,.36,1)'});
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
  if(replacing){
    overlay.classList.add('wt-skip-intro');
    content.classList.add('wt-skip-intro');
  }
  wtPrepareButtons(overlay);
  sheetRoot.replaceChildren(overlay);
  // Keep the keyboard closed until an editable field is explicitly selected.
  content.focus({preventScroll:true});
}


/** Показ простого уведомления. */
// Компактное автоматическое уведомление, не закрывает экран и не мешает работе.
function showNotice(message,kind='success',duration=3200){
  const el=document.getElementById('wtNotice');
  if(!el)return;
  el.textContent=message;
  el.className='wt-notice '+kind;
  wtShowMessage(el,duration);
}

// A late result must not replace a dialog opened during storage work.
function wtReportSheetResult(session, message, kind){
  if(session===wtSheetSerial)showToast(message,kind);
  else showNotice(message,kind);
}

function showToast(message, kind = 'info', opener) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-content">
      <div class="sheet-title">${kind === 'error' ? '⚠ Ошибка' : 'Сообщение'}</div>
      <p class="sheet-text" id="toastText"></p>
      <button type="button" class="modal-item-btn" id="toastOkBtn">Понятно</button>
    </div>`;
  overlay.querySelector('#toastText').textContent = message;
  wtPresentSheet(overlay, opener);
  overlay.querySelector('#toastOkBtn').addEventListener('click', closeSheet);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeSheet(); });
}

/** Диалог подтверждения. onConfirm вызывается только по явному нажатию кнопки подтверждения. */
function showConfirm({ opener, title, text, confirmLabel = 'Подтвердить', danger = false, requireTypedWord = null, compact = false, onConfirm }) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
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
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeSheet(); });
}

function showActionsSheet(opener) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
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

  // A nested panel may shrink before the parent finishes opening. Cap its
  // natural height instead of reserving empty space until the final frame.
  const size = node.matches('.wt-period-days, .wt-day-group-body, .entry-details') ? 'max-height' : 'height';
  const clearFrame=()=>{
    node.classList.remove('wt-revealing');
    for(const property of [size,'margin-bottom','opacity'])node.style.removeProperty(property);
  };
  node.hidden=false;
  const fullHeight=Math.max(0,node.getBoundingClientRect().height);
  const fullMargin=Math.max(0,parseFloat(getComputedStyle(node).marginBottom)||0);
  // A flex gap appears as soon as a row leaves [hidden]. Include that
  // space in the reveal, even when the user reverses it halfway through.
  let stack = node.parentElement;
  if (stack && getComputedStyle(stack).display === 'contents') stack = stack.parentElement;
  const gap = stack?.matches('.entry-details-inner, .wt-form-reveal')
    ? parseFloat(getComputedStyle(stack).rowGap) || 0 : 0;
  const closed = { h: 0, margin: -gap, opacity: 0 };
  const open = { h: fullHeight, margin: fullMargin, opacity: 1 };
  const from = interrupted || (show ? closed : open);
  const to = show ? open : closed;
  let done=false,frame=0,resolve;
  const finished=new Promise(r=>resolve=r);
  const record={target:show,finished,cancel(){
    if(done)return;
    done=true;cancelAnimationFrame(frame);clearFrame();
    if(wtVisibilityAnimations.get(node)===record)wtVisibilityAnimations.delete(node);
    resolve(false);
  }};
  wtVisibilityAnimations.set(node,record);
  const cleanup=()=>{
    clearFrame();
    node.hidden=!show;
    after?.();
  };
  if(!wtMotionReady || wtShouldReduceMotion() || typeof requestAnimationFrame!=='function' || !node.isConnected){
    wtVisibilityAnimations.delete(node);done=true;cleanup();resolve(true);return finished;
  }
  node.classList.add('wt-revealing');
  // Height is layout work, not a composited layer: do not promote every editor.
  const setFrame=t=>{
    // A child can open while its parent is still expanding.
    if (show) to.h = Math.max(to.h, node.scrollHeight);
    const e=wtRevealEase(t);
    node.style.setProperty(size, (from.h + (to.h - from.h) * e) + 'px');
    node.style.marginBottom=(from.margin+(to.margin-from.margin)*e)+'px';
    node.style.opacity=String(from.opacity+(to.opacity-from.opacity)*e);
  };
  setFrame(0);
  const began=performance.now();
  const step=now=>{
    if(done)return;
    if(!node.isConnected){record.cancel();return;}
    const t=Math.max(0, Math.min(1,(now-began)/Math.max(1,duration)));
    setFrame(t);
    if(t<1){frame=requestAnimationFrame(step);return;}
    done=true;
    wtVisibilityAnimations.delete(node);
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

// Count only the time a message is available outside a modal session.
const wtActiveMessages=new Map();

function wtPauseMessages(){
  const now=performance.now();
  for(const state of wtActiveMessages.values()){
    if(state.timer===null)continue;
    clearTimeout(state.timer);
    state.remaining=Math.max(0,state.remaining-(now-state.started));
    state.timer=null;
  }
}

function wtResumeMessages(){
  if(wtSheetSession)return;
  for(const [element,state] of wtActiveMessages){
    if(state.timer!==null)continue;
    state.started=performance.now();
    state.timer=setTimeout(()=>{
      wtHideMessage(element);
      state.onExpire?.();
    },state.remaining);
  }
}

function wtShowMessage(element,duration,onExpire){
  clearTimeout(wtActiveMessages.get(element)?.timer);
  wtActiveMessages.set(element,{remaining:duration,timer:null,onExpire});
  wtResumeMessages();
  element.classList.remove('wt-ui-leaving');element.hidden=false;
}
function wtHideMessage(element){
  clearTimeout(wtActiveMessages.get(element)?.timer);
  wtActiveMessages.delete(element);
  if(element.hidden)return;
  if(wtSheetSession || wtShouldReduceMotion()){element.hidden=true;return;}
  element.classList.add('wt-ui-leaving');
  const exit=element.getAnimations().find(animation=>animation.transitionProperty==='opacity');
  const finish=()=>{
    if(wtActiveMessages.has(element) || element.getAnimations().some(a=>a.transitionProperty==='opacity' && a!==exit))return;
    element.hidden=true;element.classList.remove('wt-ui-leaving');
  };
  if(exit)exit.finished.then(finish,finish);
  else finish();
}
