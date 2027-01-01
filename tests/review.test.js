// Reviewing: the card, the round and the day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { answered, bothWays, nouns, word } from './helpers/words.js';
import { zip } from './helpers/zip.js';

const mochi = (...lines) => zip(Object.fromEntries(lines.map((line, i) => [`Deck/id${i} - x.md`, line.replace('|', '\n---\n')])));

// The text on the Czech or the English side of a card.
const side = (card, language) => card.direction.startsWith(language) ? card.question : card.answer;

// ---------- The card ----------

test('a tap on the card or the button shows the answer', async t => {
  const words = nouns(4), phone = await device(t, { words });
  for (const show of [() => phone.tapCard(), () => phone.press('Show answer')]) {
    const { question } = await phone.card(), w = words.find(w => [w.cs, w.en].includes(question)), answer = question === w.cs ? w.en : w.cs;
    assert(!(await phone.text()).includes(answer), 'before that, the answer is nowhere on the screen');
    await show();
    assert.equal((await phone.card()).answer, answer);
    await phone.drag(150);
  }
});

test('the Czech side has the colour and the name of its gender, and a sentence has neither', async t => {
  const genders = {
    'ten hrad': 'blue masculine', 'ten muž, ten chlap': 'blue masculine', 'ta žába': 'red feminine', 'to okno': 'green neuter',
    'ten host, ta hostka': 'black ', 'plavat': 'black ', 'Ten vlak má zpoždění.': 'black ', 'To je škoda!': 'black ',
  };
  const phone = await device(t, { words: Object.keys(genders).map((cs, i) => word(`w${i}`, cs, `word ${i}`)) }), seen = {};
  while (await phone.card()) {
    await phone.tapCard();
    seen[side(await phone.card(), 'Czech')] = `${await phone.colour()} ${await phone.gender()}`;
    await phone.answer(true);
  }
  assert.deepEqual(seen, genders);
});

test('the note shows with the English and the gender with the Czech, so they don’t help with a question on the other side', async t => {
  const phone = await device(t, { words: bothWays(8, { note: 'formal' }) }), directions = new Set();
  for (let card; card = await phone.card(); await phone.answer(true)) {
    directions.add(card.direction);
    assert.deepEqual([card.note, await phone.gender() !== ''], card.direction === 'English → Czech' ? ['formal', false] : ['', true]);
    await phone.tapCard();
    assert.deepEqual([(await phone.card()).note, await phone.gender() !== ''], ['formal', true]);
  }
  assert.equal(directions.size, 2);
});

test('the card says how its last answer was', async t => {
  const phone = await device(t, { date: '2027-01-10T12:00+01:00', words: [
    word('a', 'nový', 'new'),
    word('b', 'starý', 'old', { f: answered({ '2027-01-01': true }), r: answered({ '2027-01-01': true }) }),
    word('c', 'malý', 'small', { f: answered({ '2027-01-09': false }), r: answered({ '2027-01-09': false }) }),
  ] }), last = {};
  for (let card; card = await phone.card(); await phone.answer(card.name[0] !== 'a' || card.last !== 'New')) (last[card.name[0]] ??= []).push(card.last);
  assert.deepEqual(last, { a: ['New', 'Didn’t know today'], b: ['Knew it 9 days ago'], c: ['Didn’t know yesterday'] });
});

test('a word can be corrected or deleted from its card', async t => {
  const phone = await device(t, { words: nouns(3) }), first = await phone.card();
  await phone.press('Edit');
  await phone.fill({ en: 'corrected', note: 'noted' });
  await phone.press('Save');
  await phone.tapCard();
  const card = await phone.card();
  assert.deepEqual([side(card, 'English'), card.note, card.name], ['corrected', 'noted', first.name]);
  await phone.press('Edit');
  await phone.press('Delete');
  assert.notEqual((await phone.card()).name, first.name);
});

test('after deleting a word from its card, the next card is covered', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.tapCard();
  await phone.press('Edit');
  await phone.press('Delete');
  assert.equal((await phone.card()).answer, null);
});

test('everything fits on a small phone, also with long texts', async t => {
  const long = { cs: 'ten nejneobhospodařovávatelnější, já nejneobhospodařovávám', en: 'a very long meaning\n'.repeat(12), note: 'informal' };
  const phone = await device(t, { viewport: { width: 360, height: 560 }, colorScheme: 'dark', words: [word('w', long.cs, long.en, long)] });
  const inside = async (...names) => {
    for (const name of names) {
      const box = await phone.button(name).boundingBox();
      assert(box.x >= 0 && box.x + box.width <= 360 && box.y >= 0 && box.y + box.height <= 560 - 16, `${name}: ${JSON.stringify(box)}`);
    }
  };
  await inside('Menu', 'Edit', 'Undo', 'Show answer');
  await phone.press('Show answer');
  await inside('Menu', 'Edit', 'Don’t ask again', 'Didn’t know', 'Knew it');
  assert(!await phone.sees('Undo'), 'it makes room for the two answers');
});

// ---------- The round ----------

test('forgotten cards come back at the end of the round, until you know them', async t => {
  const phone = await device(t, { words: nouns(5) });
  const first = await phone.card();
  await phone.answer(false);
  const second = await phone.card();
  assert.equal(second.position, '2 of 5');
  await phone.answer(false);
  for (const position of ['3 of 5', '4 of 5', '5 of 5']) {
    assert.equal(await phone.position(), position);
    await phone.answer(true);
  }
  for (const [{ name }, position, knew] of [[first, 'Missed: 2 left', false], [second, 'Missed: 2 left', true], [first, 'Missed: 1 left', true]]) {
    const card = await phone.card();
    assert.deepEqual([card.name, card.position, card.last], [name, position, 'Didn’t know today']);
    await phone.answer(knew);
  }
  assert.match(await phone.text(), /Done for today[^]*You knew 3 of 5/);
});

test('the bar fills up with the cards you know, and is grey for the missed ones', async t => {
  const phone = await device(t, { words: nouns(4) }), bars = [];
  for (const knew of [true, false, true, true]) {
    bars.push(await phone.bar());
    await phone.answer(knew);
  }
  bars.push(await phone.bar());
  assert.deepEqual(bars, [{ known: 0, missed: 0 }, { known: 0.25, missed: 0 }, { known: 0.25, missed: 0.25 }, { known: 0.5, missed: 0.25 }, { known: 0.75, missed: 0.25 }]);
});

test('Undo takes back the last answers one by one, also after the end of the round', async t => {
  const phone = await device(t, { words: nouns(3) }), cards = [];
  for (const knew of [true, true, false, true]) {
    cards.push(await phone.card());
    await phone.answer(knew);
  }
  assert.equal(await phone.card(), null, 'the round is over');
  for (const { name, position } of cards.reverse()) {
    await phone.press('Undo');
    const card = await phone.card();
    assert.deepEqual([card.name, card.position], [name, position]);
    assert.equal(card.answer, null, 'it is covered, so Undo stays in its place');
  }
  assert(await phone.button('Undo').isDisabled());
  await eventually(() => phone.answers(), {});
});

test('on a computer the keys do the same: Space shows, ← didn’t know, → knew it, Z undoes', async t => {
  const computer = await device(t, { computer: true, words: nouns(3) });
  await computer.go('Cards');
  await computer.go('Review');  // the button that was clicked must not take the keys
  const first = await computer.card();
  for (const key of ['ArrowRight', 'ArrowLeft', 'z']) await computer.key(key);
  assert.deepEqual(await computer.card(), first, 'the arrows do nothing while the answer is covered, and there is nothing to undo');
  await computer.key('Space');
  await computer.key('Space');
  const shown = await computer.card();
  assert(shown.name === first.name && shown.answer, 'Space only shows the answer, and never answers');
  await computer.key('ArrowLeft');
  await eventually(() => computer.answers(), { [first.name]: [false] });

  const second = await computer.card();
  await computer.key('Space');
  await computer.key('ArrowRight');
  await eventually(() => computer.answers(), { [first.name]: [false], [second.name]: [true] });
  await computer.key('z');
  await eventually(() => computer.answers(), { [first.name]: [false] });
  assert.equal((await computer.card()).name, second.name);
  await computer.key('Space');
  await computer.key('ArrowRight');
  await computer.press('Undo');
  await computer.key('Space');
  assert.equal((await computer.card()).name, second.name, 'Space doesn’t press the button that was clicked last');

  await computer.finish();
  await computer.key('Space');
  assert.equal(await computer.position(), '4 of 6', 'after the round, Space starts the next one');
  await computer.finish();
  await computer.reopen();
  for (const key of ['Space', 'ArrowRight', 'z']) await computer.key(key);
  assert.match(await computer.text(), /You knew 5 of 6/, 'with nothing left, the keys do nothing');
});

test('the second half of a double tap on “Show answer” is no answer', async t => {
  const phone = await device(t, { date: '2027-01-10T12:00+01:00', words: nouns(3) }), { name } = await phone.card();
  await phone.page.clock.pauseAt(new Date('2027-01-10T12:01+01:00'));  // so that it doesn't matter how fast this computer is
  for (const places of [[.25, .25], [.75, .75], [.5, .25], [.5, .75]]) {  // the second one is where “Didn’t know” comes, or “Knew it”
    const { x, y, width, height } = await phone.button('Show answer').boundingBox();
    for (const part of places) await phone.page.touchscreen.tap(x + width * part, y + height / 2);
    const card = await phone.card();
    assert.deepEqual([card.name, card.answer !== null, await phone.answers()], [name, true, {}]);
    await phone.reopen();
  }
  await phone.press('Show answer');
  await phone.wait(.4);
  await phone.press('Knew it');
  await eventually(() => phone.answers(), { [name]: [true] });
});

test('that is also so on a slow phone, which is still busy with the first tap when the second one comes', async t => {
  const phone = await device(t, { words: nouns(3) }), { x, y } = await phone.button('Show answer').boundingBox();
  await phone.page.evaluate(() => document.getElementById('show').addEventListener('click', () => { for (const end = performance.now() + 500; performance.now() < end;); }, { once: true }));
  const tap = async after => { await new Promise(next => setTimeout(next, after)); await phone.page.touchscreen.tap(x + 20, y + 20); };
  await Promise.all([tap(0), tap(100)]);
  assert.notEqual((await phone.card()).answer, null);
  assert.deepEqual(await phone.answers(), {});
});

test('a double tap next to a window only closes it', async t => {
  const phone = await device(t, { date: '2027-01-10T12:00+01:00', words: nouns(3) });
  await phone.answer(true);
  const answers = await phone.answers();
  await phone.page.clock.pauseAt(new Date('2027-01-10T12:01+01:00'));
  const { name } = await phone.card();
  for (const button of ['Undo', 'Didn’t know', 'Knew it']) {
    if (button !== 'Undo' && await phone.sees('Show answer')) await phone.tapCard();
    const { x, y, width, height } = await phone.button(button).boundingBox();
    await phone.wait(.4);
    await phone.press('Edit');
    for (let i = 0; i < 2; i++) await phone.page.touchscreen.tap(x + width / 2, y + height / 2);
    assert(!await phone.formIsOpen());
    assert.deepEqual([(await phone.card()).name, await phone.answers()], [name, answers], button);
  }
});

test('on a phone, a second tap at the left end of “Didn’t know” doesn’t undo the answer, and a later one does', async t => {
  const phone = await device(t, { date: '2027-01-10T12:00+01:00', words: nouns(3) }), { name } = await phone.card();
  await phone.page.clock.pauseAt(new Date('2027-01-10T12:01+01:00'));
  await phone.tapCard();
  await phone.wait(.4);
  const { x, y, height } = await phone.button('Didn’t know').boundingBox(), tap = () => phone.page.touchscreen.tap(x + 30, y + height / 2);
  await tap();
  await eventually(() => phone.answers(), { [name]: [false] });
  await phone.wait(.7);
  await tap();
  assert.deepEqual(await phone.answers(), { [name]: [false] });
  await phone.wait(1);
  await tap();
  await eventually(() => phone.answers(), {});
});

test('a double tap on “Knew it” counts once, and so do quick keys', async t => {
  for (const [computer, twice] of [
    [false, async (device, { x, y }) => { for (let i = 0; i < 2; i++) await device.page.touchscreen.tap(x + 20, y + 20); }],
    [true, async device => { for (const key of ['ArrowRight', 'ArrowRight', 'Space']) await device.key(key); }],
  ]) {
    const it = await device(t, { computer, words: nouns(45), reducedMotion: 'no-preference' }), { name } = await it.card();
    await it.reopen();
    await it.tapCard();
    await twice(it, await it.button('Knew it').boundingBox());
    await eventually(() => it.position(), '2 of 20');
    await eventually(() => it.answers(), { [name]: [true] });
  }
});

test('Undo leaves a word alone that was deleted after its answer', async t => {
  const words = nouns(3), computer = await device(t, { computer: true, words }), cards = [];
  for (let i = 0; i < 2; i++) {
    cards.push(await computer.card());
    await computer.answer(true);
  }
  const [gone, back] = cards.map(card => card.name);
  await computer.go('Cards');
  await computer.openWord(words.find(w => w.id === gone.split(' ')[0]).cs);
  await computer.press('Delete');
  const deleted = async () => (await computer.stored()).find(w => w.id === gone.split(' ')[0]);
  await eventually(async () => 'cs' in await deleted(), false);
  const before = await deleted();
  await computer.go('Review');
  await computer.key('z');
  await computer.key('z');
  assert.equal((await computer.card()).name, back);
  await eventually(() => computer.answers(), {});
  assert.equal((await computer.stored()).filter(w => w.cs).length, 2);
  assert.deepEqual(await deleted(), before);
});

// ---------- The day ----------

test('a day is 20 cards, and a button gives 20 more', async t => {
  const phone = await device(t, { words: bothWays(45) }), cards = await phone.finish();
  assert.equal(cards.length, 20);
  assert.equal(new Set(cards.map(card => card.name.split(' ')[0])).size, 20, 'no word comes twice');
  assert.equal(new Set(cards.map(card => card.direction)).size, 2, 'both directions are asked');
  assert.match(await phone.text(), /Done for today[^]*You knew 20 of 20\. More tomorrow\.\s+20 more cards/);
  await phone.reopen();
  assert.match(await phone.text(), /Done for today/);
  assert(!await phone.sees('Undo'), 'after opening the app again, there is nothing to undo');
  await phone.press('20 more cards');
  assert.equal(await phone.position(), '21 of 40');
});

test('a word that you delete during a round is not counted as an answer', async t => {
  const phone = await device(t, { words: nouns(45) });
  await phone.answer(true);
  await phone.press('Edit');
  await phone.press('Delete');
  assert.equal(await phone.position(), '2 of 20');
  await phone.finish();
  assert.match(await phone.text(), /Done for today[^]*You knew 20 of 20/);
});

test('closing the app in the middle of a round changes nothing', async t => {
  const phone = await device(t, { words: nouns(6) }), forgotten = await phone.card();
  await phone.answer(false);
  await phone.answer(true);
  const next = await phone.card();
  assert.equal(next.position, '3 of 6');
  await eventually(async () => Object.keys(await phone.answers()).length, 2);
  await phone.reopen();
  assert.deepEqual(await phone.card(), next);
  const rest = await phone.finish();
  assert.deepEqual([rest.length, rest.at(-1).name, rest.at(-1).position], [5, forgotten.name, 'Missed: 1 left']);
});

test('closing the app in the middle of an extra round changes nothing', async t => {
  const phone = await device(t, { words: nouns(45) });
  for (const [first, half] of [['21 of 40', '31 of 40'], ['41 of 60', '51 of 60']]) {  // two extra rounds on one day
    await phone.finish();
    await phone.press('20 more cards');
    await phone.reopen();
    assert.equal(await phone.position(), first, 'also before its first answer');
    const cards = [], forgotten = (await phone.card()).name;
    for (let i = 0; i < 10; i++) {
      cards.push(await phone.card());
      await phone.answer(i > 0);
    }
    const next = await phone.card(), left = await phone.left();
    assert.deepEqual([next.position, left], [half, 11], 'ten more, and the one that was forgotten');
    await phone.reopen();
    assert.deepEqual([await phone.card(), await phone.left()], [next, left]);
    const rest = await phone.finish();
    assert.deepEqual([rest.length, rest.at(-1).name], [11, forgotten]);
    assert.equal(new Set([...cards, ...rest].map(card => card.name.split(' ')[0])).size, 20, 'no word comes twice, apart from the forgotten one');
    await phone.reopen();
    assert.match(await phone.text(), /Done for today/);
  }
});

test('an extra round that was begun yesterday doesn’t count today, also when the app was closed', async t => {
  const phone = await device(t, { words: nouns(45), date: '2027-01-10T23:50+01:00' });
  await phone.finish();
  await phone.press('20 more cards');
  await phone.answer(true);
  await phone.setDate('2027-01-11T00:10+01:00');
  await phone.reopen();
  assert.equal(await phone.position(), '1 of 20');
  await phone.finish();
  assert.match(await phone.text(), /Done for today/);
});

test('two windows side by side don’t disturb each other’s round, and both are right after opening again', async t => {
  const one = await device(t, { computer: true, words: nouns(20) });
  await one.newDeck('Bones', { file: mochi(...nouns(8).map(w => `${w.cs}|${w.en}`)) });
  await one.cardsADay(5);
  await one.openDeck('Czech');
  await one.cardsADay(5);
  await one.go('Review');
  for (let i = 0; i < 2; i++) await one.answer(true);
  await one.stored();
  const two = await one.anotherWindow();
  await two.finish();
  await two.press('5 more cards');
  assert.equal(await two.position(), '6 of 10');
  for (let i = 0; i < 2; i++) await two.answer(true);
  await two.stored();
  // The first window doesn't know the answers from the second one yet. An extra round in another deck doesn't change that.
  await one.openDeck('Bones');
  await one.finish();
  await one.press('5 more cards');
  assert.deepEqual((await one.decks()).map(deck => deck.left), [3, 5]);
  await one.openDeck('Czech');
  assert.equal(await one.position(), '3 of 5');
  await one.finish();
  await one.press('5 more cards');
  assert.equal(await one.position(), '6 of 10');
  await one.reopen();
  await two.reopen();
  for (const window of [one, two]) assert.deepEqual((await window.decks()).map(deck => deck.left), [3, 5]);
});

test('a new day starts at midnight, also when the app stays open', async t => {
  const phone = await device(t, { words: nouns(45), date: '2027-01-10T23:50+01:00' });
  for (let i = 0; i < 3; i++) await phone.answer(true);
  await phone.tapCard();
  assert.equal(await phone.position(), '4 of 20');
  await phone.leave();
  await phone.setDate('2027-01-11T00:10+01:00');
  await phone.comeBack();
  await eventually(() => phone.position(), '1 of 20');
  assert.equal((await phone.card()).answer, null, 'an answer that was left showing is covered again');
  // The same with the app on the screen all the time: the first answer after midnight counts for the new day.
  await phone.tapCard();
  await phone.setDate('2027-01-12T00:10+01:00');
  await phone.answer(true);
  assert.equal(await phone.position(), '2 of 20');
  // An extra round ends at midnight too.
  await phone.finish();
  await phone.press('20 more cards');
  assert.equal(await phone.position(), '21 of 40');
  await phone.leave();
  await phone.setDate('2027-01-13T00:10+01:00');
  await phone.comeBack();
  await eventually(() => phone.position(), '1 of 20');
});

test('Undo just after midnight takes back the last answer, and the new day begins', async t => {
  const phone = await device(t, { words: nouns(45), date: '2027-01-10T23:50+01:00' }), first = (await phone.card()).name;
  await phone.answer(true);
  await phone.answer(true);
  await phone.tapCard();
  await phone.setDate('2027-01-11T00:10+01:00');
  await phone.key('z');
  await eventually(() => phone.answers(), { [first]: [true] });
  const { name, answer, position } = await phone.card();
  assert.deepEqual([answer, position], [null, '1 of 20']);
  await phone.answer(true);  // counts for the card that is on the screen
  await eventually(() => phone.answers(), { [first]: [true], [name]: [true] });
});

test('on a computer, a double click selects a word on the card', async t => {
  const computer = await device(t, { computer: true, words: nouns(3) });
  await computer.tapCard();
  await computer.page.locator('#reply strong').dblclick();
  assert.notEqual(await computer.page.evaluate(() => String(getSelection()).trim()), '');
});

test('when nothing is due, the app says when the next cards come', async t => {
  const phone = await device(t, { date: '2027-01-10T12:00+01:00', words: [word('a', 'ahoj', 'hi', { f: answered({ '2027-01-09': true }), r: answered({ '2027-01-10': true }) })] });
  assert.match(await phone.text(), /Next cards in 2 days/);
  assert(!await phone.sees('\\d+ more card'));
  await phone.setDate('2027-01-11T12:00+01:00');
  await phone.comeBack();
  await eventually(() => phone.text(), /Nothing to review today[^]*Next cards tomorrow/);
  await phone.setDate('2027-01-12T12:00+01:00');
  await phone.comeBack();
  await eventually(() => phone.position(), '1 of 1');
});

test('in a browser on an iPhone, a tip says to put the app on the Home Screen before the first deck', async t => {
  const where = standalone => ({ before: page => page.addInitScript(standalone => { navigator.standalone = standalone; }, standalone) });
  const browser = await device(t, where(false));
  assert.match(await browser.text(), /^\s*Make your first deck[^]*Want Fercards on your Home Screen\? Add it before you make a deck/);
  await browser.newDeck('Czech');
  assert.doesNotMatch(await browser.text(), /Home Screen/);

  for (const options of [where(true), { computer: true, ...where(false) }]) {
    const text = await (await device(t, options)).text();
    assert.match(text, /^\s*Make your first deck/);
    assert.doesNotMatch(text, /Home Screen/, 'not from the Home Screen, and not in Safari on a Mac');
  }
});

test('without decks, the app helps you to start', async t => {
  const phone = await device(t);
  await phone.press('New deck');
  await phone.nameDeck('Czech');
  await phone.press('Create');
  assert.match(await phone.text(), /Czech\s+No cards yet/);
  await phone.press('Add a card');
  await phone.fill({ cs: 'ahoj', en: 'hi' });
  await phone.inForm('Add');
  await phone.press('Close');
  assert.equal(await phone.position(), '1 of 1');
});
