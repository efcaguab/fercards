// Keeps the words on this device, in the browser's own database (IndexedDB).
//
// A word: { id, cs, en, note, from: 'mochi' | 'me', added, changed, f, r }
//   cs, en   its text in both languages, or in two others, see languages.js
//   changed  when its text last changed, in milliseconds
//   f, r     what is known about each direction, see schedule.js
// A deleted word stays as { id, deleted: true, changed }, so that a sync or an
// imported file doesn't bring it back.
import { isChosen, languagesOf } from './languages.js';
import { rescheduled } from './schedule.js';

// An iPhone can drop the connection to the database while the app is in the background, and then
// every use of it fails. So something that fails gets one more try, with a new connection.
let connection = null;

const connect = () => new Promise((resolve, reject) => {
  const open = indexedDB.open('fercards', 1);
  open.onupgradeneeded = () => {
    const stored = open.result.createObjectStore('words', { keyPath: 'id' });
    for (const w of all.values()) stored.put(w);  // if the phone cleared the database while the app was open
  };
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});

// Does something with the stored words. Resolves with its result once that is safely stored.
// One at a time, so that a second try can't put an older copy of a word over a newer one.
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
      const tx = db.transaction('words', mode), request = action(tx.objectStore('words'));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = tx.onabort = e => reject(tx.error ?? e.target.error);
      tx.commit?.();  // at once, so that it also counts when the app closes right now
    });
  } catch (e) {
    if (connection === current) connection = null;
    if (tries > 1) return attempt(mode, action, tries - 1);
    throw e;
  }
}

let all = new Map();             // id → word, deleted ones included
export let words = new Map();    // id → word, the ones to show: in the languages that are chosen
const listeners = [];

export const onChange = fn => listeners.push(fn);  // fn gets who changed something: 'user', 'sync' or 'load'
export const get = id => words.get(id);
export const everything = () => [...all.values()];
export const elsewhere = () => everything().filter(w => !w.deleted && !isChosen(w));  // the ones in other languages

export function refresh(by) {
  words = new Map([...all].filter(([, w]) => !w.deleted && isChosen(w)));
  for (const fn of listeners) fn(by);
}

// Reads the words again. Resolves with false when they can't be opened.
let changes = 0;
export async function load() {
  let list, before;
  try {
    do {  // a change that is made meanwhile isn't in what was read
      before = changes;
      list = await use('readonly', words => words.getAll());
    } while (changes !== before);
  } catch (e) {
    console.error(e);
    return false;
  }
  all = new Map(list.map(w => [w.id, rescheduled(w)]));
  refresh('load');
  return true;
}

// Shows the change at once and resolves when it is safely stored.
function put(list, by) {
  changes++;
  for (const w of list) all.set(w.id, w);
  refresh(by);
  return use('readwrite', words => { for (const w of list) words.put(w); });
}

export function add(text) {
  const now = Date.now();
  const id = now.toString(36) + Math.random().toString(36).slice(2, 6);
  return put([{ id, ...text, from: 'me', added: now, changed: now, f: null, r: null }], 'user');
}
export const edit = (id, text) => put([{ ...all.get(id), ...text, changed: Date.now() }], 'user');
export const setState = (id, dir, state) => put([{ ...all.get(id), [dir]: state }], 'user');
export const remove = id => put([{ id, deleted: true, changed: Date.now() }], 'user');
export const restore = word => put([{ ...word, changed: Date.now() }], 'user');

// Two copies of the same word: the newest text wins, and separately for each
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

// Brings in words from a file or a sync. Returns how many were added and updated.
export async function mergeIn(incoming, by) {
  const list = [];
  let added = 0, updated = 0;
  for (const w of incoming) {
    const mine = all.get(w.id);
    const merged = mine ? mergeWord(mine, w) : rescheduled(w);
    if (mine && JSON.stringify(merged) === JSON.stringify(mine)) continue;
    list.push(merged);
    if (!mine) added += w.deleted ? 0 : 1; else updated++;
  }
  if (list.length) await put(list, by);
  return { added, updated };
}

// Checks that a file really holds words before it is brought in.
export function readBackup(data) {
  if (data?.app !== 'fercards' || !Array.isArray(data.words)) throw new Error('This is not a Fercards file.');
  const okAnswer = a => Array.isArray(a) && Number.isInteger(a[0]) && [0, 1, 2].includes(a[1]);
  const okState = s => s == null || (Array.isArray(s.log) && s.log.every(okAnswer) && Number.isFinite(s.at));
  for (const w of data.words) {
    if (typeof w?.id !== 'string' || !Number.isFinite(w.changed) ||
        !(w.deleted || (languagesOf(w).length === 2 && okState(w.f) && okState(w.r)))) {
      throw new Error('This Fercards file is damaged.');
    }
  }
  return data.words;
}
export const makeBackup = () => ({ app: 'fercards', version: 1, words: everything() });
