// Runs in the page before the app does. A test can't hear, so this takes the place of the voices and
// the loudspeaker of the device. It writes down in `heard` what is read aloud, and in `sounds` when
// each note ends.
export function ears({ voices, iphone, soundFails }) {
  const heard = window.heard = [], sounds = window.sounds = [];
  window.spoke = 0;  // how often the voice was used, also for an empty text
  let now = null, queue = [], inTap = false, maySpeak = !iphone, voicesArrive = () => {};  // `now` is what is being read

  // An iPhone only lets a page speak once it has done so during a tap.
  for (const kind of ['click', 'keydown']) {
    window.addEventListener(kind, e => { inTap = e.isTrusted; setTimeout(() => { inTap = false; }); }, true);
  }

  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  Object.defineProperty(window, 'speechSynthesis', { value: {
    pending: false,
    get speaking() { return Boolean(now); },
    getVoices: () => voices,
    addEventListener: (_, listener) => { voicesArrive = listener; },
    speak(words) {
      if (!maySpeak && !inTap) return;
      maySpeak = true;
      window.spoke++;
      asked.push(session.type);
      if (!words.text) return;
      if (window.oneByOne && now) return queue.push(words);  // the others don't wait, so that a test needn't say when each ends
      if (window.voiceSilent) return;  // no error either
      if (window.voiceFails) return words.onerror?.({ error: 'synthesis-failed' });
      now = { text: words.text, voice: words.voice?.voiceURI ?? words.lang, at: performance.now(), stopped: false };
      now.end = () => words.onend?.();
      now.stop = () => { now = null; words.onerror?.({ error: 'interrupted' }); };
      heard.push(window.last = now);
      words.onstart?.();
    },
    cancel() {
      queue = [];
      if (!now) return;
      now.stopped = true;
      now.stop();
    },
  } });
  window.finishReading = () => { const ended = now; now = null; ended?.end(); if (queue.length) speechSynthesis.speak(queue.shift()); };
  window.giveVoices = list => { voices = list; voicesArrive(); };

  // Safari has this, and the browser of the tests doesn't. `asked` is how the app asks to share the loudspeaker, each time it uses it.
  const session = { type: 'auto' }, asked = window.asked = [];
  Object.defineProperty(navigator, 'audioSession', { value: session });

  // After switching apps, or during a phone call, an iPhone can leave a sound output stuck. Notes that go there are not heard.
  const outputs = new Set(), stop = OscillatorNode.prototype.stop;
  window.AudioContext = class extends AudioContext {
    constructor() {
      if (soundFails) throw new Error('no sound');
      super();
      asked.push(session.type);
      outputs.add(this);
    }
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) for (const output of outputs) output.stuck = true; });
  window.phoneRings = () => { for (const output of outputs) { output.stuck = true; output.suspend().catch(() => {}); } };
  OscillatorNode.prototype.stop = function (at) {
    if (!this.context.stuck) sounds.push(performance.now() + 1000 * (at - this.context.currentTime));
    stop.call(this, at);
  };
}
