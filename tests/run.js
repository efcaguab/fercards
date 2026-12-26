// Checks the repetition rules and the offline version. Usage: node tests/run.js
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as S from '../schedule.js';

const go = (state, ok, day, fromMochi = false) => S.answer(state, ok, { day, fromMochi, now: 1, random: 0.5 });

// Knowing a card again and again climbs the ladder.
let s = null, day = 100;
const gaps = [];
for (let i = 0; i < 10; i++) { s = go(s, true, day); gaps.push(s.d - day); day = s.d; }
assert.deepEqual(gaps, [1, 3, 7, 14, 30, 60, 120, 240, 240, 240]);
assert.equal(s.log.length, 10);

// A Mochi word without history starts at a week if known, at a day if not.
assert.equal(go(null, true, 5, true).d, 12);
let m = go(null, false, 5, true);
assert(m.again && m.d === 5);
m = go(m, true, 5, true);
assert.deepEqual([m.d, m.s, m.again], [6, 1, false]);

// Forgetting halves the step once, however often it is forgotten that day.
let l = go({ s: 6, d: 9, again: false, at: 0, log: [[1, 1]] }, false, 9);
l = go(l, false, 9);
assert.equal(l.s, 3);
l = go(l, true, 9); assert.equal(l.d, 10);
l = go(l, true, 10); assert.equal(l.d, 24);

// Both directions are there from the first round, never the same word twice in one.
const words = new Map(Array.from({ length: 100 }, (_, i) => ['w' + i, { from: 'mochi', f: null, r: null }]));
assert.equal(S.available(words, 5).fresh.length, 200);
const first = S.makeRound(words, 5);
assert.equal(first.length, 20);
assert.equal(new Set(first.map(c => c.id)).size, 20);
const reverse = first.filter(c => c.dir === 'r').length;
assert(reverse >= 5 && reverse <= 15, `reverse cards in the first round: ${reverse}`);

// Due cards come before new ones, and own words before Mochi ones.
words.set('mine', { from: 'me', f: null, r: null });
words.get('w7').r = { s: 1, d: 4, again: false, at: 1, log: [[3, 1]] };
assert.deepEqual(S.makeRound(words, 5).slice(0, 2).map(c => c.id), ['w7', 'mine']);

// Days change at local midnight, also across a clock change.
assert.equal(S.today(new Date(2026, 11, 27, 0, 5)) - S.today(new Date(2026, 11, 26, 23, 55)), 1);
assert.equal(S.today(new Date(2026, 2, 30)) - S.today(new Date(2026, 2, 28)), 2);
assert.deepEqual([1, 2.4, 10, 48, 136, 900].map(S.stepFor), [1, 2, 3, 6, 7, 8]);

// The offline copy must get a new version whenever a file changes.
const sw = readFileSync('sw.js', 'utf8');
const files = eval(sw.match(/FILES = (\[[^]*?\])/)[1]).map(f => f === './' ? 'index.html' : f);
const hash = createHash('sha256');
for (const f of files) hash.update(readFileSync(f));
const version = hash.digest('hex').slice(0, 10);
assert(sw.includes(`VERSION = '${version}'`), `Files changed: set VERSION in sw.js to '${version}'`);
console.log('ok');
