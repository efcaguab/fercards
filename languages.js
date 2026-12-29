// What the app knows about languages. No other file mentions one, so a new language starts here.
//
// A word keeps its texts under the codes of the two languages, such as { cs: 'ten hrad', en: 'castle' }.
export const target = 'cs';  // the language you learn
export const source = 'en';  // the language you know

const LANGUAGES = {
  // Czech has no articles, but learners write "ten hrad" to remember the gender.
  cs: { name: 'Czech', voice: 'cs-CZ', article: /^(ten|ta|to) /, genders: { ten: 'masculine', ta: 'feminine', to: 'neuter' } },
  en: { name: 'English' },
};

export const nameOf = code => LANGUAGES[code].name;
export const { voice } = LANGUAGES[target];  // which voice reads it aloud

// The two directions of a card, see schedule.js.
export const DIRECTION = { f: `${nameOf(target)} → ${nameOf(source)}`, r: `${nameOf(source)} → ${nameOf(target)}` };

// The gender that the articles in a text tell, or '' when there are none or different ones: "ten host, ta hostka".
export function genderOf(text) {
  const { article, genders } = LANGUAGES[target];
  const found = new Set(text.toLowerCase().split(/,\s*/).map(part => genders[part.match(article)?.[1]]).filter(Boolean));
  return found.size === 1 ? [...found][0] : '';
}

// Alphabetical order in the language you learn, without the articles. A sentence such as “To je škoda” keeps its first word.
const bare = text => text.replace(LANGUAGES[target].article, '');
export const inOrder = (a, b) => bare(a).localeCompare(bare(b), target);
