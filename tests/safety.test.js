// Nothing that you do may get lost, also when something goes wrong.
//
// The tests marked "todo" describe what should happen and doesn't yet. They run, but can't make the
// whole fail. Take the mark away when the app does it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { file, nouns } from './helpers/words.js';

test('an answer is kept when the app closes right after it', async t => {
  const phone = await device(t, { words: nouns(3), reducedMotion: 'no-preference' }), { name } = await phone.card();
  await phone.tapCard();
  await phone.press('Knew it');
  await phone.reload();
  assert.deepEqual(await phone.answers(), { [name]: [true] });
});

// An iPhone can end the connection to the database while the app is in the background, see
// https://bugs.webkit.org/show_bug.cgi?id=277615. This gives the test control over the connection:
//   await database(phone, 'drop')     ends it
//   await database(phone, 'refuse')   ends it, and no new one opens until the page is loaded again
//   await database(phone, 'slow')     ends it, and a new one takes a while
//   await database(phone, 'remove')   removes the database itself
const control = page => page.addInitScript(() => {
  const open = indexedDB.open.bind(indexedDB), connections = [];
  let state = '';
  indexedDB.open = (name, version) => {
    if (!version) return open(name);  // from the test itself
    const request = {}, pass = (event, real) => { request.result = real.result; request.error = real.error; request[event]?.(); };
    if (state === 'refuse') setTimeout(() => pass('onerror', { error: new DOMException('Connection to Indexed Database server lost', 'UnknownError') }));
    else setTimeout(() => {
      const real = open(name, version);
      real.onupgradeneeded = () => pass('onupgradeneeded', real);
      real.onerror = () => pass('onerror', real);
      real.onsuccess = () => { connections.push(real.result); pass('onsuccess', real); };
    }, state === 'slow' ? 400 : 0);
    return request;
  };
  window.database = what => {
    state = what;
    for (const db of connections.splice(0)) db.close();
    if (what === 'remove') return new Promise((done, failed) => { const gone = indexedDB.deleteDatabase('fercards-2'); gone.onsuccess = () => done(); gone.onerror = gone.onblocked = failed; });
  };
});
const database = (phone, what) => phone.page.evaluate(what => window.database(what), what);

test('answers are still stored when the phone has dropped the database in the background', async t => {
  const phone = await device(t, { words: nouns(3), before: control });
  await phone.leave();
  await database(phone, 'drop');
  await phone.comeBack();
  const { name } = await phone.card();
  await phone.answer(true);
  await eventually(() => phone.answers(), { [name]: [true] });
});

test('also when the database only opens again after the page is loaded again', async t => {
  const phone = await device(t, { words: nouns(3), before: control }), loaded = phone.page.waitForEvent('framenavigated');
  await phone.leave();
  await database(phone, 'refuse');
  await phone.comeBack();
  await loaded;
  await phone.ready();
  await eventually(() => phone.position(), '1 of 3');
  const { name } = await phone.card();
  await phone.answer(true);
  await eventually(() => phone.answers(), { [name]: [true] });
});

test('an answer that you give while the words are read again is kept', async t => {
  const phone = await device(t, { words: nouns(3), before: control }), { name } = await phone.card();
  await phone.tapCard();
  await phone.leave();
  await database(phone, 'slow');
  await phone.comeBack();
  await phone.press('Knew it');
  await eventually(() => phone.answers(), { [name]: [true] });
  assert.equal(await phone.position(), '2 of 3');
  // What the app holds in memory is written with the next change to that word.
  await phone.go('Cards');
  await phone.openWord((await phone.stored()).find(w => w.id === name.split(' ')[0]).cs);
  await phone.fill({ note: 'new' });
  await phone.press('Save');
  await eventually(async () => (await phone.stored()).filter(w => w.note === 'new').length, 1);
  assert.deepEqual(await phone.answers(), { [name]: [true] });
});

test('when the phone removes the database while the app is open, the words are stored again', async t => {
  const phone = await device(t, { words: nouns(3), before: control }), words = await phone.stored();
  await phone.leave();
  await database(phone, 'remove');
  await phone.comeBack();
  await eventually(() => phone.position(), '1 of 3');
  await eventually(() => phone.stored().catch(() => null), words);
});

test('when a change has to be stored a second time, a newer one stays', async t => {
  const phone = await device(t, { words: nouns(1) });
  // The first of two changes fails, right before the second.
  await phone.page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    let calls = 0;
    IDBObjectStore.prototype.put = function (w) { const request = put.call(this, w); if (++calls === 1) this.transaction.abort(); return request; };
  });
  await phone.page.evaluate(() => {
    for (const note of ['older', 'newer']) {
      document.querySelector('[data-tab="words"]').click();
      document.querySelector('#rows button').click();
      document.getElementById('note').value = note;
      document.getElementById('editor').querySelector('form').requestSubmit();
    }
  });
  await eventually(async () => (await phone.stored())[0].note, 'newer');
  await phone.page.waitForTimeout(100);
  assert.equal((await phone.stored())[0].note, 'newer');
});

test('what you type in a card that could not be stored is not lost when the app reads its cards again', async t => {
  for (const button of ['Save', 'Don’t ask again']) {
    const phone = await device(t, { words: nouns(1) });
    await phone.page.evaluate(() => { const { put } = IDBObjectStore.prototype; window.makeRoom = () => { IDBObjectStore.prototype.put = put; }; IDBObjectStore.prototype.put = function () { return this.add({ deck: 'czech', id: 'w0' }); }; });
    await phone.go('Add a card');
    await phone.fill({ cs: 'pes', en: 'dog' });
    await phone.inForm('Add');
    await phone.press('Close');
    await eventually(() => phone.message(), /Couldn’t save/);
    await phone.go('Cards');
    await phone.openWord('pes');
    await phone.fill({ en: 'hound' });
    await phone.leave();
    await phone.page.evaluate(() => window.makeRoom());
    await phone.comeBack();
    await eventually(() => phone.list(), ['ten hrad']);
    await phone.inForm(button);
    await eventually(async () => (await phone.stored()).find(w => w.cs === 'pes')?.en, 'hound');
    assert.deepEqual(await phone.list(), button === 'Save' ? ['ten hrad', 'pes'] : ['ten hrad'], button);
  }
});

test('when a file can’t be stored, the app says so', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.page.evaluate(() => { IDBObjectStore.prototype.put = function () { return this.add({ deck: 'czech', id: 'w0' }); }; });  // fails, because w0 is there
  assert.notEqual(await phone.importFile(file(nouns(4))), 'Reading the file…');
  assert.match(await phone.message(), /[a-z]/i);
});

test('when the cards can’t be opened, the app says so, and tries again when you come back', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.page.addInitScript(() => {
    if (sessionStorage.tried) return;
    sessionStorage.tried = true;
    indexedDB.open = () => { const request = {}; setTimeout(() => { request.error = new Error('refused'); request.onerror?.(); }); return request; };
  });
  await phone.page.reload();
  await eventually(() => phone.page.locator('body').innerText(), /Your cards can’t be opened/);
  await phone.leave();
  await phone.comeBack();
  await phone.page.locator('#card').waitFor();
  assert.equal(await phone.position(), '1 of 3');
});
