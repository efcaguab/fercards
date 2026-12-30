// The menu: one button on a phone, a row of tabs on a computer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { answered, nouns, word } from './helpers/words.js';

test('on a phone, every screen has a menu button, which stays in sight', async t => {
  const phone = await device(t);
  assert.match(await phone.text(), /No cards yet/);
  assert(await phone.sees('Menu'));
  await phone.importFile(JSON.stringify({ app: 'fercards', words: nouns(40) }));
  for (const [screen, text] of [['Cards', /40 cards/], ['History', /reviews today/], ['Settings', /Save a file/], ['Review', /1 of 20/]]) {
    await phone.go(screen);
    assert.match(await phone.text(), text);
    assert.equal(await phone.openScreen(), screen, 'the menu marks the screen that is open');
    await phone.page.locator('main:visible').evaluate(main => { main.scrollTop = 9999; });
    const { y } = await phone.button('Menu').boundingBox();
    assert(y >= 0 && y < 60, `${screen}: ${y}`);
  }
  await phone.finish();
  assert(await phone.sees('Menu'), 'also after the round');
});

test('a tap next to the menu, its button or Escape closes it, and does nothing else', async t => {
  const phone = await device(t, { words: nouns(4) }), { touchscreen } = phone.page;
  await phone.answer(true);
  await phone.tapCard();
  const card = await phone.card(), button = await phone.button('Menu').boundingBox();
  for (const close of [() => touchscreen.tap(350, 700), () => touchscreen.tap(button.x + 20, button.y + 20), () => phone.key('Escape')]) {
    await phone.press('Menu');
    assert(await phone.menuIsOpen());
    for (const key of ['ArrowRight', 'z']) {
      await phone.key(key);
      assert.deepEqual(await phone.card(), card, `${key} doesn’t reach the card`);
    }
    await close();
    assert(!await phone.menuIsOpen());
    assert.deepEqual(await phone.card(), card);
  }
  // Not even in the search box.
  await phone.go('Cards');
  const box = await phone.page.getByRole('searchbox').boundingBox();
  await phone.press('Menu');
  await touchscreen.tap(box.x + box.width - 20, box.y + 20);
  assert(!await phone.menuIsOpen());
  assert(!await phone.keyboardIsUp());
});

test('turning the phone closes the menu, and shows the tabs above everything else', async t => {
  const phone = await device(t, { words: nouns(4) });
  await phone.press('Menu');
  await phone.page.setViewportSize({ width: 844, height: 390 });
  await eventually(() => phone.sees('Menu'), false);
  const tabs = await phone.button('Cards').boundingBox(), top = await phone.button('Edit').boundingBox();
  assert(tabs.y >= 0 && tabs.y + tabs.height <= top.y);
});

test('a look at another screen leaves the card as it was', async t => {
  const phone = await device(t, { words: nouns(4) });
  await phone.answer(false);
  await phone.tapCard();
  const card = await phone.card();
  for (const screen of ['Cards', 'History', 'Settings']) {
    await phone.go(screen);
    assert.equal(await phone.card(), null);
    await phone.go('Review');
    assert.deepEqual(await phone.card(), card);
  }
});

test('the menu counts the cards that are due, without the new ones', async t => {
  const due = answered({ '2027-01-01': true }), later = answered({ '2027-01-09': true });
  const computer = await device(t, { computer: true, date: '2027-01-10T12:00+01:00', words: [word('a', 'jeden', 'one', { f: due, r: due }), word('b', 'dva', 'two', { f: due, r: later }), word('c', 'tři', 'three')] });
  assert.match(await computer.button('Review').innerText(), /\b3$/);
  await computer.finish();
  assert.match(await computer.button('Review').innerText(), /\b1$/, 'the other direction of a word waits for the next round');
  assert.match(await computer.text(), /1 card is still due. 1 new card is waiting/);
  await computer.press('Next round');
  await computer.finish();
  assert.match(await computer.button('Review').innerText(), /^Review$/);
});
