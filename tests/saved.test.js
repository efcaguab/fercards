// Words that the app saved in December 2026. Real files hold words in this form, so every
// later version has to open them, and may not lose or change anything.
//
// saved-2026-12.json was made with the app of that time and made-up words. It has the words as they
// were in a phone's database, and the file that "Save a file" made of them. Three of the words were
// last answered in the very first version of the app, which also kept a step `s`. Never change that
// file to make a test pass. When the form changes, add a new one next to it. saved-2026-12-decks.json is such a
// newer one: a file that "Save a file" made of the same words, in a deck with some settings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { device } from './helpers/device.js';
import { asWords } from './helpers/words.js';

const { database, file } = JSON.parse(readFileSync(new URL('saved-2026-12.json', import.meta.url), 'utf8'));
const date = '2026-12-29T12:00+01:00';

test('a file from December 2026, or from the very first version, brings all of that to a new device', async t => {
  for (const words of [file.words, database]) {
    const computer = await device(t, { date, computer: true });
    assert.equal(await computer.importFile(JSON.stringify({ ...file, words })), '13 cards added, 0 updated.');
    assert.equal(JSON.stringify(asWords((await computer.saveFile()).text)), JSON.stringify(file.words));
    await computer.reopen();
    assert.equal(JSON.stringify(asWords((await computer.saveFile()).text)), JSON.stringify(file.words));
  }
});

test('a file with decks from December 2026 brings all of that to a new device', async t => {
  const text = readFileSync(new URL('saved-2026-12-decks.json', import.meta.url), 'utf8'), phone = await device(t, { date });
  assert.equal(await phone.importFile(text), '13 cards added, 0 updated.');
  await phone.reopen();
  assert.equal(await phone.chosenCardsADay(), '30');
  assert.deepEqual(JSON.parse((await phone.saveFile()).text), JSON.parse(text));
});
