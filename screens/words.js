// The Words screen: the list of all words.
import * as store from '../store.js';
import { lastSeen, seen } from '../schedule.js';
import { asked } from '../settings.js';
import { inOrder, source, target } from '../languages.js';
import { openEditor } from './form.js';
import { $, ago, count, esc, plain, until } from './shared.js';

const byName = (a, b) => inOrder(a[target], b[target]);
// Both are about the directions that are asked.
const lastDay = w => Math.max(...asked().map(d => lastSeen(w[d]) ?? -1));
const nextDay = w => Math.min(...asked().map(d => seen(w[d]) ? w[d].d : Infinity));
const ORDERS = {
  az: byName,
  recent: (a, b) => lastDay(b) - lastDay(a) || byName(a, b),
  due: (a, b) => (nextDay(a) === nextDay(b) ? 0 : nextDay(a) - nextDay(b)) || byName(a, b),
  newest: (a, b) => b.added - a.added || byName(a, b),
};

export function draw() {
  const q = plain($('search').value.trim());
  const found = [...store.words.values()]
    .filter(w => !q || plain(`${w[target]}\n${w[source]}\n${w.note ?? ''}`).includes(q))
    .sort(ORDERS[$('sort').value]);
  $('words-count').textContent = q && !found.length ? 'No word matches.' : `${count(found.length, 'word')}. Tap one to edit it.`;
  $('rows').innerHTML = found.map(w => {
    const when = lastDay(w) < 0 ? 'Not reviewed yet' : `Last reviewed ${ago(lastDay(w))}, ${until(nextDay(w))}`;
    return `<li><button type="button" data-id="${esc(w.id)}"><strong lang="${target}">${esc(w[target])}</strong><em>Edit</em>
      <span>${esc(w[source].replace(/\n/g, '; '))}${w.note ? `, ${esc(w.note)}` : ''}</span><span class="when">${when}</span></button></li>`;
  }).join('');
}

$('search').addEventListener('input', draw);
$('sort').addEventListener('change', draw);
$('rows').addEventListener('click', e => { const row = e.target.closest('button'); if (row) openEditor(row.dataset.id); });
