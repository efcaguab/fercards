// A phone or computer with the app on it. The tests use it the way a person does: they press buttons,
// type, swipe, and read what is on the screen. This is the only test file that knows what the screens
// are made of. When a screen changes, change it here and leave the tests as they are.
import assert from 'node:assert/strict';
import { after } from 'node:test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { answersIn, file } from './words.js';
import { ears } from './ears.js';

let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch {
  throw new Error('This test needs Playwright. Run: npm install --no-save playwright && npx playwright install chromium');
}
let browser, everyday;
const servers = [];
after(async () => {
  for (const server of servers) { server.close(); server.closeAllConnections(); }
  await (await browser)?.close();
});

// Puts the app online, on this computer only. `changed` holds files to serve instead of the real
// ones, and without `online` nothing answers.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
export async function website() {
  const site = { online: true, changed: {} }, server = createServer(async (request, reply) => {
    if (!site.online) return request.destroy();
    const name = new URL(request.url, 'http://x').pathname.slice(1) || 'index.html';
    try {
      const body = site.changed[name] ?? await readFile(new URL(`../../${name}`, import.meta.url));
      reply.writeHead(200, { 'content-type': TYPES[extname(name)] ?? 'application/octet-stream' }).end(body);
    } catch { reply.writeHead(404).end(); }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  servers.push(server);
  return Object.assign(site, { url: `http://127.0.0.1:${server.address().port}/` });
}

// Reads until it is as expected, for things that take a moment. After some seconds it fails with the difference.
export async function eventually(read, expected, seconds = 5) {
  for (const end = Date.now() + 1000 * seconds; ;) {
    const actual = await read();
    try { return expected instanceof RegExp ? assert.match(actual, expected) : assert.deepEqual(actual, expected); } catch (e) { if (Date.now() > end) throw e; }
    await new Promise(next => setTimeout(next, 25));
  }
}

// Opens the app on a new device, which is thrown away when the test `t` ends.
//   words     are imported first
//   date      sets the clock, such as '2027-01-10T21:00+01:00'
//   github    takes the place of api.github.com, see github.js. Without it there is no connection to GitHub
//   voices, iphone, soundFails   see ears.js
//   before    runs before the app opens for the first time
// Other options go to Playwright. An error in the app makes the test fail.
export async function device(t, { computer = false, words, date, github, voices = [{ lang: 'cs-CZ', voiceURI: 'Zuzana', localService: true }], iphone, soundFails, before, site, ...options } = {}) {
  browser ??= chromium.launch();
  const context = await (await browser).newContext({
    ...(computer ? { viewport: { width: 1200, height: 800 } } : { viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true }),
    reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: 'Europe/Prague', ...options,
  });
  if (date) await context.clock.install({ time: new Date(date) });
  await context.route('https://api.github.com/**', route => github ? github.handle(route) : route.abort());
  await context.addInitScript(ears, { voices, iphone, soundFails });
  context.setDefaultTimeout(5000);
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (/Content.Security/.test(m.text())) errors.push(m.text()); });
  t.after(async () => {
    await context.close();
    for (const e of errors) t.diagnostic(e);
    assert.deepEqual(errors, [], 'errors in the app');
  });

  const { url } = site ?? await (everyday ??= website());
  if (before) { await page.goto(url + 'manifest.webmanifest'); await before(page); }
  await page.goto(url);
  const it = new Device(page, context, computer);
  await it.ready();
  if (words) await it.importFile(file(words));
  return it;
}

// A colour of the page, such as 'rgb(36, 84, 198)' or 'color(srgb 0.14 0.33 0.78)', as a person would call it.
function colourName(rgb) {
  const [r, g, b, visible = 1] = rgb.match(/[\d.]+/g).map((n, i) => rgb.startsWith('color') && i < 3 ? 255 * n : Number(n)), high = Math.max(r, g, b), range = high - Math.min(r, g, b);
  if (!visible) return 'none';
  if (range < 40) return high < 128 ? 'black' : 'grey';
  const hue = (60 * (high === r ? (g - b) / range : high === g ? 2 + (b - r) / range : 4 + (r - g) / range) + 360) % 360;
  return hue < 20 || hue > 340 ? 'red' : hue < 70 ? 'yellow' : hue < 170 ? 'green' : 'blue';
}

const FIELDS = { cs: 'Front', en: 'Back', note: 'Note' };  // the boxes in the form for a card

class Device {
  constructor(page, context, computer) { Object.assign(this, { page, context, computer }); }

  // ---------- What a person sees ----------

  // The card on the screen, or null when there is none. `answer` is null while it is covered.
  // `name` says which card it is, such as "w3 f", and `direction` which side is the question, as in a deck with
  // Czech on the front and English on the back. These two are not on the screen, `deck` is.
  async card() {
    const card = await this.page.evaluate(() => {
      const find = id => document.getElementById(id), text = el => el?.innerText.trim() ?? '';
      if (!find('card').checkVisibility()) return null;
      return {
        question: text(find('question').querySelector('strong')),
        answer: find('show').checkVisibility() ? null : text(find('reply').querySelector('strong')),
        note: text(document.querySelector('#card small')),
        deck: text(find('direction')), last: text(find('last')), position: text(find('position')),
      };
    });
    if (!card) return null;
    const w = (await this.stored()).find(w => [w.cs, w.en].includes(card.question));
    const forward = w?.cs === card.question;
    return { ...card, name: `${w?.id} ${forward ? 'f' : 'r'}`, direction: forward ? 'Czech → English' : 'English → Czech' };
  }
  // Whether the card only lets you hear the question.
  isHidden = async () => await this.sees('Show word') && !await this.page.locator('#card strong').count();
  speakerMoves = () => this.page.locator('#question .waves').evaluate(el => getComputedStyle(el).animationName !== 'none');
  position = async () => (await this.card())?.position;

  // The bar above the card: the part that is filled with known cards, and the part that is grey with missed ones.
  bar = () => this.page.evaluate(() => {
    const bar = document.getElementById('progress'), known = bar.value / bar.max;
    return { known, missed: parseFloat(bar.style.getPropertyValue('--answered')) / 100 - known };
  });

  // The colour of the Czech side.
  colour = async () => colourName(await this.page.locator('#card .front').evaluate(el => getComputedStyle(el).backgroundColor));
  // The gender that the card names, or '' when it names none.
  gender = async () => (await this.page.locator('#card em').allInnerTexts()).join();
  // What the Settings screen says about the colours: { masculine: 'blue', ... }.
  colourKey = async () => Object.fromEntries((await this.page.locator('#genders-key:visible span').evaluateAll(all => all.map(el => (
    [el.innerText, getComputedStyle(el.querySelector('i')).backgroundColor])))).map(([name, rgb]) => [name, colourName(rgb)]));
  // What has a colour on the screen and shouldn't. Only the genders and Delete may have one.
  strayColours = async () => (await this.page.evaluate(() => [...document.querySelectorAll('body *')]
    .filter(el => el.checkVisibility() && !el.closest('.masculine, .feminine, .neuter, .danger'))
    .flatMap(el => ['color', 'backgroundColor', 'backgroundImage', 'borderTopColor', 'outlineColor'].flatMap(part => (
      (getComputedStyle(el)[part].match(/(rgba?|color)\(.*?\)/g) ?? []).map(rgb => [rgb, `${part} of ${el.id || el.closest('[id]').id}`]))))))
    .filter(([rgb]) => !['none', 'black', 'grey'].includes(colourName(rgb))).map(([, where]) => where);

  // The ring around the button that has the focus, and what is behind it: ['grey', 'black'] can be seen.
  ring = async () => (await this.page.evaluate(() => {
    const ring = getComputedStyle(document.activeElement).outlineColor;
    let el = document.activeElement, behind;
    do behind = getComputedStyle(el).backgroundColor; while (/, 0\)/.test(behind) && (el = el.parentElement));
    return [ring, behind];
  })).map(colourName);

  // Whether the border of the card is dark, which says that letting go counts.
  darkBorder = () => this.page.locator('#card').evaluate(el => getComputedStyle(el).borderTopColor).then(colour => colourName(colour) === 'black');
  // The stamp on a card that is being swiped: { says, counts }, or null. It is solid when letting go counts.
  async stamp() {
    const [stamp] = await this.page.locator('.stamp').evaluateAll(all => all.map(el => ({ text: el.innerText, ...(({ opacity, backgroundColor, display }) => ({ opacity, backgroundColor, display }))(getComputedStyle(el)) })).filter(el => Number(el.opacity) && el.display !== 'none'));
    return stamp ? { says: stamp.text, counts: colourName(stamp.backgroundColor) === 'black' } : null;
  }
  // How far the card is from its place, in pixels.
  offset = () => this.page.locator('#card').evaluate(card => Math.round(card.getBoundingClientRect().x - card.parentElement.getBoundingClientRect().x));

  zoom = () => this.page.evaluate(() => visualViewport.scale);  // 1 is the normal size

  text = () => this.page.locator('main:visible').innerText();
  // Whether a text is on the part of the page that shows, and not hidden behind the header.
  isInSight = text => this.page.locator('main:visible').getByText(text, { exact: true }).evaluate(el => {
    const { top, bottom } = el.getBoundingClientRect(), header = el.closest('main').querySelector('header').getBoundingClientRect();
    return top >= header.bottom && bottom <= innerHeight;
  });
  message = async () => await this.page.locator('#toast').isVisible() ? this.page.locator('#toast span').innerText() : '';
  sees = async button => await this.button(button).count() > 0;
  canPress = button => this.button(button).isEnabled();  // or whether it is grey
  // What the menu says. A phone has to open it for that.
  async menu() {
    if (!this.computer) await this.press('Menu');
    const text = await this.page.locator('nav').innerText();
    if (!this.computer) await this.key('Escape');
    return text;
  }
  // Whether there is a dot on the button of the menu, or on Settings on a computer, to say that the sync has stopped.
  hasDot = () => this.page.locator(this.computer ? 'nav [data-tab=settings]' : '.menu:visible').evaluate(el => getComputedStyle(el, '::after').content !== 'none');
  menuIsOpen = () => this.page.locator('nav').isVisible();
  openScreen = async () => (await this.page.locator('nav [aria-current]').textContent()).match(/[a-z]+/i)[0];  // as marked in the menu

  keyboardIsUp = () => this.page.evaluate(() => document.activeElement.matches('input, textarea'));

  // The list on the Cards screen: { cs, en, when }. An archived word has no `when`.
  rows = () => this.page.locator('#rows li').evaluateAll(rows => rows.map(row => {
    const text = what => row.querySelector(what)?.innerText;
    return { cs: text('strong'), en: text('span'), when: text('.when') };
  }));
  list = async () => (await this.rows()).map(row => row.cs);

  // The numbers on the History screen: { today: '3', ... }.
  numbers = () => this.page.locator('#numbers div').evaluateAll(all => Object.fromEntries(all.map(el => [el.querySelector('dt').innerText, el.querySelector('dd').innerText])));
  // The days up to today on the History screen: { date, reviews, shade }.
  calendar = () => this.page.locator('#calendar i:not(.future)').evaluateAll(squares => squares
    .map(el => { const [, date, reviews] = el.dataset.day.match(/^\w+ (.*): (\d+)$/); return { date, reviews: Number(reviews), shade: Number(el.dataset.n) }; }));
  // The months there: { name, days, column }, with the days that are still to come, and the column of the first one. Monday is 0.
  months = () => this.page.locator('#calendar section').evaluateAll(all => all.map(el => {
    const days = [...el.querySelectorAll('i')], lefts = [...new Set(days.map(day => Math.round(day.getBoundingClientRect().left)))].sort((a, b) => a - b);
    return { name: el.querySelector('b').innerText, days: days.length, column: lefts.indexOf(Math.round(days[0].getBoundingClientRect().left)) };
  }));
  // What the line above it says about the day that is touched, or that the mouse is on.
  chosenDay = () => this.page.locator('#calendar-day').innerText();
  // Where the square of a day is, such as '13 Jan': [x, y].
  async whereIs(date) {
    const box = await this.page.locator(`#calendar i[data-day*=" ${date}:"]`).boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  }

  // ---------- What a person does ----------

  button(name, within = this.page) { return within.getByRole('button', { name: new RegExp(`^${name}`) }); }
  tap = what => this.computer ? what.click() : what.tap();
  press = name => this.tap(this.button(name));
  key = name => this.page.keyboard.press(name);
  tapCard = () => this.tap(this.page.locator('#direction'));

  go = screen => this.inMenu(screen);  // Review, Cards, Add a card, History or Settings

  // Answers the card on the screen, and waits until it is gone. It doesn't use “Show answer”, because the app ignores a tap right after that.
  async answer(knew) {
    if (await this.sees('Show answer')) await this.tapCard();
    await this.press(knew ? 'Knew it' : 'Didn’t know');
    await this.button('Knew it').waitFor({ state: 'hidden' });
  }
  // Answers cards until there are none left. Returns them in the order in which they came.
  async finish(knows = () => true) {
    const cards = [];
    for (let card; card = await this.card();) {
      assert(cards.push(card) < 100, 'the round never ends');
      await this.answer(knows(card));
    }
    return cards;
  }

  // Moves a finger over the card, dx to the right and dy down, with `pause` milliseconds for each step.
  // `end: null` keeps the finger on the screen.
  async drag(dx, { dy = 0, from = '#question', steps = 8, pause = 20, end = 'touchEnd' } = {}) {
    const box = await this.page.locator(from).boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await this.finger('touchStart', x, y);
    for (let i = 1; i <= steps; i++) {
      this.touchTime += pause / 1000;
      await this.finger('touchMove', x + dx * i / steps, y + dy * i / steps);
      await this.page.waitForTimeout(pause);
    }
    if (end) await this.finger(end);
  }
  finger = (type, x, y) => this.fingers(type, ...(x === undefined ? [] : [[x, y]]));
  async fingers(type, ...places) {
    this.touchscreen ??= await this.context.newCDPSession(this.page);
    // The app sees these times, so a slow computer doesn't make the finger slower.
    if (type === 'touchStart') this.touchTime = Date.now() / 1000;
    await this.touchscreen.send('Input.dispatchTouchEvent', { type, timestamp: this.touchTime, touchPoints: places.map(([x, y], id) => ({ x, y, id })) });
  }
  // Puts a finger on the card and a second one beside it, `gap` away, or on `other`, and moves them `apart`.
  // Before the second one comes, the first one moves `alone`. All in pixels.
  async spread({ from = '#question', gap = 20, apart = 200, alone = 0, other } = {}) {
    const middle = async what => { const box = await this.page.locator(what).boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2]; };
    const [x, y] = await middle(from), [x2, y2] = other ? await middle(other) : [x + gap, y];
    await this.finger('touchStart', x, y);
    for (let dx = 10; dx <= alone; dx += 10) await this.finger('touchMove', x - dx, y);
    for (let i = 0; i <= 10; i++) {
      await this.fingers(i ? 'touchMove' : 'touchStart', [x - alone - apart * i / 20, y], [x2 + apart * i / 20, y2]);
      await this.page.waitForTimeout(16);
    }
    await this.finger('touchEnd');
  }

  practise = async directions => { await this.go('Settings'); await this.page.getByLabel('Practise').selectOption(directions); };
  practised = async () => { await this.go('Settings'); return this.page.locator('#directions option:checked').innerText(); };
  rename = async name => { await this.go('Settings'); const box = this.page.getByRole('textbox', { name: 'Name' }); await box.fill(name); await box.press('Enter'); };
  readAloud = async (side, language = 'Off') => { await this.go('Settings'); await this.page.getByLabel(`Read the ${side} aloud`).selectOption(language); };
  cardsADay = async n => { await this.go('Settings'); await this.page.getByLabel('Cards a day').selectOption(String(n)); };
  chosenCardsADay = async () => { await this.go('Settings'); return this.page.getByLabel('Cards a day').evaluate(select => select.selectedOptions[0]?.text); };
  search = text => this.page.getByRole('searchbox').fill(text);
  sort = order => this.page.getByLabel('Order').selectOption(order);
  openWord = text => this.tap(this.page.locator('#rows button', { hasText: text }));
  nameDeck = name => this.page.getByRole('dialog').getByLabel('Name').fill(name);  // in the window for a new one
  fill = async text => { for (const [field, value] of Object.entries(text)) await this.page.getByRole('dialog').getByLabel(FIELDS[field]).fill(value); };
  inForm = button => this.tap(this.button(button, this.page.getByRole('dialog')));  // there may be one with the same name behind it
  form = () => this.page.getByRole('dialog').innerText();
  formIsOpen = () => this.page.locator('#editor').isVisible();
  inField = field => this.page.getByRole('dialog').getByLabel(FIELDS[field]).inputValue();
  forceFormClosed = () => this.page.evaluate(() => document.getElementById('editor').close());  // as Android may do when Back is pressed twice
  tapBesideForm = async () => { const { width, height } = this.page.viewportSize(); await this.page.mouse.click(width / 2, height - 3); };
  // The question about a change that isn't saved, or '' when there is none. It lies over the form.
  question = async () => await this.page.locator('#unsaved').isVisible() ? this.page.locator('#unsaved h2').innerText() : '';
  answerQuestion = button => this.tap(this.page.locator('#unsaved').getByRole('button', { name: button, exact: true }));

  // ---------- Decks ----------

  // The decks in the menu: { name, left, open }. `left` is the number of cards that are left today.
  decks = () => this.page.locator('#decks button').evaluateAll(all => all.map(el => (
    { name: el.querySelector('span').textContent, left: Number(el.querySelector('b')?.textContent ?? 0), open: el.getAttribute('aria-pressed') === 'true' })));
  left = async () => (await this.decks()).find(deck => deck.open).left;
  // Opens the menu on a phone, and presses something in it.
  async inMenu(name) {
    if (await this.sees('Menu')) await this.press('Menu');
    await this.tap(this.button(name, this.page.locator('nav')));
  }
  openDeck = name => this.inMenu(name);
  // The choice under Read aloud in the menu: Off, On or Listen first. Returns what is chosen after that.
  async chooseReading(how) {
    if (await this.sees('Menu')) await this.press('Menu');
    await this.tap(this.button(how, this.page.getByRole('group', { name: 'Read aloud' })));
    return this.reading();
  }
  reading = () => this.page.locator('#read-aloud [aria-pressed=true]').textContent();
  // Makes a deck, maybe from a file: { file, called }. Returns what the window says if it stays open.
  async newDeck(name, { file, called = 'cards.zip' } = {}) {
    await this.inMenu('New deck');
    const window = this.page.getByRole('dialog');
    if (name) await window.getByLabel('Name').fill(name);
    if (file) {
      await this.choose(file, called, () => this.inForm('Add cards from a file'));
      // Then the button has the name of the file, or there is a message, or the window is closed.
      await eventually(() => this.page.evaluate(() => document.getElementById('new-deck').open && document.getElementById('new-file').textContent === 'Add cards from a file' && !document.getElementById('new-hint').textContent), false);
    }
    if (await window.isVisible() && await this.canPress('Create')) await this.press('Create');
    return await window.isVisible() ? window.innerText() : '';
  }
  async deleteDeck() {
    await this.go('Settings');
    await this.press('Delete deck');
    await this.tap(this.page.getByRole('dialog').getByRole('button', { name: 'Delete' }));
  }

  async choose(content, name, press) {
    const chooser = this.page.waitForEvent('filechooser');
    await press();
    await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(content) });
  }
  // The same with a file that takes long to read. Returns what lets the app go on with it.
  async slowFile(...how) {
    await this.page.evaluate(() => {
      const read = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = async function () { Blob.prototype.arrayBuffer = read; await new Promise(go => { window.goOn = go; }); return read.call(this); };
    });
    await this.choose(...how);
    await eventually(() => this.page.evaluate(() => Boolean(window.goOn)), true);
    return () => this.page.evaluate(() => { window.goOn(); delete window.goOn; });
  }
  // Reads a file with “Add cards from a file” of the deck that is open. Without one, it makes a new deck with the file.
  // Returns the message about it.
  async importFile(content, name = 'words.json') {
    if (!(await this.decks()).length) await this.newDeck('', { file: content, called: name });
    else {
      if (!await this.sees('Add cards from a file')) await this.go('Settings');
      await this.choose(content, name, () => this.press('Add cards from a file'));
    }
    await eventually(async () => ['', 'Reading the file…'].includes(await this.message()), false);
    return this.message();
  }
  // Presses "Save backup". Returns its name and what is in it.
  async saveFile() {
    await this.go('Settings');
    const download = this.page.waitForEvent('download');
    await this.press('Save backup');
    return { name: (await download).suggestedFilename(), text: await readFile(await (await download).path(), 'utf8') };
  }

  // ---------- Time, and leaving the app ----------

  ready = () => this.page.locator('main:visible').waitFor();
  // Closes the app and opens it again. Storing an answer takes a few milliseconds, and reading the words waits for that.
  reopen = async () => { await this.stored(); await this.reload(); };
  reload = async () => { await this.page.reload(); await this.ready(); };
  // Opens the app in a second window of the same browser.
  async anotherWindow() {
    const page = await this.context.newPage(), it = new Device(page, this.context, this.computer);
    await page.goto(this.page.url());
    await it.ready();
    return it;
  }
  leave = () => this.page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  comeBack = () => this.page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  setDate = date => this.page.clock.setSystemTime(new Date(date));
  wait = seconds => this.page.clock.fastForward(1000 * seconds);

  // ---------- Sync ----------

  // Fills in the form on the Settings screen, or only the token. Returns what the screen says then.
  async connect({ repository = 'me/words', token = 'good' } = {}) {
    await this.go('Settings');
    if (await this.sees('Set up')) await this.press('Set up');
    if (repository) await this.page.getByLabel('Repository').fill(repository);
    await this.page.getByLabel('Token').fill(token);
    await this.press('Connect');
    return this.syncResult();
  }
  sync = async () => { await this.go('Settings'); await this.press('Sync now'); return this.syncResult(); };
  async syncResult() {
    const status = this.page.locator('#sync-status');
    await eventually(async () => await status.isVisible() && await status.innerText() !== 'Syncing…', true);
    return status.innerText();
  }

  // ---------- What a person hears ----------

  // What was read aloud since the last time this was asked.
  heard = async () => (await this.page.evaluate(() => window.heard.splice(0))).map(({ text }) => text);
  // The same, but first waits until the sound is over, because the voice waits for that too.
  async heardAfterSound() {
    await this.page.evaluate(() => new Promise(done => setTimeout(done, 100 + Math.max(0, ...window.sounds.map(end => end - performance.now())))));
    return this.heard();
  }

  // ---------- What is kept on the device ----------

  // The cards in the device's own database, in the form of a file, see words.js.
  stored = async () => (await this.cards()).map(({ deck, front, back, ...card }) => card.deleted ? card : { ...card, cs: front, en: back });
  // The same, exactly as they are there. Real phones hold real cards in this form.
  cards = () => this.page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('fercards-2');
    open.onupgradeneeded = () => reject(new Error('The app has no database called “fercards-2”.'));
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const read = open.result.transaction('cards').objectStore('cards').getAll();
      read.onerror = () => reject(read.error);
      read.onsuccess = () => { open.result.close(); resolve(read.result); };
    };
  }));
  answers = async () => answersIn(await this.stored());
}
