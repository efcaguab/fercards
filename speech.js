// Reads Czech aloud with the voice that is built into the device. Nothing is downloaded or sent by the app.
const synth = window.speechSynthesis;  // missing in a few browsers
export const canSpeak = Boolean(synth);

// Some browsers load their voices only after the first time they are asked for.
synth?.getVoices();

// An iPhone only lets a page speak once it has done so during a tap. The first tap
// or key therefore "speaks" an empty text, so that later cards can speak by themselves.
const unlock = () => { if (synth && !synth.speaking) synth.speak(new SpeechSynthesisUtterance('')); };
for (const first of ['click', 'keydown']) window.addEventListener(first, unlock, { once: true });

// "(na)psat" is read as one word. "už (už ne)" and "no..." are read with a pause.
export const spoken = text => text.replace(/(\p{L})\((\p{L}+)\)|\((\p{L}+)\)(?=\p{L})/gu, '$1$2$3')
  .replace(/[()\n…]|\.{2,}/g, ', ').replace(/(\s*,\s*)+/g, ', ').replace(/^, |, $/g, '').trim();

// Calls failed() when the device has no Czech voice, or can't use it. It then stays
// silent, because Czech read by an English voice would teach the wrong sounds.
// Online voices (localService is false) don't count: they need a connection, and
// would send the words to another company.
export function speak(text, failed = () => {}) {
  if (!synth) return failed();
  const voices = synth.getVoices(), czech = voices.filter(v => v.localService && /^cs([-_]|$)/i.test(v.lang));
  // An empty list can mean that the voices are not loaded yet. The language alone then picks the voice.
  if (voices.length && !czech.length) return failed();
  const words = new SpeechSynthesisUtterance(spoken(text));
  words.lang = 'cs-CZ';
  // Apple's better voices, for browsers that offer them, have this in their address.
  const voice = czech.find(v => /enhanced|premium/i.test(v.voiceURI)) ?? czech[0];
  if (voice) words.voice = voice;
  words.onerror = e => { if (!['canceled', 'interrupted'].includes(e.error)) failed(); };  // those two come from stop()
  stop();
  synth.speak(words);
}

export function stop() {
  if (synth?.speaking || synth?.pending) synth.cancel();
}
