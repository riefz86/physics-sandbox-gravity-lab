// Gravity Lab v2 — sound engine: every effect is a tiny WebAudio
// synth, built from oscillators and filtered noise. No sound files,
// no network: the whole soundtrack is code in this file.
//
// Each effect has one job, named for what the player hears:
//   playImpact  — a short blip whose pitch falls as hits get harder
//   playExplosion — a filtered-noise boom with a low sine thump
//   playStar    — a bright two-note chime when a challenge star pops
//   playSwallow — a downward slide as a black hole eats a body
//   playClick   — a soft tick for toolbar buttons
//   playWind    — a looping filtered-noise whoosh while Gale blows

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.windNode = null;
  }

  // The AudioContext is created on the first user gesture, never
  // before: browsers block audio until the player interacts.
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return true;
  }

  setEnabled(on) {
    this.enabled = on;
    if (on) this.ensure();
    if (!on) this.stopWind();
  }

  // One oscillator blip: frequency slides down, gain decays fast.
  tone(freq, endFreq, dur, vol, type) {
    if (!this.enabled || !this.ensure()) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // White noise through a low-pass filter: the body of a boom.
  noise(dur, vol, cutoff) {
    if (!this.enabled || !this.ensure()) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t);
    filter.frequency.exponentialRampToValueAtTime(80, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(g).connect(this.ctx.destination);
    src.start(t);
  }

  playImpact(speed) {
    // Harder hits are lower and louder; soft taps stay quiet.
    const v = Math.min(0.22, speed / 4500);
    if (v < 0.02) return;
    const base = 520 - Math.min(320, speed / 6);
    this.tone(base, base * 0.6, 0.1, v, 'triangle');
  }

  playExplosion() {
    this.noise(0.5, 0.5, 900);
    this.tone(120, 35, 0.45, 0.5, 'sine');
  }

  playStar() {
    // Two bright notes a fifth apart: the reward sound.
    this.tone(880, 880, 0.16, 0.22, 'sine');
    setTimeout(() => this.tone(1318, 1318, 0.24, 0.2, 'sine'), 90);
  }

  playSwallow() {
    // A long slide down into the hole.
    this.tone(600, 55, 0.5, 0.18, 'sawtooth');
  }

  playClick() {
    this.tone(1200, 900, 0.05, 0.08, 'square');
  }

  // Gale wind gets a continuous whoosh that follows the wind speed.
  startWind(strength) {
    if (!this.enabled || !this.ensure() || this.windNode) return;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 400 + strength * 0.4;
    filter.Q.value = 0.8;
    const g = this.ctx.createGain();
    g.gain.value = Math.min(0.12, strength / 6000);
    src.connect(filter).connect(g).connect(this.ctx.destination);
    src.start();
    this.windNode = { src, gain: g };
  }

  stopWind() {
    if (!this.windNode) return;
    try { this.windNode.src.stop(); } catch (e) { /* already stopped */ }
    this.windNode = null;
  }
}

// One shared engine for the whole game.
export const soundEngine = new SoundEngine();
