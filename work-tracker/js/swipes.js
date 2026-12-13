"use strict";

function initSwipeGestures(){
  let journalGesture=null, swipeFrame=0, clickBlockUntil=0, clickBlockId=null;
  const root=$('daysListContainer');
  const ignore='input,select,textarea,label,a,[contenteditable],button:not(.entry-summary),.date-stepper,.time-stepper,.counter-wrap,.wt-value-shell';
  const findRow=target=>target instanceof Element?target.closest('.swipe-row'):null;
  const queueDraw=()=>{if(!swipeFrame)swipeFrame=requestAnimationFrame(draw);};
  function begin(x,y,target,kind,touchId){
    const row=findRow(target);
    if(row?.classList.contains('wt-swipe-returning') || row?.classList.contains('swipe-completing'))return;
    if(!row||!root.contains(row)||target.closest(ignore)||row.dataset.deleting)return;
    // A fresh finger/tap is an explicit new action, not the synthetic click from touchend.
    clickBlockId=null;clickBlockUntil=0;
    if(journalGesture)finish(false);
    const width=row.getBoundingClientRect().width;
    const threshold=width/3;
    const movingCard=row.querySelector(':scope > .day-card');
    if(!movingCard||!row.querySelector(':scope > .swipe-back'))return;
    journalGesture={row,card:movingCard,id:row.dataset.entryId,kind,touchId,
      x0:x,y0:y,dx:0,targetDx:0,axis:'pending',width,threshold,ready:false};
  }
  function draw(){
    swipeFrame=0;
    const g=journalGesture;
    if(!g||g.axis!=='x')return;
    // Finger and summary share the same position; no low-pass lag or idle RAF loop.
    g.dx=g.targetDx;
    g.card.style.setProperty('transform',`translate3d(${g.dx.toFixed(2)}px,0,0)`,'important');
    g.row.style.setProperty('--swipe-progress',String(Math.min(1,-g.dx/g.threshold)));
    g.row.classList.toggle('swipe-ready',g.ready);
  }
  function move(x,y,event){
    const g=journalGesture;if(!g)return;
    const dx=x-g.x0,dy=y-g.y0;
    if(g.axis==='pending'){
      if(Math.abs(dx)<10&&Math.abs(dy)<10)return;
      // Vertical scrolling remains native; horizontal gesture claims the touch only once.
      if(Math.abs(dy)>Math.abs(dx)||dx>=10){finish(false);return;}
      if(dx>-10||Math.abs(dx)<Math.abs(dy)*1.5)return;
      g.axis='x';g.row.classList.add('is-swiping');g.card.classList.add('swiping');
      g.card.style.setProperty('transition','none','important');
    }
    if(g.axis==='x'){
      if(event?.cancelable)event.preventDefault();
      // Hard cap at one-third width, with zero overscroll while a finger is down.
      g.targetDx=Math.max(-g.threshold,Math.min(0,dx));
      // The commit threshold follows the finger.
      g.ready=(-g.targetDx)>=g.threshold-.5;
      queueDraw();
    }
  }
  function finish(shouldCommit){
    const g=journalGesture;if(!g)return;
    journalGesture=null;
    if(swipeFrame){cancelAnimationFrame(swipeFrame);swipeFrame=0;}
    const didSwipe=g.axis==='x';
    // An in-flight rAF may not yet have drawn the last touch sample.
    if(didSwipe){
      g.dx=g.targetDx;
      g.card.style.setProperty('transform',`translate3d(${g.dx.toFixed(2)}px,0,0)`,'important');
    }
    const del=shouldCommit&&didSwipe&&g.ready;
    if(didSwipe){clickBlockUntil=Date.now()+800;clickBlockId=g.id;}
    g.card.classList.remove('swiping');
    if(del){
      g.row.dataset.deleting='1';
      g.row.classList.add('is-swiping','swipe-ready','swipe-completing');
      // Start from the exact finger position; a separate flight continues after release.
      g.card.style.setProperty('transform',`translate3d(${g.dx.toFixed(2)}px,0,0)`,'important');
      if(wtShouldReduceMotion()){void handleSoftDelete(g.id);return;}
      g.card.classList.add('swipe-dismiss');
      g.card.style.setProperty('transition','transform 220ms cubic-bezier(.25,.75,.30,1)','important');
      const destination=-(g.width+36);
      const flightMs=220;
      let done=false;
      const collapse=()=>{
        if(done)return;done=true;
        g.card.removeEventListener('transitionend',onFlightEnd);
        clearTimeout(flightFallback);
        if(!g.row.isConnected){void handleSoftDelete(g.id);return;}
        const currentHeight=g.row.offsetHeight;
        g.row.style.height=`${currentHeight}px`;
        g.row.classList.add('swipe-collapse');
        requestAnimationFrame(()=>{g.row.style.height='0px';});
        let committed=false;
        const commit=()=>{
          if(committed)return;committed=true;
          clearTimeout(collapseFallback);
          g.row.removeEventListener('transitionend',onCollapseEnd);
          void handleSoftDelete(g.id);
        };
        const onCollapseEnd=e=>{if(e.target===g.row&&e.propertyName==='height')commit();};
        g.row.addEventListener('transitionend',onCollapseEnd);
        const collapseFallback=setTimeout(commit,270);
      };
      const onFlightEnd=e=>{if(e.target===g.card&&e.propertyName==='transform')collapse();};
      g.card.addEventListener('transitionend',onFlightEnd);
      const flightFallback=setTimeout(collapse,flightMs+90);
      requestAnimationFrame(()=>{g.card.style.setProperty('transform',`translate3d(${destination}px,0,0)`,'important');});
    }else if(didSwipe){
      g.row.classList.remove('is-swiping','swipe-ready');
      g.row.classList.add('wt-swipe-returning');
      g.card.classList.add('swipe-return');
      g.card.style.setProperty('transition','transform 320ms cubic-bezier(.22,.78,.25,1)','important');
      // Spring easing gives a slight sense of inertia with no forced deletion.
      g.card.style.setProperty('transform','translate3d(0,0,0)','important');
      let cleaned=false;
      const cleanup=()=>{
        if(cleaned)return;cleaned=true;
        g.card.removeEventListener('transitionend',onReturnEnd);
        g.card.classList.remove('swipe-return');
        g.row.classList.remove('wt-swipe-returning');
        g.card.style.removeProperty('transform');
        g.card.style.removeProperty('transition');
        g.row.style.removeProperty('--swipe-progress');
      };
      const onReturnEnd=e=>{if(e.target===g.card&&e.propertyName==='transform')cleanup();};
      g.card.addEventListener('transitionend',onReturnEnd);
      setTimeout(cleanup,wtShouldReduceMotion()?0:360);
    }else{
      g.row.classList.remove('is-swiping','swipe-ready');
    }
  }
  root.addEventListener('touchstart',e=>{
    if(e.touches.length!==1){finish(false);return;}
    const t=e.changedTouches[0];begin(t.clientX,t.clientY,e.target,'touch',t.identifier);
  },{passive:true});
  root.addEventListener('contextmenu',e=>{
    if(journalGesture?.kind==='touch' && journalGesture.row===findRow(e.target))e.preventDefault();
  });
  document.addEventListener('touchmove',e=>{
    const g=journalGesture;if(!g||g.kind!=='touch')return;
    const t=Array.from(e.touches).find(t=>t.identifier===g.touchId);
    if(t)move(t.clientX,t.clientY,e);
  },{passive:false});
  document.addEventListener('touchend',e=>{
    const g=journalGesture;
    if(g&&g.kind==='touch'&&Array.from(e.changedTouches).some(t=>t.identifier===g.touchId))finish(true);
  },{passive:true});
  document.addEventListener('touchcancel',()=>{if(journalGesture?.kind==='touch')finish(false);},{passive:true});
  root.addEventListener('pointerdown',e=>{
    if(e.pointerType==='touch'||e.button!==0)return;
    begin(e.clientX,e.clientY,e.target,'mouse',null);
  });
  document.addEventListener('pointermove',e=>{if(journalGesture?.kind==='mouse')move(e.clientX,e.clientY,e);});
  document.addEventListener('pointerup',()=>{if(journalGesture?.kind==='mouse')finish(true);});
  document.addEventListener('pointercancel',()=>{if(journalGesture?.kind==='mouse')finish(false);});
  root.addEventListener('click',e=>{
    const row=findRow(e.target);
    if(row&&row.dataset.entryId===clickBlockId&&Date.now()<clickBlockUntil){e.preventDefault();e.stopImmediatePropagation();}
  },true);
}

function initAggregateSwipeGestures(){
  const roots=Array.from(document.querySelectorAll('.wt-period-list'));
  let gesture=null;
  let frame=0;
  let suppressClickUntil=0;
  const redraw=()=>{
    frame=0;
    if(!gesture||gesture.axis!=='x')return;
    const g=gesture;
    // Track the finger exactly; the whole card slides, including salary/metrics.
    g.rendered=g.target;
    g.card.style.setProperty('transform',`translate3d(${g.rendered.toFixed(2)}px,0,0)`,'important');
    g.row.classList.toggle('swipe-ready',g.ready);
  };
  const requestDraw=()=>{if(!frame)frame=requestAnimationFrame(redraw);};
  const begin=(x,y,target,kind,touchId)=>{
    if(!(target instanceof Element))return;
    const row=target.closest('.wt-agg-swipe');
    if(!row||!roots.some(root=>root.contains(row))||row.classList.contains('wt-swipe-returning'))return;
    if(target.closest('.wt-period-days')||target.closest('input,select,textarea,button:not(.wt-period-summary)')||!target.closest('.wt-agg-swipe-card'))return;
    const card=row.querySelector(':scope > .wt-agg-swipe-card');
    if(!card)return;
    if(gesture)finish(false);
    const width=row.getBoundingClientRect().width;
    gesture={row,card,kind,touchId,x0:x,y0:y,axis:'pending',threshold:width/3,rendered:0,target:0,ready:false};
  };
  const move=(x,y,event)=>{
    if(!gesture)return;
    const g=gesture;
    const dx=x-g.x0,dy=y-g.y0;
    if(g.axis==='pending'){
      if(Math.abs(dx)<10&&Math.abs(dy)<10)return;
      // Do not intercept vertical scrolling of the Periods list.
      if(Math.abs(dy)>Math.abs(dx)*.82 || dx>=0 || Math.abs(dx)<Math.abs(dy)*1.5){finish(false);return;}
      g.axis='x';
      g.row.classList.add('is-swiping');
      g.card.classList.add('swiping');
    }
    if(g.axis==='x'){
      if(event?.cancelable)event.preventDefault();
      g.target=Math.max(-g.threshold,Math.min(0,dx));
      g.ready=-g.target>=g.threshold-.5;
      requestDraw();
    }
  };
  const finish=(commit)=>{
    const g=gesture;if(!g)return;
    gesture=null;
    if(frame){cancelAnimationFrame(frame);frame=0;}
    if(g.axis==='pending')return;
    const ready=commit&&g.axis==='x'&&g.ready;
    suppressClickUntil=Date.now()+600;
    g.row.classList.add('wt-swipe-returning');
    g.card.classList.remove('swiping');
    g.row.classList.remove('swipe-ready','is-swiping');
    g.card.classList.add('swipe-return');
    // Animate the whole card back before showing the confirmation sheet.
    g.card.style.setProperty('transform','translate3d(0,0,0)','important');
    const clean=()=>{
      g.card.classList.remove('swipe-return');
      g.row.classList.remove('wt-swipe-returning');
      g.card.style.removeProperty('transform');
    };
    setTimeout(clean,wtShouldReduceMotion()?0:350);
    if(ready)wtConfirmAggregateDelete(g.row.dataset.aggKind,g.row.dataset.aggKey);
  };
  for(const root of roots){
    // No separate swipe-delete button; drag the card itself to reveal "Удалить".
    root.addEventListener('click',event=>{
      if(Date.now()<suppressClickUntil){event.preventDefault();event.stopImmediatePropagation();}
    },true);
    root.addEventListener('touchstart',e=>{
      if(e.touches.length!==1)return;
      const t=e.changedTouches[0];begin(t.clientX,t.clientY,e.target,'touch',t.identifier);
    },{passive:true});
    root.addEventListener('pointerdown',e=>{
      if(e.pointerType==='touch'||e.button!==0)return;
      begin(e.clientX,e.clientY,e.target,'mouse',null);
    });
  }
  document.addEventListener('touchmove',e=>{
    const g=gesture;if(!g||g.kind!=='touch')return;
    const t=Array.from(e.touches).find(t=>t.identifier===g.touchId);
    if(t)move(t.clientX,t.clientY,e);
  },{passive:false});
  document.addEventListener('touchend',e=>{
    const g=gesture;
    if(g?.kind==='touch'&&Array.from(e.changedTouches).some(t=>t.identifier===g.touchId))finish(true);
  },{passive:true});
  document.addEventListener('touchcancel',()=>{if(gesture?.kind==='touch')finish(false);});
  document.addEventListener('pointermove',e=>{if(gesture?.kind==='mouse')move(e.clientX,e.clientY,e);});
  document.addEventListener('pointerup',()=>{if(gesture?.kind==='mouse')finish(true);});
  document.addEventListener('pointercancel',()=>{if(gesture?.kind==='mouse')finish(false);});
}
