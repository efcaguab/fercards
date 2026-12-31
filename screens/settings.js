// The Settings screen: first those of the deck that is open, then files and the sync.
import * as store from '../store.js';
import * as sync from '../sync.js';
import { makeBackup } from '../format.js';
import { gendersOf, known, nameOf } from '../languages.js';
import { DAY_SIZES } from '../schedule.js';
import { asked, cardsADay, setting } from '../settings.js';
import { languages, onVoices, speak, stop } from '../speech.js';
import { $, click, save, toast } from './shared.js';

// All decks. That none of them is deleted goes without saying, and a file always brings its decks back.
const backup = () => makeBackup(store.everything().filter(d => !d.settings.deleted?.value).map(d => {
  const { deleted, ...settings } = d.settings;
  return { ...d, settings };
}));

async function exportFile() {
  const date = new Date(), pad = n => String(n).padStart(2, '0');
  const name = `fercards-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
  const file = new File([JSON.stringify(backup())], name, { type: 'application/json' });
  // On a phone, open the share sheet: AirDrop, Save to Files, mail.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    return navigator.share({ files: [file] }).catch(e => { if (e.name !== 'AbortError') toast('The file could not be shared.'); });
  }
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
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

// What the colours on the cards mean, in a deck with a language that has them.
function drawGenders() {
  const genders = { ...gendersOf(setting('front')), ...gendersOf(setting('back')) }, articles = Object.keys(genders).map(article => `“${article}”`);
  $('genders').hidden = !articles.length;
  $('genders-key').innerHTML = [...new Set(Object.values(genders))].map(gender => `<span><i class="${gender}"></i>${gender}</span>`).join('');
  $('genders-text').textContent = `Words with ${new Intl.ListFormat('en-GB', { type: 'disjunction' }).format(articles)} have the colour of their gender. Other words have none.`;
}

let settingUp = false;  // whether the steps for the sync are open

export function draw() {
  if (shown !== store.deck()?.id && document.activeElement.matches('#deck-settings select')) document.activeElement.blur();
  shown = store.deck()?.id;
  $('deck-settings').hidden = !store.deck();
  $('export').disabled = !store.deck();
  $('deck-title').textContent = setting('name');
  if (document.activeElement !== $('deck-name')) $('deck-name').value = setting('name');
  for (const face of ['front', 'back']) drawLanguages(face);
  drawGenders();
  $('directions').value = asked().length > 1 ? 'both' : asked()[0];
  $('day-size').value = cardsADay();
  const { on, repo, busy, last, problem, stopped } = sync.status, when = new Date(last).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  $('sync-title').textContent = stopped ? 'Sync has stopped' : 'Sync between your devices';
  $('sync-about').hidden = on;
  $('sync-status').hidden = !on && !busy && !problem;
  $('sync-status').textContent = busy ? 'Syncing…' : problem ? `${problem}${on && last ? ` The last sync was on ${when}.` : ''}` : `Connected to ${repo}. Last synced ${when}.`;
  if (stopped && $('sync-form').hidden) $('sync-repo').value = repo;  // so that it only needs a new token
  $('sync-set-up').hidden = on || settingUp;
  $('sync-form').hidden = on ? !stopped : !settingUp;
  $('sync-form').classList.toggle('again', on);
  $('connect').disabled = busy;
  $('sync-now').parentElement.hidden = !on;
  $('sync-now').disabled = busy;
}

async function connectSync(event) {
  event.preventDefault();
  if (await sync.connect($('sync-repo').value, $('sync-token').value)) {
    $('sync-token').value = '';
    settingUp = false;
  }
  draw();
  $('sync-title').scrollIntoView({ block: 'nearest' });  // on a small phone, what it says is above the form
}

// A sync can open another deck while a list is open or a name is being typed. The choice is still for the first one.
let target = null, shown;
$('deck-settings').addEventListener('focusin', () => { target = store.deck().id; });
$('deck-settings').addEventListener('focusout', () => { target = null; });
const choose = (name, value) => save(store.choose(name, value, target ?? store.deck().id));
$('deck-name').addEventListener('change', () => {
  const name = $('deck-name').value.trim();
  if (name) choose('name', name); else $('deck-name').value = setting('name');
});
$('deck-name').addEventListener('blur', draw);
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
click('sync-now', () => sync.sync());
click('sync-off', () => sync.disconnect());
click('sync-set-up', () => { settingUp = true; draw(); });
click('start-sync', () => { settingUp = true; });  // on the first screen. It also opens this one
$('sync-form').addEventListener('submit', connectSync);
