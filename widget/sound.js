// Small synthesized sounds, no audio files. volume() returns 0 to 1; 0 is silent.
export function createSound(volume) {
  let audio = null;
  let lastEffect = -Infinity;
  let lastSiren = -Infinity;

  // The audio context and the current volume, or null when muted.
  function ready() {
    const level = volume();
    if (!level) return null;
    audio ??= new AudioContext();
    audio.resume?.();
    return level;
  }

  function tone(from, start, length, { type = "sine", gain = 0.2, to = from, hold = false } = {}) {
    const level = ready();
    if (!level) return;
    const at = audio.currentTime + start;
    const oscillator = audio.createOscillator();
    const amp = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, at);
    oscillator.frequency.exponentialRampToValueAtTime(to, at + length);
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.exponentialRampToValueAtTime(gain * level, at + 0.015);
    if (hold) amp.gain.setValueAtTime(gain * level, at + length - 0.04);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + length);
    oscillator.connect(amp).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + length + 0.02);
  }

  return {
    vote(choice) {
      tone(choice === "cap" ? 220 : choice === "sus" ? 330 : 440, 0, 0.07, { type: "square", gain: 0.05 });
    },
    /** Countdown, n seconds to go: higher as it gets closer, long on the last one. */
    tick(n) {
      const last = n <= 1;
      tone(last ? 1320 : 720 + (5 - Math.min(5, n)) * 90, 0, last ? 0.4 : 0.11, { type: "triangle", gain: 0.45 });
      tone(90, 0, 0.09, { gain: 0.5, to: 50 });
    },
    verdict(winner) {
      if (winner === "nocap") {
        // Rising chime.
        [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.5, { type: "triangle", gain: 0.3 }));
        tone(1568, 0.36, 0.8, { gain: 0.15 });
      } else if (winner === "cap") {
        // Deep deadpan formant "oof": chest thump + baritone vowel groan with 18 Hz vocal-fry tail.
        tone(98, 0, 0.26, { gain: 0.48, to: 42 });
        const level = ready();
        if (!level) return;
        const at = audio.currentTime;
        const len = 1.0;
        const osc = audio.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(148, at);
        osc.frequency.exponentialRampToValueAtTime(108, at + 0.25);
        osc.frequency.exponentialRampToValueAtTime(62, at + len);

        const lfo = audio.createOscillator();
        lfo.frequency.value = 18;
        const lfoGain = audio.createGain();
        lfoGain.gain.setValueAtTime(0, at);
        lfoGain.gain.linearRampToValueAtTime(5.5, at + 0.45);
        lfo.connect(lfoGain).connect(osc.frequency);

        const f1 = audio.createBiquadFilter();
        f1.type = "bandpass";
        f1.frequency.setValueAtTime(460, at);
        f1.frequency.exponentialRampToValueAtTime(350, at + len);
        f1.Q.value = 4.8;

        const f2 = audio.createBiquadFilter();
        f2.type = "bandpass";
        f2.frequency.setValueAtTime(940, at);
        f2.frequency.exponentialRampToValueAtTime(680, at + len);
        f2.Q.value = 5.4;

        const amp = audio.createGain();
        amp.gain.setValueAtTime(0.0001, at);
        amp.gain.linearRampToValueAtTime(1.0 * level, at + 0.016);
        amp.gain.setValueAtTime(0.85 * level, at + 0.45);
        amp.gain.exponentialRampToValueAtTime(0.0001, at + len);

        osc.connect(f1);
        osc.connect(f2);
        f1.connect(amp);
        f2.connect(amp);
        amp.connect(audio.destination);
        lfo.start(at);
        osc.start(at);
        lfo.stop(at + len + 0.03);
        osc.stop(at + len + 0.03);
      } else {
        // A doubtful "hmm".
        tone(392, 0, 0.3, { gain: 0.35, to: 370 });
        tone(311, 0.3, 0.75, { gain: 0.35, to: 262 });
      }
    },
    /** The copium siren: one quick whoop, as short as the other effects. */
    siren() {
      const now = Date.now();
      const level = ready();
      if (!level || now - lastSiren < 1000) return;
      lastSiren = now;
      const at = audio.currentTime;
      const oscillator = audio.createOscillator();
      const amp = audio.createGain();
      oscillator.type = "sawtooth";
      oscillator.frequency.setValueAtTime(600, at);
      oscillator.frequency.linearRampToValueAtTime(1200, at + 0.22);
      oscillator.frequency.linearRampToValueAtTime(600, at + 0.44);
      amp.gain.setValueAtTime(0.0001, at);
      amp.gain.linearRampToValueAtTime(0.22 * level, at + 0.03);
      amp.gain.setValueAtTime(0.22 * level, at + 0.38);
      amp.gain.linearRampToValueAtTime(0.0001, at + 0.45);
      oscillator.connect(amp).connect(audio.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.5);
    },
    /** A paid effect. Kept to one a second so a busy chat does not drum. */
    effect() {
      const now = Date.now();
      if (now - lastEffect < 1000) return;
      lastEffect = now;
      tone(180, 0, 0.18, { type: "square", gain: 0.12, to: 90 });
    },
  };
}
