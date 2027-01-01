// Small things that all screens use.
import { lastAnswer, lastSeen, seen, today } from '../schedule.js';

export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const click = (id, fn) => $(id).addEventListener('click', fn);

// Whether two fingers have zoomed in on the page. One finger moves the page around then, so it can't swipe or slide. A bit
// of zoom, easily made by accident, doesn't count. The style sheet has to know it too.
export const zoomed = () => visualViewport.scale > 1.2;
visualViewport.addEventListener('resize', () => document.documentElement.toggleAttribute('data-zoomed', zoomed()));

// Lower case without accents, so "cist" finds "číst".
export const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// ---------- Dates in words ----------

function span(days) {
  if (days < 14) return count(days, 'day');
  if (days < 60) return count(Math.round(days / 7), 'week');
  if (days < 700) return count(Math.round(days / 30.4), 'month');
  return count(Math.round(days / 365), 'year');
}
export const ago = day => { const n = today() - day; return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${span(n)} ago`; };
// For a day that is to come, and for one that has passed, such as the day a card was due.
export const from = day => { const n = day - today(); return n <= 0 ? ago(day) : n === 1 ? 'tomorrow' : `in ${span(n)}`; };
export const lastText = state => seen(state) ? `${lastAnswer(state) ? 'Knew it' : 'Didn’t know'} ${ago(lastSeen(state))}` : 'New';

// ---------- Messages ----------

let toastTimer;
export function toast(text, undoIt) {
  $('toast').firstElementChild.textContent = text;
  $('toast').lastElementChild.hidden = !undoIt;
  $('toast').lastElementChild.onclick = () => { $('toast').hidden = true; undoIt(); };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
}

// Hides that message, if it is the one that shows.
export const untoast = text => { if ($('toast').firstElementChild.textContent === text) $('toast').hidden = true; };

export const NOT_STORED = 'Couldn’t save. Your device may be full.';
export const save = promise => promise.catch(() => toast(NOT_STORED));
