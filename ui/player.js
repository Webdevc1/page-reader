// Speaks a list of sentences one after another, with the next ones prepared ahead of time.
import { FX } from './voices.js';

export class Player {
  constructor({ tts, drop, onItem, onState, onError }) {
    Object.assign(this, { tts, drop, onItem, onState, onError });
    this.items = []; this.i = 0; this.playing = false; this.waiting = false;
    this.voice = null; this.speed = 1; this.cache = new Map(); this.token = 0; this.src = null;
    this.rate = 15;    // characters per second at normal speed, corrected as it reads
  }
  setup() {
    if (this.ctx) return;
    const c = this.ctx = new AudioContext(), node = (t, o = {}) => Object.assign(c['create' + t](), o);
    this.input = c.createGain();
    this.high = node('BiquadFilter', { type: 'highpass' });
    this.bass = node('BiquadFilter', { type: 'lowshelf' }); this.bass.frequency.value = 220;
    this.drive = c.createWaveShaper();
    this.low = node('BiquadFilter', { type: 'lowpass' }); this.low.Q.value = 0.5;
    this.dry = c.createGain(); this.wet = c.createGain();
    this.verb = c.createConvolver(); this.verb.buffer = this.room(2.4, 2.8);
    this.delay = c.createDelay(1); this.delay.delayTime.value = 0.13;
    this.feedback = c.createGain(); this.echo = c.createGain();
    this.safe = c.createDynamicsCompressor(); this.safe.threshold.value = -8; this.safe.ratio.value = 6;
    this.input.connect(this.high).connect(this.bass).connect(this.drive).connect(this.low);
    this.low.connect(this.dry).connect(this.safe);
    this.low.connect(this.verb).connect(this.wet).connect(this.safe);
    this.low.connect(this.delay).connect(this.feedback).connect(this.delay);
    this.delay.connect(this.echo).connect(this.safe);
    this.safe.connect(c.destination);
  }
  room(seconds, decay) {
    const c = this.ctx, n = Math.floor(c.sampleRate * seconds), buf = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let lp = 0;
      for (let i = 0; i < n; i++) { const t = i / n; lp += (Math.random() * 2 - 1 - lp) * (0.35 - 0.3 * t); d[i] = lp * (1 - t) ** decay; }
    }
    return buf;
  }
  applyFx(name) {
    const f = FX[name] || FX.clean;
    this.high.frequency.value = f.high; this.bass.gain.value = f.bass; this.low.frequency.value = f.low;
    this.dry.gain.value = 1 - f.wet * 0.5; this.wet.gain.value = f.wet;
    this.feedback.gain.value = f.echo * 0.8; this.echo.gain.value = f.echo;
    this.drive.curve = f.drive ? Float32Array.from({ length: 1024 }, (_, i) => Math.tanh((i / 511.5 - 1) * f.drive) * 0.75) : null;
  }

  // Lower pitch = play the sound slower, but have it spoken faster, so the tempo stays the same.
  recipe() { const v = this.voice; return { a: v.a, b: v.b, mix: v.mix, speed: this.speed / v.pitch, lang: v.lang }; }
  sound(text) {
    const r = this.recipe(), key = [text, r.a, r.mix ? r.b : '', r.mix, r.speed.toFixed(3)].join('|');
    if (!this.cache.has(key)) {
      this.cache.set(key, this.tts(text, r).then(res => { if (res.error || res.dropped) this.cache.delete(key); return res; }));
      if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value);
    }
    return this.cache.get(key);
  }
  load(items) { this.stop(); this.items = items; this.i = 0; }
  state() { this.onState?.({ playing: this.playing, waiting: this.waiting }); }
  silence() { this.token++; if (this.src) { this.src.onended = null; try { this.src.stop(); } catch { } this.src = null; } clearTimeout(this.gap); }
  stop() { this.silence(); this.playing = this.waiting = false; this.state(); }

  async play(from = this.i) {
    if (!this.items.length) return;
    this.setup();
    if (this.playing === false && this.src && from === this.i && !this.stale) { this.playing = true; await this.ctx.resume(); this.state(); return; }   // carry on mid-sentence
    this.stale = false;
    this.silence();
    this.i = Math.max(0, Math.min(from, this.items.length - 1));
    this.playing = true;
    await this.ctx.resume();
    this.speakNow(this.token);
  }
  pause() { if (!this.playing) return; this.playing = false; this.waiting = false; if (!this.src) this.silence(); this.ctx?.suspend(); this.state(); }
  toggle() { this.playing ? this.pause() : this.play(); }
  go(i) {
    i = Math.max(0, Math.min(i, this.items.length - 1));
    if (this.playing) return this.play(i);
    this.silence(); this.i = i; this.onItem?.(i);
  }
  // Voice or speed changed: say the current sentence again the new way.
  refresh() { this.drop(); if (this.playing) this.play(this.i); else this.stale = true; }

  async speakNow(my) {
    const item = this.items[this.i];
    this.onItem?.(this.i);
    const sound = this.sound(item.spoken);
    for (let k = 1; k <= 3 && this.items[this.i + k]; k++) this.sound(this.items[this.i + k].spoken);
    this.waiting = true; this.state();
    const res = await sound;
    if (my !== this.token) return;
    this.waiting = false; this.state();
    if (res.dropped) return this.speakNow(my);
    if (res.error) { this.stop(); return this.onError?.(res.error); }
    const secs = res.audio.length / res.sampleRate / this.voice.pitch;
    if (item.spoken.length > 60) this.rate += (item.spoken.length / secs / this.speed - this.rate) * 0.15;
    if (!res.audio.length) return this.after(my, 0);
    const buf = this.ctx.createBuffer(1, res.audio.length, res.sampleRate);
    buf.copyToChannel(res.audio, 0);
    this.applyFx(this.voice.fx);
    const src = this.src = this.ctx.createBufferSource();
    src.buffer = buf; src.playbackRate.value = this.voice.pitch; src.connect(this.input);
    const next = this.items[this.i + 1];
    const rest = !next ? 0 : (item.kind === 'heading' ? 0.45 : next.block !== item.block ? 0.32 : 0.06) / Math.sqrt(this.speed);
    src.onended = () => { this.src = null; this.after(my, rest); };
    src.start();
  }
  after(my, rest) {
    if (my !== this.token) return;
    if (this.i + 1 >= this.items.length) { this.stop(); this.onDone?.(); return; }
    this.i++;
    this.gap = setTimeout(() => { if (my === this.token) this.speakNow(my); }, rest * 1000);
  }
  secondsLeft() { let n = 0; for (let k = this.i; k < this.items.length; k++) n += this.items[k].spoken.length + 4; return n / this.rate / this.speed; }
}
