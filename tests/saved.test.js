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
import { device } from './helpers/device.js';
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

test('a phone from December 2026 keeps every word, answer and due date', async t => {
  const phone = await device(t, { date, before: leftBehind });
  assert.equal(await phone.position(), '5 of 13');
  assert.equal((await phone.saveFile()).text, JSON.stringify(file));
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
