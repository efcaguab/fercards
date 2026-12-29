// What you chose on the Data screen. It is kept on this device only.
import { DIRECTIONS, NEW_A_DAY, ROUND_SIZE } from './schedule.js';

const KEY = 'fercards-direction';  // 'f' or 'r' for only that direction; anything else means both
let changed = () => {};
export const watch = fn => { changed = fn; };

// The directions that are asked. The other one, if any, keeps its answers and waits until it is switched on again.
let only = localStorage.getItem(KEY);
export const asked = () => DIRECTIONS.includes(only) ? [only] : DIRECTIONS;

export function ask(choice) {
  only = choice;
  localStorage.setItem(KEY, choice);
  changed();
}

// How many cards a day has, and how many of those can be new.
export const DAY_SIZES = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100];
export const NEW_SIZES = [0, 1, 2, 3, 4, ...DAY_SIZES];
const DAY_KEY = 'fercards-cards-a-day', NEW_KEY = 'fercards-new-a-day';

const stored = (key, sizes, otherwise) => sizes.find(n => String(n) === localStorage.getItem(key)) ?? otherwise;
let daySize = stored(DAY_KEY, DAY_SIZES, ROUND_SIZE), newSize = stored(NEW_KEY, NEW_SIZES, NEW_A_DAY);
export const cardsADay = () => daySize;
export const newADay = () => newSize;

export function chooseCardsADay(n) {
  daySize = n;
  localStorage.setItem(DAY_KEY, n);
  changed();
}

export function chooseNewADay(n) {
  newSize = n;
  localStorage.setItem(NEW_KEY, n);
  changed();
}
