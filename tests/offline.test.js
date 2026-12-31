// Opening the app without a connection, and getting a new version of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { device, eventually, website } from './helpers/device.js';
import { nouns } from './helpers/words.js';

const installed = async (t, options) => {
  const phone = await device(t, { serviceWorkers: 'allow', ...options });
  await eventually(() => phone.page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.active)), true, 20);  // its files are on the device now
  return phone;
};

test('without a connection the app opens, works, and keeps what you do', async t => {
  const site = await website(), phone = await installed(t, { site, words: nouns(4) });
  site.online = false;
  await phone.reopen();
  await phone.answer(true);
  await phone.go('Add a card');
  await phone.fill({ cs: 'nový', en: 'new' });
  await phone.inForm('Add');
  await eventually(async () => (await phone.stored()).length, 5);
  await phone.reopen();
  assert.equal(await phone.position(), '2 of 5');
  assert.equal(await phone.page.evaluate(async () => (await document.fonts.load('17px Jost')).length), 1, 'in its own font');
});

test('a new version is there the second time that the app opens', async t => {
  const site = await website(), phone = await installed(t, { site }), read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
  assert.match(await phone.text(), /Make your first deck/);
  site.changed['index.html'] = read('index.html').replace('Make your first deck', 'The new version');
  site.changed['sw.js'] = read('sw.js').replace(/VERSION = '.*?'/, "VERSION = 'new'");
  await phone.reopen();
  assert.match(await phone.text(), /Make your first deck/, 'the first time it still opens the old one, and fetches the new one');
  await phone.page.evaluate(() => navigator.serviceWorker.addEventListener('controllerchange', () => { window.newOneIsReady = true; }));
  await eventually(() => phone.page.evaluate(() => window.newOneIsReady), true, 20);
  site.online = false;
  await phone.reopen();
  assert.match(await phone.text(), /The new version/);
});
