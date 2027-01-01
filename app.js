// Starts the app, and switches between the screens. What is on a screen is in the folder screens.
import * as store from './store.js';
import * as sync from './sync.js';
import { needVoice, read, reading, stop } from './speech.js';
import { anyAloud } from './settings.js';
import { openEditor } from './screens/form.js';
import { $, click, NOT_STORED, toast } from './screens/shared.js';
import * as decks from './screens/decks.js';
import * as review from './screens/review.js';
import * as words from './screens/words.js';
import * as history from './screens/history.js';
import * as settingsScreen from './screens/settings.js';

const screens = { review, words, history, settings: settingsScreen };
let open = 'review';
needVoice(anyAloud);

function draw() {
  if (!store.deck() && open !== 'settings') open = 'review';  // the others are about a deck
  for (const name in screens) $(name).hidden = name !== open;
  for (const b of document.querySelectorAll('[data-tab]')) b.toggleAttribute('aria-current', b.dataset.tab === open);
  for (const b of document.querySelectorAll('[data-read]')) b.setAttribute('aria-pressed', b.dataset.read === reading());
  decks.draw();
  screens[open].draw();
}

function go(to) {
  stop();
  review.comeBack();
  open = to;
  if (to === 'words') words.reset();
  draw();
  if (to === 'settings' && sync.status.stopped) $('sync-title').scrollIntoView(); else $(to).scrollTop = 0;
}

// These buttons are in the menu, and some also on a screen.
document.addEventListener('click', e => {
  const button = e.target.closest('[data-tab], [data-deck], [data-new], [data-open], [data-add], [data-import]');
  if (!button) return;
  if (button.dataset.tab) go(button.dataset.tab);
  else if (button.dataset.deck) store.open(button.dataset.deck);
  else if ('new' in button.dataset) decks.newDeck();
  else if ('open' in button.dataset) decks.chooseFile(null);
  else if ('add' in button.dataset) openEditor(null);
  else decks.chooseFile();
});
// Switched on, it reads the card on the screen at once.
for (const b of document.querySelectorAll('[data-read]')) b.addEventListener('click', () => {
  const how = b.dataset.read;
  if (how === reading()) return;
  try { read(how); } catch { return toast(NOT_STORED); }
  toast({ off: 'Read aloud is off', on: 'Read aloud is on', listen: 'Listen first starts with the next card' }[how]);
  draw();
});
// The menu on a phone. This doesn't use the browser's own popovers: Chrome on an iPhone was seen without them, and then the menu
// was always open, and pushed everything else off the screen.
let menuButton = null;  // the one that opened the menu, or null while it is closed
function toggleMenu(button) {
  const before = menuButton;
  menuButton = button;
  $('tabs').classList.toggle('open', Boolean(button));
  for (const name in screens) $(name).inert = Boolean(button);  // the keyboard only reaches the menu
  for (const b of document.querySelectorAll('.menu')) b.setAttribute('aria-expanded', b === button);
  if (!button) before?.focus();
}
for (const b of document.querySelectorAll('.menu')) b.addEventListener('click', () => toggleMenu(b));
// The open menu covers the whole screen, mostly see-through. So a tap next to it only closes it.
click('tabs', () => toggleMenu(null));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && menuButton) toggleMenu(null); });
matchMedia('(min-width: 800px)').addEventListener('change', () => toggleMenu(null));

store.onChange(by => {
  if (by === 'open') go('review'); else draw();
  if (by === 'user') sync.soon();
});
sync.watch(() => { decks.drawSync(); if (open === 'settings') settingsScreen.draw(); });

let failed = false;  // the words couldn't be opened

// Coming back to the app: another window may have changed the words, and a new
// day may have begun, which the Review screen notices.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) return;
  // Some versions of iOS only open the database again after the page is loaded again.
  if (failed || !await store.load()) return location.reload();
  sync.sync();
});

navigator.serviceWorker?.register('sw.js');
if (await store.load()) sync.sync();
else {
  failed = true;
  document.body.innerHTML = '<main><h1>Your cards can’t be opened</h1><p>Close the app and open it again.</p></main>';
}
