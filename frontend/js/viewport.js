"use strict";

// Mobile Safari can resize the visual viewport without resizing the layout.
// Keep the dock in place and scroll only the surface that owns the input.
(function trackViewport() {
  const root = document.documentElement;
  const dock = document.querySelector('.bottom-dock');
  const viewport = window.visualViewport;
  const fields = 'input:is([type="text"], [type="number"], [type="time"], [type="date"]), select';
  const toggles = 'input:is([type=checkbox], [type=radio]):focus-visible';
  let frame = 0;
  let lastTop = 0;

  function update() {
    frame = 0;
    // Leave pinch zoom and manual panning under the user's control.
    const zoomed = viewport && Math.abs(viewport.scale - 1) > 0.01;
    const top = !zoomed && viewport ? Math.max(0, viewport.offsetTop) : 0;
    const bottom = !zoomed && viewport ? top + viewport.height : root.clientHeight;
    const inset = Math.max(0, root.clientHeight - bottom);
    lastTop = top;
    root.style.setProperty('--wt-viewport-top', top + 'px');
    root.style.setProperty('--wt-viewport-bottom', inset + 'px');

    const field = document.activeElement;
    if (zoomed || !field || field.closest('[hidden], [inert]')) return;
    const target = field.matches(toggles) ? field.closest('label') : field.matches(fields) ? field : null;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    if (!rect.height) return;

    const sheet = field.closest('.modal-content');
    const bounds = sheet?.getBoundingClientRect();
    const safeTop = parseFloat(getComputedStyle(root).getPropertyValue('--safe-top')) || 0;
    const upper = Math.max(top, safeTop, bounds?.top ?? 0);
    const lower = Math.min(bottom, bounds?.bottom ?? dock?.getBoundingClientRect().top ?? bottom);
    // In short landscape viewports shrink the margin before clipping the field.
    const gap = Math.min(12, Math.max(0, (lower - upper - rect.height) / 2));
    const delta = rect.top < upper + gap
      ? rect.top - upper - gap
      : Math.max(0, rect.bottom - lower + gap);
    if (Math.abs(delta) < 1) return;
    (sheet ?? window).scrollBy({ top: Math.round(delta), behavior: 'instant' });
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  document.addEventListener('focusin', schedule);
  window.addEventListener('resize', schedule);
  viewport?.addEventListener('resize', schedule);
  // Page scrolling is intentional. Follow only a shift of the visual viewport.
  viewport?.addEventListener('scroll', () => {
    if (viewport.offsetTop !== lastTop) schedule();
  });
})();
