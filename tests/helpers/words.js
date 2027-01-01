// Made-up words to test with, in the form in which the app saved them before there were decks. It still opens those.
//
// A word is { id, cs, en, note, from, added, changed, f, r }, where f is what is known about
// Czech → English and r about English → Czech. The tests name a card by its word and direction: "w3 f".

const NOUNS = [['ten hrad', 'castle'], ['ta žába', 'frog'], ['to jezero', 'lake'], ['ten strom', 'tree'], ['ta kniha', 'book'], ['to okno', 'window']];

export const word = (id, cs, en, more = {}) => ({ id, cs, en, note: '', from: 'mochi', added: 0, changed: 0, f: null, r: null, ...more });

// Any number of words: w0 is "ten hrad", w6 is "ten hrad6", and so on.
export const nouns = (n, more) => Array.from({ length: n }, (_, i) => {
  const [cs, en] = NOUNS[i % 6], number = i < 6 ? '' : i;
  return word(`w${i}`, cs + number, en + number, more);
});

// The same, but every other word was asked from Czech to English the day before, and is new from English to Czech. So both directions come up.
export const bothWays = (n, { now = Date.now(), ...more } = {}) => nouns(n, more).map((w, i) => i % 2 ? { ...w, f: { at: 1, log: [[Math.floor(now / 864e5) - 1, 1]] } } : w);

// What "Save backup" made then.
export const file = words => JSON.stringify({ app: 'fercards', version: 1, words });

// A file of today, with decks. A deck: { id, settings, cards }, and a card has `front` and `back` in place of `cs` and `en`.
export const card = (id, front, back, more = {}) => ({ id, front, back, note: '', from: 'me', added: 0, changed: 0, f: null, r: null, ...more });
export const deckFile = (...decks) => JSON.stringify({ app: 'fercards', version: 2, decks });

// The cards of a deck in such a file, in the older form.
export const asWords = (text, id = 'czech') => (JSON.parse(text).decks.find(d => d.id === id)?.cards ?? []).map(toWord);
export const toWord = ({ id, front, back, ...rest }) => rest.deleted ? { id, ...rest } : { id, cs: front, en: back, ...rest };

// Days are counted from 1 January 1970.
export const day = date => Date.parse(date.slice(0, 10)) / 864e5;

// What is known about a direction after answers on some days: { '2027-01-05': true, '2027-01-08': false }.
// `at` is when it last changed, and decides which copy wins when two devices meet.
export const answered = (days, at = 1) => ({ at, log: Object.entries(days).map(([date, knew]) => [day(date), knew ? 1 : 0]) });

// All answers in a list of words: { 'w3 f': [true, false] }.
export function answersIn(words) {
  const cards = words.flatMap(w => ['f', 'r'].map(dir => [`${w.id} ${dir}`, w[dir]?.log ?? []]));
  return Object.fromEntries(cards.filter(([, log]) => log.length).map(([card, log]) => [card, log.map(([, result]) => result > 0)]));
}
