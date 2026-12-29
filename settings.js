// What you chose on the Data screen. It is kept on this device only.
import { DIRECTIONS } from './schedule.js';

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
