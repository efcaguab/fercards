// Spaced repetition rules. No screen or saving code here.
//
// Every word is learned in two directions, each with its own state:
//   f = Czech → English,  r = English → Czech
//
// A state is null until the first answer, then:
//   s      step on the ladder below
//   d      day it is due
//   again  true when forgotten and not yet recalled
//   at     when it last changed, in milliseconds (decides which copy wins in a sync)
//   log    every answer as [day, 1 remembered | 0 forgotten], oldest first
//
// Days are whole numbers: days since 1 January 1970.

export const LADDER = [1, 3, 7, 14, 30, 60, 120, 240]; // days until the next review, by step
export const DIRECTIONS = ['f', 'r'];
const KNOWN_START = 3;  // a word brought from Mochi without history, recalled first time, starts here (7 days)
const WELL_KNOWN = 5;   // from this step (30 days) on, a direction counts as well known
const ROUND_SIZE = 20;

// A state with an empty log is what undoing the very first answer leaves behind.
export const seen = state => Boolean(state?.log?.length);
export const lastSeen = state => seen(state) ? state.log.at(-1)[0] : null;
export const lastAnswer = state => seen(state) ? state.log.at(-1)[1] : null;

// Today as a day number, in the device's own time zone.
export function today(now = new Date()) {
  return Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5);
}

// Longer waits get up to 15% added or removed, so words learned together spread out.
function spread(days, random) {
  return days < 7 ? days : Math.round(days * (0.85 + 0.3 * random));
}

// The new state after answering a card.
export function answer(state, remembered, { day, fromMochi, now = Date.now(), random = Math.random() }) {
  const isNew = !seen(state);
  const old = isNew ? { s: 0, again: false, log: [] } : state;
  const next = { s: old.s, d: day, again: false, at: now, log: [...old.log, [day, remembered ? 1 : 0]] };
  if (!remembered) {
    // Forgotten: fall halfway down the ladder and stay due until recalled.
    if (!old.again) next.s = Math.floor(old.s / 2);
    next.again = true;
  } else if (old.again) {
    // Recalled after forgetting: check again tomorrow before climbing.
    next.s = Math.max(1, old.s);
    next.d = day + 1;
  } else {
    next.s = isNew && fromMochi ? KNOWN_START : Math.min(old.s + 1, LADDER.length);
    next.d = day + spread(LADDER[next.s - 1], random);
  }
  return next;
}

// The step whose wait is closest to an interval from another app.
export function stepFor(interval) {
  let step = 1;
  LADDER.forEach((days, i) => { if (Math.abs(days - interval) < Math.abs(LADDER[step - 1] - interval)) step = i + 1; });
  return step;
}

// A fixed shuffle: the same text always lands in the same place.
function shuffleKey(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}

// All cards that can be reviewed now: { due: [...], fresh: [...] }, each card { id, dir }.
export function available(words, day) {
  const due = [], fresh = [];
  for (const [id, w] of words) {
    for (const dir of DIRECTIONS) {
      if (!seen(w[dir])) fresh.push({ id, dir });
      else if (w[dir].d <= day) due.push({ id, dir });
    }
  }
  const order = c => shuffleKey(c.dir + c.id);
  const state = c => words.get(c.id)[c.dir];
  const mochi = c => words.get(c.id).from === 'mochi';
  due.sort((a, b) => state(a).d - state(b).d || order(a) - order(b));
  // Your own new words come first, then the Mochi ones. Both directions are mixed.
  fresh.sort((a, b) => mochi(a) - mochi(b) || order(a) - order(b));
  return { due, fresh };
}

// The next cards: due ones first, then new ones. A word appears in one direction
// per round, so that one card doesn't give away the other.
export function makeRound(words, day) {
  const { due, fresh } = available(words, day);
  const used = new Set(), cards = [];
  for (const card of [...due, ...fresh]) {
    if (cards.length === ROUND_SIZE) break;
    if (used.has(card.id)) continue;
    used.add(card.id);
    cards.push(card);
  }
  return cards;
}

// 'new' (never answered), 'learning', or 'known' (both directions well known).
export function level(w) {
  if (!DIRECTIONS.some(dir => seen(w[dir]))) return 'new';
  return DIRECTIONS.every(dir => seen(w[dir]) && w[dir].s >= WELL_KNOWN) ? 'known' : 'learning';
}
