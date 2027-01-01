// The voice that reads the Czech, and the sound for "Knew it". See helpers/ears.js for how a test can hear them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { GitHub } from './helpers/github.js';
import { answered, bothWays, card, deckFile, nouns, word } from './helpers/words.js';

const isCzech = card => card.direction.startsWith('Czech');  // the question is in Czech, and the answer in English
const czech = card => isCzech(card) ? card.question : card.answer;

// Answers cards until one with a Czech question is on the screen, or one with an English question.
async function untilQuestionIs(language, phone) {
  while (!(await phone.card()).direction.startsWith(language)) await phone.answer(false);
}

// ---------- The voice ----------

test('the Czech is read aloud once, as soon as it shows', async t => {
  const phone = await device(t, { words: bothWays(8) }), directions = new Set();
  for (let card; card = await phone.card(); await phone.answer(true)) {
    directions.add(card.direction);
    assert.deepEqual(await phone.heardAfterSound(), isCzech(card) ? [card.question] : []);
    await phone.tapCard();
    card = await phone.card();
    assert.deepEqual(await phone.heardAfterSound(), isCzech(card) ? [] : [card.answer]);
    await phone.go('Cards');
    await phone.go('Review');
    assert.deepEqual(await phone.heardAfterSound(), [], 'not again after a look at another screen');
  }
  assert.equal(directions.size, 2);
});

test('the speaker button is on the Czech side. It reads that again, and does nothing else', async t => {
  const phone = await device(t, { words: bothWays(8) });
  await untilQuestionIs('English', phone);
  assert(!await phone.sees('Hear the Czech'), 'it would give the answer away');
  await untilQuestionIs('Czech', phone);
  await phone.heard();
  const card = await phone.card();
  await phone.press('Hear the Czech');
  assert.deepEqual([await phone.heard(), await phone.card()], [[card.question], card]);
});

test('signs that aren’t words are not read', async t => {
  const texts = { '(na)psat': 'napsat', 'přítel(kyně)': 'přítelkyně', 'už (už ne)': 'už, už ne', 'no...': 'no', 'plavat, já plavu': 'plavat, já plavu', 'ten hrad\nta věž…': 'ten hrad, ta věž' };
  const phone = await device(t, { words: Object.keys(texts).map((cs, i) => word(`w${i}`, cs, `word ${i}`)) }), read = {};
  while (await phone.card()) {
    await phone.tapCard();
    const card = await phone.card();
    await eventually(async () => (read[czech(card)] ??= (await phone.heard())[0]) !== undefined, true);
    await phone.answer(true);
  }
  assert.deepEqual(read, texts);
});

test('only a Czech voice that is on the device itself is used, and the best one', async t => {
  const phone = await device(t, { words: nouns(3), voices: [] }), voice = (lang, voiceURI, localService = true) => ({ lang, voiceURI, localService });
  await phone.tapCard();
  const listen = async voices => {
    await phone.page.evaluate(voices => { window.giveVoices(voices); window.heard.length = 0; }, voices);
    await phone.press('Hear the Czech');
    return phone.page.evaluate(() => window.heard.at(-1)?.voice);
  };
  const english = voice('en-US', 'English'), online = voice('cs-CZ', 'online', false), plain = voice('cs_CZ', 'plain'), better = voice('cs-CZ', 'com.apple.voice.enhanced.cs-CZ.Zuzana');
  assert.equal(await listen([english]), undefined);
  assert.match(await phone.message(), /No working Czech voice/);
  assert.equal(await listen([english, online]), undefined);
  assert.equal(await listen([english, online, plain]), 'plain');
  assert.equal(await listen([english, online, plain, better]), better.voiceURI);
});

test('the voice stops when you leave the card', async t => {
  // Only English questions, so no other card is read by itself.
  const phone = await device(t, { date: '2027-01-10T12:00+01:00', words: nouns(3, { f: answered({ '2027-01-09': true }) }) });
  await phone.tapCard();
  for (const [leave, back] of [
    [() => phone.go('Cards'), () => phone.go('Review')],
    [() => phone.press('Edit'), () => phone.press('Close')],
    [() => phone.press('Didn’t know'), () => phone.tapCard()],
    [() => phone.key('z'), () => {}],
  ]) {
    await phone.heard();
    await phone.press('Hear the Czech');
    await leave();
    assert(await phone.page.evaluate(() => window.heard[0].stopped));
    await back();
  }
  assert.doesNotMatch(await phone.message(), /voice/, 'that is no problem to report');
});

test('Undo doesn’t read a card again', async t => {
  const phone = await device(t, { words: bothWays(8) });
  await untilQuestionIs('Czech', phone);
  const { name, question } = await phone.card();
  await phone.drag(-150);
  await phone.heard();
  await phone.press('Undo');
  assert.equal((await phone.card()).name, name);
  assert(!(await phone.heard()).includes(question));
});

test('a voice that fails says so', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.tapCard();
  await phone.page.evaluate(() => { window.voiceFails = true; });
  await phone.press('Hear the Czech');
  assert.match(await phone.message(), /No working Czech voice/);
});

test('a card that comes up behind the form is read when the form closes', async t => {
  const github = new GitHub(), phone = await device(t, { github, date: '2027-01-10T12:00+01:00' });
  const settings = { front: { value: 'cs', at: 1 } }, cards = nouns => deckFile({ id: 'czech', settings, cards: nouns });
  github.files['decks/czech.json'] = cards([]);
  await phone.connect();
  await phone.go('Review');
  await phone.press('Add a card');
  github.files['decks/czech.json'] = cards([card('a', 'ahoj', 'hi', { r: answered({ '2027-01-09': true }) })]);  // only the Czech question is due
  await phone.comeBack();
  await eventually(async () => (await phone.stored()).length, 1);
  assert.deepEqual(await phone.heard(), []);
  await phone.press('Close');
  await eventually(() => phone.heard(), ['ahoj']);
});

test('a card that comes back at once is read again', async t => {
  const phone = await device(t, { words: [word('a', 'ahoj', 'hi')] });
  for (let i = 0; i < 2; i++) {
    await phone.tapCard();
    await eventually(() => phone.heard(), ['ahoj']);
    await phone.answer(false);
  }
});

test('voices that load late: nothing is read in a wrong one, and the card is read once when they are there', async t => {
  const phone = await device(t, { words: bothWays(8), voices: [] }), give = voices => phone.page.evaluate(voices => window.giveVoices(voices), voices);
  await untilQuestionIs('Czech', phone);
  await phone.reopen();
  const { question } = await phone.card();
  assert.deepEqual(await phone.heard(), []);
  await give([{ lang: 'en-US', voiceURI: 'English', localService: true }]);
  assert.deepEqual(await phone.heard(), []);
  await give([{ lang: 'cs-CZ', voiceURI: 'Zuzana', localService: true }]);
  await phone.page.evaluate(() => window.finishReading());
  await give([{ lang: 'cs-CZ', voiceURI: 'Zuzana', localService: true }]);
  assert.deepEqual(await phone.heard(), [question]);
});

test('a device that never lists its voices still reads the card, from the first tap on', async t => {
  const phone = await device(t, { words: bothWays(8), voices: [] });
  await untilQuestionIs('Czech', phone);
  const { question } = await phone.card();
  await phone.reopen();
  assert.deepEqual(await phone.heard(), []);
  await phone.press('Menu');
  assert.deepEqual(await phone.page.evaluate(() => window.heard.map(({ text, voice }) => [text, voice])), [[question, 'cs-CZ']]);
});

test('an iPhone is silent until the first tap, wherever that is. Then the card is read, and later ones by themselves', async t => {
  const phone = await device(t, { words: bothWays(8), iphone: true });
  await untilQuestionIs('Czech', phone);
  const { question } = await phone.card();
  for (const tap of [() => phone.press('Show answer'), () => phone.press('Hear the Czech'), () => phone.press('Menu'), () => phone.key('Shift')]) {
    await phone.reopen();
    assert.deepEqual(await phone.heard(), []);
    await tap();
    assert.deepEqual(await phone.heard(), [question]);
  }
  // When there is nothing to read at the first tap, later cards still are, also after a swipe, which is no tap.
  await untilQuestionIs('English', phone);
  await phone.reopen();
  await phone.press('Menu');
  await phone.key('Escape');
  while (!isCzech(await phone.card())) await phone.drag(-150);
  await eventually(() => phone.heard(), [(await phone.card()).question]);
});

test('a device can read only after a tap on the speaker, so that music goes on until then', async t => {
  const phone = await device(t, { words: bothWays(8), iphone: true });
  await untilQuestionIs('Czech', phone);
  assert.equal(await phone.chooseReading('Off'), 'Off');
  await phone.reopen();
  const { question } = await phone.card(), voiceUsed = () => phone.page.evaluate(() => window.spoke);
  await phone.tapCard();
  await phone.answer(true);
  await phone.press('Undo');
  assert.deepEqual([await phone.heardAfterSound(), await voiceUsed()], [[], 0], 'also not an empty text');
  await phone.press('Hear the Czech');
  assert.deepEqual(await phone.heard(), [question]);
});

test('when a device reads by itself again, it starts with the card on the screen', async t => {
  const phone = await device(t, { words: bothWays(8), iphone: true });
  await untilQuestionIs('Czech', phone);
  assert.equal(await phone.chooseReading('Off'), 'Off');
  await phone.reopen();
  const { question } = await phone.card();
  assert.equal(await phone.chooseReading('On'), 'On');
  await eventually(() => phone.heard(), [question]);
});

test('switched on with nothing to read, a later card is still read, also after a swipe', async t => {
  const phone = await device(t, { words: bothWays(8), iphone: true });
  await untilQuestionIs('English', phone);
  assert.equal(await phone.chooseReading('Off'), 'Off');
  await phone.reopen();
  assert.equal(await phone.chooseReading('On'), 'On');
  while (!isCzech(await phone.card())) await phone.drag(-150);
  await eventually(() => phone.heard(), [(await phone.card()).question]);
});

test('a browser without a voice has no choice for it', async t => {
  const phone = await device(t, { words: nouns(3), before: page => page.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined })) });
  const noChoice = async () => {
    await phone.press('Menu');
    assert(await phone.sees('Settings'));
    assert.equal(await phone.page.getByRole('group', { name: 'Read aloud' }).count(), 0);
    await phone.key('Escape');
  };
  await noChoice();
  await phone.finish();
  await phone.press('3 more cards');
  await noChoice();
});

test('a choice that can’t be stored says so, and stays as it was', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  assert.equal(await phone.chooseReading('Off'), 'On');
  assert.match(await phone.message(), /Couldn’t save/);
});

// ---------- The sound ----------

const sounds = phone => phone.page.evaluate(() => window.sounds.splice(0).length > 0);

test('“Knew it” makes a sound and “Didn’t know” doesn’t, for buttons, keys and swipes', async t => {
  const phone = await device(t, { words: bothWays(8) }), computer = await device(t, { computer: true, words: bothWays(8) });
  await computer.tapCard();
  for (const [knew, answers] of [[true, [() => phone.answer(true), () => phone.drag(150)]], [false, [() => phone.answer(false), () => phone.drag(-150)]]]) {
    for (const answer of answers) {
      await sounds(phone);
      await answer();
      assert.equal(await sounds(phone), knew);
    }
  }
  await computer.key('ArrowRight');
  assert.equal(await sounds(computer), true);
  await computer.key('Space');
  await computer.key('ArrowLeft');
  assert.equal(await sounds(computer), false);
});

// Answers cards with "Knew it" until that brings up a Czech question.
async function knowUntilCzech(phone) {
  do {
    await phone.page.evaluate(() => { window.heard.length = window.sounds.length = 0; });
    await phone.answer(true);
  } while (!isCzech(await phone.card()));
}

test('the voice waits until the sound is over', async t => {
  const phone = await device(t, { words: nouns(12) });
  await knowUntilCzech(phone);
  await eventually(() => phone.page.evaluate(() => window.heard.length), 1);
  const [voice, sound] = await phone.page.evaluate(() => [window.heard[0].at, Math.max(...window.sounds)]);
  assert(voice > sound - 15 && voice < sound + 500, `the voice began ${voice - sound} ms after the sound`);
});

test('leaving the card during the sound keeps the voice silent', async t => {
  const phone = await device(t, { words: nouns(20) });
  for (;;) {
    await knowUntilCzech(phone);
    await phone.go('Cards');
    if (!(await phone.heard()).length) break;
    await phone.go('Review');  // on a slow computer the sound can be over before the screen changes, so try the next card
  }
  await phone.page.waitForTimeout(500);
  assert.deepEqual(await phone.heard(), []);
});

test('after switching apps or a phone call, the sound works again', async t => {
  const phone = await device(t, { words: bothWays(8) });
  await phone.answer(true);
  for (const interrupt of [async () => { await phone.leave(); await phone.comeBack(); }, () => phone.page.evaluate(() => window.phoneRings())]) {
    await interrupt();
    await sounds(phone);
    await phone.answer(true);
    assert(await sounds(phone));
  }
});

test('a sound that fails doesn’t get in the way of the answer', async t => {
  const phone = await device(t, { words: nouns(3), soundFails: true }), { name } = await phone.card();
  await phone.answer(true);
  await eventually(() => phone.answers(), { [name]: [true] });
});

// Whether an iPhone does what it is asked can only be tried on one.
test('from the first tap on, the sound and the voice ask to leave music from other apps playing', async t => {
  const phone = await device(t, { words: bothWays(8), iphone: true });
  for (let i = 0; i < 4; i++) await phone.answer(true);
  await phone.heardAfterSound();
  const asked = await phone.page.evaluate(() => window.asked);
  assert(asked.length > 1, `${asked.length}`);  // the sound and the voice
  assert.deepEqual([...new Set(asked)], ['ambient']);
});
