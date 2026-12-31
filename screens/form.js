// The window to add or edit a card. It opens over any screen.
import * as store from '../store.js';
import { DIRECTIONS, isArchived, seen } from '../schedule.js';
import { asked, setting } from '../settings.js';
import { stop } from '../speech.js';
import { $, click, from, lastText, plain, save, toast } from './shared.js';

let editing = null, deck;  // the card in the form, or null when adding, and the id of the deck. A sync can open another deck meanwhile
let before;  // the text in the form when it opened. A box can show it a bit differently than the card has it, such as without a line break

const SIDES = ['front', 'back', 'note'], DIRECTION = { f: 'Front to back', r: 'Back to front' };

export function openEditor(id) {
  stop();
  const w = editing = store.get(id) ?? null;
  deck = store.deck().id;
  $('editor-title').textContent = w ? isArchived(w) ? 'Archived card' : 'Edit card' : `Add to ${setting('name')}`;
  for (const side of ['front', 'back']) $(side).lang = setting(side);
  for (const side of SIDES) $(side).value = w?.[side] ?? '';
  before = inForm();
  $('rare').hidden = !w;
  $('save').textContent = w ? 'Save' : 'Add';
  $('archive').lastElementChild.textContent = w && isArchived(w) ? 'Unarchive' : 'Archive';
  $('form-hint').textContent = '';
  $('card-history').innerHTML = !w || !DIRECTIONS.some(dir => seen(w[dir])) ? '' : DIRECTIONS.map(dir => {
    const s = w[dir];
    const past = seen(s) ? `${lastText(s)}${isArchived(w) ? '' : `, ${asked().includes(dir) ? `due ${from(s.d)}` : 'switched off'}`}.${s.log.length > 1 ? ` Knew it ${s.log.filter(([, ok]) => ok).length} of ${s.log.length} times.` : ''}` : 'New';
    return `<p><strong>${DIRECTION[dir]}</strong><br>${past}</p>`;
  }).join('');
  drawSave();
  closing = false;
  $('search').blur();  // or its keyboard comes back afterwards, and covers the message
  $('editor').showModal();
  $('editor').scrollTop = 0;
  if (!w) $('front').focus(); else document.activeElement.blur();
}

const inForm = () => Object.fromEntries(SIDES.map(side => [side, $(side).value.trim()]));
const changed = () => Object.entries(inForm()).some(([side, now]) => now !== before[side]);
const drawSave = () => { $('save').disabled = !changed(); };  // grey while there is nothing to save

// The text in the form. If it can't be saved, this says why, and returns nothing.
function typed() {
  const text = inForm();
  if (!text.front || !text.back) return void ($('form-hint').textContent = 'Fill in the front and the back.');
  if (store.wasDeleted(deck)) return void ($('form-hint').textContent = 'This deck was deleted on another device, so the card can’t be saved.');
  return text;
}

// Returns whether the text could be saved.
function saveWord() {
  const text = typed();
  if (!text) return false;
  if (editing) {
    close();
    save(store.edit(editing, text));
    return true;
  }
  save(store.add(deck, text));
  $('form').reset();  // stay open for the next card
  drawSave();
  $('form-hint').textContent = `Added “${text.front}”.`;
  $('front').focus();
  return true;
}

let closing = false;  // true when the app closes the window itself
function close() {
  closing = true;
  $('editor').close();
}

// Every way to close the window goes through here, so that a change is never lost without a question.
function leave() {
  if (!changed()) return close();
  $('unsaved-title').textContent = editing ? 'Save your changes?' : 'Add this card?';
  $('unsaved-yes').textContent = editing ? 'Save' : 'Add';
  $('unsaved-no').textContent = editing ? 'Don’t save' : 'Don’t add';
  $('unsaved').showModal();
  $('unsaved-yes').focus();  // so that Enter keeps the change
}

function answerUnsaved(yes) {
  $('unsaved').close();
  if (!yes || saveWord()) close();
}

// Calls act() after a tap next to a window. It has to begin there too, so that selecting text can't do it.
function besideIt(dialog, act) {
  let began = false;
  const beside = e => {
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    return e.target === dialog && (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom);
  };
  dialog.addEventListener('pointerdown', e => { began = beside(e); });
  dialog.addEventListener('click', e => { if (began && beside(e)) act(); });
}

// Archives the card, or brings it back. What was typed is saved too.
function archiveWord() {
  const text = typed(), word = editing, value = !isArchived(word);
  if (!text) return;
  const isChanged = changed() || !store.cardsIn(deck).has(word.id);  // if it is gone by now, this brings it back
  close();
  if (isChanged) save(store.edit(word, text));
  save(store.archive(word, value));
  toast(value ? `Archived “${text.front}”` : `Unarchived “${text.front}”`, () => save(store.archive(word, !value)));
}

function deleteWord() {
  const word = store.cardsIn(deck).get(editing.id) ?? editing;  // a sync may have brought news
  close();
  save(store.remove(word));
  toast(`Deleted “${word.front}”`, () => save(store.restore(word)));
}

// Say so while adding a card that is already there.
function checkDouble() {
  const typed = plain($('front').value.trim());
  const same = typed && [...store.cardsIn(deck).values()].find(w => w.id !== editing?.id && plain(w.front) === typed);
  $('form-hint').textContent = same ? `Already in this deck: ${same.front}, ${same.back}` : '';
}

$('form').addEventListener('submit', event => { event.preventDefault(); saveWord(); });
$('form').addEventListener('input', drawSave);
$('front').addEventListener('input', checkDouble);
click('delete', deleteWord);
click('archive', archiveWord);
click('close', leave);
click('unsaved-yes', () => answerUnsaved(true));
click('unsaved-no', () => answerUnsaved(false));
besideIt($('editor'), leave);
besideIt($('unsaved'), () => $('unsaved').close());
// The Escape key, and the Back button on Android. When one is used again, a browser may close the window without
// asking the app first. What was typed is still in the boxes then, so open it again with the question.
$('editor').addEventListener('cancel', e => { e.preventDefault(); leave(); });
$('editor').addEventListener('close', () => {
  if (closing || $('editor').open || !changed()) return;
  $('editor').showModal();
  leave();
});
