// What you chose on the Data screen. It is kept on this device only.
import { FIRST, codes, directionFrom, source, target, useLanguages } from './languages.js';
import { DIRECTIONS } from './schedule.js';

// ---------- The language you learn, and the one you know ----------

const LANGUAGES_KEY = 'fercards-languages';  // such as 'cs en'

const [learn, know] = (localStorage.getItem(LANGUAGES_KEY) ?? '').split(' ');
if (codes.includes(learn) && codes.includes(know) && learn !== know) useLanguages(learn, know);
else useLanguages(...FIRST);

export function chooseLanguages(learn, know) {
  useLanguages(learn, know);
  localStorage.setItem(LANGUAGES_KEY, `${target} ${source}`);
}

// ---------- The directions that are asked ----------

let changed = () => {};
export const watch = fn => { changed = fn; };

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
