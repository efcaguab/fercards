// Reads words aloud with the voice that is built into the device. Nothing is downloaded or sent by the app.
import { target, voice as lang } from './languages.js';

const synth = window.speechSynthesis;  // missing in a few browsers
export const canSpeak = Boolean(synth);

// Some browsers load their voices only after the first time they are asked for.
synth?.getVoices();

// An iPhone only lets a page speak once it has done so during a tap, and some browsers
// have no voices yet when the app opens. So what could not be read at the start is kept
// in `early`, and read when the voices arrive or at the first tap or key. If there is
// nothing to read then, an empty text does, so that later cards can speak by themselves.
let tapped = false, early = null;
synth?.addEventListener?.('voiceschanged', () => { if (!synth.speaking) early?.(); });
for (const first of ['click', 'keydown']) window.addEventListener(first, () => {
  tapped = true;
  if (!synth || synth.speaking) return;
  if (early) early(); else synth.speak(new SpeechSynthesisUtterance(''));
}, { once: true });

// "(na)psat" is read as one word. "už (už ne)" and "no..." are read with a pause.
export const spoken = text => text.replace(/(\p{L})\((\p{L}+)\)|\((\p{L}+)\)(?=\p{L})/gu, '$1$2$3')
  .replace(/[()\n…]|\.{2,}/g, ', ').replace(/(\s*,\s*)+/g, ', ').replace(/^, |, $/g, '').trim();

// Some browsers give the address of a voice, and others only its name.
const ROBOT = /eloquence|speech\.synthesis|^(Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/i;

// Calls failed() when the device has no voice for the language, or can't use it. It then stays
// silent, because the voice of another language would teach the wrong sounds.
// Online voices (localService is false) don't count: they need a connection, and
// would send the words to another company.
export function speak(text, failed = () => {}) {
  if (!synth) return failed();
  stop();
  const voices = synth.getVoices(), fitting = voices.filter(v => v.localService && v.lang.split(/[-_]/)[0].toLowerCase() === target);
  if (!tapped) {
    early = () => speak(text, failed);
    if (!voices.length) return;
  }
  // If the list is still empty after the first tap, the language alone picks the voice.
  if (voices.length && !fitting.length) return failed();
  const words = new SpeechSynthesisUtterance(spoken(text));
  words.lang = lang;
  // Apple's better voices, for browsers that offer them, have "enhanced" or "premium" in their address. Then come the
  // normal ones, and last its robot voices, which some languages have. Between equals, the right country wins.
  const rank = v => (/enhanced|premium/i.test(v.voiceURI) ? 4 : ROBOT.test(v.voiceURI) ? 0 : 2) + (v.lang.replace('_', '-') === lang);
  const voice = fitting.toSorted((a, b) => rank(b) - rank(a))[0];
  if (voice) words.voice = voice;
  words.onstart = () => { early = null; };
  words.onerror = e => { if (!['canceled', 'interrupted'].includes(e.error)) failed(); };  // those two come from stop()
  synth.speak(words);
}

// The same, after a pause in milliseconds. stop() also ends the pause.
let pause;
export function speakAfter(ms, text) {
  if (!ms) return speak(text);
  stop();
  pause = setTimeout(() => speak(text), ms);
}

export function stop() {
  early = null;
  clearTimeout(pause);
  if (synth?.speaking || synth?.pending) synth.cancel();
}
