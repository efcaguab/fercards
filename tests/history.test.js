// The History screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { answered, nouns, word } from './helpers/words.js';

test('History counts the reviews of both directions, and how many you remembered', async t => {
  const phone = await device(t, { date: '2027-01-13T12:00+01:00', words: [  // a Wednesday
    word('a', 'jeden', 'one', { f: answered({ '2027-01-13': true }), r: answered({ '2027-01-13': false }) }),
    word('b', 'dva', 'two', { f: answered({ '2026-12-15': true, '2027-01-02': true }) }),   // 30 days, today included, begin on the 15th
    word('c', 'tři', 'three', { r: answered({ '2026-12-14': false, '2027-01-02': true }) }),
  ] });
  await phone.go('History');
  assert.deepEqual(await phone.numbers(), { today: '2', 'last 30 days': '5', remembered: '80%' });
  assert.equal(await phone.page.locator('#calendar').getAttribute('aria-label'), 'Since December: 6 reviews on 4 days.');
});

test('History begins with how well you know your cards, then everything about reviews', async t => {
  const phone = await device(t, { date: '2027-01-13T12:00+01:00', words: nouns(2) });
  await phone.go('History');
  assert.match(await phone.text(), /Cards\s+0 well known[^]+Reviews\s+today\s+0[^]+January 2027/);
});

test('the calendar shows six months, with a row for each week, and darker for more reviews', async t => {
  const busy = { f: answered({ '2027-01-04': true }), r: answered({ '2027-01-04': true }) };
  const phone = await device(t, { date: '2027-01-13T12:00+01:00', words: [...nouns(10, busy), word('a', 'jeden', 'one', { f: answered({ '2026-07-20': true, '2026-08-01': true, '2027-01-13': true }) })] });
  await phone.go('History');
  assert.deepEqual(await phone.months(), [  // the year shows where it begins
    { name: 'August', days: 31, column: 5 }, { name: 'September', days: 30, column: 1 }, { name: 'October', days: 31, column: 3 },
    { name: 'November', days: 30, column: 6 }, { name: 'December', days: 31, column: 1 }, { name: 'January 2027', days: 31, column: 4 },
  ]);
  const days = await phone.calendar(), first = days[0], last = days.at(-1);
  assert.deepEqual([first.date, first.reviews], ['1 Aug', 1]);
  assert.deepEqual([last.date, last.reviews], ['13 Jan', 1], 'the squares end today');
  assert.equal(days.length, 31 + 30 + 31 + 30 + 31 + 13);
  const shade = date => days.find(d => d.date === date).shade;
  assert(shade('5 Jan') < shade('13 Jan') && shade('13 Jan') < shade('4 Jan'));
});

test('a newer deck begins with its first month', async t => {
  const phone = await device(t, { date: '2027-03-31T12:00+02:00', words: [word('a', 'jeden', 'one', { f: answered({ '2027-02-28': true }) }), word('b', 'dva', 'two')] });
  await phone.go('History');
  assert.deepEqual((await phone.months()).map(month => [month.name, month.days]), [['February', 28], ['March', 31]]);
});

test('a deck without answers shows this month', async t => {
  const phone = await device(t, { date: '2027-01-13T12:00+01:00', words: nouns(2) });
  await phone.go('History');
  assert.deepEqual((await phone.months()).map(month => month.name), ['January 2027']);
});

const busyWeek = [word('a', 'jeden', 'one', { f: answered({ '2026-12-01': true, '2027-01-11': true, '2027-01-12': true, '2027-01-13': true }), r: answered({ '2027-01-13': true }) })];

test('touching a day in the calendar says how many reviews it had', async t => {
  const phone = await device(t, { date: '2027-01-13T12:00+01:00', words: busyWeek, viewport: { width: 320, height: 380 } });
  await phone.go('History');
  assert.equal(await phone.chosenDay(), '');
  await phone.page.locator('#history').evaluate(screen => screen.scrollTo(0, screen.scrollHeight));
  const [x, y] = await phone.whereIs('13 Jan'), monday = await phone.whereIs('11 Jan'), december = await phone.whereIs('2 Dec');
  await phone.finger('touchStart', x, y);
  assert.equal(await phone.chosenDay(), 'Wed 13 Jan: 2');
  assert.deepEqual(await phone.whereIs('13 Jan'), [x, y], 'the calendar stays under the finger');
  await phone.finger('touchMove', ...december);
  assert.equal(await phone.chosenDay(), 'Wed 2 Dec: 0', 'the finger can slide to another day');
  await phone.finger('touchMove', ...await phone.whereIs('15 Jan'));
  await eventually(phone.chosenDay, '');  // not to one that is still to come. The browser can hold a move back for a moment
  await phone.finger('touchMove', ...monday);
  await phone.finger('touchEnd');
  assert.equal(await phone.chosenDay(), 'Mon 11 Jan: 1', 'and it stays when the finger lets go');
  await phone.tap(phone.page.locator('#history-deck'));
  assert.equal(await phone.chosenDay(), '');

  const toEnd = () => phone.page.locator('#history').evaluate(screen => { screen.scrollTo(0, screen.scrollHeight); return screen.scrollTop; });
  const end = await toEnd();
  await phone.drag(0, { from: '#calendar', dy: 100 });
  assert.equal(await phone.chosenDay(), '', 'not after scrolling');
  assert(await phone.page.locator('#history').evaluate(screen => screen.scrollTop) < end, 'which works from the calendar too');
  await toEnd();

  await phone.spread({ from: '#calendar' });
  assert(await phone.zoom() > 1.5, 'and so does zooming in');
  await phone.drag(-100, { from: '#calendar' });
  assert.equal(await phone.chosenDay(), '', 'then a finger moves the page');
});

for (const [width, height] of [[667, 375], [932, 430]]) test(`that number is in sight on a phone held sideways, ${width} wide`, async t => {
  const phone = await device(t, { date: '2027-01-13T12:00+01:00', words: [...busyWeek, word('b', 'dva', 'two', { f: answered({ '2026-08-03': true }) })], viewport: { width, height } });
  await phone.go('History');
  await phone.page.locator('#history').evaluate(screen => screen.scrollTo(0, screen.scrollHeight));
  await phone.finger('touchStart', ...await phone.whereIs('13 Jan'));
  await phone.finger('touchEnd');
  assert.equal(await phone.chosenDay(), 'Wed 13 Jan: 2');
  assert.deepEqual(await phone.page.locator('#calendar-day').evaluate(el => {
    const { left, top, width, height } = el.getBoundingClientRect(), x = left + width / 2, at = y => document.elementFromPoint(x, y);
    // What is right above the heading: it has to be the header or the tabs, without a strip of the page in between.
    const above = at(el.parentElement.getBoundingClientRect().top - 1);
    return [at(top + 1) === el, at(top + height - 1) === el, Boolean(above.closest('header, nav'))];
  }), [true, true, true], 'nothing covers it, and nothing shows above it');
});

test('on a computer, the mouse does that without a click', async t => {
  const computer = await device(t, { computer: true, date: '2027-01-13T12:00+01:00', words: busyWeek });
  await computer.go('History');
  const [x, y] = await computer.whereIs('12 Jan');
  await computer.page.mouse.move(x, y);
  assert.equal(await computer.chosenDay(), 'Tue 12 Jan: 1');
  const name = await computer.page.getByText('January 2027').boundingBox();
  await computer.page.mouse.move(name.x + 90, name.y + name.height - 1);
  assert.equal(await computer.chosenDay(), '', 'the name of a month is not a day');
  await computer.page.mouse.move(x, y);
  await computer.page.mouse.move(x, y - 200);
  assert.equal(await computer.chosenDay(), '');
});

test('a word is well known when both directions wait a month or more', async t => {
  const long = answered({ '2026-10-01': true, '2026-10-04': true, '2026-10-18': true }), short = answered({ '2027-01-01': true });
  const phone = await device(t, { date: '2027-01-13T12:00+01:00', words: [word('a', 'jeden', 'one', { f: long, r: long }), word('b', 'dva', 'two', { f: long, r: short }), word('c', 'tři', 'three', { f: long }), word('d', 'čtyři', 'four')] });
  await phone.go('History');
  assert.match(await phone.text(), /1 well known\s+2 learning\s+1 new/);
});
