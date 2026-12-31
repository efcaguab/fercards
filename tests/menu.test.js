// The menu: one button on a phone, a row of tabs on a computer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { device, eventually, website } from './helpers/device.js';
import { answered, card, deckFile, nouns, word } from './helpers/words.js';

test('on a phone, every screen has a menu button, which stays in sight', async t => {
  const phone = await device(t);
  assert.match(await phone.text(), /Make your first deck/);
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

// Chrome on an iPhone was seen without popovers. An element that relies on them then always shows.
test('in a browser without popovers, the menu stays closed until you open it', async t => {
  const site = await website(), html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  site.changed['index.html'] = html.replace(/ popover(target)?(="\w+")?(?=[ >])/g, '');  // such a browser ignores these
  const phone = await device(t, { site, words: nouns(4) });
  assert(!await phone.menuIsOpen());
  const { height } = await phone.page.locator('main:visible').boundingBox();
  assert.equal(height, phone.page.viewportSize().height, 'the card has the whole screen');
  await phone.go('Cards');
  assert.match(await phone.text(), /4 cards/);
  assert(!await phone.menuIsOpen());
  await phone.go('Review');
  await phone.answer(true);
  assert.equal(await phone.position(), '2 of 4');
});

test('with a keyboard, the open menu is the only thing that Tab reaches, and Escape goes back to its button', async t => {
  const phone = await device(t, { words: nouns(4) }), focus = () => phone.page.evaluate(() => [document.activeElement.closest('nav, main')?.localName, document.activeElement.getAttribute('aria-label') ?? '']);
  await phone.press('Menu');
  for (let i = 0; i < 3; i++) {
    await phone.key('Tab');
    assert.equal((await focus())[0], 'nav');
  }
  await phone.key('Escape');
  assert.deepEqual(await focus(), ['main', 'Menu']);
  await phone.answer(true);
  assert.equal(await phone.position(), '2 of 4');
});

test('turning the phone closes the menu, and shows the tabs above everything else', async t => {
  const phone = await device(t, { words: nouns(4) });
  await phone.press('Menu');
  await phone.page.setViewportSize({ width: 844, height: 390 });
  await eventually(() => phone.sees('Menu'), false);
  const tabs = await phone.button('Cards').boundingBox(), top = await phone.button('Edit').boundingBox();
  assert(tabs.y >= 0 && tabs.y + tabs.height <= top.y);
});

test('a file that comes late closes the menu', async t => {
  const phone = await device(t, { words: nouns(4) });
  await phone.go('Settings');
  const chooser = phone.page.waitForEvent('filechooser');
  await phone.press('Open a file');
  await phone.press('Menu');
  await (await chooser).setFiles({ name: 'deck.json', mimeType: 'application/json', buffer: Buffer.from(deckFile({ id: 'bones', settings: { name: { value: 'Bones', at: 1 } }, cards: [card('a', 'os', 'bone')] })) });
  await eventually(async () => (await phone.card())?.deck, 'Bones');
  assert(!await phone.menuIsOpen());
  await phone.tapCard();
  assert.notEqual((await phone.card()).answer, null, 'the first tap reaches the card');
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

test('a deck with a long name leaves its number in the menu whole', async t => {
  const phone = await device(t, { words: nouns(12) });
  await phone.rename('Irregular verbs and everything else that is hard');
  await phone.press('Menu');
  assert.deepEqual(await phone.page.locator('#decks b').evaluateAll(all => all.map(el => [el.innerText, el.scrollWidth <= el.clientWidth])), [['12', true]]);
});

test('the menu counts the cards that are left today', async t => {
  const due = answered({ '2027-01-01': true }), later = answered({ '2027-01-09': true });
  const computer = await device(t, { computer: true, date: '2027-01-10T12:00+01:00', words: [word('a', 'jeden', 'one', { f: due, r: due }), word('b', 'dva', 'two', { f: due, r: later }), word('c', 'tři', 'three')] });
  assert.equal(await computer.left(), 3);
  await computer.finish();
  assert.equal(await computer.left(), 0, 'the other direction of a word waits for the next round');
  assert.match(await computer.text(), /Done for today[^]*If you want more: 1 card is due and 1 is new/);
  await computer.press('2 more cards');
  assert.equal(await computer.left(), 2);
  await computer.finish();
  assert.equal(await computer.left(), 0);
});
