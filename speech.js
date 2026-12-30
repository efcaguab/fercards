// Reads words aloud with the voice that is built into the device. Nothing is downloaded or sent by the app.
import { withCountry } from './languages.js';

const synth = window.speechSynthesis;  // missing in a few browsers
export const canSpeak = Boolean(synth);

// Some browsers load their voices only after the first time they are asked for.
synth?.getVoices();

// An iPhone only lets a page speak once it has done so during a tap, and some browsers
// have no voices yet when the app opens. So what could not be read at the start is kept
// in `early`, and read when the voices arrive or at the first tap or key. If there is
// nothing to read then, an empty text does, so that later cards can speak by themselves.
let tapped = false, early = null;
let voicesChanged = () => {};
export const onVoices = fn => { voicesChanged = fn; };
synth?.addEventListener?.('voiceschanged', () => { voicesChanged(); if (!synth.speaking) early?.(); });
for (const first of ['click', 'keydown']) window.addEventListener(first, () => {
  tapped = true;
  if (!synth || synth.speaking) return;
  if (early) early(); else synth.speak(new SpeechSynthesisUtterance(''));
}, { once: true });

// "(na)psat" is read as one word. "už (už ne)" and "no..." are read with a pause.
export const spoken = text => text.replace(/(\p{L})\((\p{L}+)\)|\((\p{L}+)\)(?=\p{L})/gu, '$1$2$3')
  .replace(/[()\n…]|\.{2,}/g, ', ').replace(/(\s*,\s*)+/g, ', ').replace(/^, |, $/g, '').trim();

// Online voices (localService is false) don't count: they need a connection, and
// would send the words to another company.
const codeOf = voice => voice.lang.split(/[-_]/)[0].toLowerCase();
const voices = () => synth?.getVoices().filter(v => v.localService) ?? [];
// The languages that this device can read, such as ['cs', 'en'].
export const languages = () => [...new Set(voices().map(codeOf))];

// The best voice first: Apple's better ones, which have this in their address, and then its normal ones. The robot and
// joke voices, which only come in some languages, are last. Some browsers give the address, others only the name.
// Among equals, the one from the usual country.
const JOKES = /eloquence|speech\.synthesis\.voice|^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Kathy|Ralph|Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/i;
function byQuality(language) {
  const quality = ({ voiceURI: uri }) => /enhanced|premium/i.test(uri) ? 0 : JOKES.test(uri) ? 2 : 1;
  const abroad = v => v.lang.replace('_', '-') !== withCountry(language);
  return (a, b) => quality(a) - quality(b) || abroad(a) - abroad(b);
}

// Reads texts one after the other: [{ text, language, started }]. started() is called when that one is
// really read, and also when there is no voice for it, so that nobody tries again.
// Calls failed() when the device has no voice for a language, or can't use it. It then stays silent, because the voice
// of another language would teach the wrong sounds.
export function speak(texts, failed = () => {}) {
  if (!synth) return failed();
  stop();
  const none = !synth.getVoices().length;
  if (!tapped) {
    early = () => speak(texts, failed);
    if (none) return;
  }
  for (const { text, language, started } of texts) {
    const [voice] = voices().filter(v => codeOf(v) === language).sort(byQuality(language));
    // If the list is still empty after the first tap, the language alone picks the voice.
    if (!voice && !none) { started?.(); failed(); continue; }
    const words = new SpeechSynthesisUtterance(spoken(text));
    words.lang = withCountry(language);
    if (voice) words.voice = voice;
    words.onstart = () => { early = null; started?.(); };
    words.onerror = e => { if (!['canceled', 'interrupted'].includes(e.error)) failed(); };  // those two come from stop()
    synth.speak(words);
  }
}

// The same, after a pause in milliseconds. stop() also ends the pause.
let pause;
export function speakAfter(ms, texts) {
  if (!ms) return speak(texts);
  stop();
  pause = setTimeout(() => speak(texts), ms);
}

export function stop() {
  early = null;
  clearTimeout(pause);
  if (synth?.speaking || synth?.pending) synth.cancel();
}
