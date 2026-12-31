// The History screen.
import * as store from '../store.js';
import { DIRECTIONS, isArchived, level, today } from '../schedule.js';
import { asked, setting } from '../settings.js';
import { $, count } from './shared.js';

const WEEKS = 26;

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
    const date = new Date(d * 864e5).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    cells += `<i ${d > day ? 'class="future"' : ''} data-n="${n && (n < 15 ? 1 : n < 40 ? 2 : 3)}" title="${date}: ${count(n, 'review')}"></i>`;
  }
  $('calendar').innerHTML = cells;
  $('calendar-text').textContent = `Last ${WEEKS} weeks, this week on the right: ${count(total, 'review')} on ${count(active, 'day')}.`;
  $('calendar').setAttribute('aria-label', $('calendar-text').textContent);
  $('levels').innerHTML = Object.entries(levels).filter(([, n]) => n).map(([k, n]) => `<i class="${k}" style="flex:${n}"></i>`).join('');
  $('levels-text').textContent = `${levels.known} well known, ${levels.learning} learning, ${levels.new} not reviewed yet${archived ? `, ${archived} archived` : ''}`;
}
