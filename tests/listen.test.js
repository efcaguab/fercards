// “Listen first”: you hear a word that you knew the last time before you see it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { GitHub } from './helpers/github.js';
import { answered, asWords, card, deckFile, word } from './helpers/words.js';

const DATE = '2027-01-10T12:00+01:00';
const later = answered({ '2027-01-09': true }), known = answered({ '2026-12-20': true }), missed = answered({ '2026-12-20': true, '2026-12-28': false });
// A card that is due, with its question in Czech. The other direction isn't due.
const hrad = { f: known, r: later }, one = [word('a', 'ten hrad', 'castle', hrad)];

// A phone on the first card, after a tap somewhere, so that it can read.
async function listening(t, words = one, options) {
  const phone = await device(t, { date: DATE, words, ...options });
  await phone.chooseReading('Listen first');
  await phone.heard();
  await phone.reopen();
  await phone.key('Shift');
  return phone;
}
// The first card after opening the app shows its text, so this puts another one before it.
const englishFirst = { f: later, r: answered({ '2026-12-10': true }) };
const two = (more = hrad) => [word('first', 'první', 'first', { f: answered({ '2026-12-10': true }), r: later }), word('a', 'ten hrad', 'castle', more)];
async function second(t, more, options) {
  const phone = await listening(t, two(more), options);
  assert.equal((await phone.card()).question, 'první');
  await phone.answer(true);
  await phone.heardAfterSound();
  return phone;
}

test('at first a device only reads aloud. The choice is kept, and the same in every deck', async t => {
  const phone = await device(t, { date: DATE, words: two() });
  assert.equal(await phone.reading(), 'On');
  await phone.answer(true);
  assert.equal((await phone.card()).question, 'ten hrad');
  assert.equal(await phone.chooseReading('Listen first'), 'Listen first');
  assert.match(await phone.message(), /next card/);
  assert.equal((await phone.card()).question, 'ten hrad', 'what you have seen is not hidden');
  await phone.reopen();
  assert.equal(await phone.reading(), 'Listen first');
  await phone.newDeck('Bones');
  await phone.readAloud('front', 'Czech');
  assert.equal(await phone.reading(), 'Listen first');
});

test('the choice is only there when a deck is read aloud, and otherwise the voice isn’t used', async t => {
  for (const computer of [false, true]) {
    const it = await device(t, { computer, date: DATE, words: two() }), there = async () => /Listen first/.test(await it.menu());
    assert(await there());
    await it.readAloud('front');
    assert(!await there());
    await it.reopen();
    await it.tapCard();
    await it.key('Shift');
    assert.equal(await it.page.evaluate(() => window.spoke), 0, 'also not for an empty text, because that could stop music');
    await it.readAloud('back', 'Czech');
    assert(await there());
  }
});

test('a word that you knew is only heard. One tap shows it with its answer', async t => {
  const phone = await listening(t, two());
  await phone.answer(true);
  assert.deepEqual(await phone.heardAfterSound(), ['první', 'ten hrad']);
  assert(await phone.isHidden());
  assert.doesNotMatch(await phone.text(), /hrad|masculine|castle/);
  assert.equal(await phone.colour(), 'black');
  assert.deepEqual(await phone.strayColours(), []);
  await phone.tapCard();
  const { question, answer } = await phone.card();
  assert.deepEqual([question, answer, await phone.colour(), await phone.gender()], ['ten hrad', 'castle', 'blue', 'masculine']);
  assert.deepEqual(await phone.heard(), [], 'not read again');
});

test('“Show word” shows only the word, also with a double tap', async t => {
  const phone = await second(t);
  await phone.page.clock.pauseAt(new Date('2027-01-10T12:05+01:00'));
  const { x, y, width, height } = await phone.button('Show word').boundingBox();
  for (let i = 0; i < 2; i++) await phone.page.touchscreen.tap(x + width / 2, y + height / 2);
  let { question, answer } = await phone.card();
  assert.deepEqual([question, answer], ['ten hrad', null]);
  await phone.wait(.4);
  await phone.tapCard();
  assert.equal((await phone.card()).answer, 'castle');
});

test('the speaker reads it again, and moves while it does', async t => {
  const phone = await second(t, hrad, { reducedMotion: 'no-preference' });
  assert(await phone.speakerMoves());
  await phone.press('Hear the Czech');
  assert.deepEqual(await phone.heard(), ['ten hrad']);
  assert(await phone.isHidden());
  assert(await phone.speakerMoves(), 'the end of the first time doesn’t stop it');
  await phone.page.evaluate(() => window.finishReading());
  assert(!await phone.speakerMoves());
});

test('the late end of an earlier reading doesn’t stop the waves', async t => {
  const phone = await second(t, hrad, { reducedMotion: 'no-preference' });
  await phone.page.evaluate(() => { window.earlier = window.last; });
  await phone.press('Hear the Czech');
  await phone.page.evaluate(() => window.earlier.end());
  assert(await phone.speakerMoves());
});

test('a voice that stays silent without an error shows the word after a while', async t => {
  const phone = await listening(t, two());
  await phone.page.evaluate(() => { window.voiceSilent = true; });
  await phone.answer(true);
  await eventually(() => phone.isHidden(), true);
  await phone.wait(4);
  assert.equal((await phone.card()).question, 'ten hrad');
  const other = await second(t);  // and one that was read stays hidden
  await other.wait(4);
  assert(await other.isHidden());
});

test('a tap on “Show word” while the card slides away does nothing', async t => {
  const phone = await second(t, hrad, { reducedMotion: 'no-preference' });
  await phone.page.evaluate(() => {
    const word = document.querySelector('[data-word]');
    dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
    document.getElementById('knew').click();
    word.click();
  });
  await eventually(() => phone.card(), null);
});

test('a new or forgotten word shows its text, also when it comes back the same day', async t => {
  for (const f of [null, missed]) {
    const phone = await second(t, { f, r: later });
    assert.equal((await phone.card()).question, 'ten hrad');
  }
  const phone = await second(t);
  await phone.answer(false);
  assert.equal((await phone.card()).question, 'ten hrad');
});

test('an English question is not hidden, because it isn’t read', async t => {
  const phone = await second(t, { f: later, r: known });
  assert.equal((await phone.card()).question, 'castle');
});

test('a question on the back that is read can be hidden too', async t => {
  const phone = await listening(t, two({ f: later, r: known }), { voices: ['cs-CZ', 'en-US'].map(lang => ({ lang, voiceURI: lang, localService: true })) });
  await phone.readAloud('back', 'English');
  await phone.go('Review');
  await phone.answer(true);
  assert(await phone.isHidden());
  assert(await phone.sees('Hear the English'));
  await phone.tapCard();
  assert.deepEqual(((({ question, answer }) => [question, answer])(await phone.card())), ['castle', 'ten hrad']);
});

test('the first card after opening the app shows its text, because it may be silent', async t => {
  const phone = await listening(t, one, { iphone: true });
  assert.equal((await phone.card()).question, 'ten hrad');
});

test('without a voice the text shows, and also when the voice fails', async t => {
  const silent = await second(t, hrad, { voices: [] });
  assert.equal((await silent.card()).question, 'ten hrad');
  const phone = await listening(t, two());
  await phone.page.evaluate(() => { window.voiceFails = true; });
  await phone.answer(true);
  await eventually(async () => (await phone.card()).question, 'ten hrad');
});

test('a voice that fails after a tap on the speaker shows the word', async t => {
  const phone = await second(t);
  await phone.page.evaluate(() => { window.voiceFails = true; });
  await phone.press('Hear the Czech');
  assert.match(await phone.message(), /No working Czech voice/);
  assert.equal((await phone.card()).question, 'ten hrad');
});

test('choosing Off or On shows the word, and it stays', async t => {
  for (const how of ['Off', 'On']) {
    const phone = await second(t);
    await phone.chooseReading(how);
    assert.equal((await phone.card()).question, 'ten hrad');
    await phone.chooseReading('Listen first');
    assert.equal((await phone.card()).question, 'ten hrad');
  }
});

test('it stays hidden after a look at something else and after Undo, and is read again', async t => {
  const phone = await second(t);
  for (const look of [
    async () => { await phone.go('Cards'); await phone.go('Review'); },
    async () => { await phone.press('Edit'); await phone.press('Close'); },
    async () => { await phone.drag(150); await eventually(() => phone.card(), null); await phone.heard(); await phone.press('Undo'); },
  ]) {
    await phone.heard();
    await look();
    assert(await phone.isHidden());
    assert.deepEqual(await phone.heardAfterSound(), ['ten hrad']);
  }
});

test('by ear counts like any other answer, and the choice doesn’t sync', async t => {
  const github = new GitHub();
  github.files['decks/czech.json'] = deckFile({ id: 'czech', settings: { front: { value: 'cs', at: 1 } }, cards: [card('a', 'ten hrad', 'castle', hrad)] });
  const phone = await device(t, { date: DATE, github });
  await phone.connect();
  await phone.chooseReading('Listen first');
  await phone.sync();
  assert.doesNotMatch(github.files['decks/czech.json'], /listen/);
  await phone.go('Review');
  assert(await phone.isHidden());
  await phone.tapCard();
  await phone.answer(true);
  await phone.sync();
  assert.deepEqual(asWords(github.files['decks/czech.json'])[0].f.log.map(([, knew]) => knew), [1, 1]);
});

test('a word that comes up behind a window is hidden there too, and read when the window closes', async t => {
  const github = new GitHub(), phone = await device(t, { date: DATE, github }), settings = { front: { value: 'cs', at: 1 } };
  const files = cards => { github.files['decks/czech.json'] = deckFile({ id: 'czech', settings, cards }); };
  files([]);
  await phone.connect();
  await phone.chooseReading('Listen first');
  await phone.go('Review');
  await phone.press('Add a card');
  files([card('a', 'ten hrad', 'castle', hrad)]);
  await phone.comeBack();
  await eventually(() => phone.isHidden(), true);
  await phone.heard();
  await phone.press('Close');
  await eventually(() => phone.heard(), ['ten hrad']);
  assert(await phone.isHidden());
});

test('with Tab and Space you can press “Show word” and the speaker', async t => {
  const computer = await listening(t, two(), { computer: true });
  await computer.answer(true);
  await computer.heardAfterSound();
  const goTo = async name => { for (let i = 0; i < 40 && !await computer.button(name).evaluate(el => el === document.activeElement); i++) await computer.key('Tab'); };
  await goTo('Hear the Czech');
  await computer.key('Space');
  assert.deepEqual(await computer.heard(), ['ten hrad']);
  await goTo('Show word');
  await computer.key('Space');
  const { question, answer } = await computer.card();
  assert.deepEqual([question, answer], ['ten hrad', null]);
  assert.equal(await computer.page.evaluate(() => document.activeElement.id), 'question');
  await computer.key('Enter');  // as when the key is held down
  assert.equal((await computer.card()).answer, null);
  await computer.key('Space');
  assert.equal((await computer.card()).answer, 'castle');
});

test('an iPhone also reads a later card when the first one has no voice', async t => {
  const phone = await device(t, { date: DATE, iphone: true, words: two({ f: later, r: known }), voices: [{ lang: 'en-US', voiceURI: 'Samantha', localService: true }] });
  await phone.readAloud('back', 'English');
  await phone.chooseReading('Listen first');
  await phone.go('Review');
  await phone.reopen();
  await phone.press('Menu');
  await phone.page.touchscreen.tap(380, 700);  // beside the menu, because a key would let it speak too
  await phone.drag(150);
  await eventually(() => phone.isHidden(), true);
  assert.deepEqual(await phone.heardAfterSound(), ['castle']);
});

test('a device on which reading was switched off before there was a third choice stays silent', async t => {
  const phone = await device(t, { date: DATE, words: two() });
  await phone.page.evaluate(() => localStorage.setItem('fercards-read', 'speaker'));
  await phone.reopen();
  assert.equal(await phone.reading(), 'Off');
  await phone.tapCard();
  assert.equal(await phone.page.evaluate(() => window.spoke), 0);
});

test('from Off to Listen first, an iPhone can read the next card after a swipe', async t => {
  const phone = await device(t, { date: DATE, iphone: true, words: [word('first', 'první', 'first', englishFirst), word('a', 'ten hrad', 'castle', hrad)] });
  await phone.chooseReading('Off');
  await phone.reopen();
  await phone.chooseReading('Listen first');
  await phone.drag(150);
  await eventually(() => phone.isHidden(), true);
  assert.equal((await phone.heardAfterSound()).at(-1), 'ten hrad');
});

test('a choice stops the voice, and the same choice again does nothing', async t => {
  const phone = await second(t);
  await phone.press('Hear the Czech');
  const stopped = () => phone.page.evaluate(() => window.last.stopped);
  await phone.chooseReading('Listen first');
  assert.equal(await stopped(), false);
  assert(await phone.isHidden());
  await phone.chooseReading('Off');
  assert.equal(await stopped(), true);
});

test('a double tap on a choice doesn’t show the answer behind the menu', async t => {
  const phone = await second(t);
  await phone.page.clock.pauseAt(new Date('2027-01-10T12:05+01:00'));
  await phone.press('Menu');
  const { x, y, width, height } = await phone.button('Off').boundingBox();
  for (let i = 0; i < 2; i++) await phone.page.touchscreen.tap(x + width / 2, y + height / 2);
  assert(!await phone.menuIsOpen());
  const { question, answer } = await phone.card();
  assert.deepEqual([question, answer], ['ten hrad', null]);
});

test('on a computer, the arrow keys on the choice don’t answer, and it stays in sight with many decks', async t => {
  const computer = await device(t, { computer: true, date: DATE, words: two(), viewport: { width: 800, height: 600 } });
  for (const name of ['One', 'Two', 'Three']) await computer.newDeck(name);
  const { x, width } = await computer.button('Listen first').boundingBox();
  assert(x + width <= 800, `${x + width}`);
  await computer.openDeck('Czech');
  await computer.tapCard();
  const before = await computer.card();
  for (let i = 0; i < 40 && !await computer.button('On').last().evaluate(el => el === document.activeElement); i++) await computer.key('Tab');
  await computer.key('ArrowRight');
  assert.deepEqual(await computer.card(), before);
});

test('on an iPhone without a deck at first, a deck that comes later is read, also after a swipe', async t => {
  const phone = await device(t, { date: DATE, iphone: true });
  await phone.press('New deck');
  await phone.press('Close');
  await phone.importFile(deckFile({ id: 'czech', settings: { front: { value: 'cs', at: 1 } }, cards: [card('first', 'první', 'first', englishFirst), card('a', 'ten hrad', 'castle', hrad)] }));
  await phone.go('Review');
  assert.equal((await phone.card()).question, 'first');
  assert.deepEqual(await phone.heard(), []);
  await phone.drag(150);
  await eventually(() => phone.heard(), ['ten hrad']);
});

test('on an iPhone, a deck that is read aloud and comes by sync after the first tap is read at the next one', async t => {
  const github = new GitHub(), cards = [card('a', 'ten hrad', 'castle', hrad)];
  github.files['decks/animals.json'] = deckFile({ id: 'animals', settings: { name: { value: 'Animals', at: 1 } }, cards: [] });
  const phone = await device(t, { date: DATE, github, iphone: true });
  await phone.connect();
  await phone.go('Review');
  github.files['decks/animals.json'] = deckFile({ id: 'animals', settings: { name: { value: 'Animals', at: 1 }, front: { value: 'cs', at: 1 } }, cards });
  await phone.comeBack();
  await eventually(async () => (await phone.card())?.question, 'ten hrad');
  assert.deepEqual(await phone.heard(), []);
  await phone.press('Menu');
  await eventually(() => phone.heard(), ['ten hrad']);
});

test('on a computer with many decks, a tab that gets the focus is in sight', async t => {
  const computer = await device(t, { computer: true, date: DATE, words: two(), viewport: { width: 800, height: 600 } });
  for (let i = 0; i < 6; i++) await computer.newDeck(`Deck ${i}`);
  for (let i = 0; i < 40 && !await computer.button('History').evaluate(el => el === document.activeElement); i++) await computer.key('Tab');
  assert(await computer.button('History').evaluate(el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(x + width - 2, y + height / 2));
  }));
});
