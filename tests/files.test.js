// Saving a file and importing one: from this app, or from Mochi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { device, eventually } from './helpers/device.js';
import { answered, asWords, card as newCard, day, deckFile, file, nouns, word } from './helpers/words.js';
import { zip } from './helpers/zip.js';

const texts = async device => (await device.stored()).filter(w => !w.deleted).map(({ cs, en, note }) => [cs, en, note]);

test('a saved file brings everything to another device, and importing it twice does no harm', async t => {
  const phone = await device(t, { words: nouns(5) });
  await phone.answer(true);
  await phone.answer(false);
  await phone.go('Cards');
  await phone.openWord('ten hrad');
  await phone.press('Delete');
  await phone.go('Add a card');
  await phone.fill({ cs: 'nový', en: 'new', note: 'own' });
  await phone.inForm('Add');
  await phone.press('Close');
  const { name, text } = await phone.saveFile();
  assert.match(name, /^fercards-\d{4}-\d\d-\d\d\.json$/);

  const computer = await device(t, { computer: true });
  assert.equal(await computer.importFile(text), '5 cards added.');
  assert.deepEqual(await computer.stored(), await phone.stored());
  assert.equal(await computer.importFile(text), '0 cards added.');
  assert.deepEqual(await computer.stored(), await phone.stored());
});

test('a file with decks brings their settings and cards, and the newest choice and answer win', async t => {
  const phone = await device(t, { words: nouns(3) });
  await phone.cardsADay(30);
  const settings = { name: { value: 'Čeština', at: 5 }, cardsADay: { value: 10, at: 5 }, later: { value: ['x'], at: 1 } };
  const french = { id: 'french', settings: { name: { value: 'French', at: 1 } }, cards: [newCard('w0', 'le château', 'castle')] };
  const text = deckFile({ id: 'czech', settings, cards: [newCard('other', 'Ten hrad', 'castle', { f: answered({ '2026-01-01': true }) }), newCard('n', 'nový', 'new')] }, french);
  assert.equal(await phone.importFile(text), '2 cards added, 1 updated, in “Čeština”, “French”.');
  await phone.go('Review');
  assert.equal((await phone.card()).deck, 'Čeština');
  assert.equal(await phone.chosenCardsADay(), '30');
  assert.equal((await phone.answers())['w0 f'].length, 1);
  await phone.reopen();
  const saved = JSON.parse((await phone.saveFile()).text).decks;
  assert.deepEqual(saved.find(d => d.id === 'french'), french);
  assert.deepEqual(saved.find(d => d.id === 'czech').settings.later, settings.later, 'a setting from a later version is kept');
});

test('a word list in a file keeps its order, also after a change and in a saved file', async t => {
  const list = ['uno', 'dos', 'tres', 'cuatro', 'cinco'].map((front, i) => newCard(`n${i}`, front, `number ${i + 1}`, { order: i + 1 }));
  const phone = await device(t);
  assert.equal(await phone.importFile(deckFile({ id: 'spanish', settings: { name: { value: 'Spanish', at: 1 }, directions: { value: 'f', at: 1 } }, cards: list })), '5 cards added.');
  await phone.go('Cards');
  await phone.openWord('uno');
  await phone.fill({ note: 'masculine' });
  await phone.inForm('Save');
  await phone.reopen();
  const asked = [];
  for (const _ of list) { asked.push((await phone.card()).question); await phone.answer(true); }
  assert.deepEqual(asked, ['uno', 'dos', 'tres', 'cuatro', 'cinco']);
  const [{ cards }] = JSON.parse((await phone.saveFile()).text).decks;
  assert.deepEqual(cards.map(c => [c.front, c.order]).sort(([, a], [, b]) => a - b), list.map(c => [c.front, c.order]));
  assert.equal(await phone.importFile(deckFile({ id: 'broken', settings: {}, cards: [{ ...list[0], order: 'first' }] })), 'This Fercards file is damaged.');
});

test('on a phone, saving opens the share sheet', async t => {
  const phone = await device(t, { words: nouns(3), before: page => page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = async ({ files: [file] }) => { window.shared = [file.name, await file.text()]; };
  }) });
  await phone.go('Settings');
  await phone.press('Save backup');
  await eventually(() => phone.page.evaluate(() => Boolean(window.shared)), true);
  const [name, text] = await phone.page.evaluate(() => window.shared);
  assert.match(name, /^fercards-.*\.json$/);
  assert.equal(asWords(text).length, 3);
});

test('an older file doesn’t bring back a deleted word or an earlier text', async t => {
  const phone = await device(t, { words: nouns(2) }), { text } = await phone.saveFile();
  await phone.go('Cards');
  await phone.openWord('ten hrad');
  await phone.press('Delete');
  await phone.openWord('ta žába');
  await phone.fill({ en: 'corrected' });
  await phone.press('Save');
  assert.equal(await phone.importFile(text), '0 cards added.');
  assert.deepEqual(await texts(phone), [['ta žába', 'corrected', '']]);
});

test('the newest answer wins in each direction, and the answers from before it are added to the history', async t => {
  const phone = await device(t, { words: [word('a', 'ahoj', 'hi', { f: answered({ '2026-01-10': true }, 2000), r: answered({ '2026-01-05': true }, 1000) })] });
  await phone.importFile(file([word('a', 'ahoj', 'hi', { f: answered({ '2026-01-01': false, '2026-01-02': true }, 1000), r: answered({ '2026-01-08': false }, 3000) })]));
  const [{ f, r }] = await phone.stored(), days = state => state.log.map(([d]) => d);
  assert.deepEqual([days(f), days(r)], [[day('2026-01-01'), day('2026-01-02'), day('2026-01-10')], [day('2026-01-05'), day('2026-01-08')]]);
  assert.deepEqual(await phone.answers(), { 'a f': [false, true, true], 'a r': [true, false] });
  assert.equal(r.d, day('2026-01-08'), 'forgotten last, so due from that day');
});

test('a word that is already there under another name for the computer isn’t doubled', async t => {
  const phone = await device(t, { words: nouns(3) });
  assert.equal(await phone.importFile(file([word('other', 'Ten hrad', 'castle', { f: answered({ '2026-01-01': true }) }), word('other2', 'nový', 'new')])), '1 card added, 1 updated.');
  assert.equal((await phone.stored()).length, 4);
  assert.deepEqual(await phone.answers(), { 'w0 f': [true] });
});

// ---------- Mochi ----------

test('a Mochi export comes in with its notes and its history', async t => {
  const phone = await device(t), message = await phone.importFile(readFileSync(new URL('sample.mochi', import.meta.url)), 'sample.mochi');
  assert.equal(message, '3 cards added. 2 skipped: duplicates, archived or one-sided.');
  assert.deepEqual(await texts(phone), [['ten netopýr', 'bat', ''], ['plavat, já plavu', 'to swim', 'imperfective'], ['fajn', 'fine', 'colloquial']]);
  assert.deepEqual(await phone.answers(), { 'aaaaaaa1 f': [false, true, true], 'aaaaaaa1 r': [true, false], 'aaaaaaa3 f': [true] });
  const [bat] = await phone.stored();
  assert.deepEqual(bat.f.log.map(([d]) => d), ['2026-01-05', '2026-01-06', '2026-01-08'].map(day));
});

// Writes decks the way Mochi does, in Transit: a map is a list that starts with "^ ", and a longer name
// that was written before becomes a short code, such as "^4", or "^1B" after the first 44 names.
function transit(decks) {
  const names = [], digit = n => String.fromCharCode(48 + n);
  const name = text => {
    const n = names.indexOf(text);
    if (n < 0) { if (text.length > 3) names.push(text); return text; }
    return n < 44 ? `^${digit(n)}` : `^${digit(Math.floor(n / 44))}${digit(n % 44)}`;
  };
  const write = value => {
    if (Array.isArray(value)) return value.map(write);
    if (value && typeof value === 'object') return ['^ ', ...Object.entries(value).flatMap(([key, v]) => [name(`~:${key}`), write(v)])];
    return String(value).startsWith('~:') ? name(value) : value;
  };
  return zip({ 'data.json': JSON.stringify(write({ version: 2, decks })) });
}

test('Mochi cards in decks within decks come along, and those in the bin don’t', async t => {
  const card = (id, content, more) => ({ id: `~:${id}`, content, ...more }), phone = await device(t);
  const many = Array.from({ length: 50 }, (_, i) => card(`many${i}`, `slovo${i}\n---\nword${i}`));
  await phone.importFile(transit([
    { cards: [...many, card('a', 'pes\n---\ndog')], decks: [{ cards: [card('b', 'kočka\n---\ncat'), card('c', 'myš\n---\nmouse', { 'trashed?': true })], decks: [] }] },
    { cards: [card('d', 'kráva\n---\ncow')], decks: [], 'trashed?': true },
  ]), 'export.mochi');
  const found = await texts(phone);
  assert.deepEqual(found.filter(([cs]) => !cs.startsWith('slovo')), [['pes', 'dog', ''], ['kočka', 'cat', '']]);
  assert.equal(found.length, 52);
});

test('a Mochi markdown export comes in, without history', async t => {
  const phone = await device(t);
  const message = await phone.importFile(zip({ 'Czech/aaaa1111 - ten hrad.md': '# ten hrad\n---\ncastle\n`formal`', 'Czech/aaaa2222 - pes.md': 'pes\n---\ndog', 'Czech/aaaa3333 - pes.md': 'Pes\n---\ndog', 'Czech/aaaa4444 - one side.md': 'just a note', 'Czech/picture.png': '' }), 'export.zip');
  assert.match(message, /^2 cards added\. 2 skipped/);
  assert.deepEqual(await texts(phone), [['ten hrad', 'castle', 'formal'], ['pes', 'dog', '']]);
});

test('a file that can’t be used is refused with a reason, and nothing changes', async t => {
  const phone = await device(t, { words: nouns(2) }), before = await phone.stored();
  for (const [content, reason] of [
    ['hello', /damaged, or not from Fercards/],
    ['{ "x": 1 }', /not a Fercards file/],
    [file([{ id: 'a' }]), /damaged/],
    [file([word('a', 'ahoj', 'hi'), word('b', 'ano', 'yes', { f: { at: 1, log: [['Monday', true]] } })]), /damaged/],
    [deckFile({ id: 'czech', settings: {}, cards: [{ id: 'a', changed: 1, front: 'x' }] }), /damaged/],
    [deckFile({ settings: {}, cards: [] }), /damaged/],
    [deckFile(null), /damaged/],
    [deckFile({ id: '../x', settings: {}, cards: [] }), /damaged/],
    [deckFile({ id: 'x', settings: { name: { value: 5, at: 1 } }, cards: [] }), /damaged/],
    ['{ "app": "fercards", "version": 3, "decks": [] }', /newer version/],
    [deckFile(), /no decks/],
    [zip({ 'letter.txt': 'hello' }), /No cards found/],
    [zip({ 'data.edn': '{}' }), /choose JSON/],
    [zip({ 'data.json': '["^ ","~:decks",[]]' }), /No cards with two sides/],
    [zip({ 'a.md': 'a\n---\nb' }).subarray(0, 60), /damaged/],
  ]) assert.match(await phone.importFile(content), reason);
  assert.deepEqual(await phone.stored(), before);
});
