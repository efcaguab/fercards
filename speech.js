// Reads words aloud with the voice that is built into the device. Nothing is downloaded or sent by the app.
import { withCountry } from './languages.js';

const synth = window.speechSynthesis;  // missing in a few browsers
export const canSpeak = Boolean(synth);

// Some browsers load their voices only after the first time they are asked for.
synth?.getVoices();

// How words are read on this device: 'on' as soon as they show, 'listen' also before a word that you knew shows, or 'off', only
// after a tap on the speaker. An iPhone stops music from other apps when it reads, whatever the app asks for. The choice is
// for this device, so it doesn't go to the others.
const KEY = 'fercards-read', STORED = { off: 'speaker', listen: 'listen' };  // nothing is stored for 'on'
export const reading = () => Object.keys(STORED).find(how => STORED[how] === localStorage.getItem(KEY)) ?? 'on';
export const readsByItself = () => reading() !== 'off';
export const listensFirst = () => reading() === 'listen';
export function read(how) {
  if (how === 'on') localStorage.removeItem(KEY); else localStorage.setItem(KEY, STORED[how]);
  stop();
  if (how !== 'off') synth?.speak(new SpeechSynthesisUtterance(''));  // the first tap didn't do this, see below
}

// An iPhone only lets a page speak once it has done so during a tap, and some browsers
// have no voices yet when the app opens. So what could not be read at the start is kept
// in `early`, and read when the voices arrive or at the first tap or key. If there is
// nothing to read then, an empty text does, so that later cards can speak by themselves.
// That empty text may stop music too, so it is only for someone who has something to read: see needVoice().
let tapped = false, early = null, needed = () => true;
export const needVoice = fn => { needed = fn; };
let voicesChanged = () => {};
export const onVoices = fn => { voicesChanged = fn; };
synth?.addEventListener?.('voiceschanged', () => { voicesChanged(); if (!synth.speaking) early?.(); });
for (const kind of ['click', 'keydown']) window.addEventListener(kind, function first() {
  if (synth && !needed()) return;  // a later tap does it, once a deck is read aloud
  tapped = true;
  window.removeEventListener(kind, first);
  if (!synth || synth.speaking) return;
  early?.();
  if (readsByItself() && !synth.speaking && !synth.pending) synth.speak(new SpeechSynthesisUtterance(''));  // also when there is no voice for what was waiting
});

// "(na)psat" is read as one word. "už (už ne)" and "no..." are read with a pause.
export const spoken = text => text.replace(/(\p{L})\((\p{L}+)\)|\((\p{L}+)\)(?=\p{L})/gu, '$1$2$3')
  .replace(/[()\n…]|\.{2,}/g, ', ').replace(/(\s*,\s*)+/g, ', ').replace(/^, |, $/g, '').trim();

// Online voices (localService is false) don't count: they need a connection, and
// would send the words to another company.
const codeOf = voice => voice.lang.split(/[-_]/)[0].toLowerCase();
const voices = () => synth?.getVoices().filter(v => v.localService) ?? [];
// The languages that this device can read, such as ['cs', 'en'].
export const languages = () => [...new Set(voices().map(codeOf))];

// Whether this language can be read right now, without waiting for the first tap or for the voices.
export const canReadNow = language => tapped && languages().includes(language);

// The best voice first: Apple's better ones, which have this in their address, and then its normal ones. The robot and
// joke voices, which only come in some languages, are last. Some browsers give the address, others only the name.
// Among equals, the one from the usual country.
const JOKES = /eloquence|speech\.synthesis\.voice|^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Kathy|Ralph|Eddy|Flo|Grandma|Grandpa|Jacques|Reed|Rocko|Sandy|Shelley)\b/i;
function byQuality(language) {
  const quality = ({ voiceURI: uri }) => /enhanced|premium/i.test(uri) ? 0 : JOKES.test(uri) ? 2 : 1;
  const abroad = v => v.lang.replace('_', '-') !== withCountry(language);
  return (a, b) => quality(a) - quality(b) || abroad(a) - abroad(b);
}

// Reads texts one after the other: [{ card, text, language, done }]. done() is called when that one starts, and also when it
// can't be read, so that nobody has to ask again. Until then it is waiting: for the one before it, a pause, or the first tap.
// Calls failed() when the device has no voice for a language, or can't use it. It then stays silent, because the voice
// of another language would teach the wrong sounds.
let waiting = [], turn = 0;  // `turn` is another number after every stop()
// What is being read. The style sheet has to know that too, for the waves of the speaker.
let now = null;
function setReading(words) {
  now = words;
  document.documentElement.toggleAttribute('data-reading', Boolean(words));
}
export const waits = ({ card, text, language }) => waiting.some(t => t.card === card && t.text === text && t.language === language);
export function speak(texts, failed = () => {}) {
  if (!synth) return failed();
  stop();
  waiting = texts;
  const mine = turn;
  const settled = t => { waiting = waiting.filter(other => other !== t); t.done?.(); };
  const none = !synth.getVoices().length;
  if (!tapped) {
    early = () => speak(texts, failed);
    if (none) return;
  }
  for (const t of texts) {
    const { text, language } = t;
    const [voice] = voices().filter(v => codeOf(v) === language).sort(byQuality(language));
    // If the list is still empty after the first tap, the language alone picks the voice.
    if (!voice && !none) { settled(t); failed(); continue; }
    const words = new SpeechSynthesisUtterance(spoken(text));
    words.lang = withCountry(language);
    if (voice) words.voice = voice;
    const ended = () => { if (now === words) setReading(null); };  // the end of an earlier text can come late
    words.onstart = () => { early = null; settled(t); setReading(words); };
    words.onend = ended;
    words.onerror = ({ error }) => {
      ended();
      if (mine !== turn || ['canceled', 'interrupted'].includes(error)) return;  // from stop()
      if (error !== 'not-allowed') settled(t);  // that one still waits for the first tap
      failed();
    };
    synth.speak(words);
  }
}

// The same as speak(), after a pause in milliseconds. stop() also ends the pause.
let pause;
export function speakAfter(ms, texts, failed) {
  if (!ms) return speak(texts, failed);
  stop();
  waiting = texts;
  pause = setTimeout(() => speak(texts, failed), ms);
}

export function stop() {
  early = null;
  waiting = [];
  setReading(null);
  turn++;
  clearTimeout(pause);
  if (synth?.speaking || synth?.pending) synth.cancel();
}
