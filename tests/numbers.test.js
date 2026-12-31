// Choosing how many cards a day has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device } from './helpers/device.js';
import { GitHub } from './helpers/github.js';
import { answered, nouns, word } from './helpers/words.js';

const DATE = '2027-01-10T12:00+01:00';
const fresh = n => Array.from({ length: n }, (_, i) => word(`new${i}`, `nové${i}`, `new${i}`, { from: 'me' }));
const due = n => nouns(n, { f: answered({ '2026-12-01': true }), r: answered({ '2027-01-09': true }) });  // only one direction is due
const answer = async (phone, n) => { for (let i = 0; i < n; i++) await phone.answer(true); };
const kinds = cards => cards.map(card => card.name.startsWith('new') ? 'new' : 'due');

test('a day is 20 cards until you choose another number, and the choice stays. New words come after the due cards', async t => {
  const phone = await device(t, { date: DATE, words: [...fresh(30), ...due(8)] });
  assert.equal(await phone.position(), '1 of 20');
  assert.equal(await phone.chosenCardsADay(), '20');
  await phone.cardsADay(10);
  await phone.reopen();
  assert.equal(await phone.chosenCardsADay(), '10');
  await phone.go('Review');
  assert.deepEqual(kinds(await phone.finish()), [...Array(8).fill('due'), 'new', 'new']);
  assert.match(await phone.text(), /Done for today/);
  await phone.press('10 more cards');
  assert.equal(await phone.position(), '11 of 20');
});

test('the button for more cards says how many the next round really has', async t => {
  const phone = await device(t, { words: nouns(8) }), rounds = [];  // each in two directions, and a word comes once in a round
  await phone.cardsADay(5);
  await phone.go('Review');
  while (true) {
    rounds.push((await phone.finish()).length);
    const [, more] = (await phone.text()).match(/(\d+) more card/) ?? [];
    if (!more) break;
    await phone.press(`${more} more card${more === '1' ? '' : 's'}`);
    assert.equal(await phone.left(), Number(more));
  }
  assert.equal(rounds.reduce((a, b) => a + b), 16);
  assert.match(await phone.text(), /Done for today[^]*You knew 16 and forgot 0 today. The next cards are due in \d+ days/);
});

test('another round has the right size too when the clock of a device is wrong', async t => {
  const github = new GitHub(), phone = await device(t, { date: DATE, github, words: fresh(30) });
  await phone.cardsADay(5);
  await phone.go('Review');
  const done = (await phone.finish()).map(card => card.name.split(' ')[0]);
  await phone.connect();
  const fast = Date.parse(DATE) + 600000;  // the clock of the other device is 10 minutes ahead
  github.change(find => { for (const w of fresh(30).filter(w => !done.includes(w.id)).slice(0, 3)) find(w.id).f = answered({ [DATE.slice(0, 10)]: true }, fast); });
  await phone.sync();
  await phone.go('Review');
  await phone.press('5 more cards');
  assert.equal(await phone.position(), '9 of 13');
  await phone.setDate('2027-01-10T11:00+01:00');  // this one goes back an hour
  assert.equal((await phone.finish()).length, 5);
});

test('the card stays on the screen when another device has done the rest of the day', async t => {
  const github = new GitHub(), phone = await device(t, { date: DATE, github, words: fresh(20) });
  await phone.connect();
  await phone.cardsADay(5);
  await phone.go('Review');
  await phone.tapCard();
  const card = await phone.card(), others = fresh(20).filter(w => w.id !== card.name.split(' ')[0]).slice(0, 5);
  for (const w of others) github.answer(`${w.id} f`, true, DATE.slice(0, 10));
  await phone.sync();
  await phone.go('Review');
  const { name, answer: shown, position } = await phone.card();
  assert.deepEqual([name, shown, position], [card.name, card.answer, '6 of 6']);
  await phone.answer(true);
  assert.match(await phone.text(), /Done for today/);
});

test('a stored number that isn’t one of the choices counts as no choice', async t => {
  const phone = await device(t, { before: page => page.evaluate(() => { localStorage.setItem('fercards-cards-a-day', '12'); }) });
  assert.equal(await phone.chosenCardsADay(), '20');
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

test('a shorter day ends after the card on the screen and the missed ones, and Undo still brings cards back', async t => {
  const phone = await device(t, { words: nouns(45) }), first = await phone.card();
  await phone.answer(false);
  await answer(phone, 6);
  const last = await phone.card();
  await phone.answer(true);
  const onScreen = await phone.card();
  await phone.cardsADay(5);
  await phone.go('Review');
  assert.deepEqual([(await phone.card()).name, await phone.position()], [onScreen.name, '9 of 9']);
  await phone.answer(true);
  assert.deepEqual([(await phone.card()).name, await phone.position()], [first.name, 'Missed: 1 left']);
  await phone.press('Undo');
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
  await phone.press('5 more cards');
  await answer(phone, 2);
  assert.equal(await phone.position(), '8 of 10');
  await phone.cardsADay(15);
  await phone.go('Review');
  assert.equal(await phone.position(), '8 of 20');
});
