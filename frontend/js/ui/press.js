"use strict";

function wtEnsurePressLabel(button) {
  if (!button || button.tagName !== 'BUTTON' || button.querySelector('.wt-press-label')) return;
  const nodes=Array.from(button.childNodes);
  const meaningful=nodes.filter(node=>node.nodeType===1 || (node.nodeType===3 && node.textContent.trim()));
  // Never rebuild the content of buttons with icons/inputs or complex subtrees.
  if (meaningful.length!==1 || meaningful[0].nodeType!==3) return;
  const span=document.createElement('span');
  span.className='wt-press-label';
  span.textContent=meaningful[0].textContent.trim();
  button.replaceChild(span,meaningful[0]);
}

function wtPrepareButtons(root=document){
  root.querySelectorAll('button').forEach(wtEnsurePressLabel);
}

function wtInstallTactileFeedback(){
  wtPrepareButtons();
  const selector='button, .inline-toggle-row>label, .entry-edit-switches>label, .settings-switch-row, .settings-toggle-row, .wt-theme-choice, .date-stepper-center, .entry-summary';
  let active=null;
  const pick=target=>target instanceof Element?target.closest(selector):null;
  function setPressed(el, pressed){
    if(!el)return;
    el.classList.toggle('wt-pressed',pressed);
    if(el.matches('.entry-summary, .undo-copy')){
      const row=el.closest('.swipe-row, .wt-period-entry, .undo-bar');
      row?.classList.toggle('wt-card-pressed',pressed);
    }
  }
  function clear(immediate=false){
    if(active?.el){
      const el=active.el;
      const held=performance.now()-active.since;
      const delay=immediate?0:Math.max(0,75-held);
      if(el._wtReleaseTimer)clearTimeout(el._wtReleaseTimer);
      if(delay)el._wtReleaseTimer=setTimeout(()=>{
        setPressed(el,false);el._wtReleaseTimer=null;
      },delay);
      else setPressed(el,false);
    }
    active=null;
  }
  function press(target, input){
    clear(true);
    const el=pick(target);
    if(!el||el.matches(':disabled,[aria-disabled="true"]'))return;
    if(el._wtReleaseTimer){clearTimeout(el._wtReleaseTimer);el._wtReleaseTimer=null;}
    active={el,...input,since:performance.now()};
    setPressed(el,true);
  }
  document.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return clear(true);
    press(e.target,{id:e.pointerId,x:e.clientX,y:e.clientY});
  },{capture:true,passive:true});
  document.addEventListener('pointermove',e=>{
    if(active?.id!==e.pointerId)return;
    const dx=e.clientX-active.x,dy=e.clientY-active.y;
    if(dx*dx+dy*dy>100)clear(true);
  },{capture:true,passive:true});
  document.addEventListener('pointerup',e=>{
    if(active?.id===e.pointerId)clear();
  },{capture:true,passive:true});
  for(const name of ['pointercancel','lostpointercapture']){
    document.addEventListener(name,e=>{
      if(active?.id===e.pointerId)clear(true);
    },{capture:true,passive:true});
  }
  document.addEventListener('keydown',e=>{
    if(e.repeat||!['Enter',' '].includes(e.key))return;
    press(document.activeElement,{key:e.key});
  });
  document.addEventListener('keyup',e=>{
    // Enter may have moved focus to a dialog before the key is released.
    if(active?.key===e.key)clear();
  });
  window.addEventListener('blur',()=>{
    clear(true);
    document.querySelectorAll('.wt-pressed').forEach(el=>setPressed(el,false));
  });
  // Inputs keep their native editing and selection mechanics.
  document.addEventListener('change',e=>{
    const el=e.target;
    if(el instanceof Element && el.matches('input[type="time"],input[type="number"]'))wtAnimateValue(el);
  },{passive:true});
}
