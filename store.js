// Keeps the cards on this device, in the browser's own database (IndexedDB).
//
// A card: { deck, id, front, back, note, from: 'mochi' | 'me', added, changed, f, r }
//   deck     the id of its deck. An id of a card belongs to one deck, so another deck can have the same one
//   changed  when its text last changed, in milliseconds
//   f, r     what is known about each direction, see schedule.js
// A deck: { id, settings: { name: { value, at }, ... } }
//   at       when that setting was chosen, in milliseconds. See settings.js for what there is to choose
// A deleted card stays as { deck, id, deleted: true, changed }, so that a sync or an
// imported file doesn't bring it back.
import { toCard } from './format.js';
import { DAY_SIZES, DIRECTIONS, rescheduled } from './schedule.js';

const DECK = 'czech';  // the only deck so far. Every device has to use the same id for it

// An iPhone can drop the connection to the database while the app is in the background, and then
// every use of it fails. So something that fails gets one more try, with a new connection.
let connection = null;

const connect = () => new Promise((resolve, reject) => {
  const open = indexedDB.open('fercards-2', 1);
  open.onupgradeneeded = () => {
    const stored = open.result.createObjectStore('cards', { keyPath: ['deck', 'id'] }), kept = open.result.createObjectStore('decks', { keyPath: 'id' });
    for (const d of decks.values()) kept.put(d);
    for (const w of all.values()) stored.put(w);  // if the phone cleared the database while the app was open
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
let all = new Map();             // id → card, deleted ones included
export let words = new Map();    // id → card, the ones to show
const listeners = [];

export const onChange = fn => listeners.push(fn);  // fn gets who changed something: 'user', 'sync' or 'load'
export const get = id => words.get(id);
export const everything = () => [...all.values()];

function refresh(by) {
  words = new Map([...all].filter(([, w]) => !w.deleted));
  for (const fn of listeners) fn(by);
}

// The first deck, with the settings that this device had before a deck had any. They count as chosen long ago,
// so that a device that updates later can't change what you choose now.
function firstDeck() {
  const settings = { name: 'Czech', front: 'cs' };
  const direction = localStorage.getItem('fercards-direction'), size = Number(localStorage.getItem('fercards-cards-a-day'));
  if (DIRECTIONS.includes(direction)) settings.directions = direction;
  if (DAY_SIZES.includes(size)) settings.cardsADay = size;
  return { id: DECK, settings: Object.fromEntries(Object.entries(settings).map(([name, value]) => [name, { value, at: 1 }])) };
}
let first, kept = false;  // the first deck, and whether it is stored
export const deck = () => decks.get(DECK)?.settings ? decks.get(DECK) : first ??= firstDeck();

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
      old = deckList.length ? [] : await readOld().catch(readOld);  // one more try, as above
    } while (changes !== before);
  } catch (e) {
    console.error(e);
    return false;
  }
  all = new Map(cardList.map(w => [w.id, rescheduled(w)]));
  decks = new Map(deckList.map(d => [d.id, d]));
  kept = Boolean(decks.get(DECK)?.settings);
  // If this can't be stored, the words show, and the next load tries again.
  if (!decks.get(DECK)?.settings && (old.length || all.size)) await mergeIn(old, 'load', [deck()]).catch(e => { decks.clear(); console.error(e); });
  refresh('load');
  return true;
}

// Shows the change at once and resolves when it is safely stored.
function put(list, by, newDecks = []) {
  changes++;
  if (!kept && !newDecks.length) newDecks = [deck()];  // the deck is stored together with its first cards
  for (const d of newDecks) decks.set(d.id, d);
  for (const w of list) all.set(w.id, w);
  refresh(by);
  return use('readwrite', (cards, decks) => {
    const before = newDecks.map(d => decks.get(d.id));
    for (const d of newDecks) decks.put(d);
    for (const w of newDecks.length && !kept ? all.values() : list) cards.put(w);  // before the deck is stored, its cards may not be either
    return () => before.map(request => request.result);
  }).then(before => {
    if (newDecks.length) kept = true;
    // Another window may have chosen other settings meanwhile. Put those back.
    const lost = before.filter(d => Object.entries(d?.settings ?? {}).some(([name, { at }]) => !(at <= decks.get(d.id).settings[name]?.at)));
    if (lost.length) return put([], 'load', lost.map(d => mergeDeck(d, decks.get(d.id))));
  });
}

// Changes a setting of the deck.
export function choose(name, value) {
  const now = deck(), at = Math.max(Date.now(), (now.settings[name]?.at ?? 0) + 1);  // the newest, also when the clock went back
  return put([], 'user', [{ ...now, settings: { ...now.settings, [name]: { value, at } } }]);
}

// Two copies of the same deck: for each setting, the newest choice wins.
export function mergeDeck(a, b) {
  const settings = { ...a.settings };
  for (const [name, choice] of Object.entries(b.settings)) if (!settings[name] || choice.at >= settings[name].at) settings[name] = choice;
  return { ...a, settings };
}

export function add(text) {
  const now = Date.now();
  const id = now.toString(36) + Math.random().toString(36).slice(2, 6);
  return put([{ deck: DECK, id, ...text, from: 'me', added: now, changed: now, f: null, r: null }], 'user');
}
export const edit = (id, text) => put([{ ...all.get(id), ...text, changed: Date.now() }], 'user');
export const setState = (id, dir, state) => put([{ ...all.get(id), [dir]: state }], 'user');
export const remove = id => put([{ deck: DECK, id, deleted: true, changed: Date.now() }], 'user');
export const restore = word => put([{ ...word, changed: Date.now() }], 'user');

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

// Brings in cards from a file, a sync, or the older database. Returns how many were added and updated.
export async function mergeIn(incoming, by, newDecks = []) {
  const list = [];
  let added = 0, updated = 0;
  for (const card of incoming) {
    const w = { deck: DECK, ...card };
    const mine = all.get(w.id);
    if (mine && JSON.stringify(mine) === JSON.stringify(w)) continue;  // saves working out its due dates
    const merged = mine ? mergeWord(mine, w) : rescheduled(w);
    if (mine && JSON.stringify(merged) === JSON.stringify(mine)) continue;
    list.push(merged);
    if (!mine) added += w.deleted ? 0 : 1; else updated++;
  }
  if (list.length || newDecks.length) await put(list, by, newDecks);
  return { added, updated };
}
