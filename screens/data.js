// The Data screen: files, and sync with GitHub.
import * as store from '../store.js';
import * as sync from '../sync.js';
import { readFile } from '../import.js';
import * as round from '../round.js';
import { DIRECTION, codes, directionFrom, nameOf, source, target, textKey } from '../languages.js';
import { ask, chooseLanguages, only } from '../settings.js';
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
  $('learn').disabled = $('know').disabled = true;  // Mochi cards come in as the chosen languages
  try {
    const { words, skipped } = await readFile(file);
    // A word that is already here under another id keeps the one it has.
    const mine = store.everything().filter(w => !w.deleted), ids = new Set(mine.map(w => w.id)), known = new Map(mine.map(w => [textKey(w), w.id]));
    for (const w of words) if (!w.deleted && !ids.has(w.id) && known.has(textKey(w))) w.id = known.get(textKey(w));
    const { added, updated } = await store.mergeIn(words, 'user');
    navigator.storage?.persist?.();
    toast(`${count(added, 'word')} added, ${updated} updated${skipped ? `, ${count(skipped, 'card')} skipped (doubles, archived, or without two sides)` : ''}.`);
  } catch (e) {
    toast(e.message || 'This file could not be read.');
  }
  $('learn').disabled = $('know').disabled = false;
}

export function draw() {
  $('learn').value = target;
  $('know').value = source;
  const others = store.elsewhere().length;
  $('others').textContent = others ? `You have ${count(others, 'word')} in other languages.` : '';
  $('mochi-languages').textContent = `${nameOf(target)} on the front and ${nameOf(source)} on the back`;
  $('directions').options[1].text = `Only ${DIRECTION[directionFrom(target)]}`;
  $('directions').options[2].text = `Only ${DIRECTION[directionFrom(source)]}`;
  $('directions').value = ['f', 'r'].includes(only) ? only : 'both';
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

// Shows the words in the chosen languages, with a round of their own.
function changeLanguages(learn, know) {
  chooseLanguages(learn, know);
  round.startDay();
  store.refresh('load');
}

for (const id of ['learn', 'know']) for (const code of codes) $(id).add(new Option(nameOf(code), code));
// Choosing the same language twice swaps the two.
$('learn').addEventListener('change', () => { const code = $('learn').value; changeLanguages(code, code === source ? target : source); });
$('know').addEventListener('change', () => { const code = $('know').value; changeLanguages(code === target ? source : target, code); });
$('directions').addEventListener('change', () => ask($('directions').value));
click('export', exportFile);
$('file').addEventListener('change', importFile);
click('sync-now', () => sync.sync());
click('sync-off', () => sync.disconnect());
$('sync-form').addEventListener('submit', connectSync);
