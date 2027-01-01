// Several decks: making, filling, switching, renaming and deleting them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { GitHub } from './helpers/github.js';
import { answersIn, card, deckFile, file, nouns } from './helpers/words.js';
import { zip } from './helpers/zip.js';

const mochi = (...lines) => zip(Object.fromEntries(lines.map((line, i) => [`Deck/id${i} - x.md`, line.replace('|', '\n---\n')])));
const names = async device => (await device.decks()).map(deck => deck.name);
const date = '2027-01-10T12:00+01:00';

test('a new deck only needs a name, and reads nothing aloud', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.inMenu('New deck');
  assert(await phone.keyboardIsUp(), 'you can type the name at once');
  assert(!await phone.canPress('Create'), 'it is grey until there is a name');
  await phone.nameDeck('   ');
  assert(!await phone.canPress('Create'), 'spaces are no name');
  await phone.key('Enter');
  assert(await phone.sees('Create'), 'Enter does nothing then');
  await phone.nameDeck('Bones');
  assert(await phone.canPress('Create'));
  await phone.press('Close');
  assert.deepEqual((await phone.decks()).map(deck => deck.name), ['Czech'], 'Close makes nothing');
  assert.equal(await phone.newDeck('  Bones '), '');
  assert.deepEqual(await phone.decks(), [{ name: 'Czech', left: 3, open: false }, { name: 'Bones', left: 0, open: true }]);
  assert.match(await phone.text(), /Bones\s+No cards yet/);
  await phone.press('Add a card');
  assert.match(await phone.form(), /Add to Bones/);
  await phone.fill({ cs: 'ten femur', en: 'thigh bone' });
  await phone.heard();
  await phone.inForm('Add');
  await phone.press('Close');
  assert.equal((await phone.card()).deck, 'Bones');
  assert.match((await phone.card()).question, /femur|thigh/);
  await phone.tapCard();
  assert.equal(await phone.colour(), 'black', 'no colours for a gender either');
  assert.deepEqual(await phone.heard(), []);
  await phone.reopen();
  assert.equal((await phone.card()).deck, 'Bones', 'the same deck is open the next time');
});

test('a new deck can be filled from a file, and gets its name if you give none', async t => {
  const phone = await device(t), cards = mochi('la casa|house', 'il cane|dog', 'just one side');
  await phone.newDeck('', { file: cards, called: 'Italian words.zip' });
  await eventually(() => phone.message(), '2 cards added. 1 skipped: duplicates, archived or one-sided.');
  assert.deepEqual(await phone.decks(), [{ name: 'Italian words', left: 2, open: true }]);
  await phone.newDeck('Italiano', { file: cards });
  assert.deepEqual(await names(phone), ['Italian words', 'Italiano'], 'the same file can go into two decks');
  assert.equal(new Set((await phone.cards()).map(c => c.deck)).size, 2);
});

test('a file that can’t be read says so in the window', async t => {
  const phone = await device(t);
  assert.match(await phone.newDeck('', { file: 'hello' }), /This file is damaged, or not from Fercards./);
  assert(!await phone.canPress('Create'), 'there is no name yet');
  await phone.press('Close');
  assert.deepEqual(await phone.decks(), []);
  assert.match(await phone.text(), /Make your first deck/);
});

test('the first deck can come from a file, in two or three taps', async t => {
  const phone = await device(t), other = await device(t, { words: nouns(3) });
  await phone.choose('hello', 'notes.txt', () => phone.press('Open'));
  await eventually(() => phone.message(), 'This file is damaged, or not from Fercards.');
  assert(!await phone.sees('Create'), 'there is no window left to close');
  // A Mochi export has no name for the deck, so the window waits for a yes to the name of the file.
  await phone.choose(mochi('Peru|Lima'), 'Capitals.zip', () => phone.press('Open'));
  await eventually(() => phone.canPress('Create'), true);
  assert.match(await phone.form(), /Capitals.zip, 1 card/);
  assert(!await phone.keyboardIsUp(), 'there is nothing to type');
  await phone.press('Create');
  assert.deepEqual(await phone.decks(), [{ name: 'Capitals', left: 1, open: true }]);
  // A Fercards file has everything.
  const { text } = await other.saveFile(), friend = await device(t);
  await friend.choose(text, 'fercards.json', () => friend.press('Open'));
  await eventually(() => friend.message(), '3 cards added.');
  assert.deepEqual(await friend.decks(), [{ name: 'Czech', left: 3, open: true }]);
  assert(await friend.card());
});

test('someone who was sent a deck never meets the name Mochi', async t => {
  const phone = await device(t), nowhere = async () => assert.doesNotMatch(await phone.page.content(), /mochi/i);
  await nowhere();
  await phone.inMenu('New deck');
  await nowhere();
  await phone.press('Close');
  await phone.choose(deckFile({ id: 'spanish', settings: { name: { value: 'Spanish', at: 1 } }, cards: [card('a', 'hola', 'hello')] }), 'spanish.json', () => phone.press('Open a deck file'));
  await eventually(() => phone.message(), '1 card added.');
  assert.equal((await phone.card()).deck, 'Spanish');
  await nowhere();
});

test('the second half of a double tap on Create does nothing to the first card', async t => {
  const phone = await device(t, { date }), parts = [.1, .5, .9];  // where “Don’t ask again” and “Edit” come
  await phone.page.clock.pauseAt(new Date('2027-01-10T12:01+01:00'));  // so that it doesn't matter how fast this computer is
  for (const part of parts) {
    await phone.inMenu('New deck');
    await phone.choose(mochi('Peru|Lima', 'Norway|Oslo'), `${part}.zip`, () => phone.press('Add cards from a file'));
    await eventually(() => phone.canPress('Create'), true);
    const { x, y, width, height } = await phone.button('Create').boundingBox();
    for (let i = 0; i < 2; i++) await phone.page.touchscreen.tap(x + width * part, y + height / 2);
    assert.equal(await phone.position(), '1 of 2');
    assert(!await phone.formIsOpen());
  }
  assert.deepEqual((await phone.decks()).map(deck => deck.left), parts.map(() => 2), 'nothing is archived');
  await phone.wait(.4);
  await phone.press('Don’t ask again');
  await eventually(() => phone.left(), 1);
});

test('each deck has its own cards, round, list, history and settings', async t => {
  const phone = await device(t, { date, words: nouns(6) });
  await phone.newDeck('Capitals', { file: mochi('Peru|Lima', 'Norway|Oslo', 'Kenya|Nairobi') });
  await phone.cardsADay(5);
  await phone.practise('Front to back');
  await phone.go('Review');
  await phone.answer(true);
  assert.equal((await phone.decks())[1].left, 2);
  await phone.go('Cards');
  assert.match(await phone.text(), /Capitals: 3 cards/);
  await phone.go('History');
  assert.match(await phone.text(), /Capitals/);
  assert.equal((await phone.numbers()).today, '1');

  await phone.openDeck('Czech');
  assert.equal(await phone.position(), '1 of 6');
  assert(await phone.button('Undo').isDisabled(), 'Undo doesn’t go across decks');
  assert.equal((await phone.card()).deck, 'Czech');
  await phone.go('History');
  assert.equal((await phone.numbers()).today, '0');
  assert.equal(await phone.chosenCardsADay(), '20');
  assert.equal(await phone.practised(), 'Both directions');
  await phone.openDeck('Capitals');
  assert.equal(await phone.position(), '2 of 3');
  await phone.press('Undo');
  assert.equal(await phone.position(), '1 of 3');
});

test('an extra round goes on after a look at another deck', async t => {
  const phone = await device(t, { words: nouns(12) });
  await phone.cardsADay(5);
  await phone.newDeck('Bones');
  await phone.openDeck('Czech');
  await phone.finish();
  await phone.press('5 more cards');
  await phone.answer(true);
  assert.equal(await phone.left(), 4);
  await phone.openDeck('Bones');
  assert.equal((await phone.decks())[0].left, 4);
  await phone.openDeck('Czech');
  assert.equal(await phone.left(), 4);
  assert(await phone.card());
  // The same when the app is closed meanwhile, and each deck has its own.
  await phone.openDeck('Bones');
  await phone.importFile(mochi(...nouns(12).map(w => `${w.cs}|${w.en}`)));
  await phone.cardsADay(5);
  await phone.go('Review');
  await phone.finish();
  await phone.press('5 more cards');
  for (let i = 0; i < 2; i++) await phone.answer(true);
  await phone.reopen();
  assert.deepEqual((await phone.decks()).map(d => d.left), [4, 3]);
  await phone.openDeck('Czech');
  assert.equal(await phone.position(), '7 of 10');
});

test('every screen opens at the top', async t => {
  const phone = await device(t, { words: nouns(60) }), scroll = y => phone.page.locator('#words').evaluate((el, y) => { if (y) el.scrollTop = y; return el.scrollTop; }, y);
  await phone.newDeck('Bones');
  await phone.openDeck('Czech');
  await phone.go('Cards');
  assert(await scroll(500) > 0);
  await phone.go('Review');
  await phone.go('Cards');
  assert.equal(await scroll(), 0);
});

test('on a computer, a click on a deck counts while a new name is being typed', async t => {
  const computer = await device(t, { computer: true, words: nouns(3) });
  await computer.newDeck('Bones');
  await computer.go('Settings');
  await computer.page.getByRole('textbox', { name: 'Name' }).fill('Skeleton');
  await computer.openDeck('Czech');
  assert.deepEqual((await computer.decks()).map(d => [d.name, d.open]), [['Czech', true], ['Skeleton', false]]);
});

test('“Open a deck file” on the Settings screen leaves the deck that is open alone', async t => {
  const phone = await device(t, { words: nouns(3) }), { text } = await phone.saveFile();
  await phone.choose(mochi('Peru|Lima', 'Kenya|Nairobi'), 'Capitals.zip', () => phone.press('Open'));
  await eventually(() => phone.canPress('Create'), true);
  await phone.press('Create');
  assert.deepEqual(await phone.decks(), [{ name: 'Czech', left: 3, open: false }, { name: 'Capitals', left: 2, open: true }]);
  // A Fercards file has its own decks, and opens the first.
  await phone.openDeck('Czech');
  await phone.deleteDeck();
  await phone.go('Settings');
  await phone.choose(text, 'fercards.json', () => phone.press('Open'));
  await eventually(async () => (await phone.decks()).map(deck => [deck.name, deck.open]), [['Czech', true], ['Capitals', false]]);
  assert.equal(await phone.openScreen(), 'Review');
});

test('nothing else can be pressed while a file for a new deck is being read', async t => {
  const phone = await device(t, { words: nouns(3) }), other = { name: 'More.zip', mimeType: 'application/zip', buffer: Buffer.from(mochi('Norway|Oslo')) };
  for (const [button, press] of [['Add cards from a file', 'Close'], ['Open', 'Delete deck']]) {
    if (press === 'Close') await phone.inMenu('New deck'); else await phone.go('Settings');
    const goOn = await phone.slowFile(mochi('Peru|Lima', 'Kenya|Nairobi'), 'Capitals.zip', () => phone.press(button));
    const { x, y, width, height } = await phone.button(press).boundingBox();
    await phone.page.touchscreen.tap(x + width / 2, y + height / 2);
    await phone.page.locator('#file').setInputFiles(other);  // even if it was chosen before
    assert.equal(await phone.page.getByRole('dialog').count(), press === 'Close' ? 2 : 1, `“${press}” closes or opens no window`);
    await goOn();
    await eventually(() => phone.canPress('Create'), true);
    assert.match(await phone.form(), /Capitals.zip, 2 cards/);
    await phone.press('Create');
    await phone.openDeck('Czech');
  }
  assert.deepEqual((await phone.decks()).map(deck => [deck.name, deck.left]), [['Czech', 3], ['Capitals', 2], ['Capitals', 2]]);
});

test('Cancel, or Escape, forgets a file that is being read', async t => {
  const phone = await device(t), capitals = mochi('Peru|Lima');
  for (const [content, stop] of [[capitals, () => phone.press('Cancel')], [capitals, () => phone.key('Escape')], ['hello', () => phone.press('Cancel')]]) {
    const goOn = await phone.slowFile(content, 'Capitals.zip', () => phone.press('Open'));
    await stop();
    await goOn();
    await phone.page.waitForTimeout(200);
    assert(!await phone.sees('Create'));
    assert.equal(await phone.message(), '', 'it is not told either that the file can’t be read');
  }
  await phone.inMenu('New deck');
  await phone.nameDeck('Bones');
  const goOn = await phone.slowFile(capitals, 'Capitals.zip', () => phone.press('Add cards from a file'));
  await phone.press('Cancel');
  await goOn();
  await phone.page.waitForTimeout(200);
  assert(await phone.sees('Add cards from a file'), 'the window is still there, without the file');
  await phone.press('Create');
  assert.deepEqual(await phone.decks(), [{ name: 'Bones', left: 0, open: true }]);
});

test('Cancel while a file is being stored opens nothing, but still tells how it went', async t => {
  const other = await device(t, { words: nouns(3) }), { text } = await other.saveFile();
  for (const full of [false, true]) {
    const phone = await device(t);
    await phone.page.evaluate(full => {
      const held = new Promise(go => { window.goOn = go; });
      for (const event of ['oncomplete', 'onerror', 'onabort']) {
        const { set } = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, event);
        Object.defineProperty(IDBTransaction.prototype, event, { set(done) { set.call(this, async e => { window.storing = true; await held; done(e); }); } });
      }
      if (full) IDBObjectStore.prototype.put = function () { return this.add({ deck: 'x', id: 'x' }); };  // fails the second time
    }, full);
    await phone.inMenu('New deck');
    await phone.nameDeck('Bones');
    await phone.choose(text, 'fercards.json', () => phone.press('Add cards from a file'));
    await eventually(() => phone.page.evaluate(() => window.storing), true);
    await phone.press('Cancel');
    await phone.page.evaluate(() => window.goOn());
    await eventually(async () => /3 cards added|Couldn’t save/.exec(await phone.form())?.[0], full ? 'Couldn’t save' : '3 cards added');
    assert(await phone.canPress('Create'), 'the window is still there, with its name');
  }
});

test('a file that comes late keeps away from what you do by then', async t => {
  const other = await device(t, { words: nouns(3) }), { text } = await other.saveFile(), phone = await device(t);
  for (const [content, called] of [[text, 'fercards.json'], [mochi('Peru|Lima'), 'Capitals.zip']]) {
    await phone.inMenu('New deck');
    await phone.choose(content, called, async () => { await phone.press('Add cards from a file'); await phone.press('Close'); });
    await phone.page.waitForTimeout(200);
    assert(!await phone.sees('Create'), 'its window was closed');
    await phone.choose(content, called, async () => { await phone.press('Open'); await phone.inMenu('New deck'); await phone.nameDeck('Bones'); });
    await phone.page.waitForTimeout(200);
    assert(await phone.sees('Add cards from a file'), 'another window was opened, and stays as it is');
    await phone.press('Close');
    assert.deepEqual(await phone.decks(), []);
  }
});

test('after a round, the other decks with cards left are one tap away', async t => {
  const phone = await device(t, { words: nouns(2) });
  await phone.newDeck('Empty');
  await phone.newDeck('Capitals', { file: mochi('Peru|Lima') });
  await phone.finish();
  assert.match(await phone.text(), /You knew 1 of 1 in Capitals\. More tomorrow\.\s+Czech\s+2 cards/);
  assert.doesNotMatch(await phone.text(), /Empty/);
  await phone.press('Czech');
  await phone.go('Cards');
  assert.match(await phone.text(), /Czech: 2 cards/, 'with more decks, the list says which one it is');
  await phone.go('Review');
  assert.equal((await phone.card()).deck, 'Czech');
});

test('importing into a deck goes into that one, and a Fercards file puts back its own decks', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.newDeck('Mine');
  assert.equal(await phone.importFile(mochi('ten hrad|castle'), 'more.zip'), '1 card added.');
  assert.deepEqual((await phone.decks()).map(d => [d.name, d.left]), [['Czech', 3], ['Mine', 1]]);
  const backup = (await phone.saveFile()).text, computer = await device(t, { computer: true });
  assert.equal(await computer.importFile(backup), '4 cards added, in “Czech”, “Mine”.');
  assert.deepEqual(await names(computer), ['Czech', 'Mine']);
  assert.deepEqual(await computer.cards(), await phone.cards());
});

test('a deleted deck can come back with Undo, or from a file', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.answer(true);
  await phone.newDeck('Bones');
  await phone.openDeck('Czech');
  const { text } = await phone.saveFile(), before = await phone.answers();
  await phone.deleteDeck();
  assert.deepEqual(await phone.decks(), [{ name: 'Bones', left: 0, open: true }]);
  await phone.press('Undo');
  assert.deepEqual((await phone.decks()).map(d => [d.name, d.open]), [['Czech', true], ['Bones', false]]);
  assert.deepEqual(await phone.answers(), before);

  await phone.deleteDeck();
  await phone.deleteDeck();
  assert.match(await phone.text(), /Make your first deck/);
  await phone.reopen();
  assert.match(await phone.text(), /Make your first deck/);
  assert.deepEqual(JSON.parse(text).decks.length, 2);
  await phone.importFile(text);
  await phone.reopen();
  assert.deepEqual(await names(phone), ['Czech', 'Bones']);
  assert.deepEqual(await phone.answers(), before);
});

test('without decks, the menu only has New deck and Settings', async t => {
  const computer = await device(t, { computer: true });
  assert.deepEqual((await computer.page.locator('nav').innerText()).split('\n').filter(Boolean), ['New deck', 'Settings']);
  await computer.press('Sync with another device');
  assert.equal(await computer.openScreen(), 'Settings');
  assert(await computer.sees('Connect'), 'the steps are open at once');
  assert(!await computer.sees('Delete deck'));
});

// ---------- On several devices ----------

test('new, renamed and deleted decks reach the other devices', async t => {
  const github = new GitHub(), phone = await device(t, { github, date, words: nouns(3) }), computer = await device(t, { github, date, computer: true });
  await phone.connect();
  await phone.newDeck('Bones', { file: mochi('Femur|Thigh bone') });
  await phone.sync();
  await computer.connect();
  assert.deepEqual(await names(computer), ['Czech', 'Bones']);
  await computer.openDeck('Bones');
  await computer.rename('Skeleton');
  await computer.sync();
  await phone.sync();
  assert.deepEqual(await names(phone), ['Czech', 'Skeleton']);

  // The other device answers a card of the deck that is deleted here.
  await computer.go('Review');
  const { name } = await computer.card();
  await computer.answer(true);
  await phone.deleteDeck();
  await phone.sync();
  await computer.sync();
  assert.deepEqual(await names(computer), ['Czech']);
  await phone.sync();
  assert.deepEqual(await names(phone), ['Czech']);
  const path = Object.keys(github.files).find(p => !p.includes('czech')), { settings, cards } = JSON.parse(github.files[path]).decks[0];
  assert.deepEqual([settings.deleted.value, cards], [true, []]);
  const { length } = github.writes;
  for (const one of [phone, computer]) await one.sync();
  assert.equal(github.writes.length, length);

  // Undo on the device that deleted it brings it back everywhere, also after the sync.
  await phone.importFile(deckFile({ id: path.match(/\/(.*)\./)[1], settings: {}, cards: [] }));
  await phone.sync();
  await computer.sync();
  await phone.sync();
  assert.deepEqual([await names(phone), await names(computer)], [['Czech', 'Skeleton'], ['Czech', 'Skeleton']]);
  assert(name in answersIn((await phone.stored())), 'with the answer that was given meanwhile');
});

test('when the open deck is deleted elsewhere, another one shows, and the form says that a card can’t be saved', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) });
  await phone.connect();
  await phone.newDeck('Bones');
  await phone.sync();
  const path = Object.keys(github.files).find(p => !p.includes('czech'));
  await phone.go('Review');
  await phone.press('Add a card');
  await phone.fill({ cs: 'Femur', en: 'Thigh bone' });
  const gone = JSON.parse(github.files[path]);
  gone.decks[0].settings.deleted = { value: true, at: Date.now() };
  github.files[path] = JSON.stringify(gone);
  await phone.comeBack();
  await eventually(() => names(phone), ['Czech']);
  await phone.inForm('Add');
  assert.match(await phone.form(), /deleted on another device/);
  await phone.press('Close');
  await phone.answerQuestion('Don’t add');
  assert.equal((await phone.card()).deck, 'Czech');
  assert.equal((await phone.cards()).length, 3);
});

test('a deck that was deleted before connecting is not deleted on the other devices', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) }), computer = await device(t, { github, computer: true, words: nouns(2) });
  await phone.connect();
  await computer.deleteDeck();
  await computer.connect();
  await phone.sync();
  assert.deepEqual([await names(phone), await names(computer)], [['Czech'], ['Czech']]);
  assert.equal((await computer.decks())[0].left, 3);
});

test('a deck that was deleted elsewhere before connecting stays, if this device has cards in it', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) }), computer = await device(t, { github, computer: true, words: nouns(2) });
  await phone.connect();
  await phone.deleteDeck();
  await phone.sync();
  const empty = await device(t, { github });
  await empty.importFile(file(nouns(1)));
  await empty.deleteDeck();
  await empty.connect();
  assert.deepEqual(await names(empty), []);
  await computer.connect();
  assert.deepEqual(await names(computer), ['Czech']);
});

test('a deck that was deleted elsewhere stays deleted when a device connects again, such as with a new token', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) }), computer = await device(t, { github, computer: true });
  await phone.connect();
  await computer.connect();
  await computer.press('Disconnect');
  await phone.deleteDeck();
  await phone.sync();
  assert.match(await computer.connect({ repository: 'me/wrods' }), /not found/);
  await computer.connect({ repository: 'Me/Words' });
  assert.deepEqual([await names(phone), await names(computer)], [[], []]);
});

test('a deck that can’t be read when a device connects is still not lost later', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) }), before = Date.now();
  github.files['decks/czech.json'] = 'not yet';
  assert.match(await phone.connect(), /^Sync failed for “Czech”/);
  github.files['decks/czech.json'] = deckFile({ id: 'czech', settings: { deleted: { value: true, at: before } }, cards: [] });
  await phone.reopen();
  assert.match(await phone.sync(), /^Connected/);
  assert.deepEqual(await names(phone), ['Czech']);
  assert.equal(github.deck().cards.length, 3);
});

test('a deck that comes in from another device doesn’t take the place of the one on the screen', async t => {
  const github = new GitHub(), phone = await device(t, { github });
  github.files['decks/bones.json'] = deckFile({ id: 'bones', settings: { name: { value: 'Bones', at: 1 } }, cards: [] });
  await phone.connect();
  github.files['decks/czech.json'] = deckFile({ id: 'czech', settings: { name: { value: 'Czech', at: 1 } }, cards: [card('a', 'ahoj', 'hi')] });
  await phone.sync();
  assert.deepEqual((await phone.decks()).map(d => [d.name, d.open]), [['Czech', false], ['Bones', true]]);
});

test('when connecting fails halfway, no deck is lost', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) }), handle = github.handle;
  github.files['decks/czech.json'] = deckFile({ id: 'czech', settings: { deleted: { value: true, at: Date.now() } }, cards: [] });
  github.files['decks/french.json'] = deckFile({ id: 'french', settings: {}, cards: [] });
  github.handle = route => { if (github.reads.length) github.online = false; return handle.call(github, route); };
  assert.match(await phone.connect(), /No connection/);
  assert.deepEqual(await names(phone), ['Czech']);
});

test('cards from a file don’t disappear in a deck that is deleted elsewhere meanwhile', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) });
  await phone.connect();
  await phone.newDeck('Bones');
  await phone.sync();
  const path = Object.keys(github.files).find(p => !p.includes('czech')), gone = JSON.parse(github.files[path]);
  gone.decks[0].settings.deleted = { value: true, at: Date.now() };
  github.files[path] = JSON.stringify(gone);
  await phone.page.evaluate(() => { const read = Blob.prototype.arrayBuffer; Blob.prototype.arrayBuffer = async function () { await new Promise(go => { window.goOn = go; }); Blob.prototype.arrayBuffer = read; return read.call(this); }; });
  await phone.choose(mochi('Femur|Thigh bone'), 'more.zip', () => phone.press('Add cards from a file'));
  await phone.comeBack();
  await eventually(() => names(phone), ['Czech']);
  await phone.page.evaluate(() => window.goOn());
  await eventually(() => phone.message(), /deleted on another device. Nothing was imported/);
  assert.equal((await phone.cards()).length, 3);
});

test('with Tab and Space, a deck in the list after a round opens', async t => {
  const computer = await device(t, { computer: true, words: nouns(3) });
  await computer.newDeck('Capitals', { file: mochi('Peru|Lima', 'Norway|Oslo') });
  await computer.finish();
  for (let i = 0; i < 20 && !await computer.page.evaluate(() => document.activeElement.matches('.more')); i++) await computer.key('Tab');
  await computer.key('Space');
  assert.equal((await computer.card()).deck, 'Czech');
  await computer.key('Space');
  assert((await computer.card()).answer, 'and Space shows the answer again');
});

test('a name that is being typed goes to its own deck, also when that one is deleted elsewhere', async t => {
  const github = new GitHub(), phone = await device(t, { github, words: nouns(3) });
  await phone.connect();
  await phone.newDeck('Bones');
  await phone.sync();
  const path = Object.keys(github.files).find(p => !p.includes('czech')), gone = JSON.parse(github.files[path]), box = phone.page.getByRole('textbox', { name: 'Name' });
  await box.fill('Skeleton');
  gone.decks[0].settings.deleted = { value: true, at: Date.now() };
  github.files[path] = JSON.stringify(gone);
  await phone.comeBack();
  await eventually(() => names(phone), ['Czech']);
  await box.press('Tab');
  assert.deepEqual([await names(phone), await box.inputValue()], [['Czech'], 'Czech']);
});
