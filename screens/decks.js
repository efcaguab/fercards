// The decks: the list in the menu, the window to make a new one, files that come in, and deleting a deck.
import * as store from '../store.js';
import * as sync from '../sync.js';
import { readFile } from '../import.js';
import { left } from '../round.js';
import { setting } from '../settings.js';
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
}

// When the sync has stopped, the button of the menu has a dot, and there is a line under Settings.
export function drawSync() {
  const { stopped } = sync.status;
  document.body.classList.toggle('sync-stopped', stopped);
  for (const button of document.querySelectorAll('.menu')) button.setAttribute('aria-label', stopped ? 'Menu, sync has stopped' : 'Menu');
}

// ---------- A new deck ----------

let filled = null;  // the cards from a file for the new deck: { cards, skipped }
let reading;        // the file that is being read for it. Closing the window forgets that
const HINT = 'You can add cards and change the settings later.';
const drawCreate = () => { $('new-create').disabled = Boolean(reading) || !$('new-name').value.trim(); };  // grey until there is a name

// `fromFile` opens the list of files at once. An iPhone only allows that during the tap, and the keyboard has to stay away.
export function newDeck(fromFile) {
  filled = reading = null;
  $('new-form').reset();
  drawCreate();
  $('new-file').textContent = 'Fill it from a file';
  $('new-hint').textContent = HINT;
  $('new-deck').showModal();
  if (!fromFile) return $('new-name').focus();
  document.activeElement.blur();
  chooseFile(null);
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
  `${count(added, 'card')} added, ${updated} updated${where}${skipped ? `, ${count(skipped, 'card')} skipped (doubles, archived, or without two sides)` : ''}.`;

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

let into;  // the id of the deck that the file is for, or null for the new deck
export function chooseFile(id = store.deck().id) {
  into = id;
  $('file').click();
}

async function fileChosen() {
  const file = $('file').files[0], id = into, isNew = !id;
  const say = text => { if (!isNew) toast(text); else if (reading === file) $('new-hint').textContent = text; };
  $('file').value = '';
  if (!file || (isNew && !$('new-deck').open)) return;
  if (isNew) { reading = file; drawCreate(); }
  say('Reading the file…');
  try {
    const { decks, cards, skipped } = await readFile(file);
    if (isNew && reading !== file) return;  // cancelled meanwhile
    if (decks) {
      const text = await restore(decks);
      if (isNew && reading === file) openNew(decks[0].id);
      toast(text);
    } else if (isNew) {
      filled = { cards, skipped };
      $('new-name').value ||= file.name.replace(/\.\w+$/, '');
      $('new-file').textContent = `${file.name}, ${count(cards.length, 'card')}`;
      say(HINT);
    } else {
      if (store.wasDeleted(id)) throw new Error('This deck was deleted on another device. Nothing was imported.');
      toast(report(await bringIn([withKnownIds({ id, cards })]), skipped));
    }
  } catch (e) {
    say(e.message || 'This file could not be read.');
  }
  if (reading === file) { reading = null; drawCreate(); }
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
click('new-file', () => chooseFile(null));
click('new-close', () => $('new-deck').close());
$('new-deck').addEventListener('close', () => { reading = null; });
$('file').addEventListener('change', fileChosen);
click('delete-deck', askToDelete);
click('ask-yes', deleteDeck);
click('ask-no', () => $('ask').close());
