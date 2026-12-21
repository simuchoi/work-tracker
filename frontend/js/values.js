"use strict";

/** @param {string} id */
const $ = (id) => document.getElementById(id);

// 3.2: one consistent glyph-only motion for time, numbers and live statistics.
// Native iOS time and number controls paint their glyphs differently; a short-lived
// non-interactive text layer gives both the exact same spring without resizing inputs.
const WT_VALUE_FRAMES = [
  {transform:'scale(1)',opacity:1,offset:0},
  {transform:'scale(.86)',opacity:.96,offset:.22},
  {transform:'scale(1.10)',opacity:1,offset:.58},
  {transform:'scale(.985)',opacity:1,offset:.82},
  {transform:'scale(1)',opacity:1,offset:1}
];
const WT_VALUE_DURATION=620;
function wtShouldReduceMotion(){
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
/** @type {WeakMap<Element, Animation>} */
const valueAnimations = new WeakMap();
/** @type {WeakMap<HTMLInputElement, HTMLElement>} */
const valueGhosts = new WeakMap();

/** @param {HTMLInputElement} input */
function syncValue(input) {
  const ghost = valueGhosts.get(input);
  if (!ghost) return;
  ghost.textContent = input.value;
  ghost.parentElement?.style.setProperty('--wt-characters', String(Math.max(5, input.value.length)));
}

/** @param {Element} input */
function wtEnsureValueShell(input) {
  if (!(input instanceof HTMLInputElement) || !input.isConnected || !input.parentElement) return;
  const existing = valueGhosts.get(input);
  if (existing) {
    syncValue(input);
    return existing;
  }
  const shell = document.createElement('span');
  shell.className = 'wt-value-shell wt-persistent';
  const ghost = document.createElement('span');
  ghost.className = 'wt-value-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  // Register before moving a focused native input, which can trigger blur.
  valueGhosts.set(input, ghost);
  input.before(shell);
  shell.append(input, ghost);
  const sync = () => syncValue(input);
  input.addEventListener('focus', () => {
    valueAnimations.get(input)?.cancel();
    shell.classList.add('wt-editing');
  });
  input.addEventListener('blur', () => {
    sync();
    shell.classList.remove('wt-editing');
  });
  input.addEventListener('input', sync);
  input.addEventListener('change', sync);
  sync();
  return ghost;
}

/** @param {ParentNode} [root] */
function wtInitializeValueFields(root=document){
  root.querySelectorAll('.new-entry-card .time-stepper input[type="time"],.new-entry-card .counter-wrap input[type="number"],.entry-details:not([hidden]) .time-stepper input[type="time"],.entry-details:not([hidden]) .counter-wrap input[type="number"]').forEach(wtEnsureValueShell);
}
/** @param {HTMLElement | null} el */
function wtAnimateValue(el) {
  if (!el?.isConnected) return;
  let target = el;
  if (el.matches('input[type="time"],input[type="number"]')) {
    if (el.closest('#wtEarningsThresholdFields')) return;
    const ghost = wtEnsureValueShell(el);
    if (!ghost || document.activeElement === el) return;
    target = ghost;
  }
  if (wtShouldReduceMotion() || !target.animate) return;
  if (target === el && el.tagName !== 'SELECT') {
    const glyph = el.querySelector(':scope > .wt-elastic-text');
    if (glyph instanceof HTMLElement) target = glyph;
    else {
      target = document.createElement('span');
      target.className = 'wt-elastic-text';
      while (el.firstChild) target.appendChild(el.firstChild);
      el.appendChild(target);
    }
  }
  valueAnimations.get(el)?.cancel();
  valueAnimations.set(el, target.animate(WT_VALUE_FRAMES, {
    duration: WT_VALUE_DURATION, easing: 'cubic-bezier(.18,.78,.24,1)', fill: 'none'
  }));
}

/** @param {HTMLElement} el */
function wtAnimateDateCaption(el) {
  valueAnimations.get(el)?.cancel();
  if (wtShouldReduceMotion() || !el.animate) return;
  valueAnimations.set(el, el.animate([{opacity: .65}, {opacity: 1}], { duration: 140, easing: 'ease-out' }));
}

/** @param {string} id @param {string | number} text */
function setText(id, text) {
  const el=$(id);
  if(!el || el.textContent===String(text))return;
  el.textContent=String(text);
  if(id==='newDateWeekday')wtAnimateDateCaption(el);
  else if(/^(totalHoursDisplay|totalOrdersDisplay|totalOrderShiftsDisplay|totalEarningsDisplay|newDateText)$/.test(id))wtAnimateValue(el);
}
