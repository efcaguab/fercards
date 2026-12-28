// Reads Czech aloud with the voice that is built into the device. Nothing is downloaded or sent by the app.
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
  .replace(/[()\n…/]|\.{2,}/g, ', ').replace(/(\s*,\s*)+/g, ', ').replace(/^, |, $/g, '').trim();

const BREATH = 150, NO_VOICE = 900;  // milliseconds before then(): after the reading, or without a voice
let timer, turn = 0;  // turn goes up with every stop(), so that what was stopped doesn't go on later

// Calls failed() when the device has no Czech voice, or can't use it. It then stays
// silent, because Czech read by an English voice would teach the wrong sounds.
// Online voices (localService is false) don't count: they need a connection, and
// would send the words to another company.
// Calls then() when the reading is over, or a moment later without a voice, unless stop()
// comes first.
export function speak(text, failed = () => {}, then = () => {}) {
  stop();
  const mine = turn, after = ms => { clearTimeout(timer); timer = setTimeout(() => { if (mine === turn) then(); }, ms); };
  const silent = () => { failed(); after(NO_VOICE); };
  if (!synth) return silent();
  const voices = synth.getVoices(), czech = voices.filter(v => v.localService && /^cs([-_]|$)/i.test(v.lang));
  if (!tapped) {
    early = () => speak(text, failed, then);
    if (!voices.length) return;
  }
  // If the list is still empty after the first tap, the language alone picks the voice.
  if (voices.length && !czech.length) return silent();
  const words = new SpeechSynthesisUtterance(spoken(text));
  words.lang = 'cs-CZ';
  // Apple's better voices, for browsers that offer them, have this in their address.
  const voice = czech.find(v => /enhanced|premium/i.test(v.voiceURI)) ?? czech[0];
  if (voice) words.voice = voice;
  words.onstart = () => { early = null; };
  words.onend = () => { if (mine === turn) after(BREATH); };
  words.onerror = e => {  // stop() causes the first two
    if (!['canceled', 'interrupted'].includes(e.error)) failed();
    if (mine === turn) after(NO_VOICE);
  };
  after(2000 + 120 * text.length);  // for a browser that forgets to say it is done
  synth.speak(words);
}

// The same, after a pause in milliseconds. stop() also ends the pause.
export function speakAfter(ms, text, then) {
  if (!ms) return speak(text, undefined, then);
  stop();
  timer = setTimeout(() => speak(text, undefined, then), ms);
}

export function stop() {
  turn++;
  early = null;
  clearTimeout(timer);
  if (synth?.speaking || synth?.pending) synth.cancel();
}
