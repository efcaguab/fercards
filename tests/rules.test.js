// The rules: when a card comes back, and which cards are next. The README explains them. No browser needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as schedule from '../schedule.js';
import { day, word } from './helpers/words.js';

const TODAY = day('2027-01-10');
const many = (name, n, from) => Array.from({ length: n }, (_, i) => word(name + i, '', '', { from }));
const wordOf = card => card.split(' ')[0];

// Someone with a list of words. Cards have names such as "w3 f", for Czech → English of word w3. The
// tests only use this, so a change in how schedule.js is called stays in one place.
class Learner {
  constructor(...words) { this.words = new Map(); this.add(...words); }
  add(...words) { for (const w of words.flat()) this.words.set(w.id, w); }
  // Gives an answer. Returns the day that the card is due.
  answer(card, knew, day) {
    const [id, direction] = card.split(' '), w = this.words.get(id);
    w[direction] = schedule.answer(w, direction, knew, day);
    return w[direction].d;
  }
  // The cards that are left to do on a day. `goal` is higher after asking for another round.
  round(day, { goal = 20, newFirst, onScreen, asked } = {}) {
    const [id, dir] = onScreen?.split(' ') ?? [], since = goal > 20 ? Date.now() : 0;
    return schedule.makeRound(this.words, day, { goal, newFirst, since, current: onScreen && { id, dir }, asked }).map(card => `${card.id} ${card.dir}`);
  }
}

// ---------- When a card comes back ----------

// Gives the same answers to many cards, each on the day it is due, and checks the days until the next time.
// Waits of a week or more are up to 15% shorter or longer, different for each card. So this looks at
// the average, and at the shortest and longest wait.
function checkWaits(from, answers) {
  const words = many('w', 400, from), learner = new Learner(words);
  let day = 1000;
  for (const [knew, days] of answers) {
    const waits = words.map(({ id }) => {
      if (!knew) learner.answer(`${id} f`, false, day);
      return learner.answer(`${id} f`, true, day) - day;  // a forgotten card comes back in the round until you know it
    });
    const average = waits.reduce((a, b) => a + b) / waits.length, shortest = Math.min(...waits), longest = Math.max(...waits);
    assert(Math.abs(average - days) <= 0.04 * days && shortest >= Math.floor(0.85 * days) && longest <= Math.min(365, Math.ceil(1.15 * days)),
      `about ${days} days expected, but it was ${average} on average, from ${shortest} to ${longest}`);
    day += days;
  }
}

test('a word that you always know comes back after 3 days, then 14, 57 and 196, and then once a year', () => {
  checkWaits('me', [[true, 3], [true, 14], [true, 57], [true, 196], [true, 365], [true, 365], [true, 365]]);
});

test('a word that you forget the first time comes back after 1 day, then 3, 8, 22 and 54', () => {
  checkWaits('me', [[false, 1], [true, 3], [true, 8], [true, 22], [true, 54]]);
});

test('a word from Mochi that you know the first time was studied before, so it waits 8 days', () => {
  checkWaits('mochi', [[true, 8]]);
  checkWaits('mochi', [[false, 1], [true, 3]]);
});

test('forgetting makes a long wait short again', () => {
  checkWaits('me', [[true, 3], [true, 14], [true, 57], [false, 3], [true, 8]]);
});

test('a forgotten card stays due until you know it, also on later days', () => {
  const learner = new Learner(word('a', '', ''));
  assert.equal(learner.answer('a f', false, TODAY), TODAY);
  assert(learner.round(TODAY + 9).includes('a f'));
});

test('only the first answer of a day counts', () => {
  const due = answers => { const learner = new Learner(word('a', '', '')); return answers.map(knew => learner.answer('a f', knew, TODAY)).at(-1); };
  assert.equal(due([false, false, false, true]), due([false, true]));
});

test('knowing a card that was overdue earns a longer wait', () => {
  const wait = days => { const learner = new Learner(word('a', '', '', { from: 'me' })); learner.answer('a f', true, TODAY); return learner.answer('a f', true, TODAY + days) - TODAY - days; };
  assert(wait(30) > 1.5 * wait(3));
});

test('words that are learned together spread out, and every device works out the same days', () => {
  const days = () => { const words = many('w', 50, 'me'), learner = new Learner(words); return words.map(({ id }) => { learner.answer(`${id} f`, true, TODAY); return learner.answer(`${id} f`, true, TODAY + 3); }); };
  assert(new Set(days()).size > 3);
  assert.deepEqual(days(), days());
});

test('a wrong date on the device, set back later, doesn’t bring a card back sooner', () => {
  const learner = new Learner(many('w', 50, 'me'));
  for (const id of learner.words.keys()) {
    const due = learner.answer(`${id} f`, true, TODAY + 30);
    assert.equal(learner.answer(`${id} f`, true, TODAY), due);
  }
});

test('also not one that waits a week or more', { todo: 'it can come up to 15% sooner or later' }, () => {
  const learner = new Learner(many('w', 50, 'mochi'));
  for (const id of learner.words.keys()) {
    const due = learner.answer(`${id} f`, true, TODAY + 30);
    assert.equal(learner.answer(`${id} f`, true, TODAY), due);
  }
});

test('a new day starts at midnight where you are, also when the clock changes', () => {
  process.env.TZ = 'Europe/Prague';
  const at = time => schedule.today(new Date(time));
  assert.equal(at('2026-12-26T23:55+01:00'), day('2026-12-26'));
  assert.equal(at('2026-12-27T00:05+01:00'), day('2026-12-27'));
  assert.equal(at('2027-03-28T00:05+01:00'), day('2027-03-28'));  // summer time begins this night
  assert.equal(at('2027-03-29T00:05+02:00'), day('2027-03-29'));
});

// ---------- Which cards are next ----------

test('a round is 20 cards, in both directions, and no word comes twice', () => {
  const round = new Learner(many('w', 100)).round(TODAY), reverse = round.filter(card => card.endsWith('r')).length;
  assert.equal(new Set(round.map(wordOf)).size, 20);
  assert(reverse >= 5 && reverse <= 15, `${reverse} of 20 are English → Czech`);
});

test('after a break the day goes on with the cards that were left, and the forgotten ones last', () => {
  const learner = new Learner(many('w', 60)), round = learner.round(TODAY), forgotten = round[2];
  for (const card of round.slice(0, 7)) learner.answer(card, card !== forgotten, TODAY);
  assert.deepEqual(learner.round(TODAY), [...round.slice(7), forgotten]);
  for (const card of round.slice(7)) learner.answer(card, true, TODAY);
  assert.deepEqual(learner.round(TODAY), [forgotten], 'it takes no extra place');
  learner.answer(forgotten, false, TODAY);
  assert.deepEqual(learner.round(TODAY), [forgotten], 'however often it returns');
  learner.answer(forgotten, true, TODAY);
  assert.deepEqual(learner.round(TODAY), []);
  assert.equal(learner.round(TODAY, { goal: 40 }).length, 20, 'more only when asked for');
  assert.equal(learner.round(TODAY + 1).length, 20, 'or on the next day');
});

test('the other direction of a word waits for another round', () => {
  const learner = new Learner(word('a', '', ''));
  learner.answer('a f', true, TODAY);
  assert.deepEqual([learner.round(TODAY), learner.round(TODAY, { goal: 21 })], [[], ['a r']]);
});

test('new words of your own come first, then the due cards, longest overdue first, and then new words from Mochi', () => {
  const learner = new Learner(many('mochi', 30, 'mochi'), many('own', 5, 'me'), many('due', 10, 'mochi')), due = {};
  for (let i = 0; i < 10; i++) due[`due${i} f`] = learner.answer(`due${i} f`, true, TODAY - 20 - i * i);
  const round = learner.round(TODAY), kinds = round.map(card => card.match(/^[a-z]+/)[0]);
  assert.deepEqual(kinds, [...Array(5).fill('own'), ...Array(10).fill('due'), ...Array(5).fill('mochi')]);
  assert.deepEqual(round.slice(5, 15).map(card => due[card]), Object.values(due).sort((a, b) => a - b));
});

test('there are 5 new words of your own a day, however the day goes', () => {
  const learner = new Learner(many('due', 60, 'mochi')), own = cards => cards.filter(card => card.startsWith('own')).length;
  for (let i = 0; i < 60; i++) learner.answer(`due${i} f`, true, TODAY - 50);
  for (const card of learner.round(TODAY).slice(0, 2)) learner.answer(card, true, TODAY);
  learner.add(many('own', 20, 'me'));  // added after the first cards of the day
  const round = learner.round(TODAY);
  assert.deepEqual([round.length, own(round), own(round.slice(0, 5))], [18, 5, 5]);
  learner.answer(round[0], false, TODAY);
  learner.answer(round[1], true, TODAY);
  assert.deepEqual(learner.round(TODAY), [...round.slice(2), round[0]], 'also when the round is worked out again');
  for (const card of [round[0], ...round.slice(2)]) learner.answer(card, true, TODAY);
  assert.equal(own(learner.round(TODAY, { goal: 40 })), 0, 'another round has no more of them');
  assert.equal(own(learner.round(TODAY + 1)), 5);
});

test('the number of places for new words can be any part of the day, and reviews get the others', () => {
  const learner = new Learner(many('own', 40, 'me'), many('due', 60, 'mochi'));
  for (let i = 0; i < 60; i++) learner.answer(`due${i} f`, true, TODAY - 50);
  const own = cards => cards.filter(card => card.startsWith('own')).length;
  for (const newFirst of [0, 1, 12, 20]) {
    const round = learner.round(TODAY, { newFirst });
    assert.deepEqual([round.length, own(round), own(round.slice(0, newFirst))], [20, newFirst, newFirst]);
  }
  for (const card of learner.round(TODAY).slice(0, 5)) learner.answer(card, true, TODAY);
  assert.deepEqual([3, 5, 8].map(newFirst => own(learner.round(TODAY, { newFirst }))), [0, 0, 3], 'the ones that were already done today count');
});

test('a due card of your own word comes before the other, new direction of that word', () => {
  const learner = new Learner(word('own', '', '', { from: 'me' }));
  learner.answer('own f', false, TODAY - 1);
  assert.deepEqual(learner.round(TODAY), ['own f']);
  // Unless so many cards are due longer that it doesn't get its turn today.
  learner.add(many('due', 60, 'mochi'));
  for (let i = 0; i < 60; i++) learner.answer(`due${i} f`, true, TODAY - 50);
  assert.equal(learner.round(TODAY)[0], 'own r');
});

test('the card on the screen keeps its place when new words come in', () => {
  const learner = new Learner(many('due', 60, 'mochi'));
  for (let i = 0; i < 60; i++) learner.answer(`due${i} f`, true, TODAY - 50);
  for (const card of learner.round(TODAY).slice(0, 17)) learner.answer(card, true, TODAY);
  const [onScreen] = learner.round(TODAY);
  learner.add(many('own', 5, 'me'));
  const round = learner.round(TODAY, { onScreen });
  assert.equal(round[0], onScreen);
  assert.deepEqual(round.slice(1).map(card => card.startsWith('own')), [true, true]);
});

test('a new word of your own that is on the screen is one of the 5 of that day', () => {
  const learner = new Learner(many('own', 20, 'me'), many('due', 60, 'mochi'));
  for (let i = 0; i < 60; i++) learner.answer(`due${i} f`, true, TODAY - 50);
  const onScreen = learner.round(TODAY)[2], round = learner.round(TODAY, { onScreen });
  assert.deepEqual([round[0], round.filter(card => card.startsWith('own')).length], [onScreen, 5]);
});

test('with one direction, only that one is asked, and today’s answers in the other one still count', () => {
  const learner = new Learner(many('w', 60)), round = learner.round(TODAY), [forgotten] = round.filter(card => card.endsWith('r'));
  for (const card of round.slice(0, 10)) learner.answer(card, true, TODAY);
  learner.answer(forgotten, false, TODAY);
  const answered = new Set([...round.slice(0, 10), forgotten]), rest = learner.round(TODAY, { asked: ['f'] });
  assert.equal(rest.length, 20 - answered.size);
  assert(rest.every(card => card.endsWith('f')), 'also not the forgotten one');
  assert(rest.every(card => ![...answered].map(wordOf).includes(wordOf(card))), 'a word still comes once in a round');
  assert(learner.round(TODAY, { goal: 100, asked: ['f'] }).includes(`${wordOf(forgotten)} f`), 'another round has it');
  assert.equal(learner.round(TODAY).at(-1), forgotten, 'with both on again, the forgotten one is back');
});
