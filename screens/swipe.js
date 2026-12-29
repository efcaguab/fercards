// Lets a finger swipe something to the right or the left. A mouse can't, so that it can still select text.
//   current()     what can be swiped now, or null. If that has changed when the finger lets go, nothing happens
//   swiped(right) is called when the finger went far enough. Otherwise the element goes back to its place
export function swipeable(el, current, swiped) {
  let swipe = null;  // { what, pointer, x, y, at, dx }; dx is 0 until the finger clearly goes sideways

  // Far enough, or a short quick flick.
  const counts = e => Math.abs(swipe.dx) > 90 || Math.abs(swipe.dx) > 30 && Math.abs(swipe.dx) / (e.timeStamp - swipe.at) > 0.4;

  el.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || !e.isPrimary || !current()) return;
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
    el.className = !counts(e) ? '' : dx > 0 ? 'to-right' : 'to-left';  // the border says what letting go will do
  });

  for (const type of ['pointerup', 'pointercancel']) el.addEventListener(type, e => {
    if (e.pointerId !== swipe?.pointer) return;
    const { what, dx } = swipe, far = type === 'pointerup' && counts(e), from = el.style.transform;
    swipe = null;
    if (!from) return;  // it was a tap or a scroll
    el.className = '';
    if (far && current() === what) return swiped(dx > 0);
    el.style.transform = '';
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) el.animate([{ transform: from }, { transform: 'none' }], 150);
  });

  // Without this, the browser can take a quick tap right after a swipe as part of it, and ignore it.
  el.addEventListener('touchmove', e => { if (swipe?.dx) e.preventDefault(); }, { passive: false });

  // Switching apps halfway a swipe may leave out its end, so put the element back.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || !swipe) return;
    swipe = null;
    el.className = el.style.transform = '';
  });
}
