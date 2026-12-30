// The settings of the deck. Only what was chosen is stored, see store.js; for the rest the defaults count.
import * as store from './store.js';
import { DIRECTIONS, ROUND_SIZE } from './schedule.js';

const DEFAULTS = {
  name: '',
  front: '', back: '',     // the language in which that side is read aloud, such as 'cs'. Empty means that it isn't read
  directions: 'both',      // or 'f' or 'r' for only that one, see schedule.js
  cardsADay: ROUND_SIZE,
};
export const setting = name => store.deck().settings[name]?.value ?? DEFAULTS[name];

// The directions that are asked. The other one, if any, keeps its answers and waits until it is switched on again.
export const asked = () => DIRECTIONS.includes(setting('directions')) ? [setting('directions')] : DIRECTIONS;
export const cardsADay = () => setting('cardsADay');
