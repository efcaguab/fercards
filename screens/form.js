// The window to add or edit a card. It opens over any screen.
import * as store from '../store.js';
import { DIRECTIONS, seen } from '../schedule.js';
import { asked, setting } from '../settings.js';
import { stop } from '../speech.js';
import { $, click, count, lastText, plain, save, toast, until } from './shared.js';

let editing = null;  // id of the card in the form, or null when adding

const DIRECTION = { f: 'Front first', r: 'Back first' };

export function openEditor(id) {
  stop();
  editing = id;
  const w = store.get(id);
  $('editor-title').textContent = w ? 'Edit card' : 'Add a card';
  for (const side of ['front', 'back']) $(side).lang = setting(side);
  $('front').value = w?.front ?? '';
  $('back').value = w?.back ?? '';
  $('note').value = w?.note ?? '';
  $('delete').hidden = !w;
  $('form-hint').textContent = '';
  $('card-history').innerHTML = !w ? '' : DIRECTIONS.map(dir => {
    const s = w[dir];
    const past = seen(s) ? `${lastText(s)}, ${asked().includes(dir) ? until(s.d) : 'switched off now'}. ${count(s.log.length, 'review')}, remembered ${s.log.filter(([, ok]) => ok).length}.` : 'Not reviewed yet.';
    return `<p><strong>${DIRECTION[dir]}</strong><br>${past}</p>`;
  }).join('');
  $('editor').showModal();
  if (!w) $('front').focus(); else document.activeElement.blur();
}

function saveWord(event) {
  event.preventDefault();
  const text = { front: $('front').value.trim(), back: $('back').value.trim(), note: $('note').value.trim() };
  if (!text.front || !text.back) return void ($('form-hint').textContent = 'Fill in both the front and the back.');
  if (editing) {
    $('editor').close();
    return save(store.edit(editing, text));
  }
  save(store.add(text));
  $('form').reset();  // stay open for the next card
  $('form-hint').textContent = `Added “${text.front}”.`;
  $('front').focus();
}

function deleteWord() {
  const word = store.get(editing);
  $('editor').close();
  save(store.remove(word.id));
  toast(`Deleted “${word.front}”`, () => save(store.restore(word)));
}

// Say so while adding a card that is already there.
function checkDouble() {
  const typed = plain($('front').value.trim());
  const same = typed && [...store.words.values()].find(w => w.id !== editing && plain(w.front) === typed);
  $('form-hint').textContent = same ? `Already in this deck: ${same.front}, ${same.back}` : '';
}

$('form').addEventListener('submit', saveWord);
$('front').addEventListener('input', checkDouble);
click('delete', deleteWord);
click('cancel', () => $('editor').close());
