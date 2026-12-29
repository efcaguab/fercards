// The History screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device } from './helpers/device.js';
import { answered, nouns, word } from './helpers/words.js';

test('History counts the reviews of both directions, and how many you remembered', async t => {
  const phone = await device(t, { date: '2027-01-13T12:00+01:00', words: [  // a Wednesday
    word('a', 'jeden', 'one', { f: answered({ '2027-01-13': true }), r: answered({ '2027-01-13': false }) }),
    word('b', 'dva', 'two', { f: answered({ '2026-12-15': true, '2027-01-02': true }) }),   // 30 days, today included, begin on the 15th
    word('c', 'tři', 'three', { r: answered({ '2026-12-14': false, '2027-01-02': true }) }),
  ] });
  await phone.go('History');
  assert.deepEqual(await phone.numbers(), { 'reviews today': '2', 'reviews in 30 days': '5', 'remembered in 30 days': '80%' });
  assert.match(await phone.text(), /6 reviews on 4 days/);
});

test('the calendar shows 26 weeks from Monday to Sunday, darker for more reviews', async t => {
  const busy = { f: answered({ '2027-01-04': true }), r: answered({ '2027-01-04': true }) };
  const phone = await device(t, { date: '2027-01-13T12:00+01:00', words: [...nouns(10, busy), word('a', 'jeden', 'one', { f: answered({ '2026-07-20': true, '2027-01-13': true }) })] });
  await phone.go('History');
  const days = await phone.calendar(), first = days[0], last = days.at(-1);
  assert.deepEqual([first.date, first.reviews], ['20 Jul', 1], 'it begins on a Monday');
  assert.deepEqual([last.date, last.reviews], ['13 Jan', 1], 'and ends today');
  assert.equal(days.length, 25 * 7 + 3);
  const shade = date => days.find(d => d.date === date).shade;
  assert(shade('5 Jan') < shade('13 Jan') && shade('13 Jan') < shade('4 Jan'));
});

test('a word is well known when both directions wait a month or more', async t => {
  const long = answered({ '2026-10-01': true, '2026-10-04': true, '2026-10-18': true }), short = answered({ '2027-01-01': true });
  const phone = await device(t, { date: '2027-01-13T12:00+01:00', words: [word('a', 'jeden', 'one', { f: long, r: long }), word('b', 'dva', 'two', { f: long, r: short }), word('c', 'tři', 'three', { f: long }), word('d', 'čtyři', 'four')] });
  await phone.go('History');
  assert.match(await phone.text(), /1 well known, 2 learning, 1 not reviewed yet/);
});
