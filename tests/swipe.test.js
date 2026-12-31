// Swiping the card with a finger: right for "Knew it", left for "Forgot".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { nouns } from './helpers/words.js';

test('a swipe to the right means that you knew it, and to the left that you forgot, also without looking first', async t => {
  const phone = await device(t, { words: nouns(6) });
  for (const look of [false, true]) for (const knew of [true, false]) {
    const { name } = await phone.card();
    if (look) await phone.tapCard();
    await phone.drag(knew ? 150 : -150);
    await eventually(async () => (await phone.answers())[name], [knew]);
    const next = await phone.card();
    assert(next.name !== name && next.answer === null);
  }
});

test('a short drag, a scroll or an interrupted swipe is no answer, and the card goes back', async t => {
  const phone = await device(t, { words: nouns(3) });
  for (const look of [false, true]) {
    if (look) await phone.tapCard();
    const card = await phone.card();
    for (const [dx, more] of [[50], [-50], [120, { dy: 150 }], [150, { end: 'touchCancel' }]]) {
      await phone.drag(dx, more);
      assert.deepEqual([await phone.card(), await phone.offset()], [card, 0], `${dx} ${JSON.stringify(more)}`);
    }
  }
  assert.deepEqual(await phone.answers(), {});
});

test('a short but quick flick is enough', async t => {
  const phone = await device(t, { words: nouns(3) }), { name } = await phone.card();
  await phone.drag(80, { steps: 3, pause: 30 });
  await eventually(() => phone.answers(), { [name]: [true] });
});

test('the card follows the finger, and a stamp says what letting go will do', async t => {
  const phone = await device(t, { words: nouns(3) }), card = await phone.card();
  for (const [dx, says, counts] of [[50, 'Knew it', false], [150, 'Knew it', true], [-50, 'Forgot', false], [-150, 'Forgot', true]]) {
    await phone.drag(dx, { end: null });
    assert.deepEqual([await phone.stamp(), Math.sign(await phone.offset())], [{ says, counts }, Math.sign(dx)]);
    await phone.finger('touchCancel');
  }
  assert.deepEqual([await phone.card(), await phone.stamp(), await phone.offset()], [card, null, 0]);
});

test('the first cards say that you can swipe, until you have given five answers', async t => {
  const phone = await device(t, { words: nouns(8) });
  for (let i = 0; i < 5; i++) {
    assert.match(await phone.text(), /You can swipe the card too/);
    await phone.answer(i > 1);
  }
  assert.doesNotMatch(await phone.text(), /swipe/);
  await phone.newDeck('Another');
  await phone.press('Add a card');
  await phone.fill({ cs: 'hola', en: 'hello' });
  await phone.inForm('Add');
  await phone.press('Close');
  assert.equal((await phone.card()).deck, 'Another');
  assert.doesNotMatch(await phone.text(), /swipe/, 'the answers in all decks count together');
  const computer = await device(t, { computer: true, words: nouns(3) });
  assert.doesNotMatch(await computer.text(), /swipe/, 'a mouse can’t');
});

test('two fingers on the card zoom in, and never answer', async t => {
  for (const first of [0, 40]) {
    const phone = await device(t, { words: nouns(3) }), card = await phone.card();
    await phone.spread({ first });  // the first finger goes so far that it would be an answer
    assert.deepEqual([await phone.card(), await phone.offset(), await phone.answers()], [card, 0, {}]);
    if (first) continue;
    assert(await phone.zoom() > 1.5);
    await phone.drag(-150);
    assert.deepEqual([await phone.card(), await phone.offset(), await phone.answers()], [card, 0, {}], 'one finger moves the page then');
  }
});

test('Undo after a swipe without looking doesn’t give the answer away', async t => {
  const phone = await device(t, { words: nouns(3) }), card = await phone.card();
  await phone.drag(-150);
  await phone.press('Undo');
  assert.deepEqual(await phone.card(), card);
  assert.equal(card.answer, null);
});

test('a tap right after a swipe counts', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.drag(150);
  await phone.tapCard();
  assert((await phone.card()).answer);
});

test('a swipe that starts on the speaker button answers, and reads nothing', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.tapCard();
  const card = await phone.card(), czech = card.direction.startsWith('Czech') ? card.question : card.answer;
  await phone.heard();
  await phone.drag(-150, { from: '[data-speak]' });
  await eventually(() => phone.answers(), { [card.name]: [false] });
  assert(!(await phone.heard()).includes(czech));
});

test('while the menu is open, a swipe doesn’t reach the card', async t => {
  const phone = await device(t, { words: nouns(3) }), card = await phone.card();
  await phone.press('Menu');
  await phone.drag(150);
  assert.deepEqual([await phone.card(), await phone.offset(), await phone.answers()], [card, 0, {}]);
});

test('switching to another app halfway a swipe puts the card back', async t => {
  const phone = await device(t, { words: nouns(3) }), card = await phone.card();
  await phone.drag(150, { end: null });
  await phone.leave();
  await phone.comeBack();
  assert.deepEqual([await phone.card(), await phone.offset()], [card, 0]);
  await phone.finger('touchEnd');
  assert.deepEqual([await phone.card(), await phone.answers()], [card, {}]);
});

test('a mouse doesn’t swipe, so it can still select text', async t => {
  const computer = await device(t, { computer: true, words: nouns(3) }), { mouse } = computer.page;
  await computer.tapCard();
  const card = await computer.card();
  await mouse.move(600, 300);
  await mouse.down();
  await mouse.move(850, 300, { steps: 5 });
  assert.equal(await computer.offset(), 0);
  await mouse.up();
  assert.deepEqual([await computer.card(), await computer.answers()], [card, {}]);
});

test('with animations, the card slides away or back, and the next one is in its place', async t => {
  const phone = await device(t, { words: nouns(3), reducedMotion: 'no-preference' }), card = await phone.card();
  await phone.drag(50);
  await eventually(() => phone.offset(), 0);
  assert.deepEqual(await phone.card(), card);
  await phone.drag(150);
  await eventually(async () => (await phone.card()).name !== card.name, true);
  await eventually(() => phone.offset(), 0);
  await eventually(() => phone.answers(), { [card.name]: [true] });
});
