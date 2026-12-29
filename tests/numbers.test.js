// Choosing how many cards a day has, and how many of those are for new words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device } from './helpers/device.js';
import { answered, nouns, word } from './helpers/words.js';

const DATE = '2027-01-10T12:00+01:00';
const own = n => Array.from({ length: n }, (_, i) => word(`own${i}`, `nové${i}`, `new${i}`, { from: 'me' }));
const due = n => nouns(n, { f: answered({ '2026-12-01': true }), r: answered({ '2026-12-01': true }) });
const answer = async (phone, n) => { for (let i = 0; i < n; i++) await phone.answer(true); };

test('a day is 20 cards with 5 for new words until you choose, and the choice stays', async t => {
  const phone = await device(t, { date: DATE, words: [...own(20), ...due(45)] });
  await phone.go('Data');
  let { day, fresh } = await phone.daySettings();
  assert.deepEqual([day, fresh], ['20', '5 of 20']);
  await phone.cardsADay(10);
  await phone.forNewWords(3);
  await phone.reopen();
  await phone.go('Data');
  ({ day, fresh } = await phone.daySettings());
  assert.deepEqual([day, fresh], ['10', '3 of 10']);
  await phone.go('Review');
  const cards = await phone.finish();
  assert.deepEqual(cards.map(card => card.name.startsWith('own')), [...Array(3).fill(true), ...Array(7).fill(false)]);
  assert.match(await phone.text(), /Done for today/);
  await phone.press('Next round');
  assert.equal(await phone.position(), '11 of 20');
});

test('the places for new words never are more than the day, and come back when the day gets longer', async t => {
  const phone = await device(t);
  await phone.forNewWords(15);
  await phone.cardsADay(10);
  const { fresh, choices } = await phone.daySettings();
  assert.deepEqual([fresh, choices[0], choices.at(-1)], ['10 of 10', 'None', '10 of 10']);
  await phone.cardsADay(30);
  assert.equal((await phone.daySettings()).fresh, '15 of 30');
});

test('a day that is all new words has no more of them first in the next round', async t => {
  const phone = await device(t, { date: DATE, words: [...own(20), ...due(45)] });
  await phone.forNewWords(15);
  await phone.cardsADay(10);
  await phone.go('Review');
  const isOwn = async () => (await phone.finish()).map(card => card.name.startsWith('own'));
  assert.deepEqual(await isOwn(), Array(10).fill(true));
  await phone.press('Next round');
  assert.deepEqual(await isOwn(), Array(10).fill(false));
});

test('a stored number that isn’t one of the choices counts as no choice', async t => {
  const phone = await device(t, { before: page => page.evaluate(() => { localStorage.setItem('fercards-cards-a-day', '12'); localStorage.setItem('fercards-new-first', 'x'); }) });
  await phone.go('Data');
  const { day, fresh } = await phone.daySettings();
  assert.deepEqual([day, fresh], ['20', '5 of 20']);
});

test('a longer day goes on where you were, also when it was already done', async t => {
  const phone = await device(t, { words: nouns(45) });
  await answer(phone, 4);
  await phone.cardsADay(30);
  await phone.go('Review');
  assert.equal(await phone.position(), '5 of 30');
  await phone.cardsADay(5);
  await phone.go('Review');
  await answer(phone, 1);
  assert.match(await phone.text(), /Done for today/);
  await phone.cardsADay(10);
  await phone.go('Review');
  assert.equal(await phone.position(), '6 of 10');
});

test('a shorter day ends at once, after the missed cards, and Undo still brings cards back', async t => {
  const phone = await device(t, { words: nouns(45) }), first = await phone.card();
  await phone.answer(false);
  await answer(phone, 6);
  const last = await phone.card();
  await phone.answer(true);
  await phone.cardsADay(5);
  await phone.go('Review');
  assert.deepEqual([(await phone.card()).name, await phone.position()], [first.name, 'Missed: 1 left']);
  await phone.press('Undo');
  assert.deepEqual([(await phone.card()).name, await phone.position()], [last.name, '8 of 8']);
  await phone.cardsADay(20);
  await phone.go('Review');
  assert.equal(await phone.position(), '8 of 20', 'Undo doesn’t make a longer day even longer');
  await phone.cardsADay(5);
  await phone.go('Review');
  await phone.answer(true);
  assert.equal((await phone.card()).name, first.name);
  await phone.answer(true);
  assert.match(await phone.text(), /Done for today[^]*You knew 7 and forgot 1 today/);
});

test('in another round, the new number is for that round', async t => {
  const phone = await device(t, { words: nouns(45) });
  await phone.cardsADay(5);
  await phone.go('Review');
  await phone.finish();
  await phone.press('Next round');
  await answer(phone, 2);
  assert.equal(await phone.position(), '8 of 10');
  await phone.cardsADay(15);
  await phone.go('Review');
  assert.equal(await phone.position(), '8 of 20');
});
