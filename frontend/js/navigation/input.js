"use strict";

// Only one contact owns the drag. The browser still handles vertical scrolling
// and pinch zoom; a second finger cancels even if it lands outside the list.
function installSwipeInput() {
  const sections = createSectionSwipes();
  const cards = createCardSwipes();
  const tabs = createTabDrag();
  let active = null;

  function begin(point, target, touch) {
    if (active || !(target instanceof Element)) return;
    const { clientX: x, clientY: y } = point;
    active = { width: window.innerWidth, touch, id: touch ? point.identifier : point.pointerId };
    tabs.start(x, y, target);
    sections.start(x, y, target);
    cards.start(x, y, target, touch);
  }

  function move(point, event) {
    const { clientX: x, clientY: y } = point;
    tabs.move(x, y, event);
    sections.move(x, y, event);
    cards.move(x, y, event);
  }

  function finish(commit, point) {
    if (!active) return;
    active = null;
    tabs.end(commit, point?.clientX);
    sections.end(commit, point?.clientX, point?.clientY);
    cards.end(commit);
  }

  const cancel = () => finish(false);
  window.addEventListener('blur', cancel);
  window.addEventListener('resize', () => {
    if (active && active.width !== window.innerWidth) cancel();
  });
  document.addEventListener('touchstart', event => {
    if (event.touches.length !== 1) return cancel();
    begin(event.changedTouches[0], event.target, true);
  }, { passive: true });
  document.addEventListener('touchmove', event => {
    if (!active?.touch) return;
    const point = Array.from(event.touches).find(t => t.identifier === active.id);
    if (point) move(point, event);
  }, { passive: false });
  document.addEventListener('touchend', event => {
    if (!active?.touch) return;
    const point = Array.from(event.changedTouches).find(t => t.identifier === active.id);
    if (point) finish(true, point);
  }, { passive: true });
  document.addEventListener('touchcancel', cancel, { passive: true });

  const ownsPointer = event => active && !active.touch && active.id === event.pointerId;
  document.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch' && event.button === 0) begin(event, event.target, false);
  });
  document.addEventListener('pointermove', event => {
    if (ownsPointer(event)) move(event, event);
  });
  document.addEventListener('pointerup', event => {
    if (ownsPointer(event)) finish(true, event);
  });
  document.addEventListener('pointercancel', event => {
    if (active && !active.touch && event.pointerType !== 'touch') cancel();
  });
}
