"use strict";

// Компактное автоматическое уведомление, не закрывает экран и не мешает работе.
function showNotice(message,kind='success',duration=3200){
  const el=document.getElementById('wtNotice');
  if(!el)return;
  el.textContent=message;
  el.className='wt-notice '+kind;
  wtShowMessage(el,duration);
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
