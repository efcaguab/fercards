// The window to add or edit a card. It opens over any screen.
import * as store from '../store.js';
import { DIRECTIONS, isArchived, seen } from '../schedule.js';
import { asked, setting } from '../settings.js';
import { stop } from '../speech.js';
import { $, click, count, lastText, plain, save, toast, until } from './shared.js';

let editing = null, deck;  // the card in the form, or null when adding, and the id of the deck. A sync can open another deck meanwhile

const DIRECTION = { f: 'Front first', r: 'Back first' };

export function openEditor(id) {
  stop();
  const w = editing = store.get(id) ?? null;
  deck = store.deck().id;
  $('editor-title').textContent = w ? isArchived(w) ? 'Archived card' : 'Edit card' : `Add to ${setting('name')}`;
  for (const side of ['front', 'back']) $(side).lang = setting(side);
  $('front').value = w?.front ?? '';
  $('back').value = w?.back ?? '';
  $('note').value = w?.note ?? '';
  $('delete').hidden = $('archive').hidden = !w;
  $('archive').textContent = w && isArchived(w) ? 'Unarchive' : 'Archive';
  $('form-hint').textContent = '';
  $('card-history').innerHTML = !w ? '' : DIRECTIONS.map(dir => {
    const s = w[dir];
    const past = seen(s) ? `${lastText(s)}, ${isArchived(w) ? 'not asked now' : asked().includes(dir) ? until(s.d) : 'switched off now'}. ${count(s.log.length, 'review')}, remembered ${s.log.filter(([, ok]) => ok).length}.` : 'Not reviewed yet.';
    return `<p><strong>${DIRECTION[dir]}</strong><br>${past}</p>`;
  }).join('');
  $('editor').showModal();
  if (!w) $('front').focus(); else document.activeElement.blur();
}

// The text in the form. If it can't be saved, this says why, and returns nothing.
function typed() {
  const text = { front: $('front').value.trim(), back: $('back').value.trim(), note: $('note').value.trim() };
  if (!text.front || !text.back) return void ($('form-hint').textContent = 'Fill in both the front and the back.');
  if (store.wasDeleted(deck)) return void ($('form-hint').textContent = 'This deck was deleted on another device, so the card can’t be saved.');
  return text;
}

function saveWord(event) {
  event.preventDefault();
  const text = typed();
  if (!text) return;
  if (editing) {
    $('editor').close();
    return save(store.edit(editing, text));
  }
  save(store.add(deck, text));
  $('form').reset();  // stay open for the next card
  $('form-hint').textContent = `Added “${text.front}”.`;
  $('front').focus();
}

// Archives the card, or brings it back. What was typed is saved too.
function archiveWord() {
  const text = typed(), word = editing, value = !isArchived(word);
  if (!text) return;
  $('editor').close();
  if (Object.entries(text).some(([side, now]) => now !== (word[side] ?? ''))) save(store.edit(word, text));
  save(store.archive(word, value));
  toast(value ? `Archived “${text.front}”. It won’t be asked again.` : `“${text.front}” will be asked again`, () => save(store.archive(word, !value)));
}

function deleteWord() {
  const word = store.cardsIn(deck).get(editing.id) ?? editing;  // a sync may have brought news
  $('editor').close();
  save(store.remove(word));
  toast(`Deleted “${word.front}”`, () => save(store.restore(word)));
}

// Say so while adding a card that is already there.
function checkDouble() {
  const typed = plain($('front').value.trim());
  const same = typed && [...store.cardsIn(deck).values()].find(w => w.id !== editing?.id && plain(w.front) === typed);
  $('form-hint').textContent = same ? `Already in this deck: ${same.front}, ${same.back}` : '';
}

$('form').addEventListener('submit', saveWord);
$('front').addEventListener('input', checkDouble);
click('delete', deleteWord);
click('archive', archiveWord);
click('cancel', () => $('editor').close());
