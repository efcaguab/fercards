// Today's round in the deck that is open: which card is on the screen, whether its answer shows, and what Undo takes back.
// No screen code here.
//
// Which cards are left follows from the answers, see makeRound in schedule.js. That is worked out
// again whenever something changed, so nothing special has to happen when the app was closed, a word was deleted,
// news came in from another device, or a new day began. Only what the answers can't tell is kept here.
// Of that, only where an extra round began outlives closing the app.
import * as store from './store.js';
import { answer as stateAfter, answeredOn, cardKey, isArchived, makeRound, today } from './schedule.js';
import { asked, cardsADay } from './settings.js';

// The card on the screen: { id, dir, missed, shown, read, byEar }. Null between rounds, and while an answered card slides away.
//   missed  forgotten today, and not yet recalled
//   shown   whether its answer shows
//   read    the sides that were read aloud: { front: true, back: true }
//   byEar   whether you hear the question before you see it. The Review screen decides that when it first shows the card
export let card;
let day, deck;  // the day and the id of the deck that all of this is about
const others = new Map();  // id → the same for the other decks that were open: { card, day, undos }
let undos;  // what can be taken back: [{ card, before }] for an answer, [{ card, archived: true }] for a word that was archived

function start() {
  day = today();
  deck = store.deck()?.id;
  card = null;
  undos = [];
}
start();

// The extra rounds of a day, in every deck: { day, decks: { id: the cards that were answered that day before its round, by cardKey } }.
// The answers don't tell where one round ended and the next began, so this is kept on the device.
// It is only read when the app opens. A window that is open keeps its own round, because it may not have the answers from before another window's.
const EXTRA = 'fercards-extra-rounds';
const readExtra = () => JSON.parse(localStorage.getItem(EXTRA)) ?? { day: null, decks: {} };
let extra = readExtra();
const earlierIn = id => new Set(extra.day === today() ? extra.decks[id] : []);

// How the round stands now, in numbers of cards: `known`, `missed` (still to be recalled), and `left`
// (still to be asked). A card that was forgotten and is no longer asked, because its direction was switched
// off or the word was archived, counts as done, because it took one of the day's places. Also brings up the next card, unless the one on the screen can stay.
export function now() {
  if (deck !== store.deck()?.id) {
    others.set(deck, { card, day, undos });
    deck = store.deck()?.id;
    ({ card, day, undos } = others.get(deck) ?? {});
  }
  if (day !== today()) start();
  const cards = cardsLeft(store.deck(), card), next = cards[0] ?? null;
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

// Brings the card back, covered. So Undo stays where it is, and can be pressed several times in a row.
export function undo() {
  const [{ card: last, before, archived }] = undos.splice(undos.findLastIndex(canUndoNow), 1);
  const question = last.dir === 'f' ? 'front' : 'back';
  card = { ...last, shown: false, read: { [question]: last.read[question] } };
  if (archived) return store.archive({ deck, id: card.id }, false);
  // A new time makes the undone state win over the wrong answer if that was already synced.
  return store.setState({ deck, id: card.id }, card.dir, { ...(before ?? { d: 0, again: false, at: 0, log: [] }), at: Date.now() });
}

export function another() {
  const now = today(), before = answeredOn(store.words, now).map(c => cardKey(c.id, c.dir));
  extra = { day: now, decks: { ...(extra.day === now && extra.decks), [deck]: before } };
  // Another window may have stored more meanwhile, for this deck or for others.
  const stored = readExtra(), decks = stored.day === now ? stored.decks : {};
  const both = [...new Set([...(decks[deck] ?? []), ...before])];
  try { localStorage.setItem(EXTRA, JSON.stringify({ day: now, decks: { ...decks, [deck]: both } })); } catch {}  // on a full device, it lasts until the app closes
  undos = [];
}

// How many cards are left today in a deck, which may be another one.
export function left(d) {
  const its = d.id === deck ? { card, day } : others.get(d.id);
  return cardsLeft(d, its?.day === today() ? its.card : null).length;
}

// The cards that are left today in a deck, with the one on its screen first. After every answer, the menu asks this for all decks, right
// when the card starts to slide away, and the Review screen asks it again for the next card. So it is only worked out when something changed.
const worked = new Map();  // id of a deck → { words, rest, cards }, and its cards are right for as long as the others are the same
function cardsLeft(d, current) {
  const now = today(), words = store.cardsIn(d?.id), size = cardsADay(d), directions = asked(d);
  const rest = JSON.stringify([now, size, directions, extra, current?.id, current?.dir]), before = worked.get(d?.id);
  if (before?.words === words && before.rest === rest) return before.cards;
  const cards = makeRound(words, now, { size, asked: directions, earlier: earlierIn(d?.id), current });
  worked.set(d?.id, { words, rest, cards });
  return cards;
}

// For between rounds: what was done today, what can still be done, and the day of the next card.
export function summary() {
  const done = answeredOn(store.words, today());
  return {
    answered: done.length, knew: done.filter(c => c.knew).length,
    more: makeRound(store.words, today(), { size: cardsADay(), earlier: new Set(done.map(c => cardKey(c.id, c.dir))), asked: asked() }).length,  // in another round
    next: Math.min(...[...store.words.values()].filter(w => !isArchived(w)).flatMap(w => asked().map(dir => w[dir]?.d ?? Infinity))),
  };
}
