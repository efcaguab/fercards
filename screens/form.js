// The window to add or edit a word. It opens over any screen.
import * as store from '../store.js';
import { DIRECTIONS, seen } from '../schedule.js';
import { stop } from '../speech.js';
import { $, DIRECTION, click, count, lastText, plain, save, toast, until } from './shared.js';

let editing = null;  // id of the word in the form, or null when adding

export function openEditor(id) {
  stop();
  editing = id;
  const w = store.get(id);
  $('editor-title').textContent = w ? 'Edit word' : 'Add word';
  for (const k of ['cs', 'en', 'note']) $(k).value = w?.[k] ?? '';
  $('delete').hidden = !w;
  $('form-hint').textContent = '';
  $('card-history').innerHTML = !w ? '' : DIRECTIONS.map(dir => {
    const s = w[dir];
    const past = seen(s) ? `${lastText(s)}, ${until(s.d)}. ${count(s.log.length, 'review')}, remembered ${s.log.filter(([, ok]) => ok).length}.` : 'Not reviewed yet.';
    return `<p><strong>${DIRECTION[dir]}</strong><br>${past}</p>`;
  }).join('');
  $('editor').showModal();
  if (!w) $('cs').focus(); else document.activeElement.blur();
}

function saveWord(event) {
  event.preventDefault();
  const text = { cs: $('cs').value.trim(), en: $('en').value.trim(), note: $('note').value.trim() };
  if (!text.cs || !text.en) return void ($('form-hint').textContent = 'Fill in both Czech and English.');
  if (editing) {
    $('editor').close();
    return save(store.edit(editing, text));
  }
  save(store.add(text));
  $('form').reset();  // stay open for the next word
  $('form-hint').textContent = `Added “${text.cs}”.`;
  $('cs').focus();
}

function deleteWord() {
  const word = store.get(editing);
  $('editor').close();
  save(store.remove(word.id));
  toast(`Deleted “${word.cs}”`, () => save(store.restore(word)));
}

// Say so while adding a word that is already there.
function checkDouble() {
  const typed = plain($('cs').value.trim());
  const same = typed && [...store.words.values()].find(w => w.id !== editing && plain(w.cs) === typed);
  $('form-hint').textContent = same ? `Already in your list: ${same.cs}, ${same.en}` : '';
}

$('form').addEventListener('submit', saveWord);
$('cs').addEventListener('input', checkDouble);
click('delete', deleteWord);
click('cancel', () => $('editor').close());
