// Reads Czech aloud with the voice that is built into the device. Nothing is downloaded or sent by the app.
const synth = window.speechSynthesis;  // missing in a few browsers
export const canSpeak = Boolean(synth);

// Some browsers load their voices only after the first time they are asked for.
synth?.getVoices();

// "už (už ne)" and "no..." are read with a pause, not with the signs.
export const spoken = text => text.replace(/[()\n…]|\.{2,}/g, ', ').replace(/(\s*,\s*)+/g, ', ').replace(/^, |, $/g, '').trim();

// Returns false when the device has no Czech voice. It then stays silent, because
// Czech read by an English voice would teach the wrong sounds.
export function speak(text) {
  if (!synth) return false;
  const voices = synth.getVoices(), czech = voices.filter(v => /^cs([-_]|$)/i.test(v.lang));
  // An empty list can mean that the voices are not loaded yet. The language alone then picks the voice.
  if (voices.length && !czech.length) return false;
  const words = new SpeechSynthesisUtterance(spoken(text));
  words.lang = 'cs-CZ';
  // Apple's better voices, for browsers that offer them, have this in their address.
  const voice = czech.find(v => /enhanced|premium/i.test(v.voiceURI)) ?? czech[0];
  if (voice) words.voice = voice;
  stop();
  synth.speak(words);
  return true;
}

export function stop() {
  if (synth?.speaking || synth?.pending) synth.cancel();
}
