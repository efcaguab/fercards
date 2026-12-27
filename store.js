// Keeps the words on this device, in the browser's own database (IndexedDB).
//
// A word: { id, cs, en, note, from: 'mochi' | 'me', added, changed, f, r }
//   changed  when its text last changed, in milliseconds
//   f, r     what is known about each direction, see schedule.js
// A deleted word stays as { id, deleted: true, changed }, so that a sync or an
// imported file doesn't bring it back.
import { rescheduled } from './schedule.js';

const db = await new Promise((resolve, reject) => {
  const open = indexedDB.open('fercards', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('words', { keyPath: 'id' });
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});

let all = new Map();             // id → word, deleted ones included
export let words = new Map();    // id → word, the ones to show
const listeners = [];

export const onChange = fn => listeners.push(fn);
export const get = id => words.get(id);
export const everything = () => [...all.values()];

function refresh(source) {
  words = new Map([...all].filter(([, w]) => !w.deleted));
  for (const fn of listeners) fn(source);
}

export async function load() {
  const list = await new Promise((resolve, reject) => {
    const read = db.transaction('words').objectStore('words').getAll();
    read.onsuccess = () => resolve(read.result);
    read.onerror = () => reject(read.error);
  });
  all = new Map(list.map(w => [w.id, rescheduled(w)]));
  refresh('load');
}

// Shows the change at once and resolves when it is safely stored.
function put(list, source) {
  for (const w of list) all.set(w.id, w);
  refresh(source);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('words', 'readwrite');
    for (const w of list) tx.objectStore('words').put(w);
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export function add({ cs, en, note }) {
  const now = Date.now();
  const id = now.toString(36) + Math.random().toString(36).slice(2, 6);
  return put([{ id, cs, en, note, from: 'me', added: now, changed: now, f: null, r: null }], 'user');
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
export async function mergeIn(incoming, source) {
  const list = [];
  let added = 0, updated = 0;
  for (const w of incoming.map(rescheduled)) {
    const mine = all.get(w.id);
    const merged = mine ? mergeWord(mine, w) : w;
    if (mine && JSON.stringify(merged) === JSON.stringify(mine)) continue;
    list.push(merged);
    if (!mine) added += w.deleted ? 0 : 1; else updated++;
  }
  if (list.length) await put(list, source);
  return { added, updated };
}

// Checks that a file really holds words before it is brought in.
export function readBackup(data) {
  if (data?.app !== 'fercards' || !Array.isArray(data.words)) throw new Error('This is not a Fercards file.');
  const okAnswer = a => Array.isArray(a) && Number.isInteger(a[0]) && [0, 1, 2].includes(a[1]);
  const okState = s => s == null || (Array.isArray(s.log) && s.log.every(okAnswer) && Number.isFinite(s.at));
  for (const w of data.words) {
    if (typeof w?.id !== 'string' || !Number.isFinite(w.changed) ||
        !(w.deleted || (typeof w.cs === 'string' && typeof w.en === 'string' && okState(w.f) && okState(w.r)))) {
      throw new Error('This Fercards file is damaged.');
    }
  }
  return data.words;
}
export const makeBackup = () => ({ app: 'fercards', version: 1, words: everything() });
