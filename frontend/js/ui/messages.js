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

function pauseMessage(state) {
  if (state.timer === null) return;
  clearTimeout(state.timer);
  state.remaining = Math.max(0, state.remaining - (performance.now() - state.started));
  state.timer = null;
}

function wtPauseMessages() {
  for (const state of wtActiveMessages.values()) pauseMessage(state);
}

// Holding one undo card must not stop other countdowns or notices.
function wtHoldMessage(element, held) {
  const state = wtActiveMessages.get(element);
  if (!state) return;
  state.held = held;
  if (held) pauseMessage(state);
  else wtResumeMessages();
}

function wtResumeMessages(){
  if(wtSheetSession)return;
  for(const [element,state] of wtActiveMessages){
    if(state.held || state.timer!==null)continue;
    state.started = performance.now();
    const tick = () => {
      const remaining = state.remaining - (performance.now() - state.started);
      if (remaining <= 0) {
        wtHideMessage(element);
        state.onExpire?.();
        return;
      }
      const seconds = Math.ceil(remaining / 1000);
      state.onTick?.(seconds);
      const delay = state.onTick ? remaining - (seconds - 1) * 1000 : remaining;
      state.timer = setTimeout(tick, Math.ceil(delay));
    };
    tick();
  }
}

function wtShowMessage(element,duration,onExpire,onTick){
  clearTimeout(wtActiveMessages.get(element)?.timer);
  wtActiveMessages.set(element,{remaining:duration,timer:null,onExpire,onTick});
  element.classList.remove('wt-ui-leaving');element.hidden=false;
  wtResumeMessages();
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
