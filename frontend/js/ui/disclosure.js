"use strict";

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
