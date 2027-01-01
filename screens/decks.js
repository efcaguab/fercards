// The decks: the list in the menu, the window to make a new one, files that come in, and deleting a deck.
import * as store from '../store.js';
import * as sync from '../sync.js';
import { readFile } from '../import.js';
import { left } from '../round.js';
import { setting } from '../settings.js';
import { canSpeak } from '../speech.js';
import { $, click, count, esc, NOT_STORED, save, toast } from './shared.js';

const CHECK = '<svg viewBox="0 0 24 24"><path d="M4.500 12.500l5 5L19.500 7"/></svg>', NONE = '<svg viewBox="0 0 24 24"></svg>';

// The menu. The number is what is left of the day's cards. Buttons stay when they can, because one may be pressed right now.
export function draw() {
  const open = store.deck(), old = new Map([...$('decks').children].map(b => [b.dataset.deck, b]));
  const buttons = store.list().map(d => {
    const n = left(d), button = old.get(d.id) ?? Object.assign(document.createElement('button'), { type: 'button' });
    const inside = `${d === open ? CHECK : NONE}<span>${esc(setting('name', d))}</span>${n ? `<b>${n > 99 ? '99+' : n}</b>` : ''}`;
    if (button.inside !== inside) button.innerHTML = button.inside = inside;
    button.dataset.deck = d.id;
    button.setAttribute('aria-pressed', d === open);
    return button;
  });
  if (buttons.some((b, i) => b !== $('decks').children[i]) || buttons.length < old.size) $('decks').replaceChildren(...buttons);
  for (const button of document.querySelectorAll('nav [data-needs-deck]')) button.hidden = !open;
  // Only in a deck that is read aloud, together with the line above it.
  if (!canSpeak || !setting('front') && !setting('back')) $('read-aloud').hidden = $('read-aloud').previousElementSibling.hidden = true;
}

// When the sync has stopped, the button of the menu has a dot, and there is a line under Settings.
export function drawSync() {
  const { stopped } = sync.status;
  document.body.classList.toggle('sync-stopped', stopped);
  for (const button of document.querySelectorAll('.menu')) button.setAttribute('aria-label', stopped ? 'Menu, sync has stopped' : 'Menu');
}

// ---------- A new deck ----------

let filled = null;  // the cards from a file for the new deck: { cards, skipped }
const drawCreate = () => { $('new-create').disabled = !$('new-name').value.trim(); };  // grey until there is a name

export function newDeck() {
  openWindow();
  $('new-name').focus();
}

function openWindow() {
  filled = null;
  $('new-form').reset();
  drawCreate();
  $('new-file').textContent = 'Import from Mochi';
  $('new-hint').textContent = '';
  $('new-deck').showModal();
  document.activeElement.blur();
}

// Puts the cards from a file in the window, and the name of the file if there is no other yet.
function fill(file, cards, skipped) {
  filled = { cards, skipped };
  $('new-name').value ||= file.name.replace(/\.\w+$/, '');
  $('new-file').textContent = `${file.name}, ${count(cards.length, 'card')}`;
  $('new-hint').textContent = '';
  drawCreate();
}

function openNew(id) {
  store.open(id);
  $('new-deck').close();
}

function create(event) {
  event.preventDefault();
  const id = store.newId(), name = $('new-name').value.trim(), { cards = [], skipped = 0 } = filled ?? {};
  const stored = bringIn([{ id, settings: { name: { value: name, at: Date.now() } }, cards }]);
  openNew(id);
  stored.then(result => { if (cards.length) toast(report(result, skipped)); }, e => toast(e.message));
}

// ---------- Files ----------

const report = ({ added, updated }, skipped = 0, where = '') =>
  `${count(added, 'card')} added${updated ? `, ${updated} updated` : ''}${where}.${skipped ? ` ${skipped} skipped: duplicates, archived or one-sided.` : ''}`;

// Brings in decks. Asks the browser to keep them, which it may otherwise not do when the device is full.
function bringIn(decks) {
  navigator.storage?.persist?.();
  return store.mergeIn(decks, 'user').catch(() => { throw new Error(NOT_STORED); });
}

// A card that is already in its deck under another id keeps the one it has.
function withKnownIds({ id, settings, cards }) {
  const key = w => `${w.front}\n${w.back}`.toLowerCase(), mine = store.cardsIn(id), known = new Map([...mine.values()].map(w => [key(w), w.id]));
  return { id, settings, cards: cards.map(w => !w.deleted && !mine.has(w.id) && known.has(key(w)) ? { ...w, id: known.get(key(w)) } : w) };
}

// A Fercards file puts back its own decks, also those that were deleted since. Returns what to say about it.
async function restore(decks) {
  if (!decks.length) throw new Error('This file has no decks.');
  const back = decks.map(d => ({ ...d, settings: { ...d.settings, deleted: { value: false, at: store.timeFor(d.id, 'deleted') } } }));
  const result = await bringIn(back.map(withKnownIds)), others = decks.length > 1 || store.list().length > 1;
  return report(result, 0, others ? `, in ${decks.map(d => `“${store.nameOf(d.id)}”`).join(', ')}` : '');
}

let into;  // what the file is for: the id of a deck, the window for a new one, or null. Then it brings its own decks, or makes one
export function chooseFile(what = store.deck().id) {
  into = what;
  $('file').click();
}

let reading;  // the last file for a new deck, or with decks of its own. The window “Reading the file…” is about that one

async function fileChosen() {
  const file = $('file').files[0], inWindow = into === $('new-deck'), id = inWindow ? null : into;
  const wanted = () => id || (reading === file && $('reading').open);  // not after Cancel, Escape or Back
  const say = text => { if (!id && $('new-deck').open) $('new-hint').textContent = text; else toast(text); };  // a message lies behind the window
  $('file').value = '';
  // A file can come late, such as from a cloud drive. Someone who has opened or closed a window by then has moved on.
  if (!file || (!id && ($('reading').open || document.querySelector('dialog[open]') !== into))) return;
  if (id) toast('Reading the file…');
  else {
    reading = file;
    $('tabs').click();  // closes the menu, which may have been opened while the file was on its way
    $('reading').showModal();
  }
  try {
    const { decks, cards, skipped } = await readFile(file);
    if (!wanted()) return;
    if (decks) {
      const text = await restore(decks);
      if (!id && wanted()) openNew(decks[0].id);
      say(text);
    } else if (!id) {
      if (!inWindow) openWindow();
      fill(file, cards, skipped);
    } else {
      if (store.wasDeleted(id)) throw new Error('This deck was deleted on another device. Nothing was imported.');
      toast(report(await bringIn([withKnownIds({ id, cards })]), skipped));
    }
  } catch (e) {
    if (!wanted() && e.message !== NOT_STORED) return;
    say(e.message || 'This file could not be read.');
  }
  if (reading === file) $('reading').close();
}

// ---------- Deleting ----------

let doomed;  // the id of the deck that the question is about

export function askToDelete() {
  doomed = store.deck().id;
  $('ask-title').textContent = `Delete “${setting('name')}” and its ${count(store.words.size, 'card')}?`;
  $('ask-sync').hidden = !sync.status.on;
  $('ask').showModal();
}

function deleteDeck() {
  const id = doomed, name = store.nameOf(id);
  save(store.choose('deleted', true, id));
  store.open(store.deck()?.id);
  $('ask').close();
  toast(`Deleted “${name}”`, () => { save(store.choose('deleted', false, id)); store.open(id); });
}

$('new-form').addEventListener('submit', create);
$('new-name').addEventListener('input', drawCreate);
click('new-file', () => chooseFile($('new-deck')));
click('new-close', () => $('new-deck').close());
click('reading-stop', () => $('reading').close());
$('file').addEventListener('change', fileChosen);
click('delete-deck', askToDelete);
click('ask-yes', deleteDeck);
click('ask-no', () => $('ask').close());
