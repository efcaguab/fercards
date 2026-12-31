// Today's round in the deck that is open: which card is on the screen, whether its answer shows, and what Undo takes back.
// No screen code here.
//
// Which cards are left follows from the answers, see makeRound in schedule.js. That is worked out
// again every time, so nothing special has to happen when the app was closed, a word was deleted,
// news came in from another device, or a new day began. Only what the answers can't tell is kept here.
import * as store from './store.js';
import { answer as stateAfter, answeredOn, available, cardKey, isArchived, makeRound, today } from './schedule.js';
import { asked, cardsADay } from './settings.js';

// The card on the screen: { id, dir, missed, shown, read }. Null between rounds, and while an answered card slides away.
//   missed  forgotten today, and not yet recalled
//   shown   whether its answer shows
//   read    the sides that were read aloud: { front: true, back: true }
export let card;
let day, deck;  // the day and the id of the deck that all of this is about
const others = new Map();  // id → the same for the other decks that were open: { card, day, earlier, undos }
let earlier;  // the cards that were answered that day before this round. A word comes only once in a round
let undos;    // what can be taken back: [{ card, before }] for an answer, [{ card, archived: true }] for a word that was archived

function start() {
  day = today();
  deck = store.deck()?.id;
  earlier = new Set();
  card = null;
  undos = [];
}
start();

// How the round stands now, in numbers of cards: `known`, `missed` (still to be recalled), and `left`
// (still to be asked). A card that was forgotten and is no longer asked, because its direction was switched
// off or the word was archived, counts as done, because it took one of the day's places. Also brings up the next card, unless the one on the screen can stay.
export function now() {
  if (deck !== store.deck()?.id) {
    others.set(deck, { card, day, earlier, undos });
    deck = store.deck()?.id;
    ({ card, day, earlier, undos } = others.get(deck) ?? {});
  }
  if (day !== today()) start();
  const cards = makeRound(store.words, day, { size: cardsADay(), earlier, current: card, asked: asked() }), next = cards[0] ?? null;
  const stays = next && next.id === card?.id && next.dir === card.dir;
  card = stays ? Object.assign(card, next) : next && { ...next, shown: false, read: {} };
  const missed = cards.filter(c => c.missed).length;
  return { known: answeredOn(store.words, day).length - missed, missed, left: cards.length - missed, canUndo: canUndo() };
}

// Whether undo() has something to take back. An answer from just before midnight still counts here,
// so this doesn't look at the day.
export function canUndo() {
  undos = undos.filter(({ card }) => store.get(card.id));  // a word can be deleted meanwhile
  return undos.some(canUndoNow);
}
// The others wait until their direction is switched on again, or the word is archived or brought back.
const canUndoNow = ({ card, archived = false }) => asked().includes(card.dir) && isArchived(store.get(card.id)) === archived;

export function show() {
  if (card) card.shown = true;
}

// Resolves when the answer is safely stored, just like undo().
export function answer(knew) {
  const { id, dir } = card, word = store.get(id);
  undos.push({ card, before: word[dir] });
  card = null;  // a forgotten card can come back at once, and is covered then
  return store.setState(word, dir, stateAfter(word, dir, knew, today()));
}

// Takes the word of this card out of the reviews. The next card takes its place in the round.
export function archive() {
  const word = store.get(card.id);
  undos.push({ card, archived: true });
  card = null;
  return store.archive(word, true);
}

// Brings the card back as it was. An answer that didn't show stays covered.
export function undo() {
  const [{ card: last, before, archived }] = undos.splice(undos.findLastIndex(canUndoNow), 1);
  card = last;
  if (archived) return store.archive({ deck, id: card.id }, false);
  // A new time makes the undone state win over the wrong answer if that was already synced.
  return store.setState({ deck, id: card.id }, card.dir, { ...(before ?? { d: 0, again: false, at: 0, log: [] }), at: Date.now() });
}

export function another() {
  earlier = new Set(answeredOn(store.words, today()).map(c => cardKey(c.id, c.dir)));
  undos = [];
}

// How many cards are left today in a deck, which may be another one.
export function left(d) {
  const its = d.id === deck ? { card, day, earlier } : others.get(d.id);
  return makeRound(store.cardsIn(d.id), today(), { size: cardsADay(d), asked: asked(d), ...(its?.day === today() && { earlier: its.earlier, current: its.card }) }).length;
}

// For between rounds: what was done today, what can still be done, and the day of the next card.
export function summary() {
  const { due, fresh } = available(store.words, today(), asked()), done = answeredOn(store.words, today());
  return {
    answered: done.length, knew: done.filter(c => c.knew).length, due: due.length, fresh: fresh.length,
    more: makeRound(store.words, today(), { size: cardsADay(), earlier: new Set(done.map(c => cardKey(c.id, c.dir))), asked: asked() }).length,  // in another round
    next: Math.min(...[...store.words.values()].filter(w => !isArchived(w)).flatMap(w => asked().map(dir => w[dir]?.d ?? Infinity))),
  };
}
