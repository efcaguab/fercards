// What the app knows about languages. No other file mentions one, so a new language starts here.
//
// A word keeps its texts under the codes of its two languages, such as { cs: 'ten hrad', en: 'castle' }.
// So a code can't be the name of something else that a word has: Indonesian can't be `id`.
//
//   voice     which voice reads it aloud
//   article   what the alphabetical order skips at the start of a word
//   genders   the gender that an article tells, for the colour of the card
const LANGUAGES = {
  // Czech has no articles, but learners write "ten hrad" to remember the gender. Slovak and Polish are the same.
  cs: { name: 'Czech', voice: 'cs-CZ', article: /^(ten|ta|to) /, genders: { ten: 'masculine', ta: 'feminine', to: 'neuter' } },
  nl: { name: 'Dutch', voice: 'nl-NL', article: /^(de|het) /, genders: { het: 'neuter' } },
  en: { name: 'English', voice: 'en-GB', article: /^(the|an?|to) / },
  fr: { name: 'French', voice: 'fr-FR', article: /^(?:(le|la|les|une?) |l['’])/, genders: { le: 'masculine', un: 'masculine', la: 'feminine', une: 'feminine' } },
  de: { name: 'German', voice: 'de-DE', article: /^(der|die|das) /, genders: { der: 'masculine', die: 'feminine', das: 'neuter' } },
  it: { name: 'Italian', voice: 'it-IT', article: /^(?:(il|lo|la|i|gli|le) |l['’])/, genders: { il: 'masculine', lo: 'masculine', i: 'masculine', gli: 'masculine', la: 'feminine', le: 'feminine' } },
  pl: { name: 'Polish', voice: 'pl-PL', article: /^(ten|ta|to) /, genders: { ten: 'masculine', ta: 'feminine', to: 'neuter' } },
  pt: { name: 'Portuguese', voice: 'pt-PT', article: /^(os?|as?) /, genders: { o: 'masculine', os: 'masculine', a: 'feminine', as: 'feminine' } },
  sk: { name: 'Slovak', voice: 'sk-SK', article: /^(ten|tá|to) /, genders: { ten: 'masculine', tá: 'feminine', to: 'neuter' } },
  es: { name: 'Spanish', voice: 'es-ES', article: /^(el|la|los|las) /, genders: { el: 'masculine', los: 'masculine', la: 'feminine', las: 'feminine' } },
};

export const FIRST = ['cs', 'en'];  // the language you learn and the one you know, until you choose
export const codes = Object.keys(LANGUAGES);
export const nameOf = code => LANGUAGES[code].name;

export let target;     // the language you learn
export let source;     // the language you know
export let voice;      // which voice reads the language you learn
export let DIRECTION;  // the names of the two directions of a card: { f: 'Czech → English', r: 'English → Czech' }

// settings.js calls this when the app starts, and when you choose other languages.
export function useLanguages(learn, know) {
  [target, source] = [learn, know];
  ({ voice } = LANGUAGES[target]);
  const name = dir => nameOf(asksIn(dir)), f = name('f'), r = name('r');
  DIRECTION = { f: `${f} → ${r}`, r: `${r} → ${f}` };
}

// Direction f asks in the language whose code comes first in the alphabet, and r in the other one. It doesn't
// matter which of them you learn, so the answers stay with the right direction when you change that.
export const asksIn = dir => (target < source) === (dir === 'f') ? target : source;
export const directionFrom = code => asksIn('f') === code ? 'f' : 'r';

// Whether a word is in the two languages that are chosen.
export const isChosen = w => typeof w[target] === 'string' && typeof w[source] === 'string';
// The languages of a word.
export const languagesOf = w => codes.filter(code => typeof w[code] === 'string');
// The same for two words with the same texts in the same languages.
export const textKey = w => languagesOf(w).map(code => `${code} ${w[code]}`).join('\n').toLowerCase();

// The id for a card from Mochi. The same card can come in again under other languages, and that is another word: its
// answers would otherwise mix with those of the first one. Words in the first two languages always had the id as it is.
export const idFor = card => target === FIRST[0] && source === FIRST[1] ? card : `${card} ${target} ${source}`;

// The gender that the articles in a text tell, or '' when there are none or different ones: "ten host, ta hostka".
export function genderOf(text) {
  const { article, genders = {} } = LANGUAGES[target];
  const found = new Set(text.toLowerCase().split(/,\s*/).map(part => genders[part.match(article)?.[1]]).filter(Boolean));
  return found.size === 1 ? [...found][0] : '';
}

// Alphabetical order in the language you learn, without the articles. A sentence such as “To je škoda” keeps its first word.
const bare = text => text.replace(LANGUAGES[target].article, '');
export const inOrder = (a, b) => bare(a).localeCompare(bare(b), target);
