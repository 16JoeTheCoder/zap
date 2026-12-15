// ZAP — WebAudio: live piezo tone from the sim + tactile UI sounds. Registered via registerSfx.
import { registerSfx, type ISfx } from '../contracts/runtimeBridge';

class AudioEngine implements ISfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buzz: OscillatorNode | null = null;
  private buzzGain: GainNode | null = null;
  private fan: AudioBufferSourceNode | null = null;
  private fanGain: GainNode | null = null;
  muted = false;

  /** must be called from a user gesture */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private ready(): AudioContext | null {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (m) { this.setBuzzer(0); this.setFan(0); }
  }

  setBuzzer(hz: number) {
    const ctx = this.ready();
    if (!ctx || hz <= 0) {
      if (this.buzzGain && this.ctx) this.buzzGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015);
      return;
    }
    if (!this.buzz) {
      this.buzz = ctx.createOscillator();
      this.buzz.type = 'square';
      this.buzzGain = ctx.createGain();
      this.buzzGain.gain.value = 0;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 4200;
      this.buzz.connect(lp).connect(this.buzzGain).connect(this.master!);
      this.buzz.start();
    }
    this.buzz.frequency.setTargetAtTime(Math.min(8000, hz), ctx.currentTime, 0.005);
    this.buzzGain!.gain.setTargetAtTime(0.035, ctx.currentTime, 0.01);
  }

  setFan(rpm: number) {
    const ctx = this.ready();
    if (!ctx || rpm <= 0) {
      if (this.fanGain && this.ctx) this.fanGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
      return;
    }
    if (!this.fan) {
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
      this.fan = ctx.createBufferSource();
      this.fan.buffer = buf;
      this.fan.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 220;
      this.fanGain = ctx.createGain();
      this.fanGain.gain.value = 0;
      this.fan.connect(bp).connect(this.fanGain).connect(this.master!);
      this.fan.start();
    }
    this.fanGain!.gain.setTargetAtTime(0.18 * Math.min(1, rpm / 6000), ctx.currentTime, 0.3);
  }

  private blip(freq: number, dur: number, type: OscillatorType, vol: number, sweepTo?: number, delay = 0) {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const gn = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (sweepTo) o.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number) {
    const ctx = this.ready();
    if (!ctx) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(this.master!);
    src.start();
  }

  snap() { this.blip(1800, 0.035, 'triangle', 0.12, 900); this.noise(0.03, 0.25, 3500); }
  click() { this.blip(2400, 0.02, 'sine', 0.05); }
  relay() { this.noise(0.05, 0.5, 1400); this.blip(160, 0.04, 'square', 0.05, 90); }
  spark() { this.noise(0.25, 0.7, 2600); this.blip(90, 0.18, 'sawtooth', 0.06, 40); }
  pass() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.blip(f, 0.22, 'triangle', 0.09, undefined, i * 0.085));
  }
}

export const audio = new AudioEngine();
registerSfx(audio);
