// The History screen.
import * as store from '../store.js';
import { DIRECTIONS, isArchived, level, today } from '../schedule.js';
import { asked, setting } from '../settings.js';
import { $, count } from './shared.js';

const MONTHS = 6;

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
  let square = null, nearest = 5;  // in pixels: the gaps between the squares count too, but not the names of the months
  for (const el of calendar.querySelectorAll('i')) {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    const distance = Math.hypot(Math.max(left - clientX, clientX - right, 0), Math.max(top - clientY, clientY - bottom, 0));
    if (distance < nearest) { nearest = distance; square = el; }
  }
  choose(square?.classList.contains('future') ? null : square);
}
for (const event of ['pointerdown', 'pointermove']) calendar.addEventListener(event, chooseAt);
calendar.addEventListener('pointercancel', () => choose(null));  // it was the start of a scroll
calendar.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') choose(null); });
document.addEventListener('pointerdown', e => { if (!calendar.contains(e.target)) choose(null); });

// Dates are numbered from 1 January 1970, see today() in schedule.js. Day 4 was a Monday.
const date = (d, parts) => new Date(d * 864e5).toLocaleDateString('en-GB', { ...parts, timeZone: 'UTC' });
const weekday = d => (d + 3) % 7;  // 0 is Monday
// The first day of the month of a day, or of the month so many months earlier.
function monthStart(d, earlier = 0) {
  const at = new Date(d * 864e5);
  return Date.UTC(at.getUTCFullYear(), at.getUTCMonth() - earlier, 1) / 864e5;
}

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
  // The second and the third number are both about the last 30 days.
  $('numbers').innerHTML = [
    [perDay.get(day) ?? 0, 'reviews today'],
    [recent, 'last 30 days'],
    [recent ? `${Math.round(100 * recentKnown / recent)}%` : '–', 'remembered'],
  ].map(([n, label]) => `<div><dt>${label}</dt><dd>${n}</dd></div>`).join('');

  // A small calendar for each of the last months, this month last. A newer deck begins with the month of its first review.
  const firstReview = Math.min(day, ...perDay.keys());
  const months = Array.from({ length: MONTHS }, (_, i) => monthStart(day, MONTHS - 1 - i)).filter(start => start >= monthStart(firstReview));
  // January also says the year, because a new one begins there.
  const name = start => date(start, { month: 'long', ...(new Date(start * 864e5).getUTCMonth() === 0 && { year: 'numeric' }) });
  let active = 0, total = 0;
  const square = (d, start) => {
    const n = perDay.get(d) ?? 0;
    active += n > 0; total += n;
    return `<i ${d > day ? 'class="future"' : ''} ${d === start ? `style="grid-column:${weekday(d) + 1}"` : ''} data-n="${n && (n < 15 ? 1 : n < 40 ? 2 : 3)}" data-day="${date(d, { weekday: 'short', day: 'numeric', month: 'short' })}: ${n}"></i>`;
  };
  const cells = months.map(start => {
    const days = Array.from({ length: monthStart(start, -1) - start }, (_, i) => square(start + i, start));
    return `<section><b>${name(start)}</b><div>${days.join('')}</div></section>`;
  }).join('');
  calendar.innerHTML = cells;
  choose(null);
  calendar.setAttribute('aria-label', `Since ${name(months[0])}: ${count(total, 'review')} on ${count(active, 'day')}.`);
  $('levels').innerHTML = Object.entries(levels).filter(([, n]) => n).map(([k, n]) => `<i class="${k}" style="flex:${n}"></i>`).join('');
  $('levels-text').innerHTML = [['known', 'well known'], ['learning', 'learning'], ['new', 'new']]
    .map(([k, words]) => `<span><i class="${k}"></i>${levels[k]} ${words}</span>`).join('') + (archived ? `<span>${archived} archived</span>` : '');
}
