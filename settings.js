// The settings of a deck: of the one that is open, unless another is given. Only what was chosen is stored, see store.js; for the rest the defaults count.
import * as store from './store.js';
import { DIRECTIONS, ROUND_SIZE } from './schedule.js';

const DEFAULTS = {
  name: '',
  front: '', back: '',     // the language in which that side is read aloud, such as 'cs'. Empty means that it isn't read
  directions: 'both',      // or 'f' or 'r' for only that one, see schedule.js
  cardsADay: ROUND_SIZE,
};
export const setting = (name, deck = store.deck()) => deck?.settings[name]?.value ?? DEFAULTS[name];

// The directions that are asked. The other one, if any, keeps its answers and waits until it is switched on again.
export const asked = deck => DIRECTIONS.includes(setting('directions', deck)) ? [setting('directions', deck)] : DIRECTIONS;
export const cardsADay = deck => setting('cardsADay', deck);

// Whether a side of any deck is read aloud. How that goes on this device is one choice for all decks, see speech.js.
export const anyAloud = () => store.list().some(deck => setting('front', deck) || setting('back', deck));
