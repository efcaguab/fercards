// The History screen.
import * as store from '../store.js';
import { DIRECTIONS, isArchived, level, today } from '../schedule.js';
import { asked, setting } from '../settings.js';
import { $, count } from './shared.js';

const WEEKS = 26;

// Touch a day in the calendar, or rest the mouse on it, to see how many reviews it had. That shows above the calendar,
// where a hand doesn't cover it. The squares are small, so a finger can also slide to the right one.
const calendar = $('calendar');
let chosen = null;  // a square
function choose(square) {
  chosen?.classList.remove('chosen');
  chosen = square;
  chosen?.classList.add('chosen');
  $('calendar-day').textContent = chosen?.dataset.day ?? '';
}
function chooseAt({ clientX, clientY, isPrimary }) {
  if (!isPrimary) return;  // a second finger, to zoom in
  const { left, top, width, height } = calendar.getBoundingClientRect();
  const nth = (distance, size, n) => Math.max(0, Math.min(n - 1, Math.floor(n * distance / size)));  // the gaps between the squares count too
  const square = calendar.children[7 * nth(clientX - left, width, WEEKS) + nth(clientY - top, height, 7)];
  if (!square.classList.contains('future')) choose(square);
}
for (const event of ['pointerdown', 'pointermove']) calendar.addEventListener(event, chooseAt);
calendar.addEventListener('pointercancel', () => choose(null));  // it was the start of a scroll
calendar.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') choose(null); });
document.addEventListener('pointerdown', e => { if (!calendar.contains(e.target)) choose(null); });

export function draw() {
  const day = today(), perDay = new Map();
  let recent = 0, recentKnown = 0, archived = 0;
  const levels = { known: 0, learning: 0, new: 0 };
  for (const w of store.words.values()) {
    if (isArchived(w)) archived++; else levels[level(w, asked())]++;
    for (const dir of DIRECTIONS) for (const [d, ok] of w[dir]?.log ?? []) {
      perDay.set(d, (perDay.get(d) ?? 0) + 1);
      if (d > day - 30) { recent++; recentKnown += ok > 0; }
    }
  }
  $('history-deck').textContent = setting('name');
  $('numbers').innerHTML = [
    [perDay.get(day) ?? 0, 'reviews today'],
    [recent, 'reviews in 30 days'],
    [recent ? `${Math.round(100 * recentKnown / recent)}%` : '–', 'remembered in 30 days'],
  ].map(([n, label]) => `<div><dt>${label}</dt><dd>${n}</dd></div>`).join('');

  // One column per week from Monday to Sunday, this week last. Day 4 was a Monday.
  const start = day - (day + 3) % 7 - 7 * (WEEKS - 1);
  let active = 0, total = 0, cells = '';
  for (let d = start; d < start + 7 * WEEKS; d++) {
    const n = perDay.get(d) ?? 0;
    active += n > 0; total += n;
    const date = new Date(d * 864e5).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    cells += `<i ${d > day ? 'class="future"' : ''} data-n="${n && (n < 15 ? 1 : n < 40 ? 2 : 3)}" data-day="${date}: ${n}"></i>`;
  }
  calendar.innerHTML = cells;
  choose(null);
  $('calendar-text').textContent = `Last ${WEEKS} weeks, this week on the right: ${count(total, 'review')} on ${count(active, 'day')}.`;
  calendar.setAttribute('aria-label', $('calendar-text').textContent);
  $('levels').innerHTML = Object.entries(levels).filter(([, n]) => n).map(([k, n]) => `<i class="${k}" style="flex:${n}"></i>`).join('');
  $('levels-text').innerHTML = [['known', 'well known'], ['learning', 'learning'], ['new', 'not reviewed yet']]
    .map(([k, words]) => `<span><i class="${k}"></i>${levels[k]} ${words}</span>`).join('') + (archived ? `<span>${archived} archived</span>` : '');
}
