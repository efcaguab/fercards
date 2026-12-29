// Today's round: which card is on the screen, whether its answer shows, and what Undo takes back.
// No screen code here.
//
// Which cards are left follows from the answers, see makeRound in schedule.js. That is worked out
// again every time, so nothing special has to happen when the app was closed, a word was deleted,
// news came in from another device, or a new day began. Only what the answers can't tell is kept here.
import * as store from './store.js';
import { answer as stateAfter, answeredOn, available, makeRound, seen, today } from './schedule.js';
import { asked, cardsADay, newADay } from './settings.js';

// The card on the screen: { id, dir, missed, shown, read, undone }. Null between rounds, and while an answered card slides away.
//   missed  forgotten today, and not yet recalled
//   shown   whether its answer shows
//   read    whether its Czech was read aloud
//   undone  whether Undo brought it back. It then stays, also when the day was made shorter meanwhile
export let card;
let day;         // the day that all of this is about
let earlier;     // how many cards of that day don't count for this round, because they were answered before it
let earlierNew;  // how many of those were new
let since;       // when this round began, in milliseconds. A word comes only once in a round
let undos;       // the answers that can be taken back: [{ card, before }]

function startDay() {
  day = today();
  earlier = earlierNew = 0;
  since = 0;
  card = null;
  undos = [];
}
startDay();

// How the round stands now, in numbers of cards: `known`, `missed` (still to be recalled), and `left`
// (still to be asked). A card that was forgotten in a direction that is now switched off counts as
// done, because it took one of the day's places. Also brings up the next card, unless the one on the screen can stay.
export function now() {
  if (day !== today()) startDay();
  const goal = earlier + cardsADay();
  const cards = makeRound(store.words, day, { goal, newGoal: earlierNew + newADay(), since, current: card, asked: asked() }), next = cards[0] ?? null;
  const stays = next && next.id === card?.id && next.dir === card.dir;
  card = stays ? Object.assign(card, next) : next && { ...next, shown: false, read: false };
  const missed = cards.filter(c => c.missed).length;
  return { known: answeredOn(store.words, day).filter(c => !c.again || !asked().includes(c.dir)).length, missed, left: cards.length - missed, canUndo: canUndo() };
}

// Whether undo() has something to take back. An answer from just before midnight still counts here,
// so this doesn't look at the day.
export function canUndo() {
  undos = undos.filter(({ card }) => store.get(card.id));  // a word can be deleted meanwhile
  return undos.some(isAsked);
}
const isAsked = ({ card }) => asked().includes(card.dir);  // the others wait until their direction is switched on again

export function show() {
  if (card) card.shown = true;
}

// Resolves when the answer is safely stored, just like undo().
export function answer(knew) {
  const { id, dir } = card, word = store.get(id);
  undos.push({ card, before: word[dir] });
  card = null;  // a forgotten card can come back at once, and is covered then
  return store.setState(id, dir, stateAfter(word, dir, knew, today()));
}

// Brings the card back as it was. An answer that didn't show stays covered.
export function undo() {
  const [{ card: last, before }] = undos.splice(undos.findLastIndex(isAsked), 1);
  card = Object.assign(last, { undone: true });
  // A new time makes the undone state win over the wrong answer if that was already synced.
  return store.setState(card.id, card.dir, { ...(before ?? { d: 0, again: false, at: 0, log: [] }), at: Date.now() });
}

export function another() {
  const answered = answeredOn(store.words, today());
  earlier = answered.length;
  earlierNew = answered.filter(c => c.isNew).length;
  since = Date.now();
  undos = [];
}

// For between rounds: what was done today, what can still be done, and the day of the next card that was answered before.
export function summary() {
  const { due, fresh } = available(store.words, today(), asked()), done = answeredOn(store.words, today());
  return {
    answered: done.length, knew: done.filter(c => c.knew).length, due: due.length, fresh: fresh.length,
    next: Math.min(...[...store.words.values()].flatMap(w => asked().map(dir => seen(w[dir]) ? w[dir].d : Infinity))),
  };
}
