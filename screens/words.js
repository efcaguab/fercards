// The Cards screen: the list of all cards.
import * as store from '../store.js';
import { isArchived, lastSeen, seen } from '../schedule.js';
import { asked, setting } from '../settings.js';
import { inOrder } from '../languages.js';
import { openEditor } from './form.js';
import { $, ago, count, esc, from, plain } from './shared.js';

let byName;  // follows the language of the front
// These are about the directions that are asked.
const lastDay = w => Math.max(...asked().map(d => lastSeen(w[d]) ?? -1));
const nextDay = w => isArchived(w) ? Infinity : Math.min(...asked().map(d => seen(w[d]) ? w[d].d : Infinity));
// Only the last answers count, so a word that you have learned since makes room for others.
const LATEST = 10;  // in each direction
const latest = w => asked().flatMap(d => (w[d]?.log ?? []).slice(-LATEST));
const misses = w => isArchived(w) ? -1 : latest(w).filter(([, result]) => !result).length;
const ORDERS = {
  az: (a, b) => byName(a, b),
  recent: (a, b) => lastDay(b) - lastDay(a) || byName(a, b),
  due: (a, b) => (nextDay(a) === nextDay(b) ? 0 : nextDay(a) - nextDay(b)) || byName(a, b),
  missed: (a, b) => misses(b) - misses(a) || byName(a, b),
  newest: (a, b) => b.added - a.added || byName(a, b),
};

// What a row says about its card, which goes with the order.
const ABOUT = {
  recent: w => `Reviewed ${ago(lastDay(w))}`,
  due: w => `Due ${from(nextDay(w))}`,
  missed: w => `Missed ${misses(w)} of the last ${latest(w).length}`,
};

export function draw() {
  const language = setting('front'), order = inOrder(language);
  byName = (a, b) => order(a.front, b.front);
  const q = plain($('search').value.trim());
  const sort = $('sort').value;
  const found = [...store.words.values()]
    .filter(w => !q || plain(`${w.front}\n${w.back}\n${w.note ?? ''}`).includes(q))
    .sort(ORDERS[sort]), archived = found.filter(isArchived).length;
  $('words-count').textContent = q && !found.length ? 'No matches' : `${store.list().length > 1 ? `${setting('name')}: ` : ''}${q ? `${found.length} of ` : ''}${count(store.words.size, 'card')}${archived ? `, ${archived} archived` : ''}`;
  $('rows').innerHTML = found.map(w => {
    const when = isArchived(w) ? 'Archived' : lastDay(w) < 0 ? 'New' : (ABOUT[sort] ?? ABOUT.due)(w);
    return `<li><button type="button"${isArchived(w) ? ' class="archived"' : ''} data-id="${esc(w.id)}"><strong lang="${esc(language)}">${esc(w.front)}</strong><em>Edit</em>
      <span>${esc(w.back.replace(/\n/g, '; '))}${w.note ? ` · ${esc(w.note)}` : ''}</span><span class="when">${when}</span></button></li>`;
  }).join('');
}

$('search').addEventListener('input', draw);
$('sort').addEventListener('change', draw);
$('rows').addEventListener('click', e => { const row = e.target.closest('button'); if (row) openEditor(row.dataset.id); });
