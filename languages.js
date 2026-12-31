// What the app knows about languages. No other file mentions one. A side of a card has a language when it is
// read aloud, see settings.js. Everything here also works without one, and for languages that aren't listed.

// Czech has no articles, but learners write "ten hrad" to remember the gender.
const ARTICLES = {
  cs: { article: /^(ten|ta|to) /, genders: { ten: 'masculine', ta: 'feminine', to: 'neuter' } },
};

const names = new Intl.DisplayNames('en', { type: 'language' });
export function nameOf(language) {
  try { return names.of(language); } catch { return language; }
}

// The languages that have more here than a name. They can always be chosen, also on a device without a voice for them.
export const known = Object.keys(ARTICLES);

// The country where a language is mostly spoken, such as 'cs-CZ' for 'cs'. For choosing a voice.
export function withCountry(language) {
  try { const { language: code, region } = new Intl.Locale(language).maximize(); return region ? `${code}-${region}` : code; } catch { return language; }
}

// The articles of a language with the gender that each one tells, such as { ten: 'masculine' }. Empty when none are known.
export const gendersOf = language => ARTICLES[language]?.genders ?? {};

// The gender that the articles in a text tell, or '' when there are none or different ones: "ten host, ta hostka".
// A sentence has no gender, whatever its first word is: “Ten vlak má zpoždění.”
export function genderOf(text, language) {
  const rules = ARTICLES[language];
  if (!rules || /[.!?…]$/.test(text.trim())) return '';
  const found = new Set(text.toLowerCase().split(/,\s*/).map(part => rules.genders[part.match(rules.article)?.[1]]).filter(Boolean));
  return found.size === 1 ? [...found][0] : '';
}

// Alphabetical order, without the articles. A sentence such as “To je škoda” keeps its first word.
export function inOrder(language) {
  let order;
  try { order = new Intl.Collator(language || undefined); } catch { order = new Intl.Collator(); }  // a voice can have a language that doesn't exist
  const article = ARTICLES[language]?.article;
  const bare = text => article ? text.replace(article, '') : text;
  return (a, b) => order.compare(bare(a), bare(b));
}
