// The Settings screen: first those of the deck, then files and the sync.
import * as store from '../store.js';
import * as sync from '../sync.js';
import { makeBackup } from '../format.js';
import { readFile } from '../import.js';
import { known, nameOf } from '../languages.js';
import { DAY_SIZES } from '../schedule.js';
import { asked, cardsADay, setting } from '../settings.js';
import { languages, onVoices, speak, stop } from '../speech.js';
import { $, click, count, save, toast } from './shared.js';

async function exportFile() {
  const date = new Date(), pad = n => String(n).padStart(2, '0');
  const name = `fercards-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
  const file = new File([JSON.stringify(makeBackup(store.everything()))], name, { type: 'application/json' });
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
    const { cards, skipped, decks = [{ id: store.deck().id, cards }] } = await readFile(file);
    // A card that is already here under another id keeps the one it has.
    const key = w => `${w.front}\n${w.back}`.toLowerCase();
    for (const { id, cards } of decks) {
      const mine = (store.everything().find(d => d.id === id)?.cards ?? []).filter(w => !w.deleted);
      const ids = new Set(mine.map(w => w.id)), known = new Map(mine.map(w => [key(w), w.id]));
      for (const w of cards) if (!w.deleted && !ids.has(w.id) && known.has(key(w))) w.id = known.get(key(w));
    }
    const { added, updated } = await store.mergeIn(decks, 'user');
    navigator.storage?.persist?.();
    toast(`${count(added, 'card')} added, ${updated} updated${skipped ? `, ${count(skipped, 'card')} skipped (doubles, archived, or without two sides)` : ''}.`);
  } catch (e) {
    toast(e.message || 'This file could not be read.');
  }
}

// The languages that the device can read, the ones with rules of their own, and the chosen one. The list only changes when that does, because it may be open.
function drawLanguages(face) {
  const chosen = setting(face), list = $(`read-${face}`);
  const codes = [...new Set([...languages(), ...known, chosen])].filter(Boolean).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  if (codes.join() !== list.dataset.codes) {
    list.replaceChildren(new Option('Don’t read', ''), ...codes.map(code => new Option(nameOf(code), code)));
    list.dataset.codes = codes.join();
  }
  list.value = chosen;
}

export function draw() {
  $('deck-title').textContent = setting('name');
  if (document.activeElement !== $('deck-name')) $('deck-name').value = setting('name');
  for (const face of ['front', 'back']) drawLanguages(face);
  $('directions').value = asked().length > 1 ? 'both' : asked()[0];
  $('day-size').value = cardsADay();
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

const choose = (name, value) => save(store.choose(name, value));
$('deck-name').addEventListener('change', () => {
  const name = $('deck-name').value.trim();
  if (name) choose('name', name); else $('deck-name').value = setting('name');
});
for (const face of ['front', 'back']) $(`read-${face}`).addEventListener('change', e => {
  const language = e.target.value, [card] = store.words.values();
  choose(face, language);
  // So you hear at once how it sounds.
  if (language && card) speak([{ text: card[face], language }], () => toast(`No working ${nameOf(language)} voice on this device.`)); else stop();
});
onVoices(() => { if (!$('settings').hidden) draw(); });
$('directions').addEventListener('change', () => choose('directions', $('directions').value));
for (const n of DAY_SIZES) $('day-size').add(new Option(n));
$('day-size').addEventListener('change', () => choose('cardsADay', Number($('day-size').value)));
click('export', exportFile);
$('file').addEventListener('change', importFile);
click('sync-now', () => sync.sync());
click('sync-off', () => sync.disconnect());
$('sync-form').addEventListener('submit', connectSync);
