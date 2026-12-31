// Blue, red and green only mean a gender. Everything else is black, white and grey, apart from “Delete”.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device } from './helpers/device.js';
import { answered, nouns, word } from './helpers/words.js';

for (const computer of [false, true]) for (const colorScheme of ['light', 'dark']) test(`nothing else has a colour, on a ${computer ? 'computer' : 'phone'} in ${colorScheme} mode`, async t => {
  const long = answered({ '2026-10-01': true, '2026-10-04': true, '2026-10-18': true }), short = answered({ '2027-01-01': true });
  const words = nouns(24).map((w, i) => i % 3 ? { ...w, f: i % 2 ? long : short, r: long } : w);  // all kinds of words for History
  const it = await device(t, { computer, colorScheme, date: '2027-01-13T12:00+01:00', words });
  const clean = async where => assert.deepEqual(await it.strayColours(), [], where);
  await it.answer(false);
  await it.answer(true);
  await clean('Review');
  await it.key('Tab');
  await clean('a button with the focus');
  for (const screen of ['Cards', 'History', 'Settings']) {
    await it.go(screen);
    await clean(screen);
  }
  await it.go('Add a card');  // the first box has the focus
  await clean('Add a card');
  await it.press('Close');
  if (!computer) await it.press('Menu');
  await clean('the menu');
});

test('the ring around what has the focus can be seen, also on a dark card and in a message', async t => {
  const computer = await device(t, { computer: true, words: [word('a', 'plavat', 'to swim'), word('b', 'ahoj', 'hi')] });
  await computer.tapCard();
  await computer.key('Tab');  // from here on, the browser shows what has the focus
  await computer.button('Hear the Czech').focus();
  assert.deepEqual([await computer.colour(), await computer.ring()], ['black', ['grey', 'black']]);
  await computer.press('Edit');
  await computer.inForm('Delete');
  await computer.key('Tab');
  await computer.button('Undo', computer.page.locator('#toast')).focus();
  assert.deepEqual(await computer.ring(), ['grey', 'black']);
});
