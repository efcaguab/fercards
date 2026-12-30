// The settings of a deck, apart from the directions and the cards a day, which have their own files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { GitHub } from './helpers/github.js';
import { answered, nouns, word } from './helpers/words.js';

const voice = (lang, voiceURI = lang) => ({ lang, voiceURI, localService: true });
const said = phone => phone.page.evaluate(() => window.heard.splice(0).map(({ text, voice }) => [text, voice]));
const DATE = '2027-01-10T12:00+01:00';
const frontFirst = [word('a', 'ahoj', 'hi', { f: answered({ '2027-01-01': true }), r: answered({ '2027-01-09': true }) })];  // only one direction is due

test('each side is read when it shows, in its own language, and has its own speaker button', async t => {
  const phone = await device(t, { date: DATE, words: frontFirst, voices: [voice('cs-CZ'), voice('en-US')] });
  await phone.readAloud('back', 'English');
  assert.deepEqual((await said(phone)).at(-1), ['hi', 'en-US'], 'a choice can be heard at once');
  await phone.reopen();
  assert.deepEqual(await said(phone), [['ahoj', 'cs-CZ']]);
  await phone.tapCard();
  assert.deepEqual(await said(phone), [['hi', 'en-US']]);
  await phone.press('Hear the Czech');
  await phone.press('Hear the English');
  assert.deepEqual(await said(phone), [['ahoj', 'cs-CZ'], ['hi', 'en-US']]);
});

test('a side without a language is silent, and has no speaker and no colour', async t => {
  const phone = await device(t, { words: [word('a', 'ta žába', 'frog')] });
  await phone.readAloud('front');
  await phone.go('Review');
  await phone.heard();
  await phone.tapCard();
  assert.equal(await phone.colour('czech'), 'black');
  assert(!await phone.sees('Hear'));
  await phone.reopen();
  await phone.tapCard();
  assert.deepEqual(await phone.heard(), []);
});

test('the list has the languages that the device can read, and Czech also when it can’t', async t => {
  const phone = await device(t, { words: nouns(3), voices: [voice('es-ES'), voice('es-MX'), voice('en_GB'), { ...voice('fr-FR'), localService: false }] });
  await phone.go('Settings');
  const list = side => phone.page.getByLabel(`Read the ${side} aloud`).evaluate(select => [select.selectedOptions[0].text, ...[...select.options].map(option => option.text)]);
  assert.deepEqual(await list('front'), ['Czech', 'Don’t read', 'Czech', 'English', 'Spanish']);
  assert.deepEqual(await list('back'), ['Don’t read', 'Don’t read', 'Czech', 'English', 'Spanish']);
  await phone.page.evaluate(voices => window.giveVoices(voices), [voice('it-IT')]);
  assert.deepEqual(await list('back'), ['Don’t read', 'Don’t read', 'Czech', 'Italian']);
});

test('a normal voice from the usual country comes before others, and joke voices come last', async t => {
  const phone = await device(t, { words: nouns(3), voices: [voice('en-US', 'com.apple.speech.synthesis.voice.Bells'), voice('en-US', 'com.apple.eloquence.en-US.Rocko'), voice('en-GB', 'com.apple.voice.compact.en-GB.Daniel'), voice('en-US', 'com.apple.voice.compact.en-US.Samantha')] });
  await phone.readAloud('back', 'English');
  assert.match((await said(phone)).at(-1)[1], /Samantha/);
});

test('the deck can get another name, which shows on the card', async t => {
  const phone = await device(t, { words: nouns(3) }), name = phone.page.getByRole('textbox', { name: 'Name' });
  assert.equal((await phone.card()).deck, 'Czech');
  await phone.go('Settings');
  await name.fill(' Slovíčka <1> ');
  await name.press('Enter');
  await phone.go('Review');
  assert.equal((await phone.card()).deck, 'Slovíčka <1>');
  await phone.go('Settings');
  await name.fill('  ');
  await name.press('Tab');
  assert.equal(await name.inputValue(), 'Slovíčka <1>', 'a deck always has a name');
  await phone.reopen();
  assert.equal((await phone.card()).deck, 'Slovíčka <1>');
});

test('what was chosen before a deck had settings still counts', async t => {
  const phone = await device(t, { words: nouns(45), before: page => page.evaluate(() => {
    localStorage.setItem('fercards-direction', 'r');
    localStorage.setItem('fercards-cards-a-day', '10');
  }) });
  await phone.reopen();
  const cards = await phone.finish();
  assert.deepEqual([cards.length, cards.filter(card => card.name.endsWith('f')).length], [10, 0]);
  await phone.cardsADay(15);
  await phone.reopen();
  assert.equal(await phone.chosenCardsADay(), '15');
});

test('a deck that was stored before it had settings gets them', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.reopen();
  await phone.page.evaluate(() => new Promise(done => {
    const open = indexedDB.open('fercards-2');
    open.onsuccess = () => {
      const save = open.result.transaction('decks', 'readwrite');
      save.objectStore('decks').put({ id: 'czech' });
      save.oncomplete = () => { open.result.close(); done(); };
    };
  }));
  await phone.reopen();
  assert.equal((await phone.card()).deck, 'Czech');
  assert.equal((await phone.stored()).length, 3);
  await phone.tapCard();
  assert(await phone.sees('Hear the Czech'));
});

test('on an iPhone, the first tap reads the question, and also the answer if it shows that', async t => {
  const phone = await device(t, { date: DATE, words: frontFirst, iphone: true, voices: [voice('cs-CZ'), voice('en-US')] });
  await phone.readAloud('back', 'English');
  await phone.reopen();
  assert.deepEqual(await said(phone), []);
  await phone.press('Show answer');
  assert.deepEqual(await said(phone), [['ahoj', 'cs-CZ'], ['hi', 'en-US']]);
  // The speaker counts as reading too.
  await phone.reopen();
  await phone.press('Hear the Czech');
  await phone.press('Show answer');
  assert.deepEqual(await said(phone), [['ahoj', 'cs-CZ'], ['hi', 'en-US']]);
});

test('a side that can’t be read doesn’t interrupt the other one', async t => {
  const github = new GitHub(), phone = await device(t, { date: DATE, github, words: frontFirst, voices: [voice('en-US')] });
  await phone.connect();
  await phone.readAloud('back', 'English');
  await phone.go('Review');
  await phone.tapCard();
  await said(phone);
  await phone.press('Hear the English');
  github.change(find => Object.assign(find('a'), { note: 'news', changed: 5 }));
  await phone.comeBack();
  await eventually(async () => (await phone.card()).note, 'news');
  assert.deepEqual(await phone.page.evaluate(() => window.heard.map(({ text, stopped }) => [text, stopped])), [['hi', false]]);
});

test('news doesn’t interrupt a card that is being read, and both sides are read', async t => {
  const github = new GitHub(), phone = await device(t, { date: DATE, github, words: frontFirst, iphone: true, voices: [voice('cs-CZ'), voice('en-US')] });
  await phone.connect();
  await phone.readAloud('back', 'English');
  await phone.reopen();
  await phone.page.evaluate(() => { window.oneByOne = true; });
  await phone.press('Show answer');
  github.change(find => Object.assign(find('a'), { note: 'news', changed: 5 }));
  await phone.comeBack();
  await eventually(async () => (await phone.card()).note, 'news');
  await phone.page.evaluate(() => window.finishReading());
  assert.deepEqual(await phone.page.evaluate(() => window.heard.map(({ text, stopped }) => [text, stopped])), [['ahoj', false], ['hi', false]]);
});

test('a question that was not read yet is read after coming back from another screen', async t => {
  const phone = await device(t, { date: DATE, words: frontFirst, iphone: true });
  await phone.go('Cards');
  await phone.go('Review');
  assert.deepEqual((await said(phone)).map(([text]) => text), ['ahoj']);
});

test('settings that are changed in two windows both stay', async t => {
  const one = await device(t, { computer: true, words: nouns(45) });
  await one.reopen();
  await one.go('Settings');
  const two = await one.context.newPage();
  await two.goto(one.page.url());
  await two.evaluate(() => document.querySelector('nav [data-tab="settings"]').click());
  await two.getByLabel('Practise').selectOption('Back first');
  await one.page.getByLabel('Cards a day').selectOption('10');
  await two.close();
  await one.reopen();
  const cards = await one.finish();
  assert.deepEqual([cards.length, cards.filter(card => card.name.endsWith('f')).length], [10, 0]);
});

test('a setting is kept when the app closes right after it', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.reopen();
  await phone.cardsADay(5);
  await phone.reload();
  assert.equal(await phone.chosenCardsADay(), '5');
});

test('a long name leaves room for when the card was seen last', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.go('Settings');
  await phone.page.getByRole('textbox', { name: 'Name' }).fill('Vocabulary from the evening course, the second book and all of its extras');
  await phone.go('Review');
  await eventually(async () => (await phone.card()).deck, /^Vocabulary/);
  const [name, last] = await Promise.all(['#direction', '#last'].map(id => phone.page.locator(id).boundingBox()));
  assert(name.x + name.width <= last.x && last.x + last.width <= 390);
});
