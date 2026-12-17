"use strict";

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
function createSheetOverlay() {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.addEventListener('click', event => {
    if (event.target === overlay && overlay.parentElement === sheetRoot) closeSheet();
  });
  return overlay;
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
