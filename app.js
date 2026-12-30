// Starts the app, and switches between the screens. What is on a screen is in the folder screens.
import * as store from './store.js';
import * as sync from './sync.js';
import { stop } from './speech.js';
import { available, today } from './schedule.js';
import { asked } from './settings.js';
import { openEditor } from './screens/form.js';
import { $, click } from './screens/shared.js';
import * as review from './screens/review.js';
import * as words from './screens/words.js';
import * as history from './screens/history.js';
import * as settingsScreen from './screens/settings.js';

const screens = { review, words, history, settings: settingsScreen };
let open = 'review';

function draw() {
  for (const name in screens) $(name).hidden = name !== open;
  for (const b of document.querySelectorAll('[data-tab]')) b.toggleAttribute('aria-current', b.dataset.tab === open);
  const due = available(store.words, today(), asked()).due.length;
  $('due-badge').hidden = !due;
  $('due-badge').textContent = due > 99 ? '99+' : due;
  screens[open].draw();
}

function go(to) { stop(); open = to; draw(); $(to).scrollTop = 0; }

// These buttons are in the menu, and some also on a screen.
document.addEventListener('click', e => {
  const button = e.target.closest('[data-tab], [data-add], [data-import]');
  if (!button) return;
  if (button.dataset.tab) go(button.dataset.tab);
  else if ('add' in button.dataset) openEditor(null);
  else $('file').click();
});
// On a phone the open menu covers the whole screen, mostly see-through. So a tap next to it only closes it.
click('tabs', () => $('tabs').hidePopover());
matchMedia('(min-width: 800px)').addEventListener('change', () => $('tabs').hidePopover());

store.onChange(by => {
  draw();
  if (by === 'user') sync.soon();
});
sync.watch(() => { if (open === 'settings') settingsScreen.draw(); });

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
  document.body.innerHTML = '<main><h1>Your words can’t be opened</h1><p>Close the app and open it again.</p></main>';
}
