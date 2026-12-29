// Nothing that you do may get lost, also when something goes wrong.
//
// The tests marked "todo" describe what should happen and doesn't yet. They run, but can't make the
// whole fail. Take the mark away when the app does it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { nouns } from './helpers/words.js';

test('an answer is kept when the app closes right after it', { todo: 'it is stored only after the card has slid away, 0.17 seconds later' }, async t => {
  const phone = await device(t, { words: nouns(3), reducedMotion: 'no-preference' }), { name } = await phone.card();
  await phone.press('Show answer');
  await phone.press('Knew it');
  await phone.reload();
  assert.deepEqual(await phone.answers(), { [name]: [true] });
});

// An iPhone can end the connection to the database while the app is in the background, see
// https://bugs.webkit.org/show_bug.cgi?id=277615. WebKit's advice is to open it again.
test('answers are still stored when the phone has dropped the database in the background', { todo: 'nothing is stored until the app is closed and opened again' }, async t => {
  const phone = await device(t, { words: nouns(3), before: page => page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB), connections = [];
    indexedDB.open = (...how) => { const request = open(...how); request.addEventListener('success', () => connections.push(request.result)); return request; };
    window.dropDatabase = () => { for (const db of connections.splice(0)) db.close(); };
  }) });
  await phone.leave();
  await phone.page.evaluate(() => window.dropDatabase());
  await phone.comeBack();
  const { name } = await phone.card();
  await phone.answer(true);
  await eventually(() => phone.answers(), { [name]: [true] });
});

test('when the words can’t be opened, the app says so', { todo: 'the screen stays empty' }, async t => {
  const phone = await device(t);
  await phone.page.addInitScript(() => {
    indexedDB.open = () => { const request = {}; setTimeout(() => { request.error = new Error('refused'); request.onerror?.(); }); return request; };
  });
  await phone.page.reload();
  await eventually(() => phone.page.locator('body').innerText(), /words can’t be opened/);
});
