// Sync between devices, through files in a private repository on GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { GitHub } from './helpers/github.js';
import { answered, answersIn, card, deckFile, file, nouns, word } from './helpers/words.js';

const date = '2027-01-10T12:00+01:00';

test('two devices end up with the same words, whatever changed on each', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(4) }), computer = await device(t, { github, computer: true });
  assert.match(await phone.connect(), /^Connected to me\/words/);
  assert.match(await computer.connect({ repository: 'https://github.com/me/words' }), /^Connected to me\/words/);
  assert.deepEqual(await computer.stored(), await phone.stored());

  await phone.go('Cards');
  await phone.openWord('ten hrad');
  await phone.press('Delete');
  await phone.openWord('ta žába');
  await phone.fill({ en: 'toad' });
  await phone.press('Save');
  await computer.go('Review');
  const answered = (await computer.finish()).map(card => card.name);
  await phone.sync();
  await computer.sync();
  await phone.sync();

  const words = await phone.stored(), find = id => words.find(w => w.id === id);
  assert.deepEqual(await computer.stored(), words);
  assert(find('w0').deleted, 'also when the other device answered it since');
  assert.equal(find('w1').en, 'toad');
  assert.deepEqual(Object.keys(answersIn(words)), answered.filter(name => !name.startsWith('w0')).sort());
});

test('without news, nothing is written', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) }), computer = await device(t, { github, computer: true });
  await phone.connect();
  await computer.connect();
  assert.deepEqual(github.writes, ['decks/czech.json']);
  github.reads = [];
  for (const one of [phone, computer, phone]) await one.sync();
  assert.deepEqual([github.writes.length, github.reads], [1, []], 'and nothing is read again either');
});

test('answers go to GitHub by themselves, after a quiet moment', async t => {
  const github = new GitHub(), phone = await device(t, { github, date, words: nouns(5) });
  await phone.connect();
  await phone.go('Review');
  await phone.answer(true);
  await phone.wait(8);
  await phone.answer(true);
  await phone.wait(8);
  assert.deepEqual(answersIn(github.words), {}, 'not after every answer');
  await phone.wait(8);
  await eventually(() => answersIn(github.words), await phone.answers());
  assert.equal(github.writes.length, 2);
});

test('news from other devices comes in when the app opens, or when you come back to it', async t => {
  const github = new GitHub(), phone = await device(t, { github, date, words: nouns(5) });
  await phone.connect();
  github.answer('w1 f', true, '2027-01-09');
  await phone.reopen();
  await eventually(() => phone.answers(), { 'w1 f': [true] });
  github.answer('w2 r', false, '2027-01-09');
  await phone.leave();
  await phone.comeBack();
  await eventually(() => phone.answers(), { 'w1 f': [true], 'w2 r': [false] });
});

test('news that comes in during a round leaves the card on the screen, and Undo, alone', async t => {
  const github = new GitHub(), phone = await device(t, { github, date, words: nouns(45) });
  const comeBack = async () => { await phone.leave(); await phone.comeBack(); };
  await phone.connect();
  await phone.go('Review');
  const first = await phone.card();
  await phone.answer(false);
  await phone.tapCard();
  const card = await phone.card(), used = [first, card].map(c => c.name.split(' ')[0]), [other, another] = github.words.map(w => w.id).filter(id => !used.includes(id));
  github.answer(`${other} f`, true, '2027-01-10');
  await comeBack();
  await eventually(() => phone.position(), '3 of 20');
  assert.deepEqual([(await phone.card()).name, (await phone.card()).answer], [card.name, card.answer]);
  // Undo takes back what was answered here, and not what the other device did.
  await phone.press('Undo');
  assert.deepEqual([(await phone.card()).name, await phone.position()], [first.name, '2 of 20']);
  await phone.answer(true);
  assert.equal(await phone.position(), '3 of 20', 'it isn’t a missed card any more');
  // A card that was answered elsewhere leaves the screen.
  const next = await phone.card();
  await phone.tapCard();
  github.answer(next.name, true, '2027-01-10');
  github.answer(`${another} f`, true, '2027-01-10');
  await comeBack();
  await eventually(() => phone.position(), '5 of 20');
  assert.notEqual((await phone.card()).name, next.name);
  assert.equal((await phone.card()).answer, null);
});

test('news that comes in while the missed cards come back leaves the card on the screen too', async t => {
  const github = new GitHub(), phone = await device(t, { github, date, words: nouns(4) });
  await phone.connect();
  await phone.go('Review');
  for (let i = 0; i < 4; i++) await phone.answer(false);
  for (let i = 0; i < 4; i++) {
    const card = await phone.card();
    assert.equal(card.position, 'Missed: 4 left');
    github.change(find => { Object.assign(find('w0'), { note: `news ${i}`, changed: Date.now() + 1e9 }); });
    await phone.leave();
    await phone.comeBack();
    await eventually(async () => (await phone.stored())[0].note, `news ${i}`);
    assert.equal((await phone.card()).name, card.name);
    await phone.answer(false);
  }
});

test('an answer that is undone disappears from the other device too', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) }), computer = await device(t, { github, computer: true });
  await phone.connect();
  await phone.go('Review');
  await phone.answer(false);
  await phone.sync();
  await computer.connect();
  assert.equal(Object.keys(await computer.answers()).length, 1);
  await phone.go('Review');
  await phone.press('Undo');
  await phone.sync();
  await computer.sync();
  assert.deepEqual(await computer.answers(), {});
  const { length } = github.writes;
  await phone.sync();
  assert.equal(github.writes.length, length, 'and then both are quiet');
});

test('when two devices write at the same moment, both changes are kept', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(5) });
  await phone.connect();
  await phone.go('Review');
  const { name } = await phone.card(), other = ['w1 f', 'w2 f'].find(card => !name.startsWith(card.slice(0, 2)));
  await phone.answer(true);
  github.beforeWrite = () => github.answer(other, false, '2027-01-10');
  assert.match(await phone.sync(), /^Connected/);
  assert.deepEqual(answersIn(github.words), { [name]: [true], [other]: [false] });
  assert.deepEqual(await phone.answers(), answersIn(github.words));
});

test('a file on GitHub that can’t be read, such as one from a later version, is left alone', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) }), DECK = 'decks/czech.json';
  await phone.connect();
  for (const text of ['{ "app": "ferc', '{ "app": "fercards", "version": 2, "decks": [{ "id": "czech", "settings": {}, "cards": [{ "id": "a", "changed": 1, "de": "ja" }] }] }',
    '{ "app": "fercards", "version": 3, "decks": [] }']) {
    github.files[DECK] = text;
    assert.match(await phone.sync(), /^Sync failed for “Czech”/);
    assert.deepEqual([github.files[DECK], github.writes.length, (await phone.stored()).length], [text, 1, 3]);
  }
  assert.match(await phone.sync(), /newer version/);
});

test('connecting says what is wrong, and then nothing is sent or remembered', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(2) });
  assert.match(await phone.connect({ token: 'wrong' }), /no longer accepts the token/);
  assert.match(await phone.connect({ repository: 'me/other' }), /Repository not found/);
  github.private = false;
  assert.match(await phone.connect(), /public, so anyone could read your words/);
  assert.deepEqual(github.files, {});
  github.files['decks/cards.json'] = '{}';
  assert.match(await phone.connect(), /public, so anyone could read your words/);
  assert.equal(github.writes.length, 0);
  await phone.reopen();
  await phone.go('Settings');
  assert(await phone.sees('Connect') && !await phone.sees('Sync now'));
});

test('without a connection the app says so, and syncs later', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) });
  await phone.connect();
  github.online = false;
  await phone.go('Review');
  await phone.answer(true);
  assert.match(await phone.sync(), /^No connection. Your changes are safe on this device/);
  github.online = true;
  assert.match(await phone.sync(), /^Connected/);
  assert.deepEqual(answersIn(github.words), await phone.answers());
});

test('disconnecting during a sync stops it without a message', async t => {
  const github = new GitHub(), phone = await device(t, { github, date, words: nouns(3) }), handle = github.handle;
  await phone.connect();
  let go;
  github.handle = async route => { await new Promise(next => { go = next; }); return handle.call(github, route); };
  await phone.press('Sync now');
  await eventually(() => Boolean(go), true);
  await phone.press('Disconnect');
  github.handle = handle;
  go();
  await eventually(() => phone.sees('Connect'), true);
  await eventually(() => phone.text(), /^(?![^]*Syncing…)/);
  assert.doesNotMatch(await phone.text(), /Sync failed|Connected/);
});

test('after disconnecting, the words stay and nothing is sent any more', async t => {
  const github = new GitHub(), phone = await device(t, { github, date, words: nouns(3) });
  assert.match(await phone.connect(), /Connected to me\/words/);
  assert(!await phone.sees('Connect'));
  await phone.press('Disconnect');
  assert.doesNotMatch(await phone.text(), /Connected/);
  await phone.go('Review');
  await phone.answer(true);
  await phone.wait(60);
  await phone.reopen();
  await phone.go('Settings');
  assert(await phone.sees('Connect'));
  assert.equal((await phone.stored()).length, 3);
  assert.deepEqual([github.writes.length, answersIn(github.words)], [1, {}]);
});

// ---------- Settings ----------

test('settings go along, and different ones that were changed on two devices both stay', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) }), computer = await device(t, { github, computer: true });
  await phone.connect();
  await computer.connect();
  await phone.cardsADay(30);
  await computer.practise('Back first');
  await computer.sync();
  await phone.sync();
  await computer.sync();
  assert.deepEqual([await computer.chosenCardsADay(), await phone.practised()], ['30', 'Back first']);
  const { length } = github.writes;
  await phone.sync();
  assert.equal(github.writes.length, length);
});

test('two devices that had other settings before there were decks agree on one, and then are quiet', async t => {
  const github = new GitHub(), had = size => page => page.evaluate(size => localStorage.setItem('fercards-cards-a-day', size), size);
  const phone = await device(t, { github, words: nouns(3), before: had('10') }), computer = await device(t, { github, words: nouns(3), before: had('30') });
  await phone.connect();
  await computer.connect();
  await phone.sync();
  await computer.sync();
  assert.equal(await phone.chosenCardsADay(), await computer.chosenCardsADay());
  const { length } = github.writes;
  for (const one of [phone, computer]) await one.sync();
  assert.equal(github.writes.length, length);
});

// ---------- Several decks ----------

const french = (...cards) => deckFile({ id: 'french', settings: { name: { value: 'French', at: 1 } }, cards });

test('a deck that is damaged doesn’t stop the others', async t => {
  const github = new GitHub(), phone = await device(t, { github, date, words: nouns(3) });
  await phone.connect();
  github.files['decks/french.json'] = '{ "app": "ferc';
  github.answer('w1 f', true, '2027-01-09');
  await phone.go('Review');
  const { name } = await phone.card();
  await phone.answer(true);
  assert.match(await phone.sync(), /^Sync failed for “french”/);
  assert(name in answersIn(github.words) && 'w1 f' in await phone.answers());
  assert.equal(github.files['decks/french.json'], '{ "app": "ferc');
  // Another device can still connect.
  const computer = await device(t, { github, date, computer: true });
  assert.match(await computer.connect(), /^Sync failed for “french”/);
  assert(await computer.sees('Sync now'));
  assert.deepEqual(await computer.stored(), await phone.stored());
});

test('only the deck that changed is read, and decks with the same card stay apart', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) });
  await phone.connect();
  github.files['decks/french.json'] = french(card('w0', 'le château', 'castle'));
  github.reads = [];
  await phone.sync();
  assert.deepEqual([github.reads, github.writes.length], [['decks/french.json'], 1]);
  assert.deepEqual((await phone.cards()).filter(c => c.id === 'w0').map(c => c.front).sort(), ['le château', 'ten hrad']);
  await phone.go('Review');
  assert.equal(await phone.position(), '1 of 3');
});

test('a backup with more decks that was put on GitHub is left alone', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) }), settings = {}, cards = [];
  await phone.connect();
  const backup = deckFile({ id: 'czech', settings, cards }, { id: 'french', settings, cards });
  for (const path of ['decks/czech.json', 'fercards.json']) {
    const before = { ...github.files };
    github.files[path] = backup;
    assert.match(await phone.sync(), /^Sync failed for “Czech”. The file .* should have only this deck/);
    assert.equal(github.files[path], backup);
    github.files = before;
  }
});

test('a device without cards keeps the number of cards a day that it had', async t => {
  const github = new GitHub(), phone = await device(t, { github, before: page => page.evaluate(() => localStorage.setItem('fercards-cards-a-day', '30')) });
  github.files['decks/czech.json'] = deckFile({ id: 'czech', settings: { name: { value: 'Czech', at: 1 } }, cards: [card('a', 'ahoj', 'hi')] });
  await phone.connect();
  assert.equal(await phone.chosenCardsADay(), '30');
});

test('another file in that folder is ignored', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) });
  github.files['decks/notes.txt'] = 'hello';
  assert.match(await phone.connect(), /^Connected/);
  assert.deepEqual(github.writes, ['decks/czech.json']);
});

// ---------- Devices with an older version ----------

test('devices with an older version keep everything in step through the file that they know', async t => {
  const github = new GitHub(), old = nouns(4);
  github.old = file(old);
  const phone = await device(t, { github, date });
  assert.match(await phone.connect(), /^Connected/);
  assert.deepEqual([(await phone.stored()).length, github.words.length, github.writes], [4, 4, ['decks/czech.json']]);
  // An answer there comes in here, and goes to the other new devices.
  github.oldAnswer('w1 f', true, '2027-01-09');
  await phone.sync();
  assert.deepEqual([await phone.answers(), answersIn(github.words)], [{ 'w1 f': [true] }, { 'w1 f': [true] }]);
  // An answer and a new card here go there, in the older form and without settings.
  await phone.cardsADay(30);
  await phone.go('Cards');
  await phone.go('Add a card');
  await phone.fill({ cs: 'nový', en: 'new' });
  await phone.press('Save');
  await phone.press('Close');
  await phone.go('Review');
  const { name } = await phone.card();
  await phone.answer(false);
  await phone.sync();
  const there = JSON.parse(github.old);
  assert.deepEqual(Object.keys(there), ['app', 'version', 'words']);
  assert.equal(there.version, 1);
  assert(there.words.every(w => typeof w.cs === 'string' && typeof w.en === 'string' && !('front' in w)));
  assert(name in answersIn(there.words) && there.words.some(w => w.cs === 'nový'));
  // And then it is quiet.
  const { length } = github.writes;
  await phone.sync();
  assert.equal(github.writes.length, length);
});

test('a new device that gets the deck from its own file keeps quiet about the older one', async t => {
  const github = new GitHub();
  github.old = file([word('a', 'ahoj', 'hi', { f: answered({ '2027-01-01': true }) })]);
  const phone = await device(t, { github, date }), computer = await device(t, { github, date, computer: true });
  await phone.connect();
  await computer.connect();
  const { length } = github.writes;
  for (const one of [phone, computer, phone]) await one.sync();
  assert.equal(github.writes.length, length);
});
