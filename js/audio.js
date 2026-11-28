// Tiny synthesized sound effects with WebAudio. No audio files needed.

export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  // Browsers only allow audio after a user gesture, so call this from a tap.
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      this.noiseBuf = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(m) { this.muted = m; }

  tone({ freq = 440, to = freq, type = 'sine', dur = 0.15, vol = 0.3, delay = 0 }) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  noise({ dur = 0.2, vol = 0.3, freq = 1200, q = 1, to = freq, delay = 0 }) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, to), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  play(name) {
    switch (name) {
      case 'grapple':
        this.tone({ freq: 1600, to: 500, type: 'square', dur: 0.06, vol: 0.08 });
        this.noise({ dur: 0.35, vol: 0.25, freq: 600, to: 2400, q: 0.8, delay: 0.03 });
        break;
      case 'fail':
        this.tone({ freq: 220, to: 160, type: 'square', dur: 0.12, vol: 0.12 });
        break;
      case 'kill':
        this.noise({ dur: 0.18, vol: 0.5, freq: 3000, to: 800, q: 2 });
        this.tone({ freq: 140, to: 40, type: 'sine', dur: 0.5, vol: 0.5, delay: 0.05 });
        break;
      case 'spotted':
        this.tone({ freq: 520, to: 520, type: 'triangle', dur: 0.08, vol: 0.2 });
        this.tone({ freq: 780, to: 780, type: 'triangle', dur: 0.12, vol: 0.2, delay: 0.09 });
        break;
      case 'pickup':
        this.tone({ freq: 660, to: 990, type: 'sine', dur: 0.12, vol: 0.2 });
        this.tone({ freq: 990, to: 1320, type: 'sine', dur: 0.12, vol: 0.15, delay: 0.08 });
        break;
      case 'surge':
        this.tone({ freq: 200, to: 900, type: 'sawtooth', dur: 0.5, vol: 0.12 });
        this.noise({ dur: 0.5, vol: 0.2, freq: 400, to: 4000 });
        break;
      case 'death':
        this.tone({ freq: 300, to: 50, type: 'sawtooth', dur: 0.8, vol: 0.25 });
        this.noise({ dur: 0.6, vol: 0.4, freq: 500, to: 100 });
        break;
      case 'breach':
        this.tone({ freq: 90, to: 60, type: 'square', dur: 0.4, vol: 0.25 });
        break;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => this.tone({ freq: f, type: 'triangle', dur: 0.25, vol: 0.18, delay: i * 0.1 }));
        break;
      case 'click':
        this.tone({ freq: 900, to: 700, type: 'sine', dur: 0.05, vol: 0.1 });
        break;
    }
  }
}
