// The screens: Review, Words, History and Data, and the window to add or edit a word.
import * as store from './store.js';
import * as sync from './sync.js';
import { readFile } from './import.js';
import { canSpeak, speak, speakAfter, stop } from './speech.js';
import { playKnew, soundLeft } from './sound.js';
import { also, check, plain, press } from './spelling.js';
import { DIRECTIONS, ROUND_SIZE, answer, answeredOn, available, lastAnswer, lastSeen, level, makeRound, seen, today } from './schedule.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const DIRECTION = { f: 'Czech → English', r: 'English → Czech' };

let tab = 'review';
let round = null;    // { cards: [{ id, dir }], total, shown, typed, checked }, also kept while on another tab.
                     // typed is the Czech typed so far, checked what check() says of it once the answer shows
let goal = ROUND_SIZE;  // cards to answer today; asking for another round raises it
let roundDay = today();  // the day that the round and the goal are for
let stale = false;   // true when the round must be worked out again, because of answers from another device
let heard = null;    // the card of the round whose Czech was read aloud last
let undos = [];      // one entry per answer: how things were before it
let editing = null;  // id of the word in the form, or null when adding

function render() {
  for (const name of ['review', 'words', 'history', 'data']) $(name).hidden = name !== tab;
  for (const b of document.querySelectorAll('[data-tab]')) b.toggleAttribute('aria-current', b.dataset.tab === tab);
  const due = available(store.words, today()).due.length;
  $('due-badge').hidden = !due;
  $('due-badge').textContent = due > 99 ? '99+' : due;
  ({ review: renderReview, words: renderWords, history: renderHistory, data: renderData })[tab]();
}

function go(to) { stop(); tab = to; render(); $(to).scrollTop = 0; }

// ---------- Dates in words ----------

function span(days) {
  if (days < 14) return count(days, 'day');
  if (days < 60) return count(Math.round(days / 7), 'week');
  if (days < 700) return count(Math.round(days / 30.4), 'month');
  return count(Math.round(days / 365), 'year');
}
const ago = day => { const n = today() - day; return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${span(n)} ago`; };
const until = day => { const n = day - today(); return n <= 0 ? 'due now' : n === 1 ? 'due tomorrow' : `due in ${span(n)}`; };
const lastText = state => seen(state) ? `${lastAnswer(state) ? 'Knew it' : 'Missed'} ${ago(lastSeen(state))}` : 'New card';

// ---------- Review ----------

const FRESH = { shown: false, typed: '', checked: null };  // a card that just came up

// Starts or continues today's round. A card that is on the screen stays there if it is still to do.
function startRound() {
  const current = round?.cards[0], cards = makeRound(store.words, today(), goal, current);
  const finished = answeredOn(store.words, today()).filter(c => !c.again).length;
  const at = cards.findIndex(c => c.id === current?.id && c.dir === current.dir);
  if (at >= 0) { cards.splice(at, 1); cards.unshift(current); }
  const { shown, typed, checked } = at >= 0 ? round : FRESH;
  round = cards.length ? { cards, total: finished + cards.length, shown, typed, checked } : null;
  stale = false;
}

// Forgotten today and not yet recalled.
const missed = state => Boolean(state?.again) && lastSeen(state) === today();

// Colour by gender, only when the word has a single article.
function gender(cs) {
  const articles = new Set(cs.toLowerCase().split(/,\s*/).map(part => part.match(/^(ten|ta|to) /)?.[1]).filter(Boolean));
  return articles.size === 1 ? [...articles][0] : '';
}

const SPEAKER = '<svg viewBox="0 0 24 24"><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11"/></svg>';

const TICK = '<svg viewBox="0 0 24 24"><path d="M4.500 12.500l5 5 10-11"/></svg>';
const marked = (parts, tag) => parts.map(([text, on]) => on ? `<${tag}>${esc(text)}</${tag}>` : esc(text)).join('');

function side(el, w, lang, parts = [[w[lang], false]]) {
  el.className = lang === 'cs' ? `cs ${gender(w.cs)}` : '';
  el.lang = lang;
  el.innerHTML = `<strong>${marked(parts, 'mark')}</strong>` + (lang === 'en' && w.note ? `<small>${esc(w.note)}</small>` : '') +
    (lang === 'cs' && canSpeak ? `<button type="button" data-speak aria-label="Hear the Czech">${SPEAKER}</button>` : '');
}

function renderReview() {
  if (round?.cards.some(c => !store.get(c.id))) {  // a word was deleted meanwhile
    if (!store.get(round.cards[0].id)) Object.assign(round, FRESH);
    round.cards = round.cards.filter(c => store.get(c.id));
  }
  if (!moving && roundDay !== today()) { roundDay = today(); goal = ROUND_SIZE; round = null; undos = []; }
  if (stale && !moving) {
    for (const u of undos) u.stale = true;  // what is left to do has changed since those answers
    startRound();
  } else if (!round && !undos.length) startRound();
  const playing = Boolean(round?.cards.length);
  $('round').hidden = !playing;
  $('between').hidden = playing || !store.words.size;
  $('empty').hidden = store.words.size > 0;
  $('install').hidden = navigator.standalone !== false;  // false only in Safari on an iPhone or iPad
  if (!playing) return renderBetween();

  const { id, dir } = round.cards[0], w = store.get(id);
  // First every card once, then the missed ones until each is recalled.
  const left = round.cards.filter(c => !missed(store.get(c.id)[c.dir])).length;
  $('position').textContent = missed(w[dir]) ? `Missed: ${round.cards.length - left} left` : `${round.total - left + 1} of ${round.total}`;
  $('progress').max = round.total;
  $('progress').value = Math.max(0, round.total - round.cards.length);
  $('progress').style.setProperty('--answered', `${100 * (round.total - left) / round.total}%`);  // the missed part is red
  $('direction').textContent = DIRECTION[dir];
  $('last').textContent = lastText(w[dir]);
  side($('question'), w, dir === 'f' ? 'cs' : 'en');
  // The keys cover the lower half of an English card, until the answer covers them.
  $('typed').hidden = $('keys').hidden = dir === 'f';
  $('keys').inert = round.shown;
  $('reply').hidden = dir === 'r' && !round.shown;
  if (!round.shown) $('card').classList.remove('turned');
  if (round.shown) side($('reply'), w, dir === 'f' ? 'en' : 'cs', round.checked?.answer);
  else {
    $('reply').className = 'covered';
    $('reply').lang = 'en';
    $('reply').textContent = 'What does it mean?';
  }
  renderTyped();
  // Read the Czech once, as soon as it shows: with the question, or with the answer.
  if (heard !== round.cards[0] && (dir === 'f' || round.shown) && !$('editor').open) {
    heard = round.cards[0];
    speakAfter(soundLeft(), w.cs, round.checked?.right ? () => grade(true) : undefined);  // a right answer leaves by itself after that
  }
  $('undo').disabled = !undos.length && !round.checked;
  // The app judges what was typed. When nothing was, you do.
  $('show').hidden = round.shown && !round.checked;
  $('forgot').hidden = $('knew').hidden = !$('show').hidden;
}

// The line you type on, and what the black button does next.
function renderTyped() {
  const { shown, typed, checked } = round;
  $('typed').className = Math.max(typed.length, store.get(round.cards[0].id).cs.length) > 22 ? 'long' : '';
  $('typed').innerHTML = checked ? marked(checked.typed, checked.other ? 's' : 'u') + (checked.right ? TICK : '')
    : shown ? '' : `${esc(typed)}<i></i>${typed ? '' : '<small lang="en">How do you say it in Czech?</small>'}`;
  $('show').firstChild.data = checked ? 'Next' : typed ? 'Check' : 'Show answer';
}

// Shown after a round, and when nothing is left to review.
function renderBetween() {
  const { due, fresh } = available(store.words, today()), left = due.length + fresh.length;
  const answered = answeredOn(store.words, today()), knew = answered.filter(c => c.knew).length;
  $('between-title').textContent = answered.length >= ROUND_SIZE ? 'Done for today' : answered.length ? 'Round done' : 'Nothing due';
  const parts = [];
  if (answered.length) parts.push(`You knew ${knew} and missed ${answered.length - knew} today.`);
  if (due.length) parts.push(`${count(due.length, 'card is', 'cards are')} still due.`);
  if (fresh.length) parts.push(`${count(fresh.length, 'new card is', 'new cards are')} waiting.`);
  if (!left) {
    const next = Math.min(...[...store.words.values()].flatMap(w => DIRECTIONS.map(d => w[d]?.d ?? Infinity)));
    parts.push(`The next cards are ${until(next)}.`);
  }
  $('between-text').textContent = parts.join(' ');
  $('next-round').hidden = !left;
  $('undo-last').hidden = !undos.length;
}

function show() {
  if (!round?.cards.length || round.shown || moving) return;
  round.shown = true;
  $('card').classList.add('turned');
  judge();
  renderReview();
}

// Compares what was typed with the card. The sound comes at this moment, and the voice after it.
function judge() {
  const { cs } = store.get(round.cards[0].id), result = check(round.typed, cs);
  round.checked = result && { ...result, cs };
  if (!result) return;
  heard = null;
  wait();
  if (result.right) try { playKnew(); } catch {}
}

// The black button. A tap that comes just after it changed was meant for what it did before.
let ready = 0;
const wait = () => { ready = performance.now() + 300; };
function step() {
  if (performance.now() < ready) return;
  if (round?.checked) grade(round.checked.right); else show();
}

// ---------- Typing ----------

const canType = () => Boolean(round?.cards.length) && round.cards[0].dir === 'r' && !round.shown && !moving;

function type(key) {
  if (!canType()) return;
  round.typed = press(round.typed, key).slice(0, 200);
  ready = 0;  // the next tap is meant for this card
  renderTyped();
}

// The speaker button. It is only on the Czech side, so it can't give away an answer.
function hear() {
  speak(store.get(round.cards[0].id).cs, () => toast('No working Czech voice on this device.'));
}

let moving = false;  // true while the answered card slides away
let takeBack = false;  // true when Undo was tapped during that, so it comes right after
async function grade(remembered) {
  if (!round?.shown || moving) return;
  moving = true;
  stop();
  if (remembered && !round.checked) try { playKnew(); } catch {}  // without the sound, the answer still counts
  const card = round.cards[0], before = store.get(card.id)[card.dir], { checked } = round;
  undos.push({ card, before, round: { ...round, cards: [...round.cards] } });
  $('card').classList.add(remembered ? 'gone-right' : 'gone-left');
  await Promise.all($('card').getAnimations().map(a => a.finished.catch(() => {})));

  round.cards.shift();
  if (!remembered) round.cards.push(card);  // comes back at the end, until it is recalled
  Object.assign(round, FRESH);
  heard = null;  // the last card of a round can come back at once
  $('card').className = '';
  moving = false;
  save(store.setState(card.id, card.dir, answer(store.get(card.id), card.dir, remembered, today())));
  if (checked) wait();  // the black button was Next, and is now for another card
  if (takeBack) { takeBack = false; undo(); }
}

// Takes back the last answer. A typed one goes back to the line it was typed on.
function undo() {
  if (moving) { takeBack = true; return; }
  ready = 0;
  if (round?.checked) {  // the answer on the screen, not counted yet
    stop();
    heard = null;  // the answer is covered again, so it is read when it shows
    Object.assign(round, { shown: false, checked: null });
    return renderReview();
  }
  const last = undos.pop();
  if (!last) return;
  stop();
  round = { ...last.round, shown: !last.round.checked, checked: null };
  stale ||= Boolean(last.stale);
  heard = round.shown ? last.card : null;  // it was just read, so stay silent while it shows
  if (!store.get(last.card.id)) return render();
  // A new time makes the undone state win over the wrong answer if that was already synced.
  save(store.setState(last.card.id, last.card.dir, { ...(last.before ?? { d: 0, again: false, at: 0, log: [] }), at: Date.now() }));
}

// ---------- Words ----------

const byName = (a, b) => a.cs.replace(/^(ten|ta|to) /, '').localeCompare(b.cs.replace(/^(ten|ta|to) /, ''), 'cs');
const lastDay = w => Math.max(...DIRECTIONS.map(d => lastSeen(w[d]) ?? -1));
const nextDay = w => Math.min(...DIRECTIONS.map(d => seen(w[d]) ? w[d].d : Infinity));
const ORDERS = {
  az: byName,
  recent: (a, b) => lastDay(b) - lastDay(a) || byName(a, b),
  due: (a, b) => (nextDay(a) === nextDay(b) ? 0 : nextDay(a) - nextDay(b)) || byName(a, b),
  newest: (a, b) => b.added - a.added || byName(a, b),
};

function renderWords() {
  const q = plain($('search').value.trim());
  const found = [...store.words.values()]
    .filter(w => !q || plain(`${w.cs}\n${w.en}\n${w.note ?? ''}`).includes(q))
    .sort(ORDERS[$('sort').value]);
  $('words-count').textContent = q && !found.length ? 'No word matches.' : `${count(found.length, 'word')}. Tap one to edit it.`;
  $('rows').innerHTML = found.map(w => {
    const when = lastDay(w) < 0 ? 'Not reviewed yet' : `Last reviewed ${ago(lastDay(w))}, ${until(nextDay(w))}`;
    return `<li><button type="button" data-id="${esc(w.id)}"><strong lang="cs">${esc(w.cs)}</strong><em>Edit</em>
      <span>${esc(w.en.replace(/\n/g, '; '))}${w.note ? `, ${esc(w.note)}` : ''}</span><span class="when">${when}</span></button></li>`;
  }).join('');
}

// ---------- Add and edit ----------

function openEditor(id) {
  stop();
  editing = id;
  const w = store.get(id);
  $('editor-title').textContent = w ? 'Edit word' : 'Add word';
  for (const k of ['cs', 'en', 'note']) $(k).value = w?.[k] ?? '';
  $('delete').hidden = !w;
  // When another word is right too, one tap adds it to the card.
  $('accept').hidden = !round?.checked || round.checked.right || id !== round.cards[0].id;
  $('accept').textContent = `Also accept “${round?.typed.trim()}”`;
  $('form-hint').textContent = '';
  $('card-history').innerHTML = !w ? '' : DIRECTIONS.map(dir => {
    const s = w[dir];
    const past = seen(s) ? `${lastText(s)}, ${until(s.d)}. ${count(s.log.length, 'review')}, remembered ${s.log.filter(([, ok]) => ok).length}.` : 'Not reviewed yet.';
    return `<p><strong>${DIRECTION[dir]}</strong><br>${past}</p>`;
  }).join('');
  $('editor').showModal();
  if (!w) $('cs').focus(); else document.activeElement.blur();
}

function saveWord(event) {
  event.preventDefault();
  const text = { cs: $('cs').value.trim(), en: $('en').value.trim(), note: $('note').value.trim() };
  if (!text.cs || !text.en) return void ($('form-hint').textContent = 'Fill in both Czech and English.');
  if (editing) {
    $('editor').close();
    return save(store.edit(editing, text));
  }
  save(store.add(text));
  $('form').reset();  // stay open for the next word
  $('form-hint').textContent = `Added “${text.cs}”.`;
  $('cs').focus();
}

function deleteWord() {
  const word = store.get(editing);
  $('editor').close();
  save(store.remove(word.id));
  toast(`Deleted “${word.cs}”`, () => save(store.restore(word)));
}

// Say so while adding a word that is already there.
function checkDouble() {
  const typed = plain($('cs').value.trim());
  const same = typed && [...store.words.values()].find(w => w.id !== editing && plain(w.cs) === typed);
  $('form-hint').textContent = same ? `Already in your list: ${same.cs}, ${same.en}` : '';
}

// ---------- History ----------

const WEEKS = 26;

function renderHistory() {
  const day = today(), perDay = new Map();
  let recent = 0, recentKnown = 0;
  const levels = { known: 0, learning: 0, new: 0 };
  for (const w of store.words.values()) {
    levels[level(w)]++;
    for (const dir of DIRECTIONS) for (const [d, ok] of w[dir]?.log ?? []) {
      perDay.set(d, (perDay.get(d) ?? 0) + 1);
      if (d > day - 30) { recent++; recentKnown += ok > 0; }
    }
  }
  $('numbers').innerHTML = [
    [perDay.get(day) ?? 0, 'reviews today'],
    [recent, 'reviews in 30 days'],
    [recent ? `${Math.round(100 * recentKnown / recent)}%` : '–', 'remembered in 30 days'],
  ].map(([n, label]) => `<div><dt>${label}</dt><dd>${n}</dd></div>`).join('');

  // One column per week from Monday to Sunday, this week last. Day 4 was a Monday.
  const start = day - (day + 3) % 7 - 7 * (WEEKS - 1);
  let active = 0, total = 0, cells = '';
  for (let d = start; d < start + 7 * WEEKS; d++) {
    const n = perDay.get(d) ?? 0;
    active += n > 0; total += n;
    const date = new Date(d * 864e5).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    cells += `<i ${d > day ? 'class="future"' : ''} data-n="${n && (n < 15 ? 1 : n < 40 ? 2 : 3)}" title="${date}: ${count(n, 'review')}"></i>`;
  }
  $('calendar').innerHTML = cells;
  $('calendar-text').textContent = `Last ${WEEKS} weeks, this week on the right: ${count(total, 'review')} on ${count(active, 'day')}.`;
  $('calendar').setAttribute('aria-label', $('calendar-text').textContent);
  $('levels').innerHTML = Object.entries(levels).filter(([, n]) => n).map(([k, n]) => `<i class="${k}" style="flex:${n}"></i>`).join('');
  $('levels-text').textContent = `${levels.known} well known, ${levels.learning} learning, ${levels.new} not reviewed yet`;
}

// ---------- Data ----------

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
    const key = w => `${w.cs}\n${w.en}`.toLowerCase();
    const known = new Map([...store.words.values()].map(w => [key(w), w.id]));
    for (const w of words) if (!w.deleted && !store.get(w.id) && known.has(key(w))) w.id = known.get(key(w));
    const { added, updated } = await store.mergeIn(words, 'user');
    navigator.storage?.persist?.();
    toast(`${count(added, 'word')} added, ${updated} updated${skipped ? `, ${count(skipped, 'card')} skipped (doubles, archived, or without two sides)` : ''}.`);
  } catch (e) {
    toast(e.message || 'This file could not be read.');
  }
}

function renderData() {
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
  renderData();
}

// ---------- Messages ----------

let toastTimer;
function toast(text, undoIt) {
  $('toast').firstElementChild.textContent = text;
  $('toast').lastElementChild.hidden = !undoIt;
  $('toast').lastElementChild.onclick = () => { $('toast').hidden = true; undoIt(); };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
}

const save = promise => promise.catch(() => toast('This change could not be stored on the device. Is it full?'));

// ---------- Buttons and keys ----------

const click = (id, fn) => $(id).addEventListener('click', fn);
document.addEventListener('click', e => {
  const button = e.target.closest('button');
  if (!button) return;
  if (button.dataset.tab) go(button.dataset.tab);
  else if ('add' in button.dataset) openEditor(null);
  else if ('import' in button.dataset) $('file').click();
  else if ('speak' in button.dataset) { hear(); if (e.detail) button.blur(); }  // after a click, Enter is the black button again
  else if (button.dataset.id) openEditor(button.dataset.id);
});
click('card', e => { if (!e.target.closest('button, #typed, #keys') && !round.typed) show(); });
click('show', step);
click('forgot', () => grade(false));
click('knew', () => grade(true));
click('undo', undo);
click('undo-last', undo);
click('next-round', () => { goal = answeredOn(store.words, today()).length + ROUND_SIZE; undos = []; startRound(); render(); });
click('edit-card', () => openEditor(round.cards[0].id));
click('cancel', () => $('editor').close());
click('delete', deleteWord);
click('export', exportFile);
click('sync-now', () => sync.sync());
click('sync-off', () => sync.disconnect());
$('form').addEventListener('submit', saveWord);
click('accept', () => { $('cs').value = also($('cs').value, round.typed); $('accept').hidden = true; });
$('editor').addEventListener('close', () => {
  const now = store.get(round?.cards[0]?.id);
  if (round?.checked && now && now.cs !== round.checked.cs) judge();  // the card's Czech was changed
  if (tab === 'review') renderReview();  // a card that came up behind it is read now
});
$('sync-form').addEventListener('submit', connectSync);
$('cs').addEventListener('input', checkDouble);
$('search').addEventListener('input', renderWords);
$('sort').addEventListener('change', renderWords);
$('file').addEventListener('change', importFile);

// The keys on the card. The phone's own keyboard never opens: it would cover the word,
// push the page up, and open and close for every other card.
const ICONS = { '´': 'M9.500 15.500l5-7', 'ˇ': 'M6.500 9.500l5.500 5 5.500-5', '⌫': 'M8.500 5.500H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H8.500L2.500 12zM11.500 9.500l5 5M16.500 9.500l-5 5' };
const NAMES = { '´': 'Čárka', 'ˇ': 'Háček', '⌫': 'Delete', ' ': 'Space' };
$('keys').innerHTML = [...'qwertyuiopasdfghjkl´zxcvbnmˇ⌫ '].map(key =>
  `<button type="button" data-key="${key}" aria-label="${NAMES[key] ?? key}">${ICONS[key] ? `<svg viewBox="0 0 24 24"><path d="${ICONS[key]}"/></svg>` : key}</button>`).join('') +
  `<p><kbd>'</kbd> makes a into á<br><kbd>"</kbd> makes c into č</p>`;

// A key answers when the finger lands, like those of the phone. Holding ⌫ clears the line.
let holding;
$('keys').addEventListener('pointerdown', e => {
  const button = e.target.closest('[data-key]');
  if (!button) return;
  e.preventDefault();
  type(button.dataset.key);
  button.animate([{ background: 'color-mix(in srgb, var(--ink) 25%, var(--bg))', color: 'var(--ink)' }, {}], { duration: 250, easing: 'ease-in' });
  clearTimeout(holding);
  if (button.dataset.key === '⌫') holding = setTimeout(() => { if (canType()) { round.typed = ''; renderTyped(); } }, 600);
});
for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => clearTimeout(holding));
$('keys').addEventListener('click', e => { if (!e.detail) type(e.target.closest('[data-key]')?.dataset.key ?? ''); });  // from a screen reader

// On a computer, what you type goes straight to the card. ' and " are the accents, Enter is
// the black button, and so is Space as long as nothing was typed. ← means forgot, → knew it.
for (const hint of document.querySelectorAll('[data-undo]')) hint.textContent = /Mac/.test(navigator.platform) ? '⌘Z' : 'Ctrl Z';
addEventListener('keydown', e => {
  if (tab !== 'review' || $('editor').open || !$('empty').hidden || e.altKey) return;
  const key = { "'": '´', '"': 'ˇ', Backspace: '⌫' }[e.key] ?? e.key, command = e.ctrlKey || e.metaKey;
  let act;
  if (command) act = key.toLowerCase() === 'z' && !e.shiftKey && undo;
  else if (canType() && key.length === 1 && (key !== ' ' || round.typed)) {
    e.preventDefault();
    document.activeElement.blur();  // so that Enter is the black button, and not the one clicked before
    return type(key);
  }
  else if (key === 'Enter' && e.target.closest?.('button:not(#show)')) return;
  else if (key === 'Enter' || key === ' ') act = $('round').hidden ? () => { if (!$('next-round').hidden) $('next-round').click(); } : step;
  else if (!round?.checked) act = { ArrowLeft: () => grade(false), ArrowRight: () => grade(true) }[key];
  if (!act) return;
  e.preventDefault();
  if (!e.repeat) act();
});

// ---------- Start ----------

store.onChange(source => {
  if (source === 'sync') stale = true;
  render();
  if (source === 'user') sync.soon();
});
sync.watch(() => { if (tab === 'data') renderData(); });

// Coming back to the app: another window may have changed the words, and a new
// day may have begun, which renderReview notices.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) {
    if (round?.checked) stop();  // a card that is about to leave waits for you
    return;
  }
  await store.load();
  sync.sync();
});

await store.load();
sync.sync();
navigator.serviceWorker?.register('sw.js');
