// Keeps the cards on this device, in the browser's own database (IndexedDB).
//
// A card: { deck, id, front, back, note, from: 'mochi' | 'me', added, changed, f, r }
//   deck     the id of its deck. An id of a card belongs to one deck, so another deck can have the same one
//   changed  when its text last changed, in milliseconds
//   f, r     what is known about each direction, see schedule.js
// A deck: { id, settings: { name: { value, at }, ... } }
//   at       when that setting was chosen, in milliseconds. See settings.js for what there is to choose
// A deleted deck has the setting `deleted`, so that Undo and the other devices know when. Its cards stay on the device,
// but no longer go to GitHub.
// A deleted card stays as { deck, id, deleted: true, changed }, so that a sync or an
// imported file doesn't bring it back.
import { FIRST, same, toCard } from './format.js';
import { DAY_SIZES, DIRECTIONS, rescheduled } from './schedule.js';


// An iPhone can drop the connection to the database while the app is in the background, and then
// every use of it fails. So something that fails gets one more try, with a new connection.
let connection = null;

const connect = () => new Promise((resolve, reject) => {
  const open = indexedDB.open('fercards-2', 1);
  open.onupgradeneeded = () => {
    const stored = open.result.createObjectStore('cards', { keyPath: ['deck', 'id'] }), kept = open.result.createObjectStore('decks', { keyPath: 'id' });
    for (const d of decks.values()) kept.put(d);
    for (const w of everyCard()) stored.put(w);  // if the phone cleared the database while the app was open
  };
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});

// Does something with the stored cards and decks. An action that reads returns a function that gives the result.
// Resolves with that once everything is safely stored.
// One at a time, so that a second try can't put an older copy of a card over a newer one.
let last = Promise.resolve();
function use(mode, action) {
  const result = last.then(() => attempt(mode, action));
  last = result.catch(() => {});
  return result;
}

async function attempt(mode, action, tries = 2) {
  const current = connection ??= connect();
  try {
    const db = await current;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['cards', 'decks'], mode), result = action(tx.objectStore('cards'), tx.objectStore('decks'));
      tx.oncomplete = () => resolve(result?.());
      tx.onerror = tx.onabort = e => reject(tx.error ?? e.target.error);
      tx.commit?.();  // at once, so that it also counts when the app closes right now
    });
  } catch (e) {
    if (connection === current) connection = null;
    if (tries > 1) return attempt(mode, action, tries - 1);
    throw e;
  }
}

// The database from before there were decks, `fercards`. Its words become the first deck. This happens once, when
// that deck isn't there yet. The app never changes that database, so its words are still there if the older
// version has to come back. What a window with the older version does after this only comes in through a sync.
const readOld = () => new Promise((resolve, reject) => {
  const open = indexedDB.open('fercards');
  let missing = false;
  open.onupgradeneeded = () => { missing = true; open.transaction.abort(); };  // don't make it
  open.onerror = () => missing ? resolve([]) : reject(open.error);
  open.onsuccess = () => {
    const db = open.result, close = then => value => { db.close(); then(value); };
    try {
      const tx = db.transaction('words'), read = tx.objectStore('words').getAll();
      tx.oncomplete = close(() => resolve(read.result.map(toCard)));
      tx.onerror = tx.onabort = close(() => reject(tx.error ?? read.error));
    } catch (e) { close(reject)(e); }
  };
});

let decks = new Map();           // id → deck
let cards = new Map();           // id of a deck → its cards: id → card, deleted ones included
let kept = new Set();            // the ids of the decks that are stored
export let words = new Map();    // id → card, the ones to show: those of the deck that is open
const listeners = [];

export const onChange = fn => listeners.push(fn);  // fn gets who changed something: 'user', 'sync' or 'load', or 'open' for another deck
export const get = id => words.get(id);
const cardsOf = id => cards.get(id) ?? new Map();
const everyCard = () => [...cards.values()].flatMap(list => [...list.values()]);
const isDeleted = d => Boolean(d.settings.deleted?.value);
const HERE = 'here';  // the value of `deleted` for a deck that is only deleted on this device, see meetOthers()
// Every deck with its cards, as in a file. One that is deleted has no cards there.
export const everything = () => [...decks.values()].filter(d => d.settings && d.settings.deleted?.value !== HERE)
  .map(d => ({ id: d.id, settings: d.settings, cards: isDeleted(d) ? [] : [...cardsOf(d.id).values()] }));

// The decks to show. The first deck comes first, and the ids of the others begin with when they were made.
const isFirst = d => d.id === FIRST;
export const list = () => [...decks.values()].filter(d => d.settings && !isDeleted(d)).sort((a, b) => isFirst(b) - isFirst(a) || (a.id < b.id ? -1 : 1));
export const cardsIn = id => new Map([...cardsOf(id)].filter(([, w]) => !w.deleted));

// Whether a deck was deleted, here or on another device.
export const wasDeleted = id => Boolean(decks.get(id)?.settings && isDeleted(decks.get(id)));

// The deck that is open. Each device remembers its own. There is none when there are no decks.
const OPEN = 'fercards-deck';
let openId = localStorage.getItem(OPEN);
export const deck = () => { const decks = list(); return decks.find(d => d.id === openId) ?? decks[0]; };
export function open(id = '') {
  openId = id;
  localStorage.setItem(OPEN, id);
  refresh('open');
}

function refresh(by) {
  const now = deck();
  if (now && now.id !== openId) localStorage.setItem(OPEN, openId = now.id);  // so that a deck that comes in later doesn't take its place
  words = cardsIn(now?.id);
  for (const fn of listeners) fn(by);
}

// The first deck, with the settings that this device had before a deck had any. They count as chosen long ago,
// so that a device that updates later can't change what you choose now.
function firstDeck() {
  const settings = { name: 'Czech', front: 'cs' };
  const direction = localStorage.getItem('fercards-direction'), size = Number(localStorage.getItem('fercards-cards-a-day'));
  if (DIRECTIONS.includes(direction)) settings.directions = direction;
  if (DAY_SIZES.includes(size)) settings.cardsADay = size;
  return { id: FIRST, settings: Object.fromEntries(Object.entries(settings).map(([name, value]) => [name, { value, at: 1 }])) };
}
let first;  // until it is stored
const deckOf = id => decks.get(id)?.settings ? decks.get(id) : first ??= firstDeck();  // every other deck comes with its settings
export const nameOf = id => decks.get(id)?.settings?.name?.value ?? id;

// Reads the cards again. Resolves with false when they can't be opened.
let changes = 0;
export async function load() {
  let cardList, deckList, old, before;
  try {
    do {  // a change that is made meanwhile isn't in what was read
      before = changes;
      [cardList, deckList] = await use('readonly', (cards, decks) => {
        const both = [cards.getAll(), decks.getAll()];
        return () => both.map(request => request.result);
      });
      old = deckList.some(d => d.id === FIRST) ? [] : await readOld().catch(readOld);  // one more try, as above
    } while (changes !== before);
  } catch (e) {
    console.error(e);
    return false;
  }
  cards = new Map();
  for (const w of cardList) hold(rescheduled(w));
  decks = new Map(deckList.map(d => [d.id, d]));
  kept = new Set(deckList.filter(d => d.settings).map(d => d.id));
  // If this can't be stored, the words show, and the next load tries again.
  if (!kept.has(FIRST) && (old.length || cardsOf(FIRST).size)) await mergeIn([{ ...deckOf(FIRST), cards: old }], 'load').catch(e => console.error(e));
  refresh('load');
  return true;
}

function hold(w) {
  if (!cards.has(w.deck)) cards.set(w.deck, new Map());
  cards.get(w.deck).set(w.id, w);
}

// Shows the change at once and resolves when it is safely stored.
function put(list, by, newDecks = []) {
  changes++;
  for (const w of list) hold(w);
  for (const d of newDecks) decks.set(d.id, d);
  // A deck is stored together with its first cards. Until then, its other cards may not be stored either.
  const missing = [...new Set(list.map(w => w.deck))].filter(id => !kept.has(id) && !newDecks.some(d => d.id === id)).map(deckOf);
  for (const d of missing) decks.set(d.id, d);
  newDecks = [...newDecks, ...missing];
  refresh(by);
  return use('readwrite', (stored, storedDecks) => {
    const before = newDecks.map(d => storedDecks.get(d.id)), whole = newDecks.filter(d => !kept.has(d.id));
    for (const d of newDecks) storedDecks.put(d);
    for (const w of new Set([...list, ...whole.flatMap(d => [...cardsOf(d.id).values()])])) stored.put(w);
    return () => before.map(request => request.result);
  }).then(before => {
    for (const d of newDecks) kept.add(d.id);
    // Another window may have chosen other settings meanwhile. Put those back.
    const lost = before.filter(d => Object.entries(d?.settings ?? {}).some(([name, { at }]) => !(at <= decks.get(d.id).settings[name]?.at)));
    if (lost.length) return put([], 'load', lost.map(d => mergeDeck(d, decks.get(d.id))));
  });
}

// The time for a new choice: later than the one it replaces, also when the clock went back.
export const timeFor = (id, name) => Math.max(Date.now(), (decks.get(id)?.settings?.[name]?.at ?? 0) + 1);

// Changes a setting of a deck.
export function choose(name, value, id = deck().id) {
  const now = decks.get(id);
  return put([], 'user', [{ ...now, settings: { ...now.settings, [name]: { value, at: timeFor(id, name) } } }]);
}

// Before this device meets others for the first time. What was deleted before that was not meant for the other side. So the
// decks that are here stay, also if they were deleted there, and the ones that were deleted here come back if they are there.
export const meetOthers = () => put([], 'load', [...decks.values()].filter(d => d.settings && (isDeleted(d) || cardsIn(d.id).size))
  .map(d => ({ ...d, settings: { ...d.settings, deleted: { value: isDeleted(d) && HERE, at: timeFor(d.id, 'deleted') } } })));

// Two copies of the same deck: for each setting, the newest choice wins.
export function mergeDeck(a, b) {
  const settings = { ...a.settings };
  for (const [name, choice] of Object.entries(b.settings)) if (!settings[name] || choice.at >= settings[name].at) settings[name] = choice;
  return { ...a, settings };
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export function add(deck, text) {
  const now = Date.now();
  return put([{ deck, id: newId(), ...text, from: 'me', added: now, changed: now, f: null, r: null }], 'user');
}
// These take a card, which may have changed meanwhile, or at least its `deck` and `id`.
const current = w => cardsOf(w.deck).get(w.id);
export const edit = (w, text) => put([{ ...current(w), ...text, changed: Date.now() }], 'user');
export const setState = (w, dir, state) => put([{ ...current(w), [dir]: state }], 'user');
export const remove = ({ deck, id }) => put([{ deck, id, deleted: true, changed: Date.now() }], 'user');
export const restore = w => put([{ ...w, changed: Date.now() }], 'user');

// Two copies of the same card: the newest text wins, and separately for each
// direction the newest answer wins. Answers from before the winner's first one
// (such as Mochi history imported later) are kept in its log, and count for when
// the card is due.
export function mergeWord(a, b) {
  const text = b.changed > a.changed ? b : a, other = text === a ? b : a;
  if (text.deleted) return text;
  const merged = { ...text };
  for (const dir of ['f', 'r']) {
    const [newer, older] = (other[dir]?.at ?? 0) > (text[dir]?.at ?? 0) ? [other[dir], text[dir]] : [text[dir], other[dir]];
    const earlier = newer?.log.length && older ? older.log.filter(([day]) => day < newer.log[0][0]) : [];
    merged[dir] = earlier.length ? { ...newer, log: [...earlier, ...newer.log] } : newer;
  }
  return rescheduled(merged);
}

// Brings in decks from a file, a sync, or the older database: [{ id, settings, cards }]. Without settings, only the cards
// come in. Returns how many cards were added and updated.
export async function mergeIn(incoming, by) {
  const list = [], newDecks = [];
  let added = 0, updated = 0;
  for (let { id, settings, cards } of incoming) {
    if (decks.get(id)?.settings?.deleted?.value === HERE) settings = { ...settings, deleted: { value: Boolean(settings?.deleted?.value), at: timeFor(id, 'deleted') } };  // from now on, as it is there
    const mine = decks.get(id)?.settings || id === FIRST ? deckOf(id) : null, merged = settings && (mine ? mergeDeck(mine, { settings }) : { id, settings });
    if (merged && !(kept.has(id) && same(merged, mine))) newDecks.push(merged);
    for (const card of cards) {
      const w = { ...card, deck: id }, mine = cardsOf(id).get(w.id);
      if (mine && same(mine, w)) continue;  // saves working out its due dates
      const merged = mine ? mergeWord(mine, w) : rescheduled(w);
      if (mine && same(merged, mine)) continue;
      list.push(merged);
      if (!mine) added += w.deleted ? 0 : 1; else updated++;
    }
  }
  if (list.length || newDecks.length) await put(list, by, newDecks);
  return { added, updated };
}
