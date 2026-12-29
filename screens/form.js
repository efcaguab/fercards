// The window to add or edit a word. It opens over any screen.
import * as store from '../store.js';
import { DIRECTIONS, seen } from '../schedule.js';
import { asked } from '../settings.js';
import { stop } from '../speech.js';
import { DIRECTION, nameOf, source, target } from '../languages.js';
import { $, click, count, lastText, plain, save, toast, until } from './shared.js';

let editing = null;  // id of the word in the form, or null when adding

export function openEditor(id) {
  stop();
  editing = id;
  const w = store.get(id);
  $('editor-title').textContent = w ? 'Edit word' : 'Add word';
  $('target').lang = target;
  $('source').lang = source;
  $('target-name').textContent = nameOf(target);
  $('source-name').textContent = nameOf(source);
  $('target').value = w?.[target] ?? '';
  $('source').value = w?.[source] ?? '';
  $('note').value = w?.note ?? '';
  $('delete').hidden = !w;
  $('form-hint').textContent = '';
  $('card-history').innerHTML = !w ? '' : DIRECTIONS.map(dir => {
    const s = w[dir];
    const past = seen(s) ? `${lastText(s)}, ${asked().includes(dir) ? until(s.d) : 'switched off now'}. ${count(s.log.length, 'review')}, remembered ${s.log.filter(([, ok]) => ok).length}.` : 'Not reviewed yet.';
    return `<p><strong>${DIRECTION[dir]}</strong><br>${past}</p>`;
  }).join('');
  $('editor').showModal();
  if (!w) $('target').focus(); else document.activeElement.blur();
}

function saveWord(event) {
  event.preventDefault();
  const text = { [target]: $('target').value.trim(), [source]: $('source').value.trim(), note: $('note').value.trim() };
  if (!text[target] || !text[source]) return void ($('form-hint').textContent = `Fill in both ${nameOf(target)} and ${nameOf(source)}.`);
  if (editing) {
    $('editor').close();
    return save(store.edit(editing, text));
  }
  save(store.add(text));
  $('form').reset();  // stay open for the next word
  $('form-hint').textContent = `Added “${text[target]}”.`;
  $('target').focus();
}

function deleteWord() {
  const word = store.get(editing);
  $('editor').close();
  save(store.remove(word.id));
  toast(`Deleted “${word[target]}”`, () => save(store.restore(word)));
}

// Say so while adding a word that is already there.
function checkDouble() {
  const typed = plain($('target').value.trim());
  const same = typed && [...store.words.values()].find(w => w.id !== editing && plain(w[target]) === typed);
  $('form-hint').textContent = same ? `Already in your list: ${same[target]}, ${same[source]}` : '';
}

$('form').addEventListener('submit', saveWord);
$('target').addEventListener('input', checkDouble);
click('delete', deleteWord);
click('cancel', () => $('editor').close());
