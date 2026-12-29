// Spaced repetition rules. No screen or saving code here.
//
// When a card comes back is decided by FSRS. From the answers so far it estimates
// how hard a card is and how fast it fades from memory, and picks the day when the
// chance of still knowing it has dropped to TARGET. The formulas are in the
// ts-fsrs library, used unchanged; schedule() below is the only place that calls it.
//
// Every word is learned in two directions, each with its own state:
//   f = Czech → English,  r = English → Czech
//
// A state is null until the first answer, then:
//   log    every answer as [day, 0 forgotten | 1 remembered | 2 remembered, and
//          known from before], oldest first
//   at     when it last changed, in milliseconds (decides which copy wins in a sync)
//   d      day it is due                                  } always worked out from
//   again  true when forgotten and not yet recalled       } the log by schedule()
//
// Days are whole numbers: days since 1 January 1970.
import { Rating, createEmptyCard, fsrs } from './vendor/ts-fsrs/ts-fsrs.js';

const TARGET = 0.9;      // chance of still knowing a card when it comes back; higher means more reviews
const LONGEST = 365;     // no wait is longer than this, in days
const WELL_KNOWN = 30;   // from a wait of this many days on, a direction counts as well known
export const ROUND_SIZE = 20;  // cards a day, until you choose another number; more only when you ask for another round
export const NEW_FIRST = 5;    // the same for how many of those are new cards of words you added yourself, ahead of the due ones
const APP_BEGAN = 20813;  // 26 December 2026; answers from before this day were given in Mochi
export const DIRECTIONS = ['f', 'r'];

// Short-term steps are off because waits here are whole days. The library's own
// random shift is off because it would move cards with the same answers together.
const scheduler = fsrs({ request_retention: TARGET, maximum_interval: LONGEST, enable_short_term: false, enable_fuzz: false });

// A state with an empty log is what undoing the very first answer leaves behind.
export const seen = state => Boolean(state?.log?.length);
export const lastSeen = state => seen(state) ? state.log.at(-1)[0] : null;
export const lastAnswer = state => seen(state) ? state.log.at(-1)[1] : null;

// Today as a day number, in the device's own time zone.
export function today(now = new Date()) {
  return Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5);
}

// Waits of a week or more get up to 15% added or removed, so words learned together
// spread out. The shift depends only on the card and its number of answers, so
// every device works out the same day.
function spread(days, key) {
  const shift = 0.85 + 0.3 * shuffleKey(key) / 2 ** 32;
  return Math.min(LONGEST, days < 7 ? days : Math.round(days * shift));
}

// Goes through all answers of a card and returns { d, again }. `key` names the card.
export function schedule(log, key) {
  if (!log.length) return { d: 0, again: false };
  let card = createEmptyCard(new Date(0)), counted = -Infinity;
  for (const [day, result] of log) {
    // Only the first answer of a day says something about memory. Recalling a card
    // minutes after seeing its answer does not.
    if (day <= counted) continue;
    const rating = !result ? Rating.Again : result === 2 && !card.reps ? Rating.Easy : Rating.Good;
    card = scheduler.next(card, new Date(day * 864e5), rating).card;
    counted = day;
  }
  // A forgotten card stays due until it is recalled. The wait starts on the last day
  // that counted, which is later than the last answer if the device's date went back.
  const [last, result] = log.at(-1);
  return result ? { d: counted + spread(card.scheduled_days, key + log.length), again: false } : { d: last, again: true };
}

const cardKey = (id, dir) => dir + id;

// The new state of one direction of a word after an answer.
export function answer(word, dir, remembered, day, now = Date.now()) {
  const old = seen(word[dir]) ? word[dir].log : [];
  // A word brought from Mochi was studied there. Known at the first answer here, it
  // starts with a longer wait (about 8 days) than a word that is really new (3 days).
  const result = !remembered ? 0 : !old.length && word.from === 'mochi' ? 2 : 1;
  const log = [...old, [day, result]];
  return { ...schedule(log, cardKey(word.id, dir)), at: now, log };
}

// Works out both directions of a word again from their logs. This is also how
// states from before FSRS are carried over: those have a step `s`, which is dropped.
export function rescheduled(word) {
  if (word.deleted) return word;
  const result = { ...word };
  for (const dir of DIRECTIONS) {
    const state = word[dir];
    if (!state) continue;
    let { at, log } = state;
    // Before FSRS, the log did not tell which first answers were for a known Mochi word.
    // A first answer that was given in Mochi itself stays as it is.
    if ('s' in state && word.from === 'mochi' && log[0]?.[1] === 1 && log[0][0] >= APP_BEGAN) log = [[log[0][0], 2], ...log.slice(1)];
    result[dir] = { ...schedule(log, cardKey(word.id, dir)), at, log };
  }
  return result;
}

// A fixed shuffle: the same text always lands in the same place.
function shuffleKey(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}

// All cards that can be reviewed now: { due: [...], fresh: [...] }, each card { id, dir }.
// `asked` has the directions that you practise, see settings.js.
export function available(words, day, asked = DIRECTIONS) {
  const due = [], fresh = [];
  for (const [id, w] of words) {
    for (const dir of asked) {
      if (!seen(w[dir])) fresh.push({ id, dir });
      else if (w[dir].d <= day) due.push({ id, dir });
    }
  }
  const order = c => shuffleKey(cardKey(c.id, c.dir));
  const state = c => words.get(c.id)[c.dir];
  const mochi = c => words.get(c.id).from === 'mochi';
  due.sort((a, b) => state(a).d - state(b).d || order(a) - order(b));
  // Your own new words come first, then the Mochi ones. Both directions are mixed.
  fresh.sort((a, b) => mochi(a) - mochi(b) || order(a) - order(b));
  return { due, fresh };
}

// The cards answered on a day, on any device: [{ id, dir, knew, again, at }].
//   knew   whether the first answer of that day was right
//   again  true when forgotten and not yet recalled
//   at     when it was answered last, in milliseconds
export function answeredOn(words, day) {
  const cards = [];
  for (const [id, w] of words) {
    for (const dir of DIRECTIONS) {
      if (lastSeen(w[dir]) !== day) continue;
      cards.push({ id, dir, knew: w[dir].log.find(([d]) => d === day)[1] > 0, again: w[dir].again, at: w[dir].at });
    }
  }
  return cards;
}

// The cards left to do until `goal` cards are answered today: first new ones of words
// you added yourself (up to `newFirst` a day), then due ones, then other new ones, and
// last the ones forgotten today and not yet recalled: [{ id, dir, missed }]. This follows
// from the answers alone, so closing the app or changing device doesn't start the day over.
// A word appears in one direction per round, so that one card doesn't give away the
// other. For the same reason its other direction waits until you ask for another round.
//   since    when this round began, in milliseconds; 0 for the first one of the day
//   current  the card on the screen, which stays first if it can still be reviewed
//   asked    the directions that you practise. Today's answers in the other one still count for the goal
export function makeRound(words, day, { goal = ROUND_SIZE, newFirst = NEW_FIRST, since = 0, current = null, asked = DIRECTIONS } = {}) {
  const { due, fresh } = available(words, day, asked);
  const answered = answeredOn(words, day), missed = answered.filter(c => c.again && asked.includes(c.dir)).sort((a, b) => a.at - b.at);
  const own = c => words.get(c.id).from !== 'mochi';
  const isCurrent = c => c.id === current?.id && c.dir === current.dir;
  const startedToday = answered.filter(c => own(c) && words.get(c.id)[c.dir].log[0][0] === day).length;
  let places = Math.max(0, newFirst - startedToday);
  // Words with a due card that gets its turn today: their new direction must not take its place.
  const dueToday = new Set(due.slice(0, Math.max(0, goal - answered.length - places)).map(c => c.id));
  const used = new Set([...missed, ...answered.filter(c => c.at > since)].map(c => c.id)), cards = [];
  const take = card => {
    if (answered.length + cards.length >= goal || used.has(card.id)) return false;
    used.add(card.id);
    cards.push({ ...card, missed: false });
    return true;
  };
  const onScreen = [...due, ...fresh].find(isCurrent);
  if (onScreen && take(onScreen) && own(onScreen) && fresh.includes(onScreen)) places--;
  for (const card of fresh) if (places > 0 && own(card) && !dueToday.has(card.id) && take(card)) places--;
  for (const card of [...due, ...fresh]) take(card);
  cards.push(...missed.map(({ id, dir }) => ({ id, dir, missed: true })));
  return [...cards.filter(isCurrent), ...cards.filter(c => !isCurrent(c))];
}

// 'new' (never answered), 'learning', or 'known' (well known in every direction that is asked).
export function level(w, asked = DIRECTIONS) {
  if (!asked.some(dir => seen(w[dir]))) return 'new';
  return asked.every(dir => seen(w[dir]) && w[dir].d - lastSeen(w[dir]) >= WELL_KNOWN) ? 'known' : 'learning';
}
