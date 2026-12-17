"use strict";

const VIEWS = {
  main: { pane: 'viewMain', button: 'tabBtnMain' },
  periods: { pane: 'viewPeriods', button: 'tabBtnPeriods' },
  settings: { pane: 'viewSettings', button: 'tabBtnSettings' }
};
const REPORTS = {
  weekly: { pane: 'viewWeekly', button: 'periodBtnWeekly', kind: 'week' },
  monthly: { pane: 'viewMonthly', button: 'periodBtnMonthly', kind: 'month' },
  yearly: { pane: 'viewYearly', button: 'periodBtnYearly', kind: 'year' },
  alltime: { pane: 'viewAllTime', button: 'periodBtnAllTime', kind: 'all' }
};

// ---------- Навигация по вкладкам ----------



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
  function start(x,y,target,kind,id){
    if(settling||gesture)return;
    if(shouldIgnore(target))return;
    const row=target.closest('#daysListContainer .swipe-row,#viewPeriods .wt-agg-swipe');
    gesture={x0:x,y0:y,x,y,axis:'pending',kind,id,row,origin:target,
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
    g.active.addEventListener('transitionend',event=>{
      if(event.target===g.active&&event.propertyName==='transform')finish();
    },{once:true});
    setTimeout(finish,duration+90);
  }
  function cancelGesture(){if(gesture)end(false,gesture.x,gesture.y);}
  // A rotation invalidates the pane width captured at the start of a swipe.
  window.addEventListener('resize', () => {
    if (gesture?.active && gesture.width !== window.innerWidth) cancelGesture();
  });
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

function bindTabs(tabs, select) {
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(index));
    tab.addEventListener('keydown', event => {
      let next;
      switch (event.key) {
        case 'ArrowRight': next = (index + 1) % tabs.length; break;
        case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break;
        case 'Home': next = 0; break;
        case 'End': next = tabs.length - 1; break;
        default: return;
      }
      event.preventDefault();
      select(next);
      tabs[next].focus({ preventScroll: true });
    });
  });
}

function wtInstallNavigation() {
  for (const [panels, select] of [[VIEWS, switchView], [REPORTS, switchPeriod]]) {
    const names = Object.keys(panels);
    const tabs = names.map(name => $(panels[name].button));
    tabs.forEach((tab, index) => {
      const panel = $(panels[names[index]].pane);
      tab.setAttribute('aria-controls', panel.id);
      tab.tabIndex = index === 0 ? 0 : -1;
      panel.setAttribute('aria-labelledby', tab.id);
    });
    bindTabs(tabs, index => select(names[index]));
  }
  $('newNotes').setAttribute('aria-label','Описание новой записи');
}

function selectPanel(panels, current, selector) {
  const names = Object.keys(panels);
  document.querySelector(selector).style.setProperty('--tab-index', String(names.indexOf(current)));
  for (const name of names) {
    const { pane, button } = panels[name];
    const tab = $(button);
    const selected = name === current;
    $(pane).hidden = !selected;
    tab.classList.remove('wt-pressed');
    clearTimeout(tab._wtReleaseTimer);
    tab._wtReleaseTimer = null;
    tab.classList.toggle('active', selected);
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
}

let renderedReportKey = '';

function currentReportKey() {
  return [tracker.currentPeriod, tracker.renderRevision, tracker.settingsRevision].join(':');
}

function wtRenderCurrentPeriod() {
  selectPanel(REPORTS, tracker.currentPeriod, '.wt-period-tabs');
  const key = currentReportKey();
  if (renderedReportKey === key) return;
  renderReport(REPORTS[tracker.currentPeriod]);
  renderedReportKey = key;
}

// Sections and reports share the visible area. Only the latest fade may run.
let panelFade = null;

function cancelPanelFade() {
  panelFade?.cancel();
  panelFade = null;
}

function fadePanel(pane, opacity, duration, easing) {
  if (wtShouldReduceMotion() || !pane?.animate) return;
  const animation = pane.animate([{ opacity }, { opacity: 1 }], { duration, easing });
  panelFade = animation;
  animation.onfinish = animation.oncancel = () => {
    if (panelFade === animation) panelFade = null;
  };
}

function switchPeriod(period){
  if (!Object.hasOwn(REPORTS, period)) return;
  if(tracker.currentPeriod===period)return;
  cancelPanelFade();
  tracker.currentPeriod=period;
  wtRenderCurrentPeriod();
  syncUndoLocation();
  if(tracker.currentView==='periods'){
    // Do not leave the user scrolled far down in the previous period list.
    wtViewScroll.set('periods',0);
    if(wtSheetSession){wtSheetSession.y=0;document.body.style.top='0px';}
    else window.scrollTo({top:0,behavior:'instant'});
    fadePanel($(REPORTS[period].pane), .8, 155, 'ease-out');
  }
}
function switchView(view, {prepared=false}={}) {
  if (!Object.hasOwn(VIEWS, view)) return;
  if(tracker.currentView===view)return;
  wtViewScroll.set(tracker.currentView,wtSheetSession?.y ?? window.scrollY);
  cancelPanelFade();
  tracker.currentView=view;
  syncUndoLocation();
  $('salarySummaryTile').hidden=tracker.settings.hourlyRateEnabled===false || view!=='main';
  selectPanel(VIEWS, view, '.wt-primary-tabs');
  const track=document.getElementById('wt-section-track');
  if(track){
    for(const pane of track.querySelectorAll(':scope > .wt-section-pane'))
      pane.classList.toggle('is-active',pane.dataset.view===view);
  }
  $('summaryGrid').hidden=view!=='main';
  if(!prepared){
    if(view==='periods')wtRenderCurrentPeriod();
    if(view==='settings')renderSettings();
  }
  wtRestoreViewScroll(view);
  // A swipe has already brought the prepared pane into view.
  if (!prepared) fadePanel($(VIEWS[view].pane), .84, 175, 'cubic-bezier(.22,.75,.3,1)');
}
