// The Review screen: the card, the buttons and keys to answer it, and what shows between rounds.
import * as store from '../store.js';
import { canSpeak, speak, speakAfter, stop } from '../speech.js';
import { playKnew, soundLeft } from '../sound.js';
import { DIRECTIONS, ROUND_SIZE, answer, answeredOn, available, lastSeen, makeRound, today } from '../schedule.js';
import { openEditor } from './form.js';
import { $, DIRECTION, click, count, esc, lastText, save, toast, until } from './shared.js';

let round = null;    // { cards: [{ id, dir }], total, shown }, also kept while on another tab
let goal = ROUND_SIZE;  // cards to answer today; asking for another round raises it
let roundDay = today();  // the day that the round and the goal are for
let stale = false;   // true when the round must be worked out again, because of answers from another device
let heard = null;    // the card of the round whose Czech was read aloud last
let undos = [];      // one entry per answer: how things were before it

// Starts or continues today's round. A card that is on the screen stays there if it is still to do.
function startRound() {
  const current = round?.cards[0], cards = makeRound(store.words, today(), goal, current);
  const finished = answeredOn(store.words, today()).filter(c => !c.again).length;
  const at = cards.findIndex(c => c.id === current?.id && c.dir === current.dir);
  if (at >= 0) { cards.splice(at, 1); cards.unshift(current); }
  round = cards.length ? { cards, total: finished + cards.length, shown: at >= 0 && round.shown } : null;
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

function side(el, w, lang) {
  el.className = lang === 'cs' ? `cs ${gender(w.cs)}` : '';
  el.lang = lang;
  el.innerHTML = `<strong>${esc(w[lang])}</strong>` + (lang === 'en' && w.note ? `<small>${esc(w.note)}</small>` : '') +
    (lang === 'cs' && canSpeak ? `<button type="button" data-speak aria-label="Hear the Czech">${SPEAKER}</button>` : '');
}

export function draw() {
  if (round) round.cards = round.cards.filter(c => store.get(c.id));  // a word can be deleted meanwhile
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
  if (round.shown) side($('reply'), w, dir === 'f' ? 'en' : 'cs');
  else {
    $('reply').className = 'covered';
    $('reply').lang = 'en';
    $('reply').textContent = dir === 'f' ? 'What does it mean?' : 'How do you say it in Czech?';
  }
  // Read the Czech once, as soon as it shows: with the question, or with the answer.
  if (heard !== round.cards[0] && (dir === 'f' || round.shown) && !$('editor').open) {
    heard = round.cards[0];
    speakAfter(soundLeft(), w.cs);
  }
  $('undo').disabled = !undos.length;
  $('show').hidden = round.shown;
  $('forgot').hidden = $('knew').hidden = !round.shown;
}

// Shown after a round, and when nothing is left to review.
function renderBetween() {
  const { due, fresh } = available(store.words, today()), left = due.length + fresh.length;
  const answered = answeredOn(store.words, today()), knew = answered.filter(c => c.knew).length;
  $('between-title').textContent = answered.length >= ROUND_SIZE ? 'Done for today' : answered.length ? 'Round done' : 'Nothing due';
  const parts = [];
  if (answered.length) parts.push(`You knew ${knew} and forgot ${answered.length - knew} today.`);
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
  if (!round?.cards.length || round.shown) return;
  round.shown = true;
  draw();
}

// The speaker button. It is only on the Czech side, so it can't give away an answer.
function hear() {
  speak(store.get(round.cards[0].id).cs, () => toast('No working Czech voice on this device.'));
}

let moving = false;  // true while the answered card slides away
async function grade(remembered) {
  if (!round?.cards.length || moving) return;
  moving = true;
  stop();
  if (remembered) try { playKnew(); } catch {}  // without the sound, the answer still counts
  const card = round.cards[0], before = store.get(card.id)[card.dir];
  undos.push({ card, before, round: { ...round, cards: [...round.cards] } });
  $('card').classList.add(remembered ? 'gone-right' : 'gone-left');
  await Promise.all($('card').getAnimations().map(a => a.finished.catch(() => {})));

  round.cards.shift();
  if (!remembered) round.cards.push(card);  // comes back at the end, until it is recalled
  round.shown = false;
  heard = null;  // the last card of a round can come back at once
  $('card').className = $('card').style.transform = '';
  moving = false;
  save(store.setState(card.id, card.dir, answer(store.get(card.id), card.dir, remembered, today())));
}

function undo() {
  const last = moving ? null : undos.pop();
  if (!last) return;
  stop();
  round = { ...last.round };  // an answer that was not shown stays covered
  stale ||= Boolean(last.stale);
  heard = round.shown || last.card.dir === 'f' ? last.card : null;  // if it was just read, stay silent
  if (!store.get(last.card.id)) return draw();
  // A new time makes the undone state win over the wrong answer if that was already synced.
  save(store.setState(last.card.id, last.card.dir, { ...(last.before ?? { d: 0, again: false, at: 0, log: [] }), at: Date.now() }));
}

// A finger can swipe the card: right for "Knew it", left for "Forgot". Also before the
// answer shows, for a word you are sure about.
// A mouse can't, so that it can still select text.
let swipe = null;  // { card, pointer, x, y, at, dx }; dx is 0 until the finger clearly goes sideways

function swipeStart(e) {
  if (e.pointerType === 'mouse' || !e.isPrimary || !round?.cards.length || moving) return;
  swipe = { card: round.cards[0], pointer: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, dx: 0 };
}

// Far enough, or a short quick flick. Otherwise the card goes back.
const swiped = e => Math.abs(swipe.dx) > 90 || Math.abs(swipe.dx) > 30 && Math.abs(swipe.dx) / (e.timeStamp - swipe.at) > 0.4;

function swipeMove(e) {
  if (e.pointerId !== swipe?.pointer) return;
  const dx = e.clientX - swipe.x;
  if (!swipe.dx) {
    if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(e.clientY - swipe.y)) return;
    $('card').setPointerCapture(e.pointerId);
  }
  swipe.dx = dx;
  $('card').style.transform = `translateX(${dx}px) rotate(${dx / 50}deg)`;
  $('card').className = !swiped(e) ? '' : dx > 0 ? 'to-right' : 'to-left';  // the border says what letting go will do
}

function swipeEnd(e) {
  if (e.pointerId !== swipe?.pointer) return;
  const { card, dx } = swipe, counts = e.type === 'pointerup' && swiped(e);
  const from = $('card').style.transform;
  swipe = null;
  if (!from) return;  // it was a tap or a scroll
  $('card').className = '';
  // Sync can have put another card on the screen meanwhile.
  if (counts && round?.cards[0] === card && !moving) return void grade(dx > 0);
  $('card').style.transform = '';
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) $('card').animate([{ transform: from }, { transform: 'none' }], 150);
}

// Switching apps halfway a swipe may leave out its end, so put the card back.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden || !swipe) return;
  swipe = null;
  $('card').className = $('card').style.transform = '';
});

// ---------- Buttons and keys ----------

click('card', e => { if (e.target.closest('[data-speak]')) hear(); else show(); });
$('card').addEventListener('pointerdown', swipeStart);
$('card').addEventListener('pointermove', swipeMove);
for (const end of ['pointerup', 'pointercancel']) $('card').addEventListener(end, swipeEnd);
// Without this, the browser can take a quick tap right after a swipe as part of it, and ignore it.
$('card').addEventListener('touchmove', e => { if (swipe?.dx) e.preventDefault(); }, { passive: false });
click('show', show);
click('forgot', () => grade(false));
click('knew', () => grade(true));
click('undo', undo);
click('undo-last', undo);
click('next-round', () => { goal = answeredOn(store.words, today()).length + ROUND_SIZE; undos = []; startRound(); draw(); });
click('edit-card', () => openEditor(round.cards[0].id));
$('editor').addEventListener('close', () => { if (!$('review').hidden) draw(); });  // a card that came up behind it is read now

// While reviewing: Space only ever shows the answer (or starts the next round),
// ← means forgot, → means knew it, Z undoes.
addEventListener('keydown', e => {
  if ($('review').hidden || $('editor').open || $('tabs').matches(':popover-open') || e.ctrlKey || e.metaKey || e.altKey) return;
  const act = { ' ': $('round').hidden ? () => { if (!$('between').hidden && !$('next-round').hidden) $('next-round').click(); } : show,
    ArrowLeft: () => round?.shown && grade(false), ArrowRight: () => round?.shown && grade(true), z: undo, Z: undo }[e.key];
  if (!act || $('round').hidden && !$('empty').hidden) return;
  e.preventDefault();
  if (!e.repeat) act();
});

store.onChange(source => { if (source === 'sync') stale = true; });
