/* BGM。音源はすべてその場で合成し、先読みスケジューラで鳴らす（外部素材なし） */
import { audio } from './engine';

export type MusicMode = 'off' | 'title' | 'day' | 'night' | 'boss' | 'dawn' | 'over';

const SR = 44100;

/** Karplus-Strong のつま弾き */
function pluck(freq: number, dur: number, bright: number): AudioBuffer {
  const len = Math.floor(SR * dur);
  const buf = new AudioBuffer({ length: len, sampleRate: SR, numberOfChannels: 1 });
  const d = buf.getChannelData(0);
  const N = Math.max(2, Math.round(SR / freq - 0.5));
  const ring = new Float32Array(N);
  let last = 0;
  for (let i = 0; i < N; i++) {
    last += (Math.random() * 2 - 1 - last) * bright;
    ring[i] = last;
  }
  const decay = Math.pow(0.22, 1 / (1.6 * freq));
  let idx = 0;
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const cur = ring[idx];
    const nx = ring[(idx + 1) % N];
    ring[idx] = (cur + nx) * 0.5 * decay;
    d[i] = cur;
    if (Math.abs(cur) > peak) peak = Math.abs(cur);
    idx = (idx + 1) % N;
  }
  const g = peak > 0 ? 0.55 / peak : 1;
  const fadeIn = Math.floor(SR * 0.002);
  const fadeOut = Math.floor(SR * 0.08);
  for (let i = 0; i < len; i++) {
    let k = g;
    if (i < fadeIn) k *= i / fadeIn;
    if (i > len - fadeOut) k *= (len - i) / fadeOut;
    d[i] *= k;
  }
  return buf;
}

async function render(dur: number, build: (ctx: OfflineAudioContext, out: AudioNode) => void, gain = 1): Promise<AudioBuffer | null> {
  const off = new OfflineAudioContext(1, Math.ceil(SR * dur), SR);
  const g = off.createGain();
  g.gain.value = gain;
  g.connect(off.destination);
  build(off, g);
  try {
    return await off.startRendering();
  } catch {
    return null;
  }
}

function noiseBuffer(ctx: BaseAudioContext, dur: number): AudioBuffer {
  const b = ctx.createBuffer(1, Math.ceil(SR * dur), SR);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function taiko(f0: number, f1: number, decay: number, click: number) {
  return (ctx: OfflineAudioContext, out: AudioNode): void => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, 0);
    o.frequency.exponentialRampToValueAtTime(f1, decay * 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, 0);
    g.gain.linearRampToValueAtTime(1, 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, decay);
    o.connect(g).connect(out);
    o.start(0);
    o.stop(decay + 0.05);
    // 皮を叩く音
    const n = ctx.createBufferSource();
    n.buffer = noiseBuffer(ctx, 0.2);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = f0 * 4;
    f.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(click, 0);
    ng.gain.exponentialRampToValueAtTime(0.0001, 0.08);
    n.connect(f).connect(ng).connect(out);
    n.start(0);
  };
}

const D3 = 146.83;
const semis = (base: number, s: number): number => base * Math.pow(2, s / 12);
/** D の自然短音階（D3 から） */
const MINOR = [0, 2, 3, 5, 7, 8, 10];
function scaleNote(deg: number): number {
  const oct = Math.floor(deg / 7);
  const i = ((deg % 7) + 7) % 7;
  return semis(D3, MINOR[i] + oct * 12);
}

interface Pattern {
  bpm: number;
}

class Music {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private notes: AudioBuffer[] = [];
  private kick: AudioBuffer | null = null;
  private tom: AudioBuffer | null = null;
  private rim: AudioBuffer | null = null;
  private shaker: AudioBuffer | null = null;
  private bell: AudioBuffer | null = null;
  private droneBuf: AudioBuffer | null = null;
  private drone: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private loading: Promise<void> | null = null;
  private prepared: Promise<void> | null = null;
  private timer = 0;
  private nextT = 0;
  private step = 0;
  mode: MusicMode = 'off';
  /** 夜の緊張度（0..1） */
  intensity = 0;
  private smoothInt = 0;
  private bar = 0;

  /** 音の素材を先に作っておく（OfflineAudioContext と AudioBuffer だけなので、ユーザー操作の前でもできる） */
  prepare(): Promise<void> {
    if (this.prepared) return this.prepared;
    this.prepared = (async () => {
      // つま弾き（2オクターブ半）
      for (let deg = -2; deg <= 17; deg++) this.notes.push(pluck(scaleNote(deg), 2.4, deg < 4 ? 0.45 : 0.6));
      const [kick, tom, rim, shaker, bell, drone] = await Promise.all([
        render(0.9, taiko(110, 42, 0.8, 0.5), 0.9),
        render(0.6, taiko(210, 120, 0.45, 0.6), 0.6),
        render(0.2, taiko(520, 380, 0.09, 0.9), 0.35),
        render(0.12, (c, o) => {
          const n = c.createBufferSource();
          n.buffer = noiseBuffer(c, 0.12);
          const f = c.createBiquadFilter();
          f.type = 'highpass';
          f.frequency.value = 6500;
          const g = c.createGain();
          g.gain.setValueAtTime(0.0001, 0);
          g.gain.linearRampToValueAtTime(0.5, 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, 0.1);
          n.connect(f).connect(g).connect(o);
          n.start(0);
        }),
        render(3.2, (c, o) => {
          // 鈴（FM）
          const car = c.createOscillator();
          const mod = c.createOscillator();
          const mg = c.createGain();
          car.frequency.value = 880;
          mod.frequency.value = 880 * 3.5;
          mg.gain.setValueAtTime(900, 0);
          mg.gain.exponentialRampToValueAtTime(5, 2.5);
          mod.connect(mg).connect(car.frequency);
          const g = c.createGain();
          g.gain.setValueAtTime(0.0001, 0);
          g.gain.linearRampToValueAtTime(0.4, 0.005);
          g.gain.exponentialRampToValueAtTime(0.0001, 3.1);
          car.connect(g).connect(o);
          car.start(0);
          mod.start(0);
          car.stop(3.2);
          mod.stop(3.2);
        }),
        render(8, (c, o) => {
          // 低いうなり（8秒でちょうど一周するように周波数を選ぶ）
          const f = c.createBiquadFilter();
          f.type = 'lowpass';
          f.Q.value = 2;
          const curve = new Float32Array(256);
          for (let i = 0; i < 256; i++) curve[i] = 260 + 160 * (0.5 - 0.5 * Math.cos((i / 255) * Math.PI * 2));
          f.frequency.setValueCurveAtTime(curve, 0, 8);
          const g = c.createGain();
          g.gain.value = 0.22;
          f.connect(g).connect(o);
          for (const [type, freq, vol] of [
            ['sawtooth', 587 / 8, 0.5],
            ['sawtooth', 588 / 8, 0.5],
            ['sine', 294 / 8, 0.9],
            ['triangle', 881 / 8, 0.25],
          ] as const) {
            const osc = c.createOscillator();
            osc.type = type;
            osc.frequency.value = freq;
            const og = c.createGain();
            og.gain.value = vol;
            osc.connect(og).connect(f);
            osc.start(0);
          }
        }),
      ]);
      this.kick = kick;
      this.tom = tom;
      this.rim = rim;
      this.shaker = shaker;
      this.bell = bell;
      this.droneBuf = drone;
    })();
    return this.prepared;
  }

  /** audio.unlock() のあとに呼ぶ */
  init(): Promise<void> {
    if (this.loading) return this.loading;
    const ctx = audio.ctx;
    if (!ctx) return Promise.resolve();
    this.loading = (async () => {
      await Promise.all([audio.whenReady(), this.prepare()]);
      this.ctx = ctx;
      this.out = ctx.createGain();
      this.out.gain.value = 1;
      this.out.connect(audio.musicBus);
      this.nextT = ctx.currentTime + 0.1;
      this.timer = window.setInterval(() => this.schedule(), 25);
    })();
    return this.loading;
  }

  setMode(m: MusicMode): void {
    if (m === this.mode) return;
    const prev = this.mode;
    this.mode = m;
    this.step = 0;
    this.bar = 0;
    if (this.ctx) this.nextT = Math.max(this.nextT, this.ctx.currentTime + 0.05);
    if (m === 'dawn') this.playDawn();
    if (m === 'over') this.playOver();
    void prev;
  }

  private play(buf: AudioBuffer | null, t: number, vol: number, rate = 1, pan = 0): void {
    const ctx = this.ctx;
    if (!ctx || !buf || !this.out) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(g);
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p).connect(this.out);
    } else {
      g.connect(this.out);
    }
    src.start(t);
    src.onended = () => g.disconnect();
  }

  private note(deg: number, t: number, vol: number, pan = 0): void {
    const i = deg + 2;
    if (i < 0) {
      this.play(this.notes[i + 7] ?? null, t, vol, 0.5, pan);
      return;
    }
    if (i >= this.notes.length) {
      this.play(this.notes[i - 7] ?? null, t, vol, 2, pan);
      return;
    }
    this.play(this.notes[i], t, vol, 1, pan);
  }

  private setDrone(target: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.droneBuf || !this.out) return;
    if (target > 0.001 && !this.drone) {
      const src = ctx.createBufferSource();
      src.buffer = this.droneBuf;
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(this.out);
      src.start();
      this.drone = { src, gain: g };
    }
    if (this.drone) {
      this.drone.gain.gain.setTargetAtTime(target, ctx.currentTime, 0.8);
      if (target <= 0.001) {
        const d = this.drone;
        this.drone = null;
        setTimeout(() => {
          try {
            d.src.stop();
          } catch {
            /* 止まっている */
          }
        }, 4000);
      }
    }
  }

  private playDawn(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + 0.1;
    [7, 9, 11, 14].forEach((d, i) => this.note(d, t + i * 0.22, 0.5));
    this.play(this.bell, t + 0.9, 0.35, 1);
  }

  private playOver(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + 0.3;
    [7, 6, 4, 2, 0].forEach((d, i) => this.note(d, t + i * 0.5, 0.45));
  }

  /** 毎フレーム（緊張度の反映） */
  update(dt: number): void {
    const k = 1 - Math.exp(-dt * 1.5);
    this.smoothInt += (this.intensity - this.smoothInt) * k;
    const m = this.mode;
    const target = m === 'night' ? 0.35 + this.smoothInt * 0.5 : m === 'boss' ? 0.85 : m === 'title' ? 0.3 : m === 'over' ? 0.15 : 0;
    this.setDrone(target);
  }

  private pattern(): Pattern | null {
    switch (this.mode) {
      case 'day':
        return { bpm: 76 };
      case 'night':
        return { bpm: 92 };
      case 'boss':
        return { bpm: 128 };
      case 'title':
        return { bpm: 70 };
      default:
        return null;
    }
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (this.nextT < now - 0.3) this.nextT = now + 0.05;
    const pat = this.pattern();
    if (!pat) {
      this.nextT = now + 0.05;
      return;
    }
    const sixteenth = 60 / pat.bpm / 4;
    while (this.nextT < now + 0.12) {
      this.tick(this.step, this.nextT, sixteenth);
      this.step++;
      if (this.step % 16 === 0) this.bar++;
      this.nextT += sixteenth;
    }
  }

  private tick(step: number, t: number, sx: number): void {
    const s = step % 16;
    const bar = this.bar;
    const I = this.smoothInt;
    const r = Math.random;
    switch (this.mode) {
      case 'day': {
        // Dm - B♭ - F - C を2小節ずつ。8分でつま弾く
        const chords = [
          [0, 2, 4, 7],
          [-2, 0, 2, 5],
          [2, 4, 6, 9],
          [-1, 1, 4, 6],
        ];
        const ch = chords[Math.floor(bar / 2) % 4];
        if (s % 2 === 0) {
          const idx = [0, 1, 2, 3, 2, 1, 3, 2][(s / 2) | 0];
          if (s === 0 || r() > 0.28) this.note(ch[idx] + (s === 0 ? 0 : 7), t + (r() - 0.5) * 0.012, s === 0 ? 0.42 : 0.24, (r() - 0.5) * 0.5);
        }
        if (s === 0 && bar % 2 === 0) this.note(ch[0] - 7, t, 0.32);
        if (s === 0 && bar % 8 === 7) this.play(this.bell, t, 0.08, 1);
        break;
      }
      case 'title': {
        if (s === 0 && bar % 2 === 0) this.note([0, -2, 2, -1][Math.floor(bar / 2) % 4] - 7, t, 0.3);
        if (s % 4 === 0 && r() > 0.72) this.note([7, 9, 11, 12, 14][Math.floor(r() * 5)], t, 0.18, (r() - 0.5) * 0.8);
        if (s === 8 && bar % 4 === 3) this.play(this.bell, t, 0.06, 0.5);
        break;
      }
      case 'night': {
        // 太鼓: 緊張度で厚くなる
        const kickPat = I > 0.55 ? [0, 6, 8, 14] : I > 0.25 ? [0, 8, 14] : [0, 8];
        if (kickPat.includes(s)) this.play(this.kick, t, 0.55 + I * 0.3);
        if (I > 0.3 && (s === 4 || s === 12)) this.play(this.tom, t, 0.25 + I * 0.25, 1, s === 4 ? -0.3 : 0.3);
        if (I > 0.6 && s % 2 === 1 && r() > 0.3) this.play(this.shaker, t, 0.12 + I * 0.1, 1, 0.4);
        if (I > 0.45 && s === 15 && bar % 2 === 1) this.play(this.rim, t, 0.5);
        // 低い動機（不安な半音）
        if (bar % 2 === 0 && s === 0) this.note(0 - 7, t, 0.32);
        if (bar % 2 === 0 && s === 6) this.note(1 - 7, t, 0.22);
        if (bar % 4 === 3 && s === 8) this.note(r() > 0.5 ? 4 : 5, t, 0.16, (r() - 0.5) * 0.6);
        break;
      }
      case 'boss': {
        if (s % 4 === 0) this.play(this.kick, t, 0.75);
        if (s % 4 === 2) this.play(this.tom, t, 0.4, 1.06, s === 2 ? -0.3 : 0.3);
        if (s % 2 === 1) this.play(this.shaker, t, 0.16, 1, 0.3);
        if (bar % 4 === 3 && s >= 12) this.play(this.tom, t, 0.35, 1.2 + (s - 12) * 0.08);
        // 低音の刻み
        const bass = [0, 0, 3, 0, 1, 0, 3, 4][Math.floor(s / 2)];
        if (s % 2 === 0) this.note(bass - 7, t, 0.34);
        if (s === 0 && bar % 2 === 1) this.play(this.rim, t, 0.6);
        break;
      }
    }
    void sx;
  }

  stop(): void {
    window.clearInterval(this.timer);
  }
}

export const music = new Music();
