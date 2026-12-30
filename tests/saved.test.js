// Words that the app saved in December 2026. Real phones, files and GitHub hold words in this form, so
// every later version has to open them, and may not lose or change anything.
//
// saved-2026-12.json was made with the app of that time and made-up words. It has the words as they
// were in a phone's database, and the file that "Save a file" made of them. Three of the words were
// last answered in the very first version of the app, which also kept a step `s`. Never change that
// file to make a test pass. When the form changes, add a new one next to it. saved-2026-12-decks.json is such a
// newer one: a file that "Save a file" made of the same words, in a deck with some settings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { device, eventually } from './helpers/device.js';
import { GitHub } from './helpers/github.js';
import { asWords, card, deckFile } from './helpers/words.js';

const { database, file } = JSON.parse(readFileSync(new URL('saved-2026-12.json', import.meta.url), 'utf8'));
const date = '2026-12-29T12:00+01:00';

// Leaves the browser as that app left it: the words in the database, and the key for the sync.
const leftBehind = page => page.evaluate(words => new Promise(done => {
  localStorage.setItem('fercards-sync', JSON.stringify({ repo: 'me/words', token: 'good' }));
  localStorage.setItem('fercards-sync-last', '1798527700000');
  const open = indexedDB.open('fercards', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('words', { keyPath: 'id' });
  open.onsuccess = () => {
    const save = open.result.transaction('words', 'readwrite');
    for (const w of words) save.objectStore('words').put(w);
    save.oncomplete = () => { open.result.close(); done(); };
  };
}), database);

// What is in the database of that app.
const inOldDatabase = phone => phone.page.evaluate(() => new Promise(done => {
  const open = indexedDB.open('fercards');
  open.onsuccess = () => {
    const read = open.result.transaction('words').objectStore('words').getAll();
    read.onsuccess = () => { open.result.close(); done(read.result); };
  };
}));

test('a phone from December 2026 keeps every word, answer and due date', async t => {
  const phone = await device(t, { date, before: leftBehind });
  assert.equal(await phone.position(), '5 of 13');
  assert.equal(JSON.stringify(asWords((await phone.saveFile()).text)), JSON.stringify(file.words));
});

test('what you do after the update counts, and the database from before it stays as it was', async t => {
  const phone = await device(t, { date, before: leftBehind });
  const { name } = await phone.card();
  await phone.answer(true);
  await phone.go('Cards');
  await phone.openWord('ten strom');
  await phone.press('Delete');
  await phone.openWord('ten most');
  await phone.fill({ en: 'corrected' });
  await phone.press('Save');
  const after = await phone.stored();
  await phone.reopen();
  assert.deepEqual(await phone.stored(), after);
  assert.equal((await phone.answers())[name].at(-1), true);
  assert.equal(after.find(w => w.cs === 'ten most').en, 'corrected');
  assert(!after.some(w => w.cs === 'ten strom'));
  assert.deepEqual(await inOldDatabase(phone), database);
});

test('the words from before the update come in once, so they can’t undo what you do later', async t => {
  const phone = await device(t, { date, before: async page => {
    await leftBehind(page);
    // The clock was ahead when this word was saved.
    await page.evaluate(() => new Promise(done => {
      const open = indexedDB.open('fercards');
      open.onsuccess = () => {
        const save = open.result.transaction('words', 'readwrite'), words = save.objectStore('words');
        words.getAll().onsuccess = e => words.put({ ...e.target.result.find(w => w.cs === 'ten most'), changed: Date.parse('2028-01-01') });
        save.oncomplete = () => { open.result.close(); done(); };
      };
    }));
  } });
  await phone.go('Cards');
  await phone.openWord('ten most');
  await phone.press('Delete');
  await phone.reopen();
  assert(!(await phone.stored()).some(w => w.cs === 'ten most'));
});

// The first `times` readings of the older database fail, as when an iPhone drops the connection.
const dropped = (page, times) => page.addInitScript(times => {
  const start = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (...args) {
    if (this.name === 'fercards' && times-- > 0) throw new DOMException('dropped', 'InvalidStateError');
    return start.apply(this, args);
  };
}, times);

test('when the phone drops the older database while it is read, the app tries again', async t => {
  const phone = await device(t, { date, before: async page => { await leftBehind(page); await dropped(page, 1); } });
  assert.equal(await phone.position(), '5 of 13');
});

test('once the words are brought in, the app opens without the older database', async t => {
  const phone = await device(t, { date, before: leftBehind }), words = await phone.stored();
  await dropped(phone.page, 99);
  await phone.reopen();
  assert.equal(await phone.position(), '5 of 13');
  assert.deepEqual(await phone.stored(), words);
});

test('when the words from before the update can’t be stored yet, they show, and are stored later', async t => {
  const phone = await device(t, { date, before: async page => {
    await leftBehind(page);
    await page.addInitScript(() => {
      const put = IDBObjectStore.prototype.put;
      window.full = true;
      // Adding the same thing twice fails like a full device does: later, and for everything in the transaction.
      IDBObjectStore.prototype.put = function (w) { const request = put.call(this, w); return window.full ? this.add(w) : request; };
    });
  } });
  assert.equal(await phone.position(), '5 of 13');
  assert.equal((await phone.stored()).length, 0);
  await phone.cardsADay(15);  // can't be stored either
  await eventually(() => phone.message(), /could not be stored/);
  await phone.page.evaluate(() => { window.full = false; });
  await phone.page.getByLabel('Cards a day').selectOption('30');  // now the deck is stored, and that may not leave the words behind
  await phone.leave();
  await phone.comeBack();
  await eventually(async () => (await phone.stored()).length, database.length);
  await phone.wait(7);  // the message is gone
  await phone.go('Review');
  assert.equal(await phone.position(), '5 of 13');
});

test('when they can’t be stored yet, and another deck comes in, they are still stored later', async t => {
  const phone = await device(t, { date, before: async page => {
    await leftBehind(page);
    await page.addInitScript(() => {
      const put = IDBObjectStore.prototype.put;
      window.full = !sessionStorage.space;
      IDBObjectStore.prototype.put = function (w) { const request = put.call(this, w); return window.full ? this.add(w) : request; };
    });
  } });
  assert.equal(await phone.position(), '5 of 13');
  await phone.page.evaluate(() => { window.full = false; sessionStorage.space = 1; });
  await phone.importFile(deckFile({ id: 'french', settings: {}, cards: [card('a', 'oui', 'yes')] }));
  await phone.reopen();
  assert.equal(await phone.position(), '5 of 13');
  await eventually(async () => (await phone.stored()).length, database.length + 1);
});

test('a new device doesn’t need the older database either', async t => {
  const phone = await device(t, { words: file.words });
  await phone.reopen();
  await phone.page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, ...more) => { if (name === 'fercards') throw new Error('the older database was opened'); return open(name, ...more); };
  });
  await phone.reopen();
  assert.equal((await phone.stored()).length, file.words.length);
  assert(await phone.card());
});

test('a new device gets no database of the older version', async t => {
  const phone = await device(t, { words: file.words });
  await phone.reopen();
  assert.deepEqual((await phone.page.evaluate(() => indexedDB.databases())).map(db => db.name), ['fercards-2']);
});

test('a file from December 2026, or from the very first version, brings all of that to a new device', async t => {
  for (const words of [file.words, database]) {
    const computer = await device(t, { date, computer: true });
    assert.equal(await computer.importFile(JSON.stringify({ ...file, words })), '13 cards added, 0 updated.');
    assert.equal(JSON.stringify(asWords((await computer.saveFile()).text)), JSON.stringify(file.words));
    await computer.reopen();
    assert.equal(JSON.stringify(asWords((await computer.saveFile()).text)), JSON.stringify(file.words));
  }
});

test('a phone from December 2026 stays connected, and doesn’t write the same words to GitHub again', async t => {
  const github = new GitHub();
  github.old = JSON.stringify(file);
  const phone = await device(t, { date, github, before: leftBehind });
  assert.match(await phone.sync(), /^Connected to me\/words/);
  assert.deepEqual(github.writes, ['decks/czech.json']);
  assert.deepEqual(github.words, file.words);
  assert.deepEqual(asWords((await phone.saveFile()).text), file.words);

  // Words on GitHub that are still in the form of the very first version are brought up to date.
  github.old = JSON.stringify({ ...file, words: database });
  await phone.sync();
  assert.deepEqual(github.writes, ['decks/czech.json', 'fercards.json']);
  assert.deepEqual(JSON.parse(github.old), file);
  assert.deepEqual(asWords((await phone.saveFile()).text), file.words);
});

test('a file with decks from December 2026 brings all of that to a new device', async t => {
  const text = readFileSync(new URL('saved-2026-12-decks.json', import.meta.url), 'utf8'), phone = await device(t, { date });
  assert.equal(await phone.importFile(text), '13 cards added, 0 updated.');
  await phone.reopen();
  assert.equal(await phone.chosenCardsADay(), '30');
  assert.deepEqual(JSON.parse((await phone.saveFile()).text), JSON.parse(text));
});
