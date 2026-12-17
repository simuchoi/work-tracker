"use strict";

// Card swipes to the left remain reserved for deleting Journal/Period entries.
// A right swipe on a card can navigate backwards; controls retain native gestures.
function createSectionSwipes(){
  // The original panels remain mounted in a permanent three-pane track.
  // We never clone or remove the touched DOM during a gesture: this avoids
  // duplicate IDs, transient blank cards, iOS touch cancellation and layout
  // stalls when sliding between large Journal/Periods lists.
  const names=Object.keys(VIEWS);
  const container=document.querySelector('body > .container');
  const summary=$('summaryGrid');
  const track=document.createElement('main');
  track.id='wt-section-track';
  track.className='wt-section-track';
  track.setAttribute('aria-label','Содержимое разделов');
  container.insertBefore(track,summary);
  const panes={};
  for(const name of names){
    const pane=document.createElement('div');
    pane.className='wt-section-pane'+(name===tracker.currentView?' is-active':'');
    pane.dataset.view=name;
    if(name==='main')pane.appendChild(summary);
    pane.appendChild($(VIEWS[name].pane));
    track.appendChild(pane);
    panes[name]=pane;
  }
  let gesture=null,settling=false;
  let clickBlock=null,clickBlockUntil=0;
  let preparedSettingsRevision='';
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
    if(name==='periods')wtRenderCurrentPeriod();
    const settingsRevision=tracker.renderRevision+':'+tracker.settingsRevision;
    if(name==='settings'&&preparedSettingsRevision!==settingsRevision){
      renderSettings();
      preparedSettingsRevision=settingsRevision;
    }
    $(VIEWS[name].pane).hidden=false;
    if(name==='main'){
      summary.hidden=false;
      $('salarySummaryTile').hidden=tracker.settings.hourlyRateEnabled===false;
    }
  }
  // Warm the real, initially hidden panels right after the initial data render.
  // Subsequent edits invalidate only the affected cached view. The first
  // horizontal drag can therefore start without building an entire page.
  document.addEventListener('wt:sections-ready',()=>{
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(tracker.currentView!=='periods'){
        wtRenderCurrentPeriod();
      }
      if(tracker.currentView!=='settings'){
        renderSettings();
        preparedSettingsRevision=tracker.renderRevision+':'+tracker.settingsRevision;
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
    cancelPanelFade();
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
  function start(x,y,target){
    clickBlock = null;
    if(settling||gesture)return;
    if(shouldIgnore(target))return;
    const row=target.closest('#daysListContainer .swipe-row,#viewPeriods .wt-agg-swipe');
    gesture={x0:x,y0:y,x,y,axis:'pending',row,origin:target,
      view:tracker.currentView,dx:0,active:null,neighbor:null,measure:[{x,t:performance.now()}]};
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
      // A reversal can return to the origin, but cannot expose the opposite edge.
      g.dx = -g.direction * Math.max(0, Math.min(g.width, -g.direction * dx));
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
    const complete=accept && -g.direction * dx > Math.abs(dy)*1.4 &&
      (Math.abs(dx)>=g.width*.48||(Math.abs(dx)>=g.width*.13&&alignedVelocity>.52));
    clickBlock=g.origin;clickBlockUntil=Date.now()+650;
    settling=true;
    let finished=false, timeout;
    const finish=()=>{
      if(finished)return;finished=true;
      clearTimeout(timeout);
      g.active.removeEventListener('transitionend', onTransitionEnd);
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
        switchView(g.next,{prepared:true});
      }else{
        $(VIEWS[g.next].pane).hidden=true;
        if(g.next==='main'){
          summary.hidden=true;
          $('salarySummaryTile').hidden=true;
        }
        g.nav?.style.setProperty('--tab-index',String(g.startIndex));
      }
      settling=false;
    };
    if(wtShouldReduceMotion()){finish();return;}
    const targetX=complete?-g.direction*g.width:0;
    const duration=complete?240:205;
    const easing='cubic-bezier(.20,.78,.25,1)';
    for(const pane of [g.active,g.neighbor])pane.style.transition=`transform ${duration}ms ${easing}`;
    g.nav?.classList.add('wt-screen-tab-settling');
    g.nav?.style.setProperty('--tab-index',String(complete?g.startIndex+g.direction:g.startIndex));
    g.active.style.transform=`translate3d(${targetX}px,0,0)`;
    g.neighbor.style.transform=`translate3d(${g.direction*g.width+targetX}px,${g.previewOffsetY||0}px,0)`;
    function onTransitionEnd(event){
      if(event.target===g.active&&event.propertyName==='transform')finish();
    }
    g.active.addEventListener('transitionend', onTransitionEnd);
    timeout = setTimeout(finish,duration+90);
  }
  document.addEventListener('click',event=>{
    if(!event.detail || Date.now()>=clickBlockUntil || !clickBlock)return;
    if(event.target===clickBlock||clickBlock.contains?.(event.target)||event.target.contains?.(clickBlock)){
      event.preventDefault();event.stopImmediatePropagation();clickBlock=null;clickBlockUntil=0;
    }
  },true);
  return { start, move, end };
}
