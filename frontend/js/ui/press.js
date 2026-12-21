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
    if(el.matches('.entry-summary')){
      const row=el.closest('.swipe-row, .wt-period-entry');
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
  document.addEventListener('pointerdown',e=>{
    clear(true);
    if(!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;
    const el=pick(e.target);
    if(!el||el.matches('.segment-btn,:disabled,[aria-disabled="true"]'))return;
    if(el._wtReleaseTimer){clearTimeout(el._wtReleaseTimer);el._wtReleaseTimer=null;}
    active={el,id:e.pointerId,x:e.clientX,y:e.clientY,since:performance.now()};
    setPressed(el,true);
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
    const el=pick(document.activeElement);
    if(el&&!el.matches('.segment-btn,:disabled,[aria-disabled="true"]')){setPressed(el,true);}
  });
  document.addEventListener('keyup',e=>{
    if(!['Enter',' '].includes(e.key))return;
    setPressed(pick(document.activeElement),false);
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
