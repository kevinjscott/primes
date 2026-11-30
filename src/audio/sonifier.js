// Subtle Web Audio Prime Sonifier (Pentatonic harmonic chimes)

const PENTATONIC_HZ = [
  261.63, 293.66, 329.63, 392.0, 440.0,
  523.25, 587.33, 659.25, 783.99, 880.0,
  1046.5, 1174.66,
];

export class PrimeSonifier {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.lastNoteAt = 0;
  }

  setEnabled(on) {
    this.enabled = on;
    if (on && !this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (on && this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume();
    }
  }

  playPrime(prime, gapAfter = 2, soft = false) {
    if (!this.enabled || !this.ctx) return;
    const nowMs = performance.now();
    if (nowMs - this.lastNoteAt < (soft ? 85 : 35)) return;
    this.lastNoteAt = nowMs;

    const ctx = this.ctx;
    const t = ctx.currentTime;

    // Map modular residue + gap to crystalline pentatonic note
    const noteIdx = (prime % 30 + Math.min(gapAfter >> 1, 6)) % PENTATONIC_HZ.length;
    const freq = PENTATONIC_HZ[noteIdx];

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = soft ? "sine" : "triangle";
    osc.frequency.setValueAtTime(freq, t);

    const peak = soft ? 0.032 : 0.065;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + (soft ? 0.22 : 0.38));

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.42);
  }
}
