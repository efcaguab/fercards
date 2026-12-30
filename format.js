// How decks are written in a file: the one that “Save a file” makes, which has all decks, and the ones on GitHub,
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

export function toWord({ deck, ...card }) {
  if (card.deleted) return card;
  const { id, front, back, ...rest } = card;
  return { id, cs: front, en: back, ...rest };
}

// Whether two things are the same, in whatever order their parts are.
const inOrder = (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v;
export const same = (a, b) => JSON.stringify(a, inOrder) === JSON.stringify(b, inOrder);

const okAnswer = a => Array.isArray(a) && Number.isInteger(a[0]) && [0, 1, 2].includes(a[1]);
const okState = s => s == null || (Array.isArray(s.log) && s.log.every(okAnswer) && Number.isFinite(s.at));
const okCard = c => typeof c?.id === 'string' && Number.isFinite(c.changed) &&
  (c.deleted || (typeof c.front === 'string' && typeof c.back === 'string' && okState(c.f) && okState(c.r)));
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
export const makeWords = cards => ({ app: 'fercards', version: 1, words: cards.map(toWord) });
