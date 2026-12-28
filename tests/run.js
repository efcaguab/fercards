// Checks the repetition rules and the offline version. Usage: node tests/run.js
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as S from '../schedule.js';
import { check } from '../spelling.js';

const DAY = 100;
const word = (from = 'me', f = null) => ({ id: 'w', from, f, r: null });
// Answers a word on the day it is due, once for each 1 (knew it) or 0 (forgot).
// A forgotten card is recalled later in the same round. Returns the waits in days.
function waits(answers, w = word()) {
  let day = DAY;
  return answers.map(ok => {
    w.f = S.answer(w, 'f', Boolean(ok), day, 1);
    if (!ok) {
      assert.deepEqual([w.f.d, w.f.again], [day, true], 'a forgotten card stays due');
      w.f = S.answer(w, 'f', true, day, 1);
    }
    const wait = w.f.d - day;
    day = w.f.d;
    return wait;
  });
}
const near = (actual, expected) => actual.forEach((n, i) => {
  const e = expected[i];
  assert(e < 7 ? n === e : n >= Math.floor(e * 0.85) && n <= Math.ceil(e * 1.15) && n <= 365, `${actual} is not close to ${expected}`);
});

// The first waits, without the shift: 3, 14 days when known, 1 when forgotten, 8 for a known Mochi word.
near(waits([1, 1]), [3, 14]);
near(waits([0, 1, 1]), [1, 3, 8]);
near(waits([1], word('mochi')), [8]);
near(waits([0], word('mochi')), [1]);
// Waits grow, but never past a year. Forgetting makes them short again.
const long = waits(Array(12).fill(1));
assert(long.every((n, i) => !i || n > long[i - 1] || n > 300) && Math.max(...long) <= 365, `${long}`);
const lapse = waits([1, 1, 1, 0, 1]);
assert(lapse[3] < 7 && lapse[4] > lapse[3], `${lapse}`);

// Only the first answer of a day counts, however often a card is forgotten in a round.
assert.deepEqual(S.schedule([[1, 0], [1, 0], [1, 0], [1, 1]], 'k').d, S.schedule([[1, 0], [1, 1]], 'k').d);
// An answer dated earlier, after the device's date went back, doesn't bring the card back sooner.
assert.equal(S.schedule([[100, 1], [99, 1]], 'k').d, S.schedule([[100, 1]], 'k').d);
// Remembering a card that is overdue earns a longer wait.
assert(S.schedule([[0, 1], [30, 1]], 'k').d - 30 > S.schedule([[0, 1], [3, 1]], 'k').d - 3);
// Words with the same answers don't all come back on the same day.
assert(new Set(Array.from({ length: 50 }, (_, i) => S.schedule([[0, 1], [3, 1]], 'k' + i).d)).size > 3);

// States from before FSRS: the step goes, the answers stay, and doing it twice changes nothing.
const old = word('mochi', { s: 3, d: 20821, again: false, at: 5, log: [[20814, 1]] });
const carried = S.rescheduled(old);
assert.deepEqual(Object.keys(carried.f), ['d', 'again', 'at', 'log']);
assert.deepEqual([carried.f.at, carried.f.log, carried.r], [5, [[20814, 2]], null]);
near([carried.f.d - 20814], [8]);
assert.deepEqual(S.rescheduled(carried), carried);
assert.deepEqual(S.rescheduled(word('me', { s: 1, d: 101, again: false, at: 5, log: [[100, 1]] })).f, { d: 103, again: false, at: 5, log: [[100, 1]] });
assert.deepEqual(S.rescheduled(word('me', { s: 0, d: 0, again: false, at: 5, log: [] })).f, { d: 0, again: false, at: 5, log: [] });

// History imported from Mochi before FSRS gives the same days as when it is imported now.
const history = [[20700, 1], [20703, 1], [20717, 1]];
assert.deepEqual(S.rescheduled(word('mochi', { s: 4, d: 20731, again: false, at: 5, log: history })),
  S.rescheduled(word('mochi', { at: 5, log: history })));

// Well known: both directions wait 30 days or more.
const w = { ...word(), f: { d: 40, log: [[10, 1]] }, r: { d: 39, log: [[10, 1]] } };
assert.equal(S.level(w), 'learning');
w.r.d = 40; assert.equal(S.level(w), 'known');
assert.equal(S.level(word()), 'new');

// Both directions are there from the first round, never the same word twice in one.
const words = new Map(Array.from({ length: 100 }, (_, i) => ['w' + i, { from: 'mochi', f: null, r: null }]));
assert.equal(S.available(words, 5).fresh.length, 200);
const first = S.makeRound(words, 5);
assert.equal(first.length, 20);
assert.equal(new Set(first.map(c => c.id)).size, 20);
const reverse = first.filter(c => c.dir === 'r').length;
assert(reverse >= 5 && reverse <= 15, `reverse cards in the first round: ${reverse}`);

// New cards of own words come first, then due cards, then new Mochi ones.
words.set('mine', { from: 'me', f: null, r: null });
words.get('w7').r = { d: 4, again: false, at: 1, log: [[3, 1]] };
assert.deepEqual(S.makeRound(words, 5).slice(0, 2).map(c => c.id), ['mine', 'w7']);

// The day's 20 go on where they stopped, whichever cards were answered.
const deck = new Map(Array.from({ length: 60 }, (_, i) => ['w' + i, { id: 'w' + i, from: 'me', f: null, r: null }]));
const give = (c, ok, day) => { deck.get(c.id)[c.dir] = S.answer(deck.get(c.id), c.dir, ok, day, 1); };
const names = cards => cards.map(c => c.dir + c.id);
const whole = S.makeRound(deck, DAY);
whole.slice(0, 7).forEach((c, i) => give(c, i !== 2, DAY));
assert.deepEqual(names(S.makeRound(deck, DAY)), names([...whole.slice(7), whole[2]]), 'the rest, then the forgotten card');
whole.slice(7).forEach(c => give(c, true, DAY));
assert.deepEqual(names(S.makeRound(deck, DAY)), names([whole[2]]), 'a forgotten card takes no extra place');
give(whole[2], false, DAY); give(whole[2], true, DAY);
assert.deepEqual(S.makeRound(deck, DAY), []);
assert.deepEqual([S.answeredOn(deck, DAY).length, S.answeredOn(deck, DAY).filter(c => !c.knew).length], [20, 1]);
assert.equal(S.makeRound(deck, DAY, 40).length, 20, 'another round when asked for');
assert.equal(S.makeRound(deck, DAY + 1).length, 20, 'a new day has its own 20');
// With few words, the other directions wait for the next round.
const few = new Map([['a', { id: 'a', from: 'me', f: S.answer(word(), 'f', true, DAY, 1), r: null }]]);
assert.deepEqual([S.makeRound(few, DAY).length, S.makeRound(few, DAY, 21).length], [0, 1]);

// With many cards due, up to 5 a day are new ones of own words, also when the round is worked out again.
const busy = new Map(Array.from({ length: 60 }, (_, i) => ['m' + i, { id: 'm' + i, from: 'mochi', f: { d: 50, again: false, at: 1, log: [[40, 1]] }, r: null }]));
const reply = (c, ok, day) => { busy.get(c.id)[c.dir] = S.answer(busy.get(c.id), c.dir, ok, day, 1); };
const ownIn = cards => cards.filter(c => c.id[0] === 'o').length;
assert.equal(ownIn(S.makeRound(busy, DAY)), 0);
S.makeRound(busy, DAY).slice(0, 2).forEach(c => reply(c, true, DAY));
for (let i = 0; i < 10; i++) busy.set('o' + i, { id: 'o' + i, from: 'me', f: null, r: null });  // added partway through the day
const mixed = S.makeRound(busy, DAY);
assert.deepEqual([mixed.length, ownIn(mixed), ownIn(mixed.slice(0, 5))], [18, 5, 5]);
reply(mixed[0], false, DAY); reply(mixed[1], true, DAY);
assert.deepEqual(names(S.makeRound(busy, DAY)), names([...mixed.slice(2), mixed[0]]), 'a forgotten one keeps its place');
reply(mixed[0], true, DAY);
mixed.slice(2).forEach(c => reply(c, true, DAY));
assert.equal(ownIn(S.makeRound(busy, DAY, 40)), 0, 'another round gives no more than the 5 of the day');
assert.equal(ownIn(S.makeRound(busy, DAY + 1)), 5, 'the next day has 5 again');

// A due card of an own word is asked before that word's new direction, unless many older cards are due.
const halfway = [['a', { id: 'a', from: 'me', f: { d: DAY - 1, again: true, at: 1, log: [[DAY - 1, 0]] }, r: null }]];
assert.deepEqual(names(S.makeRound(new Map(halfway), DAY)), ['fa']);
const older = Array.from({ length: 60 }, (_, i) => ['m' + i, { id: 'm' + i, from: 'mochi', f: { d: 50, again: false, at: 1, log: [[40, 1]] }, r: null }]);
assert.equal(names(S.makeRound(new Map([...older, ...halfway]), DAY))[0], 'ra');

// The card on the screen keeps its place when new own words arrive near the end of the 20.
const late = new Map(older);
S.makeRound(late, DAY).slice(0, 17).forEach(c => { late.get(c.id)[c.dir] = S.answer(late.get(c.id), c.dir, true, DAY, 1); });
const onScreen = S.makeRound(late, DAY)[0];
for (let i = 0; i < 5; i++) late.set('o' + i, { id: 'o' + i, from: 'me', f: null, r: null });
assert.deepEqual([names(S.makeRound(late, DAY, 20, onScreen))[0], ownIn(S.makeRound(late, DAY, 20, onScreen))], [names([onScreen])[0], 2]);
const newOne = S.makeRound(busy, DAY + 1)[3];
assert.equal(ownIn(S.makeRound(busy, DAY + 1, 20, newOne)), 5, 'a new card on the screen is one of the 5');

// Known with wrong accents: known for the schedule, and back once that day, also when wrong again.
const slip = (w, day) => S.answer(w, 'f', true, day, 1, true);
const spelled = new Map([['a', { ...word(), id: 'a' }]]), a = spelled.get('a');
a.f = slip(a, DAY);
assert.deepEqual([a.f.log, a.f.again, a.f.d], [[[DAY, 1, 1]], false, S.answer({ ...word(), id: 'a' }, 'f', true, DAY, 1).d]);
assert.deepEqual([S.makeRound(spelled, DAY), S.answeredOn(spelled, DAY)[0].knew], [[{ id: 'a', dir: 'f' }], true]);
assert.deepEqual(S.answeredOn(spelled, DAY + 1), [], 'only on the day itself');
a.f = slip(a, DAY);
assert.deepEqual([S.makeRound(spelled, DAY), a.f.log.at(-1)], [[], [DAY, 1]]);
assert.equal(slip(a, DAY + 3).log.at(-1)[2], 1, 'another day, another time');
assert.deepEqual(S.answer(word('mochi'), 'f', true, DAY, 1, true).log, [[DAY, 2, 1]]);
assert.deepEqual(S.answer(word(), 'f', false, DAY, 1, true).log, [[DAY, 0]], 'forgotten is forgotten');

// Typed answers. Wrong letters are shown here between [ ].
const typed = (text, cs) => { const c = check(text, cs); return c && [c.result, c.parts.map(([t, bad]) => bad ? `[${t}]` : t).join('')]; };
for (const [text, cs, result, shown] of [
  ['žába', 'ta žába', 'right', 'žába'], [' Ta  žába. ', 'ta žába', 'right', 'ta žába'], ['z\u030ca\u0301ba', 'ta žába', 'right', 'žába'],
  ['zába', 'ta žába', 'accents', '[z]ába'], ['ta žábá', 'ta žába', 'accents', 'ta žáb[á]'],
  ['ten žába', 'ta žába', 'wrong', 't[en] žába'], ['žáb', 'ta žába', 'wrong', 'žáb[_]'], ['žábba', 'ta žába', 'wrong', 'žáb[b]a'],
  ['pes', 'ta žába', 'different', 'pes'],
  ['přijít', 'přijít, já přijdu', 'right', 'přijít'], ['prijdu', 'přijít, já přijdu', 'accents', 'p[r]ijdu'], ['přijít, já přijdu', 'přijít, já přijdu', 'right', 'přijít já přijdu'],
  ['žák, žačka', 'ten žák, ta žačka', 'right', 'žák žačka'], ['napsat', '(na)psat', 'right', 'napsat'], ['psat', '(na)psat', 'right', 'psat'], ['ne', 'ne...', 'right', 'ne'],
  ['kde je vlak', 'Kde je vlak?', 'right', 'kde je vlak'], ['kde vlak', 'Kde je vlak?', 'wrong', 'kde [_]vlak'], ['ahoj', 'Ahoj, kde je vlak?', 'different', 'ahoj'], ['je tady', 'To je tady.', 'wrong', '[_]je tady'],
  ['jít', 'jít (jdu, šel)', 'right', 'jít'], ['šel', 'jít (jdu, šel)', 'different', 'šel'], ['přítelkyně', 'ten přítel, ta přítel(kyně)', 'right', 'přítelkyně'],
  ['ahoj', 'Ahoj, kde je vlak? (hovorově)', 'different', 'ahoj'], ['ahoj kde je vlak', 'Ahoj, kde je vlak? (hovorově)', 'right', 'ahoj kde je vlak'],
  ['kde je vlak', 'Kde je vlak? / Kde stojí vlak?', 'right', 'kde je vlak'], ['česko anglický', 'česko-anglický', 'right', 'česko anglický'],
]) assert.deepEqual(typed(text, cs), [result, shown], `${text} for ${cs}`);
assert.equal(check(' . ', 'ta žába'), null);
assert.equal(check('x', '...').result, 'different');

// Days change at local midnight, also across a clock change.
assert.equal(S.today(new Date(2026, 11, 27, 0, 5)) - S.today(new Date(2026, 11, 26, 23, 55)), 1);
assert.equal(S.today(new Date(2026, 2, 30)) - S.today(new Date(2026, 2, 28)), 2);

// The offline copy must get a new version whenever a file changes.
const sw = readFileSync('sw.js', 'utf8');
const files = eval(sw.match(/FILES = (\[[^]*?\])/)[1]).map(f => f === './' ? 'index.html' : f);
const hash = createHash('sha256');
for (const f of files) hash.update(readFileSync(f));
const version = hash.digest('hex').slice(0, 10);
assert(sw.includes(`VERSION = '${version}'`), `Files changed: set VERSION in sw.js to '${version}'`);
console.log('ok');
