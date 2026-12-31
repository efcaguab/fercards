// Archiving words, such as the ones that someone knows already.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { GitHub } from './helpers/github.js';
import { answered, card, deckFile, nouns, word } from './helpers/words.js';

const date = '2027-01-10T12:00+01:00';
const wordOf = card => card.name.split(' ')[0];
const archived = async phone => (await phone.stored()).filter(w => w.archived?.value).map(w => w.id).sort();
const archiveInForm = async (phone, text, button = 'Archive') => { await phone.openWord(text); await phone.inForm(button); };

test('new words can be archived one after the other, and others take their places', async t => {
  const phone = await device(t, { words: nouns(30) }), gone = [];
  for (let i = 0; i < 8; i++) {
    const card = await phone.card();
    assert.deepEqual([card.position, card.answer], ['1 of 20', null]);
    gone.push(wordOf(card));
    await phone.press('Archive');
    await eventually(() => archived(phone), [...gone].sort());
  }
  assert.equal(await phone.message(), 'Archived. It won’t be asked again.');
  const rest = await phone.finish();
  assert.equal(rest.length, 20);
  assert(rest.every(card => !gone.includes(wordOf(card))));
  await phone.press('20 more cards');
  assert.deepEqual((await phone.finish()).filter(card => gone.includes(wordOf(card))), [], 'also not in the other direction');
});

test('Undo brings archived words back one by one, between the answers', async t => {
  const phone = await device(t, { words: nouns(30) }), names = [];
  const next = async act => { names.push((await phone.card()).name); await act(); };
  await next(() => phone.press('Archive'));
  await next(() => phone.answer(true));
  await next(async () => { await phone.tapCard(); await phone.press('Archive'); });
  await next(() => phone.press('Archive'));
  for (const [i, left] of [[3, 2], [2, 1], [1, 1], [0, 0]]) {
    await phone.press('Undo');
    assert.equal((await phone.card()).name, names[i]);
    assert.equal(await phone.message(), '');
    await eventually(async () => (await archived(phone)).length, left);
  }
  assert.deepEqual(await phone.answers(), {});
  assert.equal(await phone.position(), '1 of 20');
});

test('the button above the card is only there for words without answers', async t => {
  const phone = await device(t, { date, words: [word('a', 'ahoj', 'hi', { f: answered({ '2027-01-01': true }) }), word('b', 'ano', 'yes')] });
  assert.equal(wordOf(await phone.card()), 'a');
  assert(!await phone.sees('Archive'));
  await phone.answer(true);
  assert.equal(wordOf(await phone.card()), 'b');
  assert(await phone.sees('Archive'));
});

test('a word with answers can be archived from its card, also when it was forgotten today', async t => {
  const phone = await device(t, { words: nouns(3) }), first = await phone.card();
  await phone.answer(false);
  await phone.answer(true);
  await phone.answer(true);
  assert.deepEqual([(await phone.card()).name, await phone.position()], [first.name, 'Missed: 1 left']);
  await phone.press('Edit');
  await phone.inForm('Archive');
  assert.match(await phone.message(), /^Archived “.*”\. It won’t be asked again\.$/);
  assert.match(await phone.text(), /Done for today[^]*You knew 2 and forgot 1 today/);
  assert.equal(await phone.left(), 0);
});

test('an archived word stays in the list, and can be brought back with its answers', async t => {
  const phone = await device(t, { date, words: [word('a', 'ahoj', 'hi', { from: 'me', f: answered({ '2027-01-01': true }) }), word('b', 'ano', 'yes', { f: answered({ '2027-01-10': true }), r: answered({ '2027-01-10': true }) })] });
  await phone.go('Cards');
  await archiveInForm(phone, 'ahoj');
  assert.deepEqual((await phone.rows()).map(row => row.when.split(',')[0]), ['Archived', 'Last reviewed today']);
  assert.match(await phone.text(), /2 cards, 1 archived/);
  await phone.sort('due');
  assert.deepEqual(await phone.list(), ['ano', 'ahoj']);
  await phone.go('History');
  assert.match(await phone.text(), /0 not reviewed yet\s+1 archived/);
  assert.equal((await phone.numbers())['reviews in 30 days'], '3', 'its answers still count');
  await phone.reopen();
  assert.match(await phone.text(), /Done for today/);
  await phone.go('Cards');
  await phone.openWord('ahoj');
  assert.match(await phone.form(), /Archived card[^]*not asked now/);
  await phone.inForm('Unarchive');
  assert.equal(await phone.message(), '“ahoj” will be asked again');
  assert.deepEqual(await archived(phone), []);
  await phone.go('Review');
  assert.equal((await phone.card()).name, 'a f');
});

test('archived words come last in “Most missed”', async t => {
  const phone = await device(t, { date, words: [word('a', 'ahoj', 'hi', { f: answered({ '2027-01-01': false, '2027-01-02': false }) }), word('b', 'ano', 'yes', { f: answered({ '2027-01-01': true }) }), word('c', 'ne', 'no')] });
  await phone.go('Cards');
  await phone.sort('Most missed');
  assert.deepEqual(await phone.list(), ['ahoj', 'ano', 'ne']);
  await archiveInForm(phone, 'ahoj');
  assert.deepEqual((await phone.rows()).map(({ cs, when }) => [cs, when.split(',')[0]]), [['ano', 'Missed 0 of the last 1'], ['ne', 'Not reviewed yet'], ['ahoj', 'Archived']]);
});

test('Undo in the message takes archiving back, and typed changes are saved', async t => {
  const phone = await device(t, { words: nouns(2) });
  await phone.go('Cards');
  await phone.openWord('ten hrad');
  await phone.fill({ en: 'fortress' });
  await phone.inForm('Archive');
  await eventually(() => archived(phone), ['w0']);  // stored after the text
  await phone.press('Undo');
  assert.deepEqual(await archived(phone), []);
  assert.deepEqual((await phone.rows()).map(row => row.en), ['fortress', 'frog']);
  await phone.openWord('ten hrad');
  await phone.fill({ en: '' });
  await phone.inForm('Archive');
  assert.match(await phone.form(), /Fill in both/);
});

test('Undo on the Review screen leaves alone what was archived or brought back in the list since', async t => {
  const phone = await device(t, { words: nouns(3) }), first = await phone.card();
  await phone.press('Archive');
  const second = await phone.card();
  await phone.answer(true);
  await phone.go('Cards');
  await archiveInForm(phone, first.direction.startsWith('Czech') ? first.question : (await phone.stored()).find(w => w.id === wordOf(first)).cs, 'Unarchive');
  await phone.go('Review');
  await phone.key('z');  // the message has an Undo too
  assert.equal((await phone.card()).name, second.name);
  await phone.key('z');
  assert.equal((await phone.card()).name, second.name, 'nothing is left to take back');
  assert.deepEqual(await archived(phone), []);
});

test('Undo on the Review screen leaves the message about a deleted card, with its own Undo', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.answer(true);
  await phone.press('Edit');
  await phone.inForm('Delete');
  await phone.key('z');
  assert.match(await phone.message(), /^Deleted/);
});

test('when all cards are archived, the app says so, and shows the way to them', async t => {
  const phone = await device(t, { words: nouns(2) });
  await phone.press('Archive');
  assert(!await phone.sees('See the cards'));
  await phone.press('Archive');
  assert.match(await phone.text(), /Nothing due[^]*All cards in this deck are archived/);
  await phone.press('See the cards');
  assert.deepEqual((await phone.rows()).map(row => row.when), ['Archived', 'Archived']);
  await phone.go('Review');
  await phone.press('Undo last');
  assert(await phone.card());
});

test('with Tab and Space, a button after a round does what it says', async t => {
  const computer = await device(t, { computer: true, words: nouns(2) }), tabTo = async name => {
    for (let i = 0; i < 20 && !await computer.button(name).evaluate(el => el === document.activeElement); i++) await computer.key('Tab');
  };
  await computer.press('Archive');
  await computer.press('Archive');
  await tabTo('Undo last');
  await computer.key(' ');
  await eventually(async () => (await archived(computer)).length, 1);
  await computer.press('Archive');
  await tabTo('See the cards');
  await computer.key(' ');
  assert.equal(await computer.openScreen(), 'Cards');
});

test('archiving syncs, and a change of the text on another device doesn’t undo it', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) }), computer = await device(t, { github, computer: true });
  await phone.connect();
  await computer.connect();
  await phone.go('Cards');
  await archiveInForm(phone, 'ta žába');
  await computer.go('Cards');
  await computer.openWord('ta žába');
  await computer.fill({ en: 'toad' });
  await computer.press('Save');
  for (const one of [phone, computer, phone]) await one.sync();
  assert.deepEqual(await phone.stored(), await computer.stored());
  assert.deepEqual([await archived(computer), (await phone.stored()).find(w => w.id === 'w1').en], [['w1'], 'toad']);
  await computer.go('Cards');
  await archiveInForm(computer, 'ta žába', 'Unarchive');
  for (const one of [computer, phone]) await one.sync();
  assert.deepEqual(await archived(phone), []);
  const writes = github.writes.length;
  for (const one of [computer, phone]) await one.sync();
  assert.equal(github.writes.length, writes, 'and then it is quiet');
});

test('a file keeps what is archived, and a damaged mark is refused', async t => {
  const phone = await device(t, { words: nouns(2) }), other = await device(t);
  await phone.go('Cards');
  await archiveInForm(phone, 'ten hrad');
  await other.importFile((await phone.saveFile()).text);
  assert.deepEqual(await archived(other), ['w0']);
  const file = deckFile({ id: 'x', settings: {}, cards: [card('a', 'x', 'y', { archived: { value: 'yes', at: 1 } })] });
  assert.match(await other.importFile(file), /damaged/);
});

test('the buttons fit on the smallest phones', async t => {
  for (const width of [320, 360, 375, 390]) {
    const phone = await device(t, { words: nouns(150), viewport: { width, height: 568 } });
    await phone.cardsADay(100);
    await phone.go('Review');
    const outside = () => phone.page.evaluate(() => [...document.querySelectorAll('button')].filter(b => b.checkVisibility()).filter(b => {
      const parent = (b.closest('dialog') ?? document.body).getBoundingClientRect(), box = b.getBoundingClientRect();
      return box.left < parent.left || box.right > parent.right || b.scrollWidth > b.clientWidth + 1;
    }).map(b => b.textContent));
    assert.deepEqual(await outside(), []);
    await phone.press('Edit');
    assert.deepEqual(await outside(), []);
    await phone.inForm('Archive');
    await phone.go('Cards');
    await phone.openWord('Archived');
    assert.match(await phone.form(), /Unarchive/);
    assert.deepEqual(await outside(), []);
  }
});
