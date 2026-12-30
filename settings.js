// What you chose on the Data screen. It is kept on this device only.
import { DIRECTIONS, ROUND_SIZE } from './schedule.js';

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

// How many cards a day has.
export const DAY_SIZES = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100];
const DAY_KEY = 'fercards-cards-a-day';

let daySize = DAY_SIZES.find(n => String(n) === localStorage.getItem(DAY_KEY)) ?? ROUND_SIZE;
export const cardsADay = () => daySize;

export function chooseCardsADay(n) {
  daySize = n;
  localStorage.setItem(DAY_KEY, n);
  changed();
}
