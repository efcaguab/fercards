// Lets a finger swipe something to the right or the left. A mouse can't, so that it can still select text. Two fingers
// zoom in instead, and then one finger moves the page around.
//   current()     what can be swiped now, or null. If that has changed when the finger lets go, nothing happens
//   swiped(right) is called when the finger went far enough. Otherwise the element goes back to its place
// For the style sheet, the element has the class to-right or to-left during a swipe, --far that goes from 0 to 1, and the
// class counts once letting go is enough. It has data-zoomed while the page is zoomed in.
export function swipeable(el, current, swiped) {
  let swipe = null;  // { what, pointer, x, y, at, dx }; dx is 0 until the finger clearly goes sideways
  const zoomed = () => visualViewport.scale > 1.2;  // a bit of zoom, easily made by accident, doesn't stop swiping

  // Far enough, or a short quick flick.
  const counts = e => Math.abs(swipe.dx) > 90 || Math.abs(swipe.dx) > 30 && Math.abs(swipe.dx) / (e.timeStamp - swipe.at) > 0.4;

  function back() {
    const from = el.style.transform;
    swipe = null;
    if (!from) return;  // it was a tap or a scroll
    el.className = el.style.transform = '';
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) el.animate([{ transform: from }, { transform: 'none' }], 150);
  }

  // A second finger, anywhere on the page. Or the end of the last swipe got lost.
  document.addEventListener('pointerdown', () => { if (swipe) back(); }, true);

  el.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || !e.isPrimary || zoomed() || !current()) return;
    swipe = { what: current(), pointer: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, dx: 0 };
  });

  el.addEventListener('pointermove', e => {
    if (e.pointerId !== swipe?.pointer) return;
    const dx = e.clientX - swipe.x;
    if (!swipe.dx) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(e.clientY - swipe.y)) return;
      el.setPointerCapture(e.pointerId);
    }
    swipe.dx = dx;
    el.style.transform = `translateX(${dx}px) rotate(${dx / 50}deg)`;
    el.style.setProperty('--far', Math.min(1, Math.abs(dx) / 50));
    el.className = `${dx > 0 ? 'to-right' : 'to-left'}${counts(e) ? ' counts' : ''}`;
  });

  el.addEventListener('pointercancel', e => { if (e.pointerId === swipe?.pointer) back(); });
  el.addEventListener('pointerup', e => {
    if (e.pointerId !== swipe?.pointer) return;
    const { what, dx } = swipe;
    if (!counts(e) || current() !== what) return back();
    swipe = null;
    el.className = '';
    swiped(dx > 0);
  });

  // Without this, the browser can take a quick tap right after a swipe as part of it, and ignore it.
  el.addEventListener('touchmove', e => { if (swipe?.dx) e.preventDefault(); }, { passive: false });

  // Switching apps halfway a swipe may leave out its end, so put the element back.
  document.addEventListener('visibilitychange', () => { if (document.hidden && swipe) back(); });

  visualViewport.addEventListener('resize', () => el.toggleAttribute('data-zoomed', zoomed()));
}
