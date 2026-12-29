// Choosing the language you learn, and the one you know.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { GitHub } from './helpers/github.js';
import { answered, day, file, nouns, word } from './helpers/words.js';
import { zip } from './helpers/zip.js';

const DATE = '2027-01-10T12:00+01:00';
const other = (id, texts, more) => { const { cs, en, ...rest } = word(id, '', '', more); return { ...rest, ...texts }; };
const spanish = [other('s1', { es: 'la casa', en: 'house' }), other('s2', { es: 'el perro', en: 'dog' })];
const voices = [['cs-CZ', 'Zuzana'], ['es-ES', 'Monica'], ['en-GB', 'Daniel']].map(([lang, voiceURI]) => ({ lang, voiceURI, localService: true }));

const review = (date, knew) => ({ '~:date': Date.parse(date), '~:remembered?': knew });
const mochi = zip({ 'data.json': JSON.stringify({ '~:decks': [{ '~:cards': [{
  '~:id': 'm1', '~:content': 'la casa\n---\nhouse', '~:reviews': [review('2026-01-05', true)], '~:reverse-reviews': [review('2026-01-07', false)],
}] }] }) });

test('it starts with Czech and English, and every word stays as it is after a look at another language', async t => {
  const phone = await device(t, { date: DATE, words: nouns(8) });
  await phone.answer(true);
  const before = await phone.stored(), card = await phone.card();
  await phone.go('Data');
  assert.deepEqual(await phone.languages(), ['Czech', 'English']);
  await phone.learn('Spanish');
  await phone.go('Words');
  assert.deepEqual(await phone.list(), []);
  await phone.go('Review');
  assert.match(await phone.text(), /No words yet[^]*8 words in other languages[^]*Spanish and English/);
  await phone.learn('Czech');
  await phone.go('Review');
  assert.deepEqual([await phone.stored(), await phone.card()], [before, card]);
});

test('a new language has its own words, round, numbers, colours and voice, also after opening the app again', async t => {
  const phone = await device(t, { date: DATE, voices, words: [...nouns(3), ...spanish] });
  assert.equal(await phone.position(), '1 of 3');
  await phone.answer(true);
  await phone.learn('Spanish');
  assert.match(await phone.text(), /You have 3 words in other languages/);
  await phone.reopen();
  await phone.go('Data');
  assert.deepEqual(await phone.languages(), ['Spanish', 'English']);
  await phone.go('Review');
  assert.equal(await phone.position(), '1 of 2');
  await phone.heard();
  const colours = { 'la casa': 'red', 'el perro': 'blue' };
  while (await phone.card()) {
    if (!(await phone.card()).answer) await phone.tapCard();
    const { question, answer, direction } = await phone.card(), text = direction === 'Spanish → English' ? question : answer;
    assert.equal(await phone.colour('czech'), colours[text]);
    await phone.press('Hear the Spanish');
    assert.equal(await phone.page.evaluate(() => window.heard.at(-1).voice), 'Monica');
    await phone.answer(true);
  }
  await phone.go('History');
  assert.equal((await phone.numbers())['reviews today'], '2');
  await phone.go('Add');
  await phone.fill({ Spanish: 'el gato', English: 'cat' });
  await phone.press('Save');
  await phone.press('Close');
  await phone.go('Words');
  assert.deepEqual(await phone.list(), ['la casa', 'el gato', 'el perro']);
  const added = (await phone.stored()).find(w => w.es === 'el gato');
  assert.deepEqual([added.en, 'cs' in added], ['cat', false]);
});

test('swapping the two languages keeps every answer with its direction, and reads the other side', async t => {
  const phone = await device(t, { date: DATE, voices, words: [word('a', 'ahoj', 'hi', { f: answered({ '2027-01-01': true }), r: answered({ '2027-01-09': true }) })] });
  const before = await phone.stored();
  await phone.learn('English');
  assert.deepEqual(await phone.languages(), ['English', 'Czech']);
  assert.deepEqual(await phone.stored(), before);
  await phone.go('Review');
  const { question, direction, last } = await phone.card();
  assert.deepEqual([question, direction, last], ['ahoj', 'Czech → English', 'Knew it 9 days ago']);
  await phone.heard();
  await phone.tapCard();
  await eventually(() => phone.heard(), ['hi']);
  await phone.know('English');
  assert.deepEqual(await phone.languages(), ['Czech', 'English']);
});

test('one direction stays the one from the language you learn, or to it', async t => {
  const phone = await device(t, { words: [...nouns(4), ...spanish] });
  await phone.practise('Only Czech → English');
  await phone.learn('Spanish');
  await phone.go('Review');
  assert.deepEqual([...new Set((await phone.finish()).map(card => card.direction))], ['Spanish → English']);
  await phone.practise('Only English → Spanish');
  await phone.learn('Czech');
  await phone.go('Review');
  assert.equal((await phone.card()).direction, 'English → Czech');
});

test('all languages are in the saved file and the sync, and a double is found in each', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: [...nouns(2), ...spanish] }), computer = await device(t, { github, computer: true });
  await phone.connect();
  await computer.connect();
  assert.deepEqual(await computer.stored(), await phone.stored());
  assert.equal(JSON.parse((await phone.saveFile()).text).words.length, 4);
  await phone.importFile(file([other('double', { es: 'La casa', en: 'house' })]));
  assert.equal((await phone.stored()).length, 4);
});

test('a Mochi export comes in as the chosen languages, with the history of each direction', async t => {
  const phone = await device(t);
  await phone.learn('Spanish');
  assert.match(await phone.text(), /Mochi export with Spanish on the front and English on the back/);
  await phone.importFile(mochi, 'export.mochi');
  const [w] = await phone.stored();
  assert.deepEqual([w.es, w.en], ['la casa', 'house']);
  await phone.go('Words');
  await phone.openWord('la casa');
  assert.match(await phone.form(), /English → Spanish\s+Forgot[^]*Spanish → English\s+Knew it/);
  assert.equal(w.r.log[0][0], day('2026-01-05'));
});

test('the same Mochi export under other languages leaves the first words alone, and devices agree about it', async t => {
  const github = new GitHub(), phone = await device(t, { github }), computer = await device(t, { github, computer: true });
  await phone.importFile(mochi, 'export.mochi');
  const [first] = await phone.stored();
  assert.deepEqual([first.id, first.cs], ['m1', 'la casa']);
  await phone.go('Words');
  await phone.openWord('la casa');
  await phone.press('Delete');
  await phone.learn('Spanish');
  assert.equal(await phone.importFile(mochi, 'export.mochi'), '1 word added, 0 updated.', 'also when the wrong one is deleted');
  await computer.importFile(mochi, 'export.mochi');
  await phone.connect();
  await computer.connect();
  await phone.sync();
  const { writes } = github;
  for (const one of [computer, phone]) await one.sync();
  assert.equal(github.writes, writes);
  assert.deepEqual(await computer.stored(), await phone.stored());
  const before = await phone.stored();
  await phone.importFile(mochi, 'export.mochi');
  assert.deepEqual(await phone.stored(), before);
});

test('under other languages, the answers of a word stay as they are', async t => {
  const phone = await device(t);
  await phone.importFile(mochi, 'export.mochi');
  const [first] = await phone.stored();
  for (const language of ['Spanish', 'English']) {
    await phone.learn(language);
    await phone.importFile(mochi, 'export.mochi');
    assert.deepEqual((await phone.stored()).find(w => w.id === 'm1'), first, language);
  }
});

test('robot voices are only used when there is no other', async t => {
  const voice = (lang, voiceURI) => ({ lang, voiceURI, localService: true });
  const robot = voice('es-ES', 'com.apple.eloquence.es-ES.Eddy'), mexican = voice('es-MX', 'com.apple.voice.compact.es-MX.Paulina'), right = voice('es-ES', 'com.apple.voice.compact.es-ES.Monica');
  const phone = await device(t, { words: spanish, voices: [] });
  await phone.learn('Spanish');
  await phone.go('Review');
  await phone.tapCard();
  const named = voice('es-ES', 'Flo (Spanish (Spain))');  // as in Chrome
  for (const [list, best] of [[[named, mexican], mexican], [[robot], robot], [[robot, mexican], mexican], [[robot, mexican, right], right]]) {
    await phone.page.evaluate(list => { window.giveVoices(list); window.heard.length = 0; }, list);
    await phone.press('Hear the Spanish');
    assert.equal(await phone.page.evaluate(() => window.heard.at(-1).voice), best.voiceURI);
  }
});
