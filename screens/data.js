// The Data screen: files, and sync with GitHub.
import * as store from '../store.js';
import * as sync from '../sync.js';
import { readFile } from '../import.js';
import { DIRECTION, source, target } from '../languages.js';
import { DAY_SIZES, NEW_SIZES, ask, asked, cardsADay, chooseCardsADay, chooseNewFirst, newFirst } from '../settings.js';
import { $, click, count, toast } from './shared.js';

async function exportFile() {
  const date = new Date(), pad = n => String(n).padStart(2, '0');
  const name = `fercards-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
  const file = new File([JSON.stringify(store.makeBackup())], name, { type: 'application/json' });
  // On a phone, open the share sheet: AirDrop, Save to Files, mail.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    return navigator.share({ files: [file] }).catch(e => { if (e.name !== 'AbortError') toast('The file could not be shared.'); });
  }
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

async function importFile() {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file) return;
  toast('Reading the file…');
  try {
    const { words, skipped } = await readFile(file);
    // A word that is already here under another id keeps the one it has.
    const key = w => `${w[target]}\n${w[source]}`.toLowerCase();
    const known = new Map([...store.words.values()].map(w => [key(w), w.id]));
    for (const w of words) if (!w.deleted && !store.get(w.id) && known.has(key(w))) w.id = known.get(key(w));
    const { added, updated } = await store.mergeIn(words, 'user');
    navigator.storage?.persist?.();
    toast(`${count(added, 'word')} added, ${updated} updated${skipped ? `, ${count(skipped, 'card')} skipped (doubles, archived, or without two sides)` : ''}.`);
  } catch (e) {
    toast(e.message || 'This file could not be read.');
  }
}

let listedFor;  // the cards a day that the choices for new words were made for

export function draw() {
  $('directions').value = asked().length > 1 ? 'both' : asked()[0];
  const size = cardsADay();
  $('day-size').value = size;
  if (size !== listedFor) {  // not every time, because that would disturb a list that is open
    $('new-size').replaceChildren(...NEW_SIZES.filter(n => n <= size).map(n => new Option(n ? `${n} of ${size}` : 'None', n)));
    listedFor = size;
  }
  $('new-size').value = newFirst();
  const { on, repo, busy, last, problem } = sync.status;
  $('sync-status').hidden = !on && !busy && !problem;
  $('sync-status').textContent = busy ? 'Syncing…' : problem || `Connected to ${repo}. Last synced ${new Date(last).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}.`;
  $('sync-now').hidden = $('sync-off').hidden = !on;
  $('sync-now').disabled = busy;
  $('sync-form').hidden = on;
}

async function connectSync(event) {
  event.preventDefault();
  if (await sync.connect($('sync-repo').value, $('sync-token').value)) $('sync-token').value = '';
  draw();
}

for (const dir in DIRECTION) $('directions').add(new Option(`Only ${DIRECTION[dir]}`, dir));
$('directions').addEventListener('change', () => ask($('directions').value));
for (const n of DAY_SIZES) $('day-size').add(new Option(n));
$('day-size').addEventListener('change', () => chooseCardsADay(Number($('day-size').value)));
$('new-size').addEventListener('change', () => chooseNewFirst(Number($('new-size').value)));
click('export', exportFile);
$('file').addEventListener('change', importFile);
click('sync-now', () => sync.sync());
click('sync-off', () => sync.disconnect());
$('sync-form').addEventListener('submit', connectSync);
