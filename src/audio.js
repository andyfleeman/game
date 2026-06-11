// Procedural WebAudio: engine hum, structural creaks, member snaps, splashes.
// Everything is synthesized — no audio assets.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.muted = false;
    this.lastCreak = 0;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      return true;
    } catch { return false; }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  noiseBuffer(seconds = 1) {
    const len = this.ctx.sampleRate * seconds;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // ---- engine hum, speed in m/s ----
  engineStart() {
    if (!this.ensure()) return;
    if (this.engineOsc) return;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = 55;
    const o2 = this.ctx.createOscillator();
    o2.type = 'square';
    o2.frequency.value = 110;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 320;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    const g2 = this.ctx.createGain();
    g2.gain.value = 0.25;
    o.connect(f); o2.connect(g2); g2.connect(f);
    f.connect(g); g.connect(this.master);
    o.start(); o2.start();
    this.engineOsc = [o, o2];
    this.engineGain = g;
    this.engineFilter = f;
  }

  engineUpdate(speed, dt) {
    if (!this.engineOsc) return;
    const target = Math.min(0.10, 0.02 + speed * 0.02);
    this.engineGain.gain.value += (target - this.engineGain.gain.value) * Math.min(1, dt * 6);
    const f = 50 + speed * 16;
    this.engineOsc[0].frequency.value = f;
    this.engineOsc[1].frequency.value = f * 2.01;
    this.engineFilter.frequency.value = 250 + speed * 60;
  }

  engineStop() {
    if (!this.engineOsc) return;
    const [o, o2] = this.engineOsc;
    const g = this.engineGain;
    g.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.3);
    setTimeout(() => { try { o.stop(); o2.stop(); } catch {} }, 400);
    this.engineOsc = null;
  }

  // ---- structural creak when stress climbs ----
  creak(intensity = 0.5) {
    if (!this.ensure() || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCreak < 0.35) return;
    this.lastCreak = now;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer(0.5);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 18;
    f.frequency.setValueAtTime(300 + Math.random() * 500, now);
    f.frequency.exponentialRampToValueAtTime(120 + Math.random() * 150, now + 0.4);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.12 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start();
  }

  // ---- member snap: crack + thump ----
  snap() {
    if (!this.ensure() || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer(0.25);
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 900;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.5, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start();
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(95, now);
    o.frequency.exponentialRampToValueAtTime(38, now + 0.3);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.4, now);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    o.connect(g2); g2.connect(this.master);
    o.start(); o.stop(now + 0.35);
  }

  splash() {
    if (!this.ensure() || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer(0.8);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1400, now);
    f.frequency.exponentialRampToValueAtTime(250, now + 0.6);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.4, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start();
  }

  click() {
    if (!this.ensure() || this.muted) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = 660;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    o.connect(g); g.connect(this.master);
    o.start(); o.stop(now + 0.08);
  }

  jingle(win) {
    if (!this.ensure() || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = win ? [523, 659, 784, 1047] : [392, 330, 262];
    notes.forEach((f, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const g = this.ctx.createGain();
      const t = now + i * 0.14;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + 0.55);
    });
  }
}
