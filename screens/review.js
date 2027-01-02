// The Review screen: the card, the buttons and keys to answer it, and what shows between rounds.
// It shows how the round in round.js stands, and passes on what you do.
import * as store from '../store.js';
import * as round from '../round.js';
import { answer as stateAfter, lastAnswer, seen, today } from '../schedule.js';
import { canReadNow, canSpeak, listensFirst, readsByItself, speak, speakAfter, stop, waits } from '../speech.js';
import { playKnew, soundLeft } from '../sound.js';
import { genderOf, nameOf } from '../languages.js';
import { setting } from '../settings.js';
import { draw as drawMenu } from './decks.js';
import { openEditor } from './form.js';
import { $, click, count, esc, from, lastText, save, toast, untoast } from './shared.js';
import { swipeable } from './swipe.js';

let moving = false;  // true while the answered card slides away
// Whether this is a browser on an iPhone or iPad, where the app belongs on the Home Screen. A Mac also has “standalone”, but no touch screen.
const inBrowser = navigator.standalone === false && navigator.maxTouchPoints > 0;

export function draw() {
  if (moving || $('review').hidden) return;
  const numbers = round.now(), playing = Boolean(round.card);
  $('round').hidden = !playing;
  $('between').hidden = playing || !store.deck();
  $('empty').hidden = Boolean(store.deck());
  $('install').hidden = !inBrowser;
  if (playing) drawCard(round.card, numbers); else drawBetween(numbers);
}

// The waves are a picture of their own, on top of the speaker, so that they can move without the page being drawn again, see the style sheet.
const SPEAKER = '<svg viewBox="0 0 24 24"><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z"/></svg><svg class="waves" viewBox="0 0 24 24"><path d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11"/></svg>';

// A side that is read aloud has the speaker button, and the colour and name of the gender if the language has one. The back has the note.
function side(el, w, face) {
  const language = setting(face), text = w[face], gender = genderOf(text, language);
  el.className = `${face} ${gender}`;
  el.lang = language;
  el.innerHTML = `<strong>${esc(text)}</strong>` + (face === 'back' && w.note ? `<small>${esc(w.note)}</small>` : '') +
    (gender && `<em lang="en">${gender}</em>`) +
    (language && canSpeak ? `<button type="button" data-speak="${face}" aria-label="Hear the ${esc(nameOf(language))}">${SPEAKER}</button>` : '');
}

// The question while you only hear it. Its colour would tell the gender, so that waits too.
function unseen(el, face) {
  el.className = `${face} unseen`;
  el.lang = 'en';
  el.innerHTML = `<button type="button" data-speak="${face}" aria-label="Hear the ${esc(nameOf(setting(face)))}">${SPEAKER}</button><button type="button" class="link" data-word>Show word</button>`;
}

// You hear a question first only if your last answer was right: a new or forgotten word is learned better with its text. Recalling
// a forgotten word at the end of the round counts too. And only
// when it can be read right now, so a card is never both hidden and silent.
const canHide = (card, w, face) => listensFirst() && lastAnswer(w[card.dir]) > 0 && canReadNow(setting(face));
let hidden = null;  // the card on the screen, while its question is hidden
let silence;
// Its question is read again after a look at something else, or Undo, because nothing else tells what it is.
export const comeBack = () => { hidden = null; };

function showWord(card) {
  if (!card) return;  // it is sliding away
  card.byEar = false;
  draw();
}

const aloud = (card, face) => ({ card, text: store.get(card.id)[face], language: setting(face), done: () => { card.read[face] = true; } });

// The card says that you can swipe it, until you have done that once or have given five answers on this device.
const TIPS = 'fercards-tips';
const tipsLeft = () => Number(localStorage.getItem(TIPS) ?? 5);
const setTips = n => { try { localStorage.setItem(TIPS, n); } catch {} };  // on a full device, the answer still counts

// The stamps say what a swipe does, until you have swiped this often on this device. After that, only a ring around the card says when letting go counts.
const SWIPES = 'fercards-swipes', LEARNED = 20;
const swipes = () => Number(localStorage.getItem(SWIPES) ?? 0);
const countSwipe = () => { if (swipes() < LEARNED) try { localStorage.setItem(SWIPES, swipes() + 1); } catch {} };

function drawCard(card, { known, missed, left, canUndo }) {
  const w = store.get(card.id), [question, reply] = card.dir === 'f' ? ['front', 'back'] : ['back', 'front'], total = known + missed + left;
  // First every card once, then the missed ones until each is recalled.
  $('position').textContent = card.missed ? `Missed: ${missed} left` : `${known + missed + 1} of ${total}`;
  $('progress').max = total;
  $('progress').value = known;
  $('progress').style.setProperty('--answered', `${100 * (known + missed) / total}%`);  // the missed part is red
  $('round').classList.toggle('can-swipe', swipes() >= LEARNED);
  $('direction').textContent = setting('name');
  $('last').textContent = lastText(w[card.dir]);
  card.byEar = card.byEar !== false && canHide(card, w, question);  // a word that has shown is not hidden again
  const hide = card.byEar && !card.shown;
  $('round').classList.toggle('listening', Boolean(hide));
  $('round').classList.toggle('opened', !hide && hidden === card);
  if (hide && hidden !== card) delete card.read[question];
  hidden = hide ? card : null;
  if (hide) unseen($('question'), question); else side($('question'), w, question);
  if (card.shown) side($('reply'), w, reply);
  else {
    $('reply').className = 'covered';
    $('reply').lang = 'en';
    $('reply').innerHTML = tipsLeft() > 0 ? '<p>Swipe right if you knew it,<br>left if you didn’t.</p>' : '';
  }
  // Read each side aloud once, as soon as it shows, unless this device only does that after a tap on the speaker. The question may still be waiting then, and goes first.
  const unread = (card.shown ? [question, reply] : [question]).filter(face => setting(face) && !card.read[face]).map(face => aloud(card, face));
  if (readsByItself() && !unread.every(waits) && !document.querySelector('dialog[open]')) {
    speakAfter(soundLeft(), unread, () => { if (card.byEar) showWord(card); });
    // An iPhone can also stay silent without an error.
    clearTimeout(silence);
    silence = setTimeout(() => {
      if (hidden === card && !card.read[question] && !$('review').hidden && !document.querySelector('dialog[open]')) showWord(card);
    }, soundLeft() + 2000);
  }
  // The first time, the buttons say that the card comes back after either answer, and when.
  const first = !seen(w[card.dir]), after = knew => first ? `Again ${from(stateAfter(w, card.dir, knew, today()).d)}` : '';
  $('forgot').querySelector('small').textContent = after(false);
  $('knew').querySelector('small').textContent = after(true);
  $('undo').disabled = !canUndo;
  $('archive-card').hidden = !first;  // later on, it is only in the window to edit the card
  $('show').hidden = card.shown;
  $('forgot').hidden = $('knew').hidden = !card.shown;
}

// Shown after a round, when nothing is left to review, and in a deck without cards.
function drawBetween({ canUndo }) {
  const { answered, knew, more, next } = round.summary(), none = !store.words.size, parts = [];
  const others = none ? [] : store.list().filter(d => d !== store.deck()).map(d => [d, round.left(d)]).filter(([, n]) => n);
  $('between-title').textContent = none ? setting('name') : answered ? 'Done for today' : 'Nothing to review today';
  if (none) parts.push('No cards yet.');
  if (answered) parts.push(`You knew ${knew} of ${answered}${store.list().length > 1 ? ` in ${setting('name')}` : ''}.`);
  const archived = !none && !more && next === Infinity;  // all of them
  if (more && answered) parts.push('More tomorrow.');
  if (!none && !more) parts.push(archived ? 'No cards are asked any more.' : `Next cards ${from(next)}.`);
  $('between-text').textContent = parts.join(' ');
  $('more').innerHTML = others.map(([d, n], i) => `<button type="button" class="more${i ? '' : ' main'}" data-deck="${esc(d.id)}"><span>${esc(setting('name', d))}</span><b>${count(n, 'card')}</b></button>`).join('');
  $('next-round').hidden = !more;
  $('next-round').firstChild.data = count(more, 'more card');
  $('next-round').classList.toggle('main', !others.length);
  $('undo-last').hidden = !canUndo;
  $('between-cards').hidden = !archived;
  $('between-add').hidden = $('between-import').hidden = !none;
}

// ---------- What you can do ----------

function show() {
  if (!round.card || round.card.shown) return;  // drawing it again would lose a text selection
  round.show();
  draw();
}

function answer(knew) {
  return leave(knew ? 'gone-right' : 'gone-left', () => {
    if (knew) try { playKnew(); } catch {}  // without the sound, the answer still counts
    if (tipsLeft() > 0) setTips(tipsLeft() - 1);
    return round.answer(knew);
  });
}

const ARCHIVED = 'Won’t be asked again';

// For a word that you know already. Undo brings it back.
function archive() {
  return leave('gone', () => {
    toast(ARCHIVED);
    return round.archive();
  });
}

// Does something that ends the turn of this card, and then shows the next one.
async function leave(how, change) {
  if (!round.card || moving) return;
  moving = true;
  comeBack();
  stop();
  save(change());
  $('card').classList.add(how);
  await Promise.all($('card').getAnimations().map(a => a.finished.catch(() => {})));
  $('card').className = $('card').style.transform = '';
  moving = false;
  draw();
}

function undo() {
  if (moving || !round.canUndo()) return;
  stop();
  untoast(ARCHIVED);
  save(round.undo());
}

function another() {
  round.another();
  drawMenu();  // the number of cards left
  draw();
}

// The speaker button. It is on the side that it reads, so it can't give away an answer.
function hear(face) {
  if (!round.card) return;
  if (round.card.shown) round.card.read = { front: true, back: true };  // only this one now
  const { card } = round;
  speak([aloud(card, face)], () => {
    toast(`No working ${nameOf(setting(face))} voice on this device.`);
    if (card.byEar) showWord(card);
  });
}

click('card', e => { const speaker = e.target.closest('[data-speak]'); if (speaker) hear(speaker.dataset.speak); else if (e.target.closest('[data-word]')) {
  showWord(round.card);
  if (!e.detail) $('question').focus();  // pressed with a key, and the button that had the focus is gone
} else show(); });
click('show', show);
click('forgot', () => answer(false));
click('knew', () => answer(true));
click('archive-card', archive);
click('edit-card', () => { if (round.card) openEditor(round.card.id); });
click('undo', undo);
click('undo-last', undo);
click('next-round', another);
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('close', () => { comeBack(); draw(); });  // a card that came up behind it is read now
// A finger can swipe the card, also before the answer shows, for a word you are sure about.
swipeable($('card'), () => moving ? null : round.card, knew => { setTips(0); countSwipe(); answer(knew); });

// These buttons can come up right under a finger: “Forgot” and “Knew it” where “Show answer” was, and all of them behind a window that
// closes. The second half of a double tap would press them unseen. So they ignore a tap that comes right after one on another button and
// lands where that button was, or beside it. After “Show word”, or a choice in the menu, the whole page does, because the card itself shows the answer. The times are those of the finger, because a slow phone may still be busy with the first tap.
// On a phone, Undo comes up where the left end of “Didn’t know” was. Someone who taps that place again wants to see the next answer, so Undo ignores it for longer.
const underFinger = ['forgot', 'knew', 'undo', 'archive-card', 'edit-card'].map($), BESIDE = 40;
let last = { at: -Infinity, x: 0, y: 0, box: new DOMRect() };  // the last tap that wasn't ignored
addEventListener('click', e => {
  const { clientX: x, clientY: y, timeStamp: at } = e, on = e.target.closest('button'), { left, right, top, bottom } = last.box;
  const near = x > left - BESIDE && x < right + BESIDE && y > top - BESIDE && y < bottom + BESIDE;
  if ((underFinger.includes(on) || last.on?.matches('[data-word], [data-read]') && !on?.matches('[data-read]')) && on !== last.on && at - last.at < 350 && near) e.stopPropagation();
  else if (on?.id === 'undo' && ['forgot', 'knew'].includes(last.on?.id) && at - last.at < 1500 && Math.hypot(x - last.x, y - last.y) < BESIDE) e.stopPropagation();
  else last = { on, at, x, y, box: on?.getBoundingClientRect() ?? new DOMRect(x, y) };
}, true);

// Whether the button with the focus was reached with Tab, and not with the mouse or because a window closed.
let tabbed = false;
addEventListener('keydown', e => { if (e.key === 'Tab') tabbed = true; }, true);
for (const event of ['pointerdown', 'click']) addEventListener(event, () => { tabbed = false; }, true);
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('close', () => { tabbed = false; });

// Space only ever shows the answer (or starts the next round), ← means you didn’t know, → means knew it, Z undoes.
addEventListener('keydown', e => {
  if ($('review').hidden || document.querySelector('dialog[open]') || $('tabs').classList.contains('open') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (tabbed && e.target.closest('#read-aloud')) return;  // the arrows are not for the card there
  const act = {
    ' ': $('round').hidden ? () => { if (!$('next-round').hidden) another(); } : show,
    ArrowLeft: () => { if (round.card?.shown) answer(false); }, ArrowRight: () => { if (round.card?.shown) answer(true); },
    z: undo, Z: undo,
  }[e.key];
  if (!act || !store.words.size) return;
  if (e.key === ' ' && tabbed && e.target.matches('nav button, #between button, #card button')) return;  // someone who goes there with Tab wants to press it
  e.preventDefault();
  if (!e.repeat) act();
});
