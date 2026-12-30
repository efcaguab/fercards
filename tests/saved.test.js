// Words that the app saved in December 2026. Real phones, files and GitHub hold words in this form, so
// every later version has to open them, and may not lose or change anything.
//
// saved-2026-12.json was made with the app of that time and made-up words. It has the words as they
// were in a phone's database, and the file that "Save a file" made of them. Three of the words were
// last answered in the very first version of the app, which also kept a step `s`. Never change that
// file to make a test pass. When the form changes, add a new one next to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { device, eventually } from './helpers/device.js';
import { GitHub } from './helpers/github.js';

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
  assert.equal((await phone.saveFile()).text, JSON.stringify(file));
});

test('what you do after the update counts, and the database from before it stays as it was', async t => {
  const phone = await device(t, { date, before: leftBehind });
  const { name } = await phone.card();
  await phone.answer(true);
  await phone.go('Words');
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

// Changes words in the older database, as that app does.
const changeOld = (page, change) => page.evaluate(change => new Promise(done => {
  const open = indexedDB.open('fercards');
  open.onsuccess = () => {
    const save = open.result.transaction('words', 'readwrite'), words = save.objectStore('words');
    words.getAll().onsuccess = e => { for (const w of e.target.result) if (w.cs === change.cs) words.put({ ...w, ...change }); };
    save.oncomplete = () => { open.result.close(); done(); };
  };
}), change);

test('a word that was saved while the clock was ahead can’t undo what you do after the update', async t => {
  const phone = await device(t, { date, before: async page => {
    await leftBehind(page);
    await changeOld(page, { cs: 'ten most', changed: Date.parse('2028-01-01') });
  } });
  await phone.go('Words');
  await phone.openWord('ten most');
  await phone.press('Delete');
  // Also when the older version answers that word after this.
  await changeOld(phone.page, { cs: 'ten most', f: { d: 20819, again: false, at: Date.parse(date) + 1000, log: [[20816, 2]] } });
  await phone.reopen();
  assert(!(await phone.stored()).some(w => w.cs === 'ten most'));
});

test('what you do in a window that still has the older version is brought in too', async t => {
  const phone = await device(t, { date, before: leftBehind });
  const id = (await phone.stored()).find(w => w.cs === 'ten strom').id;
  await changeOld(phone.page, { cs: 'ten strom', f: { d: 20819, again: false, at: Date.parse(date) + 1000, log: [[20816, 2]] } });
  await phone.reopen();
  assert.deepEqual((await phone.answers())[`${id} f`], [true]);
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
      IDBObjectStore.prototype.put = function (w) { if (window.full) throw new DOMException('full', 'QuotaExceededError'); return put.call(this, w); };
    });
  } });
  assert.equal(await phone.position(), '5 of 13');
  assert.equal((await phone.stored()).length, 0);
  await phone.page.evaluate(() => { window.full = false; });
  await phone.leave();
  await phone.comeBack();
  await eventually(async () => (await phone.stored()).length, database.length);
  assert.equal(await phone.position(), '5 of 13');
});

test('a new device gets no database of the older version', async t => {
  const phone = await device(t, { words: file.words });
  await phone.reopen();
  assert.deepEqual((await phone.page.evaluate(() => indexedDB.databases())).map(db => db.name), ['fercards-2']);
});

test('a file from December 2026, or from the very first version, brings all of that to a new device', async t => {
  for (const words of [file.words, database]) {
    const computer = await device(t, { date, computer: true });
    assert.equal(await computer.importFile(JSON.stringify({ ...file, words })), '13 words added, 0 updated.');
    assert.equal((await computer.saveFile()).text, JSON.stringify(file));
    await computer.reopen();
    assert.equal((await computer.saveFile()).text, JSON.stringify(file));
  }
});

test('a phone from December 2026 stays connected, and doesn’t write the same words to GitHub again', async t => {
  const github = new GitHub();
  github.text = JSON.stringify(file);
  const phone = await device(t, { date, github, before: leftBehind });
  assert.match(await phone.sync(), /^Connected to me\/words/);
  assert.equal(github.writes, 0);
  assert.equal((await phone.saveFile()).text, JSON.stringify(file));

  // Words on GitHub that are still in the form of the very first version are brought up to date.
  github.text = JSON.stringify({ ...file, words: database });
  await phone.sync();
  assert.deepEqual([github.text, github.writes], [JSON.stringify(file), 1]);
  assert.equal((await phone.saveFile()).text, JSON.stringify(file));
});
