// The list of words, and the form to add or edit one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, eventually } from './helpers/device.js';
import { answered, nouns, word } from './helpers/words.js';

test('search finds a word by its Czech, English or note, also without accents or capitals', async t => {
  const phone = await device(t, { words: [word('a', 'číst', 'to read', { note: 'imperfective' }), word('b', 'přečíst', 'to read', { note: 'perfective' }), word('c', 'Vánoce', 'Christmas')] });
  await phone.go('Cards');
  for (const [text, found] of [['cist', ['číst', 'přečíst']], ['PŘEČ', ['přečíst']], ['christ', ['Vánoce']], ['imperf', ['číst']], ['', ['číst', 'přečíst', 'Vánoce']]]) {
    await phone.search(text);
    assert.deepEqual(await phone.list(), found, text);
    assert.match(await phone.text(), text ? new RegExp(`^${found.length} of 3 cards$`, 'm') : /^3 cards$/m);
  }
  assert.equal((await phone.rows())[0].en, 'to read · imperfective', 'the note stands apart');
  await phone.search('xyz');
  assert.match(await phone.text(), /No matches/);
});

test('the list can be put in order in several ways', async t => {
  const phone = await device(t, { date: '2027-01-10T12:00+01:00', words: [
    word('a', 'ten chléb', 'bread', { added: 1, f: answered({ '2027-01-09': true }) }),
    word('b', 'ta hora', 'mountain', { added: 4, r: answered({ '2027-01-01': true }) }),
    word('c', 'to auto', 'car', { added: 3 }),
    word('d', 'číst', 'to read', { added: 2, f: answered({ '2027-01-08': false }) }),
    word('e', 'cena', 'price', { added: 5 }),
    word('f', 'To bolí', 'It hurts', { added: 0 }),
  ] });
  await phone.go('Cards');
  for (const [order, list] of [
    ['A to Z', ['to auto', 'cena', 'číst', 'ta hora', 'ten chléb', 'To bolí']],  // without ten, ta and to, and in the Czech order: ch comes after h
    ['Last reviewed', ['ten chléb', 'číst', 'ta hora', 'to auto', 'cena', 'To bolí']],
    ['Due first', ['ta hora', 'číst', 'ten chléb', 'to auto', 'cena', 'To bolí']],
    ['Newest', ['cena', 'ta hora', 'to auto', 'číst', 'ten chléb', 'To bolí']],
  ]) {
    await phone.sort(order);
    assert.deepEqual(await phone.list(), list, order);
  }
});

test('the most missed words come first, counted over the last 10 answers in each direction', async t => {
  const log = text => ({ at: 1, log: [...text].map((c, i) => [20800 + i, c === 'x' ? 0 : 1]) });  // x is forgotten
  const phone = await device(t, { date: '2027-01-10T12:00+01:00', words: [
    word('a', 'learned', 'a', { f: log('xxxxxxxxx.........x') }),  // 10 misses, of which 1 in the last 10
    word('b', 'both', 'b', { f: log('xx.'), r: log('x.x') }),
    word('c', 'one', 'c', { r: log('xxx') }),
    word('d', 'never', 'd', { f: log('..') }),
    word('e', 'new', 'e'),
    word('f', 'also three', 'f', { f: log('xxx.') }),
  ] });
  await phone.go('Cards');
  await phone.sort('Most missed');
  assert.deepEqual((await phone.rows()).map(({ cs, when }) => [cs, when.split(',')[0]]), [
    ['both', 'Missed 4 of the last 6'], ['also three', 'Missed 3 of the last 4'], ['one', 'Missed 3 of the last 3'],
    ['learned', 'Missed 1 of the last 10'], ['never', 'Missed 0 of the last 2'], ['new', 'New'],
  ]);
  await phone.sort('A to Z');
  assert.match((await phone.rows())[0].when, /^Due/);
});

test('the list says when a card is due, or in the order “Last reviewed” when that was', async t => {
  const dates = {
    '2027-01-10': ['Due in 3 days', 'Reviewed today'],
    '2027-01-08': ['Due tomorrow', 'Reviewed 2 days ago'],
    '2027-01-07': ['Due today', 'Reviewed 3 days ago'],
    '2027-01-06': ['Due yesterday', 'Reviewed 4 days ago'],
    '2027-01-01': ['Due 6 days ago', 'Reviewed 9 days ago'],
    '2026-12-20': ['Due 3 weeks ago', 'Reviewed 3 weeks ago'],
    '2026-10-10': ['Due 3 months ago', 'Reviewed 3 months ago'],
    '2024-01-10': ['Due 3 years ago', 'Reviewed 3 years ago'],
  };
  const phone = await device(t, { date: '2027-01-10T12:00+01:00', words: [word('new', 'nový', 'new'), ...Object.keys(dates).map(date => word(date, date, date, { from: 'me', f: answered({ [date]: true }) }))] });
  await phone.go('Cards');
  for (const [i, order] of ['A to Z', 'Last reviewed'].entries()) {
    await phone.sort(order);
    assert.deepEqual(Object.fromEntries((await phone.rows()).map(({ cs, when }) => [cs, when])), { ...Object.fromEntries(Object.entries(dates).map(([date, texts]) => [date, texts[i]])), nový: 'New' });
  }
});

test('a card without answers opens without a history', async t => {
  const phone = await device(t, { words: nouns(1) });
  await phone.press('Edit');
  assert.doesNotMatch(await phone.form(), /Front to back|New/);
});

test('a tap on a word opens it, with its history, to edit it', async t => {
  const phone = await device(t, { date: '2027-01-10T12:00+01:00', words: [word('a', 'dum', 'hosue', { from: 'me', r: answered({ '2027-01-06': false, '2027-01-09': true }) })] });
  await phone.go('Cards');
  await phone.openWord('dum');
  assert(!await phone.keyboardIsUp(), 'so that its history is in sight');
  assert.match(await phone.form(), /Front to back\s+New\s+Back to front\s+Knew it yesterday, due .*Knew it 1 of 2 times/);
  await phone.fill({ cs: 'ten dům', en: 'house', note: 'also: home' });
  await phone.press('Save');
  const [{ cs, en }] = await phone.rows();
  assert.deepEqual([cs, en], ['ten dům', 'house · also: home']);
  assert.deepEqual(await phone.answers(), { 'a r': [false, true] }, 'its answers stay');
});

test('a message on the Cards screen leaves the search and the link to the archived words free', async t => {
  for (const computer of [false, true]) {
    const it = await device(t, { computer, words: nouns(6).map((w, i) => i < 5 ? w : { ...w, archived: { value: true, at: 1 } }) });
    await it.go('Cards');
    await it.openWord('ten hrad');
    await it.inForm('Delete');
    assert.match(await it.message(), /^Deleted/);
    const link = await it.button('1 no longer asked').boundingBox(), undo = await it.button('Undo').boundingBox();
    assert(undo.y > link.y + link.height, `${undo.y} is below ${link.y}`);
    await it.press('Undo');
    assert.equal((await it.list()).length, 5);
  }
});

test('a deleted word can be brought back, with its answers', async t => {
  const phone = await device(t, { words: [word('a', 'ahoj', 'hi', { f: answered({ '2026-01-05': true }) }), word('b', 'ano', 'yes')] });
  await phone.go('Cards');
  await phone.openWord('ahoj');
  await phone.press('Delete');
  assert.deepEqual([await phone.list(), await phone.message()], [['ano'], 'Deleted “ahoj”']);
  await eventually(() => phone.answers(), {});
  await phone.press('Undo');
  assert.deepEqual(await phone.list(), ['ahoj', 'ano']);
  await eventually(() => phone.answers(), { 'a f': [true] });
});

test('a message, with its Undo, stays for 6 seconds, also when another one came just before', async t => {
  const phone = await device(t, { date: '2027-01-10T12:00+01:00', words: nouns(3) });
  await phone.go('Cards');
  for (const cs of ['ta žába', 'to jezero']) {
    await phone.openWord(cs);
    await phone.press('Delete');
    await phone.wait(4);
    assert.equal(await phone.message(), `Deleted “${cs}”`);
  }
  await phone.wait(3);
  assert.equal(await phone.message(), '');
});

test('after adding a word, the form is ready for the next one', async t => {
  const phone = await device(t, { words: nouns(2) });
  await phone.go('Add a card');
  const form = await phone.form();
  assert(form.includes('Add to Czech') && !form.includes('Delete'));
  for (const [cs, en] of [['nový', 'new'], ['starý', 'old']]) {
    await phone.page.keyboard.type(cs);  // the cursor is already in the box
    await phone.fill({ en });
    await phone.inForm('Add');
    assert.match(await phone.form(), new RegExp(`Added “${cs}”`));
  }
  await phone.fill({ cs: '  ', en: 'nothing' });
  await phone.inForm('Add');
  assert.match(await phone.form(), /Fill in the front and the back/);
  await phone.press('Close');
  await phone.answerQuestion('Don’t add');
  await phone.go('Add a card');
  assert.equal(await phone.form(), form, 'the next time, those messages are gone');
  await phone.press('Close');
  await phone.go('Cards');
  await phone.sort('Newest');
  assert.deepEqual((await phone.list()).slice(0, 2), ['starý', 'nový']);
  assert.equal((await phone.list()).length, 4);
});

test('adding a word that is already there gives a warning', async t => {
  const phone = await device(t, { words: nouns(2) });
  await phone.go('Add a card');
  await phone.fill({ cs: 'Ta zaba' });
  assert.match(await phone.form(), /Already in this deck: ta žába, frog/);
  await phone.fill({ cs: 'Ta zabka' });
  assert.doesNotMatch(await phone.form(), /Already/);
});

test('texts show as they are, also when they look like code, and fit the screen', async t => {
  const cs = '<b>tučně</b> & „uvozovky“', en = '<img src=x onerror=alert(1)>', phone = await device(t, { words: [word('a', cs, en), word('b', 'n'.repeat(80), 'x'.repeat(80))] });
  await phone.go('Cards');
  assert.deepEqual((await phone.rows()).map(row => [row.cs, row.en])[0], [cs, en]);
  assert(await phone.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await phone.openWord('tučně');
  await phone.press('Delete');
  assert.equal(await phone.message(), `Deleted “${cs}”`);
  await phone.press('Undo');
  await phone.go('Review');
  const texts = (await phone.finish()).map(card => card.question);
  assert(texts.includes(cs) || texts.includes(en));
});

// ---------- Closing the form ----------

const WAYS = { 'the Close button': phone => phone.press('Close'), 'a tap beside it': phone => phone.tapBesideForm(), Escape: phone => phone.key('Escape') };

for (const [way, close] of Object.entries(WAYS)) test(`closing the form with ${way} asks about a change that isn’t saved`, async t => {
  const phone = await device(t, { words: [word('a', 'ahoj', 'hi')] });
  await phone.go('Cards');
  await phone.openWord('ahoj');
  await close(phone);
  assert(!await phone.formIsOpen(), 'without a change there is no question');

  await phone.openWord('ahoj');
  await phone.fill({ en: 'hello' });
  for (let i = 0; i < 2; i++) {
    await close(phone);
    assert.equal(await phone.question(), 'Save your changes?');
    await phone.key('Escape');  // back to the form
    assert.deepEqual([await phone.question(), await phone.formIsOpen(), await phone.inField('en')], ['', true, 'hello']);
  }
  await close(phone);
  await phone.answerQuestion('Don’t save');
  assert.deepEqual([await phone.formIsOpen(), (await phone.rows())[0].en], [false, 'hi']);

  await phone.openWord('ahoj');
  await phone.fill({ en: 'hello' });
  await close(phone);
  await phone.answerQuestion('Save');
  assert.deepEqual([await phone.formIsOpen(), (await phone.rows())[0].en], [false, 'hello']);
});

test('in the question about a change, Enter saves it', async t => {
  const computer = await device(t, { computer: true, words: [word('a', 'ahoj', 'hi')] });
  await computer.go('Cards');
  await computer.openWord('ahoj');
  await computer.fill({ en: 'hello' });
  await computer.key('Escape');
  await computer.key('Enter');
  assert.deepEqual([await computer.formIsOpen(), (await computer.rows())[0].en], [false, 'hello']);
});

test('when the browser closes the form by itself, a change is still asked about', async t => {
  const phone = await device(t, { words: [word('a', 'ahoj', 'hi')] });
  await phone.go('Cards');
  await phone.openWord('ahoj');
  await phone.fill({ en: 'hello' });
  await phone.forceFormClosed();
  await eventually(() => phone.question(), 'Save your changes?');
  await phone.answerQuestion('Save');
  assert.deepEqual([await phone.formIsOpen(), (await phone.rows())[0].en], [false, 'hello']);
});

test('a card that is half filled in is not lost by closing the form', async t => {
  const phone = await device(t, { words: nouns(1) });
  await phone.go('Add a card');
  await phone.fill({ cs: 'nový' });
  await phone.press('Close');
  assert.equal(await phone.question(), 'Add this card?');
  await phone.answerQuestion('Add');
  assert.match(await phone.form(), /Fill in the front and the back/);
  await phone.fill({ en: 'new' });
  await phone.press('Close');
  await phone.answerQuestion('Add');
  assert(!await phone.formIsOpen());
  await eventually(async () => (await phone.stored()).filter(w => w.cs === 'nový').length, 1);
});

test('Save is grey until something has changed', async t => {
  const phone = await device(t, { words: [word('a', 'ahoj', 'hi')] }), save = phone.button('Save');
  await phone.go('Cards');
  await phone.openWord('ahoj');
  assert(await save.isDisabled());
  await phone.fill({ en: 'hello' });
  assert(await save.isEnabled());
  await phone.fill({ en: 'hi' });
  assert(await save.isDisabled());
});

test('Close and Save stay at the top when the form scrolls', async t => {
  const phone = await device(t, { viewport: { width: 375, height: 400 }, words: [word('a', 'ahoj', 'hi')] });
  await phone.go('Cards');
  await phone.openWord('ahoj');
  await phone.button('Delete').scrollIntoViewIfNeeded();
  for (const name of ['Close', 'Save']) assert((await phone.button(name).boundingBox()).y < 60, name);
});
