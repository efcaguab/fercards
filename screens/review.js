// The Review screen: the card, the buttons and keys to answer it, and what shows between rounds.
// It shows how the round in round.js stands, and passes on what you do.
import * as store from '../store.js';
import * as round from '../round.js';
import { canSpeak, speak, speakAfter, stop } from '../speech.js';
import { playKnew, soundLeft } from '../sound.js';
import { ROUND_SIZE } from '../schedule.js';
import { DIRECTION, asksIn, genderOf, nameOf, source, target } from '../languages.js';
import { openEditor } from './form.js';
import { $, click, count, esc, lastText, save, toast, until } from './shared.js';
import { swipeable } from './swipe.js';

let moving = false;  // true while the answered card slides away

export function draw() {
  if (moving || $('review').hidden) return;
  const numbers = round.now(), playing = Boolean(round.card);
  $('round').hidden = !playing;
  $('between').hidden = playing || !store.words.size;
  $('empty').hidden = store.words.size > 0;
  const others = store.elsewhere().length;
  $('elsewhere').hidden = !others;
  $('elsewhere').textContent = `This is for ${nameOf(target)} and ${nameOf(source)}. You have ${count(others, 'word')} in other languages. To see them, choose those languages on the Data screen.`;
  $('install').hidden = navigator.standalone !== false;  // false only in Safari on an iPhone or iPad
  if (playing) drawCard(round.card, numbers); else drawBetween(numbers);
}

const SPEAKER = '<svg viewBox="0 0 24 24"><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11"/></svg>';

// The side in the language you learn has the colour of the gender and the speaker button, the other side has the note.
function side(el, w, lang) {
  const learned = lang === target;
  el.className = learned ? `target ${genderOf(w[lang])}` : '';
  el.lang = lang;
  el.innerHTML = `<strong>${esc(w[lang])}</strong>` + (!learned && w.note ? `<small>${esc(w.note)}</small>` : '') +
    (learned && canSpeak ? `<button type="button" data-speak aria-label="Hear the ${nameOf(target)}">${SPEAKER}</button>` : '');
}

function drawCard(card, { known, missed, left, canUndo }) {
  const w = store.get(card.id), forward = asksIn(card.dir) === target, total = known + missed + left;
  // First every card once, then the missed ones until each is recalled.
  $('position').textContent = card.missed ? `Missed: ${missed} left` : `${known + missed + 1} of ${total}`;
  $('progress').max = total;
  $('progress').value = known;
  $('progress').style.setProperty('--answered', `${100 * (known + missed) / total}%`);  // the missed part is red
  $('direction').textContent = DIRECTION[card.dir];
  $('last').textContent = lastText(w[card.dir]);
  side($('question'), w, forward ? target : source);
  if (card.shown) side($('reply'), w, forward ? source : target);
  else {
    $('reply').className = 'covered';
    $('reply').lang = 'en';
    $('reply').textContent = forward ? 'What does it mean?' : `How do you say it in ${nameOf(target)}?`;
  }
  // Read it aloud once, as soon as it shows: with the question, or with the answer.
  if (!card.read && (forward || card.shown) && !$('editor').open) {
    card.read = true;
    speakAfter(soundLeft(), w[target]);
  }
  $('undo').disabled = !canUndo;
  $('show').hidden = card.shown;
  $('forgot').hidden = $('knew').hidden = !card.shown;
}

// Shown after a round, and when nothing is left to review.
function drawBetween({ canUndo }) {
  const { answered, knew, due, fresh, next } = round.summary(), parts = [];
  $('between-title').textContent = answered >= ROUND_SIZE ? 'Done for today' : answered ? 'Round done' : 'Nothing due';
  if (answered) parts.push(`You knew ${knew} and forgot ${answered - knew} today.`);
  if (due) parts.push(`${count(due, 'card is', 'cards are')} still due.`);
  if (fresh) parts.push(`${count(fresh, 'new card is', 'new cards are')} waiting.`);
  if (!due && !fresh) parts.push(`The next cards are ${until(next)}.`);
  $('between-text').textContent = parts.join(' ');
  $('next-round').hidden = !due && !fresh;
  $('undo-last').hidden = !canUndo;
}

// ---------- What you can do ----------

function show() {
  if (!round.card || round.card.shown) return;  // drawing it again would lose a text selection
  round.show();
  draw();
}

async function answer(knew) {
  if (!round.card || moving) return;
  moving = true;
  stop();
  if (knew) try { playKnew(); } catch {}  // without the sound, the answer still counts
  save(round.answer(knew));
  $('card').classList.add(knew ? 'gone-right' : 'gone-left');
  await Promise.all($('card').getAnimations().map(a => a.finished.catch(() => {})));
  $('card').className = $('card').style.transform = '';
  moving = false;
  draw();
}

function undo() {
  if (moving || !round.canUndo()) return;
  stop();
  save(round.undo());
}

function another() {
  round.another();
  draw();
}

// The speaker button. It is on the side that it reads, so it can't give away an answer.
function hear() {
  if (round.card) speak(store.get(round.card.id)[target], () => toast(`No working ${nameOf(target)} voice on this device.`));
}

click('card', e => { if (e.target.closest('[data-speak]')) hear(); else show(); });
click('show', show);
click('forgot', () => answer(false));
click('knew', () => answer(true));
click('undo', undo);
click('undo-last', undo);
click('next-round', another);
click('edit-card', () => { if (round.card) openEditor(round.card.id); });
$('editor').addEventListener('close', draw);  // a card that came up behind it is read now
// A finger can swipe the card, also before the answer shows, for a word you are sure about.
swipeable($('card'), () => moving ? null : round.card, answer);

// Space only ever shows the answer (or starts the next round), ← means forgot, → means knew it, Z undoes.
addEventListener('keydown', e => {
  if ($('review').hidden || $('editor').open || $('tabs').matches(':popover-open') || e.ctrlKey || e.metaKey || e.altKey) return;
  const act = {
    ' ': $('round').hidden ? () => { if (!$('next-round').hidden) another(); } : show,
    ArrowLeft: () => { if (round.card?.shown) answer(false); }, ArrowRight: () => { if (round.card?.shown) answer(true); },
    z: undo, Z: undo,
  }[e.key];
  if (!act || !store.words.size) return;
  e.preventDefault();
  if (!e.repeat) act();
});
