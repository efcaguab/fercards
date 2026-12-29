// What you chose on the Data screen. It is kept on this device only.
import { codes, directionFrom, source, target, useLanguages } from './languages.js';
import { DIRECTIONS } from './schedule.js';

let changed = () => {};
export const watch = fn => { changed = fn; };

// ---------- The language you learn, and the one you know ----------

const LANGUAGES_KEY = 'fercards-languages';  // such as 'cs en'

const [learn, know] = (localStorage.getItem(LANGUAGES_KEY) ?? '').split(' ');
if (codes.includes(learn) && codes.includes(know) && learn !== know) useLanguages(learn, know);
else useLanguages('cs', 'en');

export function chooseLanguages(learn, know) {
  useLanguages(learn, know);
  localStorage.setItem(LANGUAGES_KEY, `${target} ${source}`);
  changed();
}

// ---------- The directions that are asked ----------

// 'f' for only from the language you learn, 'r' for only from the one you know; anything else means both.
// So the choice keeps its meaning in other languages, where it can be the other one of a word's directions.
const DIRECTION_KEY = 'fercards-direction';
export let only = localStorage.getItem(DIRECTION_KEY);

// The other direction, if any, keeps its answers and waits until it is switched on again.
export const asked = () => only === 'f' ? [directionFrom(target)] : only === 'r' ? [directionFrom(source)] : DIRECTIONS;

export function ask(choice) {
  only = choice;
  localStorage.setItem(DIRECTION_KEY, choice);
  changed();
}
