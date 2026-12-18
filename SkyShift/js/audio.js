// All sound is synthesized with the Web Audio API — no audio files.
export class AudioFX {
  constructor() { this.vol = 0.7; this.muted = false; this.ctx = null; }

  init() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    const ctx = this.ctx = new C();
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : this.vol; this.master.connect(ctx.destination);
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    const gain = (v, to = this.master) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    const filt = (type, f, q, to) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
    const osc = (type, f, to) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.connect(to); o.start(); return o; };

    this.eGain = gain(0);
    this.eFilt = filt('lowpass', 600, 3, this.eGain);
    this.o1 = osc('sawtooth', 60, this.eFilt);
    const g2 = gain(0.5, this.eFilt); this.o2 = osc('square', 30, g2);
    const g3 = gain(0.6, this.eGain); this.o3 = osc('sine', 30, g3);

    this.jGain = gain(0);
    this.jFilt = filt('bandpass', 800, 0.8, this.jGain); noise().connect(this.jFilt);
    const wg = gain(0.05, this.jGain); this.whine = osc('sine', 900, wg);

    this.wGain = gain(0);
    this.wFilt = filt('bandpass', 450, 0.6, this.wGain); noise().connect(this.wFilt);

    this.rGain = gain(0);
    const rl = filt('lowpass', 7000, 0.5, this.rGain), rh = filt('highpass', 900, 0.5, rl); noise().connect(rh);
  }

  setVolume(v) { this.vol = v; if (this.master && !this.muted) this.master.gain.value = v; }
  toggleMute() { this.muted = !this.muted; if (this.master) this.master.gain.value = this.muted ? 0 : this.vol; return this.muted; }

  // e: 0 car .. 1 plane
  engine({ e, speed, throttle, accel, boost, active }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, s = (p, v) => p.setTargetAtTime(v, t, 0.08);
    const gears = [0, 11, 21, 32, 44, 58, 90];
    let g = 0; while (g < gears.length - 2 && speed > gears[g + 1]) g++;
    const rpm = Math.min(1, 0.22 + 0.78 * (speed - gears[g]) / (gears[g + 1] - gears[g]));
    const f = 45 + rpm * 130 + (boost ? 25 : 0);
    s(this.o1.frequency, f); s(this.o2.frequency, f * 0.5); s(this.o3.frequency, f * 0.5);
    s(this.eFilt.frequency, 350 + rpm * 1500 + (accel ? 600 : 0));
    s(this.eGain.gain, active ? (1 - e) * (0.1 + (accel ? 0.1 : 0.03) + rpm * 0.05) : 0);
    s(this.jFilt.frequency, 500 + throttle * 1800 + (boost ? 900 : 0));
    s(this.whine.frequency, 700 + throttle * 1400);
    s(this.jGain.gain, active ? e * (0.08 + throttle * 0.28 + (boost ? 0.15 : 0)) : 0);
    s(this.wGain.gain, active ? Math.min(0.35, speed / 300) : 0);
    s(this.wFilt.frequency, 300 + speed * 6);
  }
  setRain(v) { if (this.ctx) this.rGain.gain.setTargetAtTime(v * 0.22, this.ctx.currentTime, 0.5); }

  burst(dur, f0, f1, vol, type = 'lowpass', delay = 0) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const b = ctx.createBiquadFilter(); b.type = type; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(b); b.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur + 0.1);
  }
  tone(f0, f1, dur, vol, type = 'sine', delay = 0) {
    const ctx = this.ctx, t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  thunder(delay, loud) {
    if (!this.ctx) return;
    const v = Math.max(0.15, loud) * 0.9;
    this.burst(0.25, 3000, 400, v * 0.6, 'lowpass', delay);
    this.burst(3.2, 900, 60, v, 'lowpass', delay + 0.05);
  }
  sfx(name) {
    if (!this.ctx) return;
    switch (name) {
      case 'coin': this.tone(988, 990, 0.08, 0.25, 'square'); this.tone(1319, 1320, 0.25, 0.25, 'square', 0.07); break;
      case 'ring': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.3, 0.18, 'triangle', i * 0.05)); break;
      case 'finish': [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, f, 0.5, 0.2, 'triangle', i * 0.12)); break;
      case 'transform':
        this.tone(160, 900, 0.7, 0.15, 'sawtooth'); this.burst(0.9, 400, 3000, 0.2, 'bandpass');
        for (let i = 0; i < 5; i++) this.tone(2000, 1500, 0.04, 0.12, 'square', 0.15 + i * 0.13);
        break;
      case 'crash': this.burst(1.8, 2500, 80, 1, 'lowpass'); this.tone(120, 30, 1.2, 0.5, 'sawtooth'); break;
      case 'hit': this.burst(0.35, 1800, 150, 0.6, 'lowpass'); break;
      case 'thud': this.burst(0.3, 600, 80, 0.5, 'lowpass'); break;
      case 'chute': this.burst(0.6, 3000, 500, 0.35, 'highpass'); break;
      case 'click': this.tone(1200, 1200, 0.04, 0.1, 'square'); break;
    }
  }
}
