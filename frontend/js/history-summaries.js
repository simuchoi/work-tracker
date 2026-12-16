"use strict";

// Keep the real button in the tab order. Only release the static markup of
// collapsed summaries far outside the viewport. Never move an editor.
/** @type {WeakMap<Element, IntersectionObserver>} */
const summaryObservers = new WeakMap();
/** @type {WeakMap<HTMLButtonElement, string>} */
const compactSummaries = new WeakMap();

/** @param {HTMLButtonElement} button */
function restoreSummary(button) {
  const markup = compactSummaries.get(button);
  if (!markup) return;
  compactSummaries.delete(button);
  button.innerHTML = markup;
  button.removeAttribute('aria-label');
  button.style.removeProperty('height');
  button.removeEventListener('focus', restoreFocusedSummary);
  button.removeEventListener('click', restoreFocusedSummary, true);
}

/** @param {Event} event */
function restoreFocusedSummary(event) {
  if (event.currentTarget instanceof HTMLButtonElement) restoreSummary(event.currentTarget);
}

/** @param {IntersectionObserverEntry[]} entries */
function updateSummaryVisibility(entries) {
  for (const { target, isIntersecting, boundingClientRect } of entries) {
    if (!(target instanceof HTMLButtonElement) || !target.isConnected) continue;
    if (isIntersecting) {
      restoreSummary(target);
      continue;
    }
    if (!boundingClientRect.height || target.hasAttribute('aria-label') ||
        target.getAttribute('aria-expanded') !== 'false' || target === document.activeElement ||
        target.closest('.is-swiping, .wt-swipe-returning, .wt-card-pressed, .wt-track-visible')) continue;
    compactSummaries.set(target, target.innerHTML);
    const label = Array.from(target.querySelectorAll('span, .entry-summary-note'),
      part => part.childElementCount ? '' : part.textContent?.trim()).filter(Boolean).join(' ');
    target.setAttribute('aria-label', label);
    target.style.height = boundingClientRect.height + 'px';
    target.replaceChildren();
    target.addEventListener('focus', restoreFocusedSummary);
    target.addEventListener('click', restoreFocusedSummary, true);
  }
}

/** @param {Element} root */
function disconnectSummaries(root) {
  summaryObservers.get(root)?.disconnect();
  summaryObservers.delete(root);
}

/** @param {Element} root @param {Element} row */
function unobserveSummary(root, row) {
  const button = row.querySelector('.entry-summary');
  if (button) summaryObservers.get(root)?.unobserve(button);
}

/** @param {Element} root @param {Element[]} rows */
function observeSummaries(root, rows) {
  if (typeof IntersectionObserver === 'undefined' || root.childElementCount <= 2 * HISTORY_BATCH_SIZE) return;
  let observer = summaryObservers.get(root);
  if (!observer) {
    observer = new IntersectionObserver(updateSummaryVisibility, { rootMargin: '2000px 0px' });
    summaryObservers.set(root, observer);
    rows = Array.from(root.children);
  }
  for (const row of rows) {
    const button = row.querySelector('.entry-summary');
    if (button) observer.observe(button);
  }
}
