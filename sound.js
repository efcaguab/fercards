// The short sound for "Knew it": two rising notes, like a marimba. The browser makes it
// from sine waves, so there is no audio file. An iPhone in silent mode mutes it.
const NOTES = [[784, 0], [1175, 0.085]];  // pitch in Hz (G5, then D6), and when it starts, in seconds
// Every note is three waves: a multiple of its pitch, how loud, and the seconds to fade out.
// The two high ones that fade at once are what makes it sound like wood.
const WAVES = [[1, 0.34, 0.26], [3.93, 0.095, 0.07], [9.2, 0.027, 0.03]];
const LENGTH = 345;  // milliseconds until the last note has faded

// Asks an iPhone to play this app's sounds together with music or a podcast from another app, instead of stopping that.
// It is set as the app opens, because already the first tap gets the sound and the voice ready. Other browsers don't have it.
if (navigator.audioSession) navigator.audioSession.type = 'ambient';

let audio = null, end = 0;

function drop() {
  audio?.close().catch(() => {});
  audio = null;
}

// An iPhone can leave the sound stuck after switching apps. So it is dropped when
// the app goes to the background, and made again at the next tap.
document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); });

// The browser may refuse to start sound outside a tap or key press, and an iPhone may not
// count a swipe as a tap. So every tap already gets the sound ready for later swipes.
function ready() {
  if (!window.AudioContext) return;
  // Notes given to a paused one, after a call for example, would all play at once later.
  if (audio?.state !== 'running') drop();
  audio ??= new AudioContext();
  if (audio.state !== 'running') audio.resume().catch(() => {});
}

window.addEventListener('click', () => { try { ready(); } catch {} }, true);

export function playKnew() {
  ready();
  if (!audio) return;
  for (const [pitch, start] of NOTES) for (const [multiple, loud, fade] of WAVES) {
    const wave = audio.createOscillator(), volume = audio.createGain(), at = audio.currentTime + start;
    wave.frequency.value = pitch * multiple;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(loud, at + 0.004);  // starting at full volume would click
    volume.gain.exponentialRampToValueAtTime(0.0005, at + fade);
    wave.connect(volume).connect(audio.destination);
    wave.start(at);
    wave.stop(at + fade);
  }
  end = performance.now() + LENGTH;
}

// Milliseconds until the sound is over, so the voice can wait for it.
export const soundLeft = () => Math.max(0, end - performance.now());
