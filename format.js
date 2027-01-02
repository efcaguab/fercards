// How decks are written in a file: the one that “Save backup” makes, which has all decks, and the ones on GitHub,
// which have one deck each. { app: 'fercards', version: 2, decks: [{ id, settings, cards }] }, see store.js.
//
// Files from before there were decks have a list of words. In that form a card is called a word, its front is `cs`,
// and its back is `en`. They belong to the first deck.
export const FIRST = 'czech';  // its id is the same on every device

const damaged = () => new Error('This Fercards file is damaged.');

export function toCard({ deck, front, back, ...word }) {  // a word has none of these three; a damaged file might
  if (word.deleted) return word;
  const { id, cs, en, ...rest } = word;
  return { id, front: cs, back: en, ...rest };
}

// Whether two things are the same, in whatever order their parts are. A part that is undefined counts as missing, as in a file.
// Every sync asks this for all cards, maybe during a swipe, so it has to be quick.
export function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  return Object.keys(a).every(k => same(a[k], b[k])) && Object.keys(b).every(k => Object.hasOwn(a, k) || b[k] === undefined);
}

const okAnswer = a => Array.isArray(a) && Number.isInteger(a[0]) && [0, 1, 2].includes(a[1]);
const okState = s => s == null || (Array.isArray(s.log) && s.log.every(okAnswer) && Number.isFinite(s.at));
const okArchived = a => a === undefined || (typeof a?.value === 'boolean' && Number.isFinite(a.at));
const okOrder = n => n === undefined || Number.isFinite(n);
const okCard = c => typeof c?.id === 'string' && Number.isFinite(c.changed) &&
  (c.deleted || (typeof c.front === 'string' && typeof c.back === 'string' && okState(c.f) && okState(c.r) && okArchived(c.archived) && okOrder(c.order)));
// A later version may have settings that this one doesn't know. Those are kept.
const KINDS = { name: 'string', front: 'string', back: 'string', directions: 'string', cardsADay: 'number', deleted: 'boolean' };
const okSettings = s => s && typeof s === 'object' && !Array.isArray(s) &&
  Object.entries(s).every(([name, choice]) => Number.isFinite(choice?.at) && typeof choice.value === (KINDS[name] ?? typeof choice.value));
const okDeck = d => typeof d?.id === 'string' && /^[\w-]+$/.test(d.id) && okSettings(d.settings) && Array.isArray(d.cards) && d.cards.every(okCard);

// Checks that a file really holds decks or words, and returns the decks. One that is made of words has no settings.
export function readBackup(data) {
  if (data?.app !== 'fercards') throw new Error('This is not a Fercards file.');
  if (data.version > 2) throw new Error('This file is from a newer version of Fercards. Close the app and open it again to update it.');
  if (Array.isArray(data.words)) {
    if (!data.words.every(w => w && okCard(toCard(w)))) throw damaged();
    return [{ id: FIRST, cards: data.words.map(toCard) }];
  }
  if (!Array.isArray(data.decks)) throw new Error('This is not a Fercards file.');
  if (!data.decks.every(okDeck)) throw damaged();
  return data.decks.map(({ id, settings, cards }) => ({ id, settings, cards: cards.map(({ deck, ...card }) => card) }));
}

export const makeBackup = decks => ({ app: 'fercards', version: 2, decks: decks.map(({ id, settings, cards }) => ({ id, settings, cards: cards.map(({ deck, ...card }) => card) })) });
