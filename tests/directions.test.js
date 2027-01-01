// Practising one direction, or both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { answered, bothWays, word } from './helpers/words.js';

const DATE = '2027-01-10T12:00+01:00';
const directions = cards => [...new Set(cards.map(card => card.direction))].sort();

test('both directions are asked until you choose one, and the choice stays', async t => {
  const phone = await device(t, { words: bothWays(48) });
  for (const [choice, asked] of [[null, ['Czech → English', 'English → Czech']], ['Front to back', ['Czech → English']], ['Back to front', ['English → Czech']], ['Both directions', ['Czech → English', 'English → Czech']]]) {
    if (choice) await phone.practise(choice);
    await phone.reopen();
    const cards = [];
    for (let i = 0; i < 5; i++) {
      cards.push(await phone.card());
      await phone.answer(true);
    }
    assert.deepEqual(directions(cards), asked, choice);
  }
});

test('a direction that is switched off keeps its answers, and goes on from there', async t => {
  const phone = await device(t, { date: DATE, words: [word('a', 'ahoj', 'hi', { f: answered({ '2027-01-09': true }), r: answered({ '2027-01-01': true }) })] });
  assert.equal((await phone.card()).name, 'a r');
  const before = await phone.stored();
  await phone.practise('Front to back');
  await phone.go('Review');
  assert.match(await phone.text(), /Nothing to review today[^]*Next cards in 2 days/);
  assert.deepEqual(await phone.stored(), before);
  await phone.practise('Both directions');
  await phone.go('Review');
  const { name, last } = await phone.card();
  assert.deepEqual([name, last], ['a r', 'Knew it 9 days ago']);
});

test('the number of cards left, the list, the form and History are about the direction that is asked', async t => {
  const long = answered({ '2026-10-01': true, '2026-10-04': true, '2026-10-18': true });
  const computer = await device(t, { computer: true, date: DATE, words: [
    word('a', 'ahoj', 'hi', { f: answered({ '2027-01-01': true }), r: long }),
    word('b', 'ano', 'yes', { f: answered({ '2027-01-01': true }) }),
  ] });
  assert.equal(await computer.left(), 2);
  await computer.practise('Back to front');
  assert.equal(await computer.left(), 2);
  await computer.go('Cards');
  assert.deepEqual((await computer.rows()).map(row => row.when), ['Due 3 weeks ago', 'New']);
  await computer.sort('Most missed');
  assert.deepEqual((await computer.rows()).map(row => row.when), ['Missed 0 of the last 3', 'New']);
  await computer.openWord('ano');
  assert.match(await computer.form(), /Front to back\s+Knew it 9 days ago, switched off\.\s+Back to front\s+New/);
  await computer.press('Close');
  await computer.go('History');
  assert.match(await computer.text(), /1 well known\s+0 learning\s+1 new/);
});

test('switching in the middle of a round goes on with the chosen direction, and Undo leaves the hidden answers alone', async t => {
  const words = bothWays(45), phone = await device(t, { words }), given = {};
  while (Object.keys(given).length < 6) {
    const { name } = await phone.card();
    given[name] = true;
    await phone.answer(true);
  }
  await phone.practise('Front to back');
  await phone.go('Review');
  const card = await phone.card();
  assert.deepEqual([card.direction, card.position, card.answer], ['Czech → English', '7 of 20', null]);
  while (!await phone.button('Undo').isDisabled()) {
    await phone.press('Undo');
    assert.equal((await phone.card()).direction, 'Czech → English');
  }
  const kept = Object.keys(given).filter(name => name.endsWith('r'));
  assert(kept.length > 0 && kept.length < 6);
  const before = words.filter(w => w.f).map(w => `${w.id} f`);
  await eventually(async () => Object.keys(await phone.answers()).sort(), [...before, ...kept].sort());
});

test('a forgotten card keeps its place in the day when its direction is switched off, and Undo still has it later', async t => {
  const phone = await device(t, { words: bothWays(45) });
  let card;
  do {
    card = await phone.card();
    await phone.answer(card.direction.startsWith('Czech'));
  } while (card.direction.startsWith('Czech'));
  const position = await phone.position();
  await phone.practise('Front to back');
  await phone.go('Review');
  assert.equal(await phone.position(), position);
  await phone.practise('Both directions');
  await phone.go('Review');
  await phone.press('Undo');
  assert.equal((await phone.card()).name, card.name);
});
