// Archiving words, such as the ones that someone knows already.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { GitHub } from './helpers/github.js';
import { answered, card, deckFile, nouns, word } from './helpers/words.js';

const date = '2027-01-10T12:00+01:00';
const wordOf = card => card.name.split(' ')[0];
const archived = async phone => (await phone.stored()).filter(w => w.archived?.value).map(w => w.id).sort();
const archiveInForm = async (phone, text) => { await phone.openWord(text); await phone.inForm('Don’t ask again'); };
// Czech words, of which the last ones are archived, the first of them last.
const some = (left, gone) => nouns(left + gone).map((w, i) => i < left ? w : { ...w, archived: { value: true, at: 100 - i } });

test('new words can be archived one after the other, and others take their places', async t => {
  const phone = await device(t, { words: nouns(30) }), gone = [];
  for (let i = 0; i < 8; i++) {
    const card = await phone.card();
    assert.deepEqual([card.position, card.answer], ['1 of 20', null]);
    gone.push(wordOf(card));
    await phone.press('Don’t ask again');
    await eventually(() => archived(phone), [...gone].sort());
  }
  assert.equal(await phone.message(), 'Won’t be asked again');
  const rest = await phone.finish();
  assert.equal(rest.length, 20);
  assert(rest.every(card => !gone.includes(wordOf(card))));
  await phone.press('20 more cards');
  assert.deepEqual((await phone.finish()).filter(card => gone.includes(wordOf(card))), [], 'also not in the other direction');
});

test('Undo brings archived words back one by one, between the answers', async t => {
  const phone = await device(t, { words: nouns(30) }), names = [];
  const next = async act => { names.push((await phone.card()).name); await act(); };
  await next(() => phone.press('Don’t ask again'));
  await next(() => phone.answer(true));
  await next(async () => { await phone.tapCard(); await phone.press('Don’t ask again'); });
  await next(() => phone.press('Don’t ask again'));
  for (const [i, left] of [[3, 2], [2, 1], [1, 1], [0, 0]]) {
    await phone.press('Undo');
    assert.equal((await phone.card()).name, names[i]);
    assert.equal(await phone.message(), '');
    await eventually(async () => (await archived(phone)).length, left);
  }
  assert.deepEqual(await phone.answers(), {});
  assert.equal(await phone.position(), '1 of 20');
});

test('the button above the card is there while that direction is new, and the answers then say when the card comes back', async t => {
  const phone = await device(t, { date, words: [word('a', 'ahoj', 'hi', { f: answered({ '2027-01-01': true }) }), word('b', 'ano', 'yes', { from: 'me' })] });
  assert.equal(wordOf(await phone.card()), 'a');
  const answers = async () => { await phone.tapCard(); return Promise.all(['Didn’t know', 'Knew it'].map(name => phone.button(name).innerText())); };
  assert(!await phone.sees('Don’t ask again'));
  assert.deepEqual(await answers(), ['Didn’t know', 'Knew it']);
  await phone.answer(true);
  assert.equal(wordOf(await phone.card()), 'b');
  assert(await phone.sees('Don’t ask again'));
  assert.deepEqual(await answers(), ['Didn’t know\nAgain today', 'Knew it\nAgain in 3 days']);
  await phone.answer(false);
  assert.equal((await phone.card()).last, 'Didn’t know today');
  assert(!await phone.sees('Don’t ask again'));
  await phone.answer(true);
  await phone.press('2 more cards');
  assert.deepEqual([(await phone.card()).direction, (await phone.card()).last, await phone.sees('Don’t ask again')], ['English → Czech', 'New', true]);
});

test('a word with answers can be archived from its card, also when it was forgotten today', async t => {
  const phone = await device(t, { words: nouns(3) }), first = await phone.card();
  await phone.answer(false);
  await phone.answer(true);
  await phone.answer(true);
  assert.deepEqual([(await phone.card()).name, await phone.position()], [first.name, 'Missed: 1 left']);
  await phone.press('Edit');
  await phone.inForm('Don’t ask again');
  assert.match(await phone.message(), /^“.*” won’t be asked again$/);
  assert.match(await phone.text(), /Done for today[^]*You knew 2 of 3/);
  assert.equal(await phone.left(), 0);
});

test('archived words are behind a link in Cards, and can be brought back with their answers', async t => {
  const phone = await device(t, { date, words: [word('a', 'ahoj', 'hi', { from: 'me', f: answered({ '2027-01-01': true }) }), word('b', 'ano', 'yes', { f: answered({ '2027-01-10': true }), r: answered({ '2027-01-10': true }) })] });
  await phone.go('Cards');
  await archiveInForm(phone, 'ahoj');
  assert.deepEqual(await phone.list(), ['ano']);
  assert.match(await phone.text(), /^1 card\s+1 no longer asked$/m);
  await phone.go('History');
  assert.match(await phone.text(), /0 new\s+1 no longer asked/);
  assert.equal((await phone.numbers())['last 30 days'], '3', 'its answers still count');
  await phone.reopen();
  assert.match(await phone.text(), /Done for today/);
  await phone.go('Cards');
  await phone.press('1 no longer asked');
  assert.deepEqual(await phone.list(), ['ahoj']);
  await phone.openWord('ahoj');
  assert.match(await phone.form(), /Edit card[^]*Knew it 9 days ago\./);
  await phone.press('Close');
  await phone.press('Ask again: ahoj');
  assert.equal(await phone.message(), '“ahoj” will be asked again');
  assert.deepEqual(await archived(phone), []);
  assert.deepEqual(await phone.list(), ['ahoj', 'ano'], 'with none left, all cards show again');
  assert(!await phone.sees('\\d+ no longer asked'));
  await phone.go('Review');
  assert.equal((await phone.card()).name, 'a f');
});

test('the archived words show the last one first, and one can be brought back after the other', async t => {
  const phone = await device(t, { words: some(2, 3) }), names = nouns(5).map(w => w.cs);
  await phone.go('Cards');
  await phone.press('3 no longer asked');
  assert.deepEqual(await phone.list(), names.slice(2));
  await phone.press(`Ask again: ${names[3]}`);
  assert.deepEqual(await phone.list(), [names[2], names[4]]);
  await phone.press('Undo');
  assert.deepEqual((await phone.list()).sort(), names.slice(2).sort());
  for (const name of names.slice(2, 4)) await phone.press(`Ask again: ${name}`);
  assert.deepEqual(await phone.list(), [names[4]]);
  await phone.press('Back to cards');
  assert.deepEqual((await phone.list()).sort(), names.slice(0, 4).sort());
  await phone.press('1 no longer asked');
  await phone.go('Cards');
  assert.equal((await phone.list()).length, 4, 'the menu always opens the cards that are asked');
});

test('a search says how many archived words it finds', async t => {
  const phone = await device(t, { words: some(2, 3) }), gone = nouns(5)[4];
  await phone.go('Cards');
  await phone.search(gone.cs);
  assert.match(await phone.text(), /No matches\s+1 no longer asked/);
  await phone.press('1 no longer asked');
  assert.deepEqual(await phone.list(), [gone.cs]);
  assert.match(await phone.text(), /1 of 3 no longer asked/);
});

test('with a keyboard, the way to the archived words and back keeps its place', async t => {
  const computer = await device(t, { computer: true, words: some(2, 1) });
  await computer.go('Cards');
  await computer.button('1 no longer asked').focus();
  for (const list of [1, 2, 1]) {
    await computer.key('Enter');
    assert.equal((await computer.list()).length, list);
  }
});

test('with a keyboard, words can be brought back one after the other', async t => {
  const computer = await device(t, { computer: true, words: some(1, 4) });
  await computer.go('Cards');
  await computer.press('4 no longer asked');
  await computer.button('Ask again').nth(2).focus();
  for (const left of [3, 2, 1]) {
    await computer.key('Enter');
    assert.equal((await computer.list()).length, left);
  }
});

test('Undo in the message never covers an “Ask again”, or the last row', async t => {
  for (const width of [320, 390, 1200]) {
    const long = i => `to nejneobhospodařovávatelnější místo ${i}`;
    const phone = await device(t, { viewport: { width, height: 568 }, words: Array.from({ length: 30 }, (_, i) => word(`w${i}`, long(i), 'place', { archived: { value: true, at: 100 - i } })) });
    await phone.go('Cards');
    await phone.press(`Ask again: ${long(0)}`);
    const { boxes, wide } = await phone.page.evaluate(() => ({ boxes: ['#toast button', ...Array(29).keys()].map(i => (typeof i === 'string' ? document.querySelector(i) : document.querySelectorAll('.unarchive')[i]).getBoundingClientRect().toJSON()), wide: document.querySelector('#words').scrollWidth > innerWidth }));
    const [undo, ...others] = boxes;
    assert.deepEqual(others.filter(b => b.left < undo.right && b.right > undo.left && b.top < undo.bottom && b.bottom > undo.top), [], `${width}`);
    assert(!wide);
    const [last, message] = await phone.page.evaluate(() => { const words = document.querySelector('#words'); words.scrollTop = words.scrollHeight; return [document.querySelector('#rows li:last-child').getBoundingClientRect().bottom, document.querySelector('#toast').getBoundingClientRect().top]; });
    assert(last <= message, `${width}: ${last} is above ${message}`);
  }
});

test('archived words are not in “Most missed”', async t => {
  const phone = await device(t, { date, words: [word('a', 'ahoj', 'hi', { f: answered({ '2027-01-01': false, '2027-01-02': false }) }), word('b', 'ano', 'yes', { f: answered({ '2027-01-01': true }) }), word('c', 'ne', 'no')] });
  await phone.go('Cards');
  await phone.sort('Most missed');
  assert.deepEqual(await phone.list(), ['ahoj', 'ano', 'ne']);
  await archiveInForm(phone, 'ahoj');
  assert.deepEqual((await phone.rows()).map(({ cs, when }) => [cs, when.split(',')[0]]), [['ano', 'Missed 0 of the last 1'], ['ne', 'New']]);
});

test('Undo in the message takes archiving back, and typed changes are saved', async t => {
  const phone = await device(t, { words: nouns(2) });
  await phone.go('Cards');
  await phone.openWord('ten hrad');
  await phone.fill({ en: 'fortress' });
  await phone.inForm('Don’t ask again');
  await eventually(() => archived(phone), ['w0']);  // stored after the text
  await phone.press('Undo');
  assert.deepEqual(await archived(phone), []);
  assert.deepEqual((await phone.rows()).map(row => row.en), ['fortress', 'frog']);
  await phone.openWord('ten hrad');
  await phone.fill({ en: '' });
  await phone.inForm('Don’t ask again');
  assert.match(await phone.form(), /Fill in the front/);
});

test('Undo on the Review screen leaves alone what was archived or brought back in the list since', async t => {
  const phone = await device(t, { words: nouns(3) }), first = await phone.card();
  await phone.press('Don’t ask again');
  const second = await phone.card();
  await phone.answer(true);
  await phone.go('Cards');
  await phone.press('1 no longer asked');
  await phone.press('Ask again');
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
  await phone.press('Don’t ask again');
  assert(!await phone.sees('See the cards'));
  await phone.press('Don’t ask again');
  assert.match(await phone.text(), /Nothing to review today[^]*No cards are asked any more/);
  await phone.press('See the cards');
  assert.equal((await phone.list()).length, 2, 'without a link to press first');
  assert.match(await phone.text(), /^2 no longer asked$/m);
  await phone.press(`Ask again: ${(await phone.list())[0]}`);
  assert.equal((await phone.list()).length, 1, 'the other one still shows');
  await phone.press('Undo');
  await phone.go('Review');
  await phone.press('Undo last');
  assert(await phone.card());
});

test('with Tab and Space, a button after a round does what it says', async t => {
  const computer = await device(t, { computer: true, words: nouns(2) }), tabTo = async name => {
    for (let i = 0; i < 20 && !await computer.button(name).evaluate(el => el === document.activeElement); i++) await computer.key('Tab');
  };
  await computer.press('Don’t ask again');
  await computer.press('Don’t ask again');
  await tabTo('Undo last');
  await computer.key(' ');
  await eventually(async () => (await archived(computer)).length, 1);
  await computer.press('Don’t ask again');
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
  await computer.press('1 no longer asked');
  await computer.press('Ask again');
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
    await phone.inForm('Don’t ask again');
    await phone.go('Cards');
    assert.deepEqual(await outside(), []);
    await phone.press('1 no longer asked');
    assert.deepEqual(await outside(), []);
    await phone.openWord((await phone.list())[0]);
    assert.match(await phone.form(), /Ask again/);
    assert.deepEqual(await outside(), []);
  }
});
