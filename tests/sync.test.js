// Sync between devices, through files in a private repository on GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { GitHub } from './helpers/github.js';
import { answered, answersIn, card, deckFile, file, nouns, word } from './helpers/words.js';
import { zip } from './helpers/zip.js';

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

test('a card that is deleted on another device while its window is open stays, if you save or archive it', async t => {
  for (const [button, english, archived] of [['Save', 'hound', undefined], ['Archive', 'dog', true]]) {
    const github = new GitHub(), words = [word('a', 'pes', 'dog', { f: answered({ '2027-01-09': true }) }), word('b', 'les', 'forest')];
    const phone = await device(t, { github, date, words }), computer = await device(t, { github, date: '2027-01-10T12:10+01:00', computer: true });  // its clock is ahead
    const dog = async it => (await it.stored()).find(w => w.id === 'a');
    await phone.connect();
    await computer.connect();
    await phone.go('Cards');
    await phone.openWord('pes');
    if (button === 'Save') await phone.fill({ en: english });
    await computer.go('Cards');
    await computer.openWord('pes');
    await computer.inForm('Delete');
    await computer.sync();
    await phone.leave();
    await phone.comeBack();
    await eventually(async () => (await dog(phone)).deleted, true);
    await phone.inForm(button);
    assert.deepEqual(await phone.list(), ['les', 'pes'], button);
    await phone.sync();
    await computer.sync();
    const { en, f, archived: choice } = await dog(computer);
    assert.deepEqual([en, f.log.length, choice?.value], [english, 1, archived], `${button}, also on the other device`);
    // Deleting it here counts too, although the clock here is behind.
    await phone.go('Cards');
    await phone.openWord('pes');
    await phone.inForm('Delete');
    await phone.sync();
    await computer.sync();
    for (const it of [phone, computer]) assert.equal((await dog(it)).deleted, true);
    await phone.go('Cards');
    assert.deepEqual(await phone.list(), ['les']);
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

test('the steps to connect are folded away until you want them', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(2), viewport: { width: 320, height: 568 } });
  await phone.go('Settings');
  assert.match(await phone.text(), /Sync between your devices\s+Keeps your phone and computer the same. It needs a free GitHub account/);
  assert.doesNotMatch(await phone.text(), /Create a token/);
  await phone.press('Set it up');
  assert.match(await phone.text(), /Create a private repository[^]*Create a token/);
  await phone.connect({ token: 'wrong' });
  assert.match(await phone.text(), /Create a token/, 'they stay open when something is wrong');
  assert(await phone.isInSight('Sync between your devices'), 'also on a small phone, you see what the app says about it');
  assert.match(await phone.connect(), /^Connected/);
  assert.doesNotMatch(await phone.text(), /Create a token|It needs a free GitHub account/);
  await phone.press('Disconnect');
  assert.doesNotMatch(await phone.text(), /Create a token/);
});

test('connecting says what is wrong, and then nothing is sent or remembered', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(2) });
  assert.match(await phone.connect({ token: 'wrong' }), /no longer accepts the token/);
  assert.match(await phone.connect({ repository: 'me/other' }), /Repository not found/);
  github.private = false;
  assert.match(await phone.connect(), /public, so anyone could read your cards/);
  assert.deepEqual(github.files, {});
  github.files['decks/cards.json'] = '{}';
  assert.match(await phone.connect(), /public, so anyone could read your cards/);
  assert.equal(github.writes.length, 0);
  await phone.reopen();
  await phone.go('Settings');
  assert(await phone.sees('Set it up') && !await phone.sees('Sync now'));
});

test('when the token has expired, every screen has a sign, and a new one goes on where it was', async t => {
  const github = new GitHub(), phone = await device(t, { github, date, words: nouns(3) });
  await phone.connect();
  assert.doesNotMatch(await phone.text(), /Create a token/);
  github.token = 'new';
  await phone.go('Review');
  assert(!await phone.hasDot());
  const { name } = await phone.card();
  await phone.answer(true);
  await phone.comeBack();
  await eventually(() => phone.hasDot(), true);
  for (const screen of ['Cards', 'History']) {
    await phone.go(screen);
    assert(await phone.hasDot(), screen);
  }
  assert.match(await phone.menu(), /Settings\s+Sync has stopped/);

  // Settings opens there, and only asks for the token.
  await phone.go('Settings');
  assert(await phone.isInSight('Sync has stopped'));
  assert.match(await phone.text(), /Sync has stopped\s+GitHub no longer accepts the token. It may have expired. Make a new one and paste it below. The last sync was on 10 Jan 2027/);
  assert.doesNotMatch(await phone.text(), /Create a private repository/);
  assert.match(await phone.connect({ repository: '', token: 'wrong' }), /no longer accepts/);
  assert.match(await phone.connect({ repository: '', token: 'new' }), /^Connected to me\/words/);
  assert(!await phone.hasDot());
  assert.doesNotMatch(await phone.menu(), /stopped/);
  assert.deepEqual(answersIn(github.words), { [name]: [true] });
});

test('a sync has only stopped when GitHub refuses', async t => {
  const github = new GitHub(), computer = await device(t, { github, computer: true, words: nouns(3) });
  github.limited = true;
  assert.equal(await computer.connect(), 'GitHub asks to wait for a while. Try again later.');
  github.limited = false;
  await computer.connect({ token: 'wrong' });
  assert(!await computer.hasDot(), 'it hasn’t started yet');
  assert.match(await computer.text(), /Create a private repository/);
  await computer.connect();
  github.online = false;
  assert.match(await computer.sync(), /^No connection/);
  assert(!await computer.hasDot(), 'it goes on by itself');
  github.online = github.limited = true;
  assert.match(await computer.sync(), /^GitHub asks to wait for a while. Your changes are safe on this device and will sync later/);
  assert(!await computer.hasDot(), 'and so does this');
  github.limited = github.private = false;
  await computer.reopen();
  await eventually(() => computer.hasDot(), true);
  github.online = false;
  assert.match(await computer.sync(), /^No connection. Try again later/);
  assert(await computer.hasDot(), 'without a connection, nothing has changed about that');
  github.online = github.private = true;
  assert.match(await computer.sync(), /^Connected/);
  assert(!await computer.hasDot());

  github.token = 'new';
  await computer.sync();
  assert(await computer.hasDot());
  await computer.press('Disconnect');
  assert(!await computer.hasDot());
  assert.match(await computer.text(), /Sync between your devices/);
  assert(await computer.sees('Set it up'));
});

test('a wrong repository when connecting again changes nothing', async t => {
  const github = new GitHub(), phone = await device(t, { github, date, words: nouns(3) }), computer = await device(t, { github, date, computer: true });
  const names = async device => (await device.decks()).map(deck => deck.name);
  await phone.connect();
  await phone.newDeck('Bones', { file: zip({ 'Deck/femur - x.md': 'Femur\n---\nThigh bone' }) });
  await phone.sync();
  await computer.connect();
  await computer.openDeck('Bones');
  await computer.deleteDeck();
  await computer.sync();
  // The phone has not heard of that yet, because its sync has stopped.
  github.private = false;
  await phone.reopen();
  await eventually(() => phone.hasDot(), true);
  assert.match(await phone.connect({ repository: 'me/wrods' }), /^Repository not found/);
  assert.match(await phone.sync(), /public/, 'it goes on with the repository from before, and checks again whether that is private');
  github.private = true;
  assert.match(await phone.sync(), /^Connected to me\/words/);
  await computer.sync();
  assert.deepEqual([await names(phone), await names(computer)], [['Czech'], ['Czech']], 'the deleted deck doesn’t come back');
});

test('disconnecting while it is connecting again really disconnects', async t => {
  const github = new GitHub(), phone = await device(t, { github, date, words: nouns(3) }), handle = github.handle;
  await phone.connect();
  github.token = 'new';
  assert.match(await phone.sync(), /no longer accepts/);
  let go;
  github.handle = async route => { await new Promise(next => { go = next; }); return handle.call(github, route); };
  await phone.page.getByLabel('Token').fill('new');
  await phone.press('Connect');
  await eventually(() => Boolean(go), true);
  await phone.press('Disconnect');
  github.handle = handle;
  go();
  await eventually(() => phone.text(), /^(?![^]*Syncing…)/);
  github.token = 'good';  // also if the one from before works again
  const { length } = github.writes;
  await phone.go('Review');
  await phone.answer(true);
  await phone.wait(60);
  await phone.comeBack();
  await phone.go('Settings');
  assert(await phone.sees('Set it up'));
  assert.equal(github.writes.length, length);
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
  await eventually(() => phone.sees('Set it up'), true);
  await eventually(() => phone.text(), /^(?![^]*Syncing…)/);
  assert.doesNotMatch(await phone.text(), /Sync failed|Connected/);
});

test('after disconnecting, the words stay and nothing is sent any more', async t => {
  const github = new GitHub(), phone = await device(t, { github, date, words: nouns(3) });
  assert.match(await phone.connect(), /Connected to me\/words/);
  assert(!await phone.sees('Connect') && !await phone.sees('Set it up'));
  await phone.press('Disconnect');
  assert.doesNotMatch(await phone.text(), /Connected/);
  await phone.go('Review');
  await phone.answer(true);
  await phone.wait(60);
  await phone.reopen();
  await phone.go('Settings');
  assert(await phone.sees('Set it up'));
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
  github.files['decks/czech.json'] = backup;
  assert.match(await phone.sync(), /^Sync failed for “Czech”. The file .* should have only this deck/);
  assert.equal(github.files['decks/czech.json'], backup);
});

test('another file in that folder is ignored', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) });
  github.files['decks/notes.txt'] = 'hello';
  assert.match(await phone.connect(), /^Connected/);
  assert.deepEqual(github.writes, ['decks/czech.json']);
});

test('the file from before there were decks is left alone', async t => {
  const github = new GitHub(), older = file(nouns(4)), phone = await device(t, { github, words: nouns(3) });
  github.files['fercards.json'] = older;
  assert.match(await phone.connect(), /^Connected/);
  await phone.sync();
  assert.deepEqual([(await phone.stored()).length, github.words.length, github.writes], [3, 3, ['decks/czech.json']]);
  assert.equal(github.files['fercards.json'], older);
});

test('answers from another device take places in an extra round, also after closing the app', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(12) }), computer = await device(t, { github, computer: true });
  await phone.cardsADay(5);
  await phone.connect();
  await phone.go('Review');
  await phone.finish();
  await phone.sync();
  await computer.connect();
  await computer.go('Review');
  assert.match(await computer.text(), /Done for today/);
  await phone.go('Review');
  await phone.press('5 more cards');
  await phone.answer(true);
  await computer.press('5 more cards');
  for (let i = 0; i < 2; i++) await computer.answer(true);
  await computer.sync();
  await phone.sync();
  const answers = Object.keys(await phone.answers()).length;
  await phone.go('Review');
  assert.equal(await phone.position(), `${answers + 1} of 10`);
  await phone.reopen();
  assert.equal(await phone.position(), `${answers + 1} of 10`);
});
