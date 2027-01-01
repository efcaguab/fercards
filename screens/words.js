// The Cards screen: the list of cards that are asked, and behind a link the archived ones.
import * as store from '../store.js';
import { isArchived, lastSeen, seen } from '../schedule.js';
import { asked, setting } from '../settings.js';
import { inOrder } from '../languages.js';
import { openEditor } from './form.js';
import { $, ago, count, click, esc, from, plain, save, toast } from './shared.js';

let byName;  // follows the language of the front
// These are about the directions that are asked.
const lastDay = w => Math.max(...asked().map(d => lastSeen(w[d]) ?? -1));
const nextDay = w => Math.min(...asked().map(d => seen(w[d]) ? w[d].d : Infinity));
// Only the last answers count, so a word that you have learned since makes room for others.
const LATEST = 10;  // in each direction
const latest = w => asked().flatMap(d => (w[d]?.log ?? []).slice(-LATEST));
const misses = w => latest(w).filter(([, result]) => !result).length;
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

const lastArchived = (a, b) => b.archived.at - a.archived.at || byName(a, b);

let archive = false;  // whether the list shows the archived cards, instead of the ones that are asked

export function draw() {
  const language = setting('front'), order = inOrder(language);
  byName = (a, b) => order(a.front, b.front);
  const q = plain($('search').value.trim());
  const sort = $('sort').value;
  const all = [...store.words.values()], total = all.filter(isArchived).length;
  if (total === all.length) archive = total > 0; else if (!total) archive = false;  // with only one kind there is nothing to choose
  const found = all.filter(w => !q || plain(`${w.front}\n${w.back}\n${w.note ?? ''}`).includes(q));
  const list = found.filter(w => isArchived(w) === archive).sort(archive ? lastArchived : ORDERS[sort]), others = found.length - list.length;
  const kind = archive ? `${total} no longer asked` : count(all.length - total, 'card');
  $('words-count').textContent = q && !list.length ? 'No matches' : `${store.list().length > 1 && !archive ? `${setting('name')}: ` : ''}${q ? `${list.length} of ` : ''}${kind}`;
  $('sort').hidden = archive;
  $('see-cards').hidden = !archive || total === all.length;
  $('see-archived').hidden = archive || !others;
  $('see-archived').textContent = `${others} no longer asked`;
  $('rows').innerHTML = list.map(w => {
    const when = archive ? '' : `<span class="when">${lastDay(w) < 0 ? 'New' : (ABOUT[sort] ?? ABOUT.due)(w)}</span>`;
    return `<li><button type="button" data-id="${esc(w.id)}"><strong lang="${esc(language)}">${esc(w.front)}</strong>${archive ? '' : '<em>Edit</em>'}
      <span>${esc(w.back.replace(/\n/g, '; '))}${w.note ? ` · ${esc(w.note)}` : ''}</span>${when}</button>${archive ? `<button type="button" class="unarchive" data-unarchive="${esc(w.id)}" aria-label="Ask again: ${esc(w.front)}">Ask again</button>` : ''}</li>`;
  }).join('');
}

// Coming to this screen always starts with the cards that are asked.
export const reset = () => { archive = false; };

// For a keyboard, when the button that was pressed is gone.
const focusOn = button => (button?.checkVisibility() ? button : $('rows').querySelector('button'))?.focus();

function show(which) {
  archive = which;
  draw();
  $('words').scrollTop = 0;
  focusOn($(which ? 'see-cards' : 'see-archived'));
}

function unarchive(id) {
  $('search').blur();  // a keyboard would cover the message
  const w = store.get(id), buttons = () => [...$('rows').querySelectorAll('.unarchive')], at = buttons().findIndex(b => b.dataset.unarchive === id);
  save(store.archive(w, false));
  toast(`“${w.front}” will be asked again`, () => save(store.archive(w, true)));
  focusOn(buttons()[at] ?? buttons().at(-1));  // the next word
}

$('search').addEventListener('input', draw);
$('sort').addEventListener('change', draw);
click('see-archived', () => show(true));
click('see-cards', () => show(false));
$('rows').addEventListener('click', e => {
  const button = e.target.closest('button');
  if (button?.dataset.unarchive) unarchive(button.dataset.unarchive);
  else if (button) openEditor(button.dataset.id);
});
