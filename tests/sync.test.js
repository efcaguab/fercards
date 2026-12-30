// Sync between devices, through a file in a private repository on GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { GitHub } from './helpers/github.js';
import { answersIn, nouns } from './helpers/words.js';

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
  assert.equal(github.writes, 1);
  for (const one of [phone, computer, phone]) await one.sync();
  assert.equal(github.writes, 1);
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
  assert.equal(github.writes, 2);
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
  const { writes } = github;
  await phone.sync();
  assert.equal(github.writes, writes, 'and then both are quiet');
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

test('a list that is too long for the usual way of reading it comes in too', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(5) }), computer = await device(t, { github, computer: true });
  await phone.connect();
  github.big = true;
  await computer.connect();
  assert.deepEqual(await computer.stored(), await phone.stored());
});

test('a file on GitHub that can’t be read, such as one from a later version, is left alone', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) });
  await phone.connect();
  for (const text of ['{ "app": "ferc', '{ "app": "fercards", "words": [{ "id": "a", "changed": 1, "de": "ja", "en": "yes" }] }']) {
    github.text = text;
    assert.match(await phone.sync(), /^Sync failed/);
    assert.deepEqual([github.text, github.writes, (await phone.stored()).length], [text, 1, 3]);
  }
});

test('connecting says what is wrong, and then nothing is sent or remembered', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(2) });
  assert.match(await phone.connect({ token: 'wrong' }), /no longer accepts the token/);
  assert.match(await phone.connect({ repository: 'me/other' }), /Repository not found/);
  github.private = false;
  assert.match(await phone.connect(), /public, so anyone could read your words/);
  assert.equal(github.text, null);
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
  assert.deepEqual([github.writes, answersIn(github.words)], [1, {}]);
});
