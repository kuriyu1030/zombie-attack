/* 効果音のレシピ。すべて OfflineAudioContext で合成する（外部素材なし） */

type OAC = OfflineAudioContext;

export interface Recipe {
  dur: number;
  variants: number;
  gain?: number;
  /** 繰り返す音: 終わりのこの秒数を始まりに重ねてつなぐ（つなぎ目でぷつっと鳴らないように。長さはこの分だけ短くなる） */
  seam?: number;
  build: (ctx: OAC, out: AudioNode, v: number) => void;
}

const SR = 44100;
let whiteBuf: AudioBuffer | null = null;
let brownBuf: AudioBuffer | null = null;

function white(): AudioBuffer {
  if (!whiteBuf) {
    whiteBuf = new AudioBuffer({ length: SR * 3, sampleRate: SR, numberOfChannels: 1 });
    const d = whiteBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return whiteBuf;
}

function brown(): AudioBuffer {
  if (!brownBuf) {
    brownBuf = new AudioBuffer({ length: SR * 3, sampleRate: SR, numberOfChannels: 1 });
    const d = brownBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
  }
  return brownBuf;
}

function noise(ctx: OAC, t0: number, dur: number, kind: 'white' | 'brown' = 'white'): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = kind === 'white' ? white() : brown();
  // 素材は3秒。長い音でも途切れないよう、くり返して鳴らす
  s.loop = true;
  s.start(t0, Math.random() * 1.5, dur + 0.05);
  return s;
}

/** 長い音のための、くり返しのないノイズ（素材の3秒より長いとき） */
function longNoise(ctx: OAC, dur: number): AudioBufferSourceNode {
  const len = Math.ceil(ctx.sampleRate * dur);
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource();
  s.buffer = b;
  s.start(0);
  return s;
}

function gainNode(ctx: OAC, v: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}

function osc(ctx: OAC, type: OscillatorType, f0: number, f1: number, t0: number, dur: number): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
  return o;
}

function env(ctx: OAC, t0: number, attack: number, decay: number, peak = 1): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(peak, t0 + Math.max(0.0005, attack));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  return g;
}

function filt(ctx: OAC, type: BiquadFilterType, f: number, q = 0.7, f1?: number, t0 = 0, dur = 0.1): BiquadFilterNode {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.setValueAtTime(f, t0);
  b.Q.value = q;
  if (f1 !== undefined) b.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
  return b;
}

function chain(...nodes: AudioNode[]): void {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
}

function drive(ctx: OAC, amount: number): WaveShaperNode {
  const w = ctx.createWaveShaper();
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount);
  }
  w.curve = curve;
  return w;
}

const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

/** 銃声の共通部品 */
function gunshot(
  ctx: OAC,
  out: AudioNode,
  o: { crack: number; crackDecay: number; thumpF: number; thumpDecay: number; thumpGain: number; tail: number; tailF: number; bright?: number },
): void {
  // 破裂音
  const n1 = noise(ctx, 0, o.crackDecay + 0.02);
  chain(n1, filt(ctx, 'bandpass', o.crack * rnd(0.9, 1.1), 0.7), env(ctx, 0, 0.0008, o.crackDecay, 1.0), out);
  if (o.bright) {
    const n3 = noise(ctx, 0, 0.03);
    chain(n3, filt(ctx, 'highpass', 4000, 0.7), env(ctx, 0, 0.0005, 0.02, o.bright), out);
  }
  // 低い衝撃
  const th = osc(ctx, 'sine', o.thumpF * rnd(0.95, 1.05), o.thumpF * 0.35, 0, o.thumpDecay);
  chain(th, env(ctx, 0, 0.001, o.thumpDecay, o.thumpGain), out);
  // 余韻（反響）
  if (o.tail > 0) {
    const n2 = noise(ctx, 0.01, o.tail, 'brown');
    chain(n2, filt(ctx, 'lowpass', o.tailF, 0.6), env(ctx, 0.01, 0.01, o.tail, 0.5), out);
  }
}

function ping(ctx: OAC, out: AudioNode, f: number, t0: number, decay: number, vol = 0.5, type: OscillatorType = 'sine'): void {
  const o = osc(ctx, type, f, f, t0, decay + 0.05);
  chain(o, env(ctx, t0, 0.002, decay, vol), out);
  const o2 = osc(ctx, 'sine', f * 2.01, f * 2.01, t0, decay * 0.6);
  chain(o2, env(ctx, t0, 0.002, decay * 0.5, vol * 0.25), out);
}

function click(ctx: OAC, out: AudioNode, t0: number, f: number, vol = 0.6, decay = 0.025): void {
  const n = noise(ctx, t0, decay + 0.02);
  chain(n, filt(ctx, 'bandpass', f, 2.5), env(ctx, t0, 0.0005, decay, vol), out);
}

function groanVoice(ctx: OAC, out: AudioNode, t0: number, dur: number, f: number, rough: number): void {
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(f, t0);
  o.frequency.linearRampToValueAtTime(f * rnd(0.75, 0.95), t0 + dur);
  const lfo = ctx.createOscillator();
  lfo.frequency.value = rnd(4, 7);
  const lg = ctx.createGain();
  lg.gain.value = f * 0.06;
  lfo.connect(lg);
  lg.connect(o.frequency);
  lfo.start(t0);
  lfo.stop(t0 + dur + 0.1);
  o.start(t0);
  o.stop(t0 + dur + 0.1);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.5, t0 + dur * 0.25);
  g.gain.linearRampToValueAtTime(0.35, t0 + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  const f1 = filt(ctx, 'bandpass', rnd(500, 700), 4);
  const f2 = filt(ctx, 'bandpass', rnd(950, 1250), 5);
  const mixG = ctx.createGain();
  mixG.gain.value = 0.8;
  o.connect(f1);
  o.connect(f2);
  f1.connect(mixG);
  f2.connect(mixG);
  chain(mixG, drive(ctx, rough), g, out);
  // 息
  const n = noise(ctx, t0, dur);
  chain(n, filt(ctx, 'bandpass', 900, 1.2), env(ctx, t0, dur * 0.3, dur * 0.7, 0.12), out);
}

export const RECIPES = {
  pistol: {
    dur: 0.5,
    variants: 3,
    gain: 0.75,
    build: (c: OAC, o: AudioNode) => gunshot(c, o, { crack: 1900, crackDecay: 0.09, thumpF: 170, thumpDecay: 0.09, thumpGain: 0.9, tail: 0.32, tailF: 700, bright: 0.25 }),
  },
  shotgun: {
    dur: 0.9,
    variants: 3,
    gain: 0.9,
    build: (c: OAC, o: AudioNode) => {
      gunshot(c, o, { crack: 1300, crackDecay: 0.18, thumpF: 120, thumpDecay: 0.2, thumpGain: 1.2, tail: 0.6, tailF: 550, bright: 0.3 });
      click(c, o, 0.34, 2400, 0.35);
      click(c, o, 0.46, 1800, 0.4);
    },
  },
  smg: {
    dur: 0.3,
    variants: 4,
    gain: 0.55,
    build: (c: OAC, o: AudioNode) => gunshot(c, o, { crack: 2400, crackDecay: 0.05, thumpF: 210, thumpDecay: 0.05, thumpGain: 0.7, tail: 0.15, tailF: 900, bright: 0.2 }),
  },
  rifle: {
    dur: 1.2,
    variants: 2,
    gain: 0.85,
    build: (c: OAC, o: AudioNode) => {
      gunshot(c, o, { crack: 2800, crackDecay: 0.07, thumpF: 110, thumpDecay: 0.22, thumpGain: 1.1, tail: 0.9, tailF: 480, bright: 0.5 });
      // こだま
      const n = noise(c, 0.22, 0.3, 'brown');
      chain(n, filt(c, 'lowpass', 700, 0.6), env(c, 0.22, 0.01, 0.3, 0.25), o);
      click(c, o, 0.5, 2200, 0.3);
    },
  },
  minigun: {
    dur: 0.18,
    variants: 4,
    gain: 0.45,
    build: (c: OAC, o: AudioNode) => gunshot(c, o, { crack: 2200, crackDecay: 0.035, thumpF: 230, thumpDecay: 0.035, thumpGain: 0.6, tail: 0.08, tailF: 900 }),
  },
  minigunSpin: {
    dur: 1.0,
    variants: 1,
    gain: 0.35,
    build: (c: OAC, o: AudioNode) => {
      const s = osc(c, 'sawtooth', 90, 90, 0, 1.0);
      const am = c.createGain();
      am.gain.value = 0.5;
      const lfo = osc(c, 'square', 30, 30, 0, 1.0);
      const lg = c.createGain();
      lg.gain.value = 0.4;
      chain(lfo, lg);
      lg.connect(am.gain);
      chain(s, filt(c, 'lowpass', 600, 1), am, o);
    },
  },
  turret: {
    dur: 0.25,
    variants: 3,
    gain: 0.4,
    build: (c: OAC, o: AudioNode) => gunshot(c, o, { crack: 2900, crackDecay: 0.04, thumpF: 240, thumpDecay: 0.04, thumpGain: 0.5, tail: 0.12, tailF: 1000 }),
  },
  launcher: {
    dur: 0.4,
    variants: 2,
    gain: 0.8,
    build: (c: OAC, o: AudioNode) => {
      chain(osc(c, 'sine', 190, 80, 0, 0.12), env(c, 0, 0.002, 0.14, 1), o);
      chain(noise(c, 0, 0.1), filt(c, 'lowpass', 500, 1), env(c, 0, 0.002, 0.1, 0.6), o);
      click(c, o, 0.0, 3000, 0.25);
    },
  },
  flamer: {
    dur: 1.0,
    variants: 1,
    gain: 0.5,
    seam: 1 / 17,
    build: (c: OAC, o: AudioNode) => {
      const n = noise(c, 0, 1.0);
      const am = c.createGain();
      am.gain.value = 0.7;
      const lfo = osc(c, 'sine', 17, 17, 0, 1.0);
      const lg = c.createGain();
      lg.gain.value = 0.3;
      chain(lfo, lg);
      lg.connect(am.gain);
      chain(n, filt(c, 'lowpass', 1100, 0.8), filt(c, 'highpass', 140, 0.7), am, o);
      const n2 = noise(c, 0, 1.0, 'brown');
      // 低い唸り（以前は 1 秒で消えていく山で、繰り返すたびに跳ねていた。同じ平均の量で一定に）
      chain(n2, filt(c, 'lowpass', 300, 0.7), gainNode(c, 0.2), o);
    },
  },
  explosion: {
    dur: 1.6,
    variants: 3,
    gain: 1.0,
    build: (c: OAC, o: AudioNode) => {
      const n = noise(c, 0, 1.4, 'brown');
      chain(n, filt(c, 'lowpass', 2400, 0.7, 160, 0, 1.2), env(c, 0, 0.004, 1.2, 1.4), drive(c, 2), o);
      chain(osc(c, 'sine', 80, 28, 0, 0.8), env(c, 0, 0.003, 0.8, 1.2), o);
      const n2 = noise(c, 0, 0.06);
      chain(n2, filt(c, 'highpass', 2000, 0.7), env(c, 0, 0.001, 0.05, 0.6), o);
      for (let i = 0; i < 10; i++) click(c, o, rnd(0.05, 0.5), rnd(800, 3000), rnd(0.05, 0.2), 0.02);
    },
  },
  burst: {
    dur: 0.4,
    variants: 3,
    gain: 0.7,
    build: (c: OAC, o: AudioNode) => {
      // 小さく爆ぜる。爆発より短く軽く、低い響きを残さない
      chain(noise(c, 0, 0.28, 'brown'), filt(c, 'lowpass', 1800, 0.7, 300, 0, 0.22), env(c, 0, 0.002, 0.2, 1.1), drive(c, 1.5), o);
      chain(osc(c, 'sine', rnd(130, 160), 55, 0, 0.12), env(c, 0, 0.002, 0.12, 0.8), o);
      chain(noise(c, 0, 0.03), filt(c, 'highpass', 2500, 0.7), env(c, 0, 0.001, 0.025, 0.25), o);
    },
  },
  hit: {
    dur: 0.15,
    variants: 4,
    gain: 0.5,
    build: (c: OAC, o: AudioNode) => {
      chain(noise(c, 0, 0.06), filt(c, 'lowpass', rnd(700, 1100), 1), env(c, 0, 0.001, 0.06, 0.8), o);
      chain(osc(c, 'sine', rnd(130, 160), 80, 0, 0.06), env(c, 0, 0.001, 0.06, 0.6), o);
    },
  },
  hitCrit: {
    dur: 0.3,
    variants: 2,
    gain: 0.5,
    build: (c: OAC, o: AudioNode) => {
      chain(noise(c, 0, 0.07), filt(c, 'lowpass', 1300, 1), env(c, 0, 0.001, 0.07, 0.9), o);
      ping(c, o, rnd(1700, 1900), 0, 0.14, 0.35, 'triangle');
    },
  },
  kill: {
    dur: 0.4,
    variants: 4,
    gain: 0.6,
    build: (c: OAC, o: AudioNode) => {
      chain(noise(c, 0, 0.18), filt(c, 'bandpass', rnd(450, 700), 1.8), env(c, 0, 0.002, 0.18, 1), o);
      chain(osc(c, 'sine', rnd(200, 240), 55, 0, 0.14), env(c, 0, 0.002, 0.14, 0.7), o);
      for (let i = 0; i < 3; i++) click(c, o, rnd(0.02, 0.12), rnd(300, 900), 0.3, 0.03);
    },
  },
  coin: {
    dur: 0.35,
    variants: 1,
    gain: 0.32,
    build: (c: OAC, o: AudioNode) => {
      ping(c, o, 1568, 0, 0.16, 0.6, 'triangle');
      ping(c, o, 2093, 0.045, 0.22, 0.55, 'triangle');
    },
  },
  coinBig: {
    dur: 0.8,
    variants: 1,
    gain: 0.35,
    build: (c: OAC, o: AudioNode) => {
      [1318, 1568, 2093, 2637].forEach((f, i) => ping(c, o, f, i * 0.06, 0.3, 0.5, 'triangle'));
    },
  },
  reloadOut: {
    dur: 0.2,
    variants: 1,
    gain: 0.45,
    build: (c: OAC, o: AudioNode) => {
      click(c, o, 0, 1800, 0.7);
      click(c, o, 0.05, 900, 0.4);
    },
  },
  reloadIn: {
    dur: 0.3,
    variants: 1,
    gain: 0.5,
    build: (c: OAC, o: AudioNode) => {
      click(c, o, 0, 1200, 0.7, 0.03);
      chain(noise(c, 0.07, 0.08), filt(c, 'bandpass', 3200, 1.2), env(c, 0.07, 0.003, 0.07, 0.5), o);
      click(c, o, 0.14, 2600, 0.8, 0.02);
    },
  },
  empty: {
    dur: 0.1,
    variants: 1,
    gain: 0.4,
    build: (c: OAC, o: AudioNode) => click(c, o, 0, 3200, 0.8, 0.015),
  },
  dash: {
    dur: 0.3,
    variants: 2,
    gain: 0.4,
    build: (c: OAC, o: AudioNode) => {
      chain(noise(c, 0, 0.25), filt(c, 'bandpass', 500, 1.5, 2200, 0, 0.2), env(c, 0, 0.03, 0.2, 0.8), o);
    },
  },
  hurt: {
    dur: 0.4,
    variants: 3,
    gain: 0.6,
    build: (c: OAC, o: AudioNode) => {
      chain(osc(c, 'sine', 120, 50, 0, 0.2), env(c, 0, 0.002, 0.2, 1), o);
      chain(noise(c, 0, 0.12), filt(c, 'lowpass', 1500, 1), env(c, 0, 0.002, 0.12, 0.6), o);
      const v = osc(c, 'square', rnd(200, 240), 140, 0.01, 0.18);
      chain(v, filt(c, 'lowpass', 900, 2), env(c, 0.01, 0.01, 0.17, 0.18), o);
    },
  },
  groan: {
    dur: 1.6,
    variants: 6,
    gain: 0.4,
    build: (c: OAC, o: AudioNode) => groanVoice(c, o, 0, rnd(0.8, 1.4), rnd(85, 130), rnd(2, 5)),
  },
  zAttack: {
    dur: 0.5,
    variants: 3,
    gain: 0.45,
    build: (c: OAC, o: AudioNode) => {
      groanVoice(c, o, 0, 0.3, rnd(120, 160), 6);
      chain(noise(c, 0.05, 0.12), filt(c, 'bandpass', 1500, 1, 600, 0.05, 0.12), env(c, 0.05, 0.01, 0.12, 0.6), o);
    },
  },
  bark: {
    dur: 0.4,
    variants: 3,
    gain: 0.5,
    build: (c: OAC, o: AudioNode) => {
      const f = rnd(380, 480);
      for (const t of [0, 0.16]) {
        const v = osc(c, 'sawtooth', f, f * 0.6, t, 0.1);
        chain(v, filt(c, 'bandpass', 900, 2), drive(c, 4), env(c, t, 0.004, 0.1, 0.5), o);
      }
    },
  },
  spit: {
    dur: 0.4,
    variants: 2,
    gain: 0.5,
    build: (c: OAC, o: AudioNode) => {
      chain(noise(c, 0, 0.2), filt(c, 'bandpass', 1100, 2, 600, 0, 0.2), env(c, 0, 0.005, 0.2, 0.9), o);
      chain(osc(c, 'sine', 300, 120, 0, 0.1), env(c, 0, 0.003, 0.1, 0.4), o);
    },
  },
  sizzle: {
    dur: 0.8,
    variants: 2,
    gain: 0.35,
    build: (c: OAC, o: AudioNode) => {
      chain(noise(c, 0, 0.7), filt(c, 'highpass', 2500, 0.7), env(c, 0, 0.01, 0.7, 0.6), o);
      for (let i = 0; i < 8; i++) click(c, o, rnd(0, 0.5), rnd(2000, 5000), 0.15, 0.01);
    },
  },
  fireHit: {
    dur: 0.6,
    variants: 2,
    gain: 0.5,
    build: (c: OAC, o: AudioNode) => {
      chain(noise(c, 0, 0.5, 'brown'), filt(c, 'lowpass', 800, 0.8), env(c, 0, 0.01, 0.5, 0.8), o);
      for (let i = 0; i < 6; i++) click(c, o, rnd(0, 0.4), rnd(1500, 4000), 0.25, 0.012);
    },
  },
  structHit: {
    dur: 0.3,
    variants: 3,
    gain: 0.45,
    build: (c: OAC, o: AudioNode) => {
      chain(osc(c, 'square', rnd(140, 190), 90, 0, 0.08), filt(c, 'lowpass', 900, 3), env(c, 0, 0.002, 0.1, 0.5), o);
      chain(noise(c, 0, 0.1), filt(c, 'bandpass', 1400, 2), env(c, 0, 0.002, 0.1, 0.5), o);
    },
  },
  build: {
    dur: 0.6,
    variants: 2,
    gain: 0.6,
    build: (c: OAC, o: AudioNode) => {
      chain(osc(c, 'sine', 140, 60, 0, 0.18), env(c, 0, 0.002, 0.2, 1), o);
      chain(noise(c, 0, 0.15, 'brown'), filt(c, 'lowpass', 600, 1), env(c, 0, 0.002, 0.15, 0.8), o);
      click(c, o, 0.18, 2600, 0.5);
      click(c, o, 0.3, 2400, 0.45);
    },
  },
  upgrade: {
    dur: 0.9,
    variants: 1,
    gain: 0.4,
    build: (c: OAC, o: AudioNode) => {
      [523, 659, 784, 1047].forEach((f, i) => ping(c, o, f, i * 0.07, 0.35, 0.5, 'triangle'));
      chain(noise(c, 0, 0.5), filt(c, 'highpass', 5000, 0.7), env(c, 0.05, 0.1, 0.4, 0.15), o);
    },
  },
  buy: {
    dur: 0.7,
    variants: 1,
    gain: 0.45,
    build: (c: OAC, o: AudioNode) => {
      ping(c, o, 2349, 0, 0.4, 0.5, 'triangle');
      for (let i = 0; i < 6; i++) ping(c, o, rnd(2500, 4200), 0.05 + i * 0.03, 0.08, 0.15, 'triangle');
      click(c, o, 0, 1500, 0.5);
    },
  },
  error: {
    dur: 0.25,
    variants: 1,
    gain: 0.35,
    build: (c: OAC, o: AudioNode) => {
      chain(osc(c, 'square', 140, 140, 0, 0.16), filt(c, 'lowpass', 800, 1), env(c, 0, 0.005, 0.16, 0.5), o);
      chain(osc(c, 'square', 105, 105, 0.08, 0.12), filt(c, 'lowpass', 800, 1), env(c, 0.08, 0.005, 0.12, 0.45), o);
    },
  },
  uiMove: {
    dur: 0.08,
    variants: 1,
    gain: 0.25,
    build: (c: OAC, o: AudioNode) => chain(osc(c, 'triangle', 1400, 1200, 0, 0.04), env(c, 0, 0.001, 0.04, 0.6), o),
  },
  uiSelect: {
    dur: 0.25,
    variants: 1,
    gain: 0.35,
    build: (c: OAC, o: AudioNode) => {
      click(c, o, 0, 2000, 0.4);
      ping(c, o, 1046, 0, 0.12, 0.4, 'triangle');
      ping(c, o, 1568, 0.04, 0.15, 0.35, 'triangle');
    },
  },
  uiBack: {
    dur: 0.15,
    variants: 1,
    gain: 0.3,
    build: (c: OAC, o: AudioNode) => chain(osc(c, 'triangle', 900, 600, 0, 0.08), env(c, 0, 0.001, 0.08, 0.6), o),
  },
  slotTick: {
    dur: 0.06,
    variants: 1,
    gain: 0.25,
    build: (c: OAC, o: AudioNode) => click(c, o, 0, 2600, 0.7, 0.012),
  },
  slotStop: {
    dur: 0.35,
    variants: 1,
    gain: 0.6,
    build: (c: OAC, o: AudioNode) => {
      chain(osc(c, 'sine', 210, 110, 0, 0.12), env(c, 0, 0.002, 0.14, 1), o);
      click(c, o, 0, 1200, 0.6, 0.03);
    },
  },
  reach: {
    dur: 1.6,
    variants: 1,
    gain: 0.35,
    build: (c: OAC, o: AudioNode) => {
      const s = osc(c, 'sawtooth', 220, 880, 0, 1.4);
      chain(s, filt(c, 'lowpass', 1200, 4), env(c, 0, 0.1, 1.4, 0.4), o);
      const t = osc(c, 'square', 440, 1760, 0, 1.4);
      chain(t, filt(c, 'lowpass', 2000, 2), env(c, 0, 0.1, 1.4, 0.12), o);
    },
  },
  jackpot: {
    dur: 2.2,
    variants: 1,
    gain: 0.45,
    build: (c: OAC, o: AudioNode) => {
      const notes = [523, 659, 784, 1047, 784, 1047, 1319, 1568];
      notes.forEach((f, i) => ping(c, o, f, i * 0.08, 0.5, 0.45, 'triangle'));
      [523, 659, 784].forEach((f) => {
        const s = osc(c, 'sawtooth', f, f, 0.7, 1.4);
        chain(s, filt(c, 'lowpass', 2400, 0.7), env(c, 0.7, 0.05, 1.3, 0.12), o);
      });
      for (let i = 0; i < 20; i++) ping(c, o, rnd(2500, 5000), 0.6 + i * 0.05, 0.12, 0.12, 'sine');
    },
  },
  double: {
    dur: 0.9,
    variants: 1,
    gain: 0.4,
    build: (c: OAC, o: AudioNode) => {
      [659, 880, 1319].forEach((f, i) => ping(c, o, f, i * 0.08, 0.35, 0.45, 'triangle'));
    },
  },
  cardFlip: {
    dur: 0.35,
    variants: 2,
    gain: 0.4,
    build: (c: OAC, o: AudioNode) => {
      chain(noise(c, 0, 0.18), filt(c, 'bandpass', 1800, 1, 4000, 0, 0.15), env(c, 0, 0.01, 0.16, 0.6), o);
      click(c, o, 0.16, 3500, 0.5, 0.015);
    },
  },
  cardRare: {
    dur: 1.0,
    variants: 1,
    gain: 0.35,
    build: (c: OAC, o: AudioNode) => {
      for (let i = 0; i < 7; i++) ping(c, o, 1568 * Math.pow(1.122, i), i * 0.045, 0.3, 0.35, 'triangle');
    },
  },
  cardLegend: {
    dur: 2.6,
    variants: 1,
    gain: 0.45,
    build: (c: OAC, o: AudioNode) => {
      [261.6, 329.6, 392, 493.9, 523.2].forEach((f) => {
        for (const d of [-4, 4]) {
          const s = osc(c, 'sawtooth', f * Math.pow(2, d / 1200), f, 0, 2.4);
          chain(s, filt(c, 'lowpass', 1600, 0.8), env(c, 0, 0.5, 1.9, 0.07), o);
        }
      });
      ping(c, o, 2093, 0.35, 1.2, 0.4, 'sine');
      ping(c, o, 3136, 0.5, 1.0, 0.25, 'sine');
    },
  },
  nightStart: {
    dur: 2.5,
    variants: 1,
    gain: 0.6,
    build: (c: OAC, o: AudioNode) => {
      chain(osc(c, 'sine', 70, 40, 0, 1.4), env(c, 0, 0.005, 1.6, 1.2), o);
      chain(noise(c, 0, 1.2, 'brown'), filt(c, 'lowpass', 400, 0.7), env(c, 0, 0.01, 1.2, 0.7), o);
      const s = osc(c, 'sawtooth', 55, 55, 0.2, 2.2);
      chain(s, filt(c, 'lowpass', 300, 1), env(c, 0.2, 0.6, 1.6, 0.25), o);
    },
  },
  dawn: {
    dur: 3.2,
    variants: 1,
    gain: 0.45,
    build: (c: OAC, o: AudioNode) => {
      [392, 493.9, 587.3, 740].forEach((f, i) => {
        for (const d of [-5, 5]) {
          const s = osc(c, 'triangle', f * Math.pow(2, d / 1200), f, i * 0.12, 2.8);
          chain(s, filt(c, 'lowpass', 2200, 0.7), env(c, i * 0.12, 0.6, 2.2, 0.12), o);
        }
      });
      for (let i = 0; i < 5; i++) {
        const t = 0.8 + i * 0.32 + Math.random() * 0.1;
        const b = osc(c, 'sine', rnd(3000, 3800), rnd(2400, 3000), t, 0.08);
        chain(b, env(c, t, 0.005, 0.08, 0.12), o);
      }
    },
  },
  bossRoar: {
    dur: 2.4,
    variants: 1,
    gain: 0.9,
    build: (c: OAC, o: AudioNode) => {
      groanVoice(c, o, 0, 2.0, 62, 9);
      groanVoice(c, o, 0.05, 1.9, 93, 8);
      chain(noise(c, 0, 2.0, 'brown'), filt(c, 'lowpass', 500, 0.7), env(c, 0, 0.2, 1.8, 0.9), drive(c, 3), o);
      chain(osc(c, 'sine', 45, 30, 0, 2.0), env(c, 0, 0.2, 1.8, 0.9), o);
    },
  },
  jot: {
    dur: 0.5,
    variants: 2,
    gain: 0.8,
    build: (c: OAC, o: AudioNode) => {
      // 判を押す、鈍い音と紙の音
      chain(osc(c, 'sine', 150, 55, 0, 0.16), env(c, 0, 0.002, 0.14, 1.1), o);
      chain(noise(c, 0, 0.08, 'brown'), filt(c, 'lowpass', 900, 0.8), env(c, 0, 0.001, 0.07, 0.9), o);
      chain(noise(c, 0.01, 0.18), filt(c, 'bandpass', 2600, 0.9), env(c, 0.01, 0.004, 0.16, 0.22), o);
      // 鉛筆で一筆
      chain(noise(c, 0.16, 0.25), filt(c, 'bandpass', 4200, 2.2), env(c, 0.16, 0.05, 0.2, 0.12), o);
    },
  },
  thunder: {
    dur: 3.6,
    variants: 3,
    gain: 1.0,
    build: (c: OAC, o: AudioNode) => {
      // 裂ける音 → 長く転がる低い音
      chain(noise(c, 0, 0.25), filt(c, 'highpass', 1800, 0.7), env(c, 0, 0.002, 0.22, 0.9), o);
      for (let i = 0; i < 18; i++) click(c, o, rnd(0, 0.2), rnd(1500, 6000), rnd(0.3, 0.7), 0.012);
      chain(noise(c, 0.02, 3.4, 'brown'), filt(c, 'lowpass', 900, 0.8, 90, 0.02, 2.6), env(c, 0.02, 0.06, 3.2, 1.3), drive(c, 1.6), o);
      for (let i = 0; i < 4; i++) {
        const t = rnd(0.3, 2.2);
        chain(noise(c, t, 0.9, 'brown'), filt(c, 'lowpass', rnd(180, 320), 0.9), env(c, t, 0.08, 0.8, rnd(0.4, 0.8)), o);
      }
      chain(osc(c, 'sine', 55, 32, 0, 2.4), env(c, 0, 0.05, 2.3, 0.7), o);
    },
  },
  strikeWarn: {
    dur: 1.1,
    variants: 2,
    gain: 0.5,
    build: (c: OAC, o: AudioNode) => {
      // 落ちる前の、ちりちりした音（だんだん密になる）
      for (let i = 0; i < 40; i++) {
        const t = 1.0 * Math.sqrt(Math.random());
        click(c, o, t, rnd(2500, 8000), rnd(0.1, 0.25) * (0.4 + t), 0.006);
      }
      chain(noise(c, 0, 1.0), filt(c, 'highpass', 3000, 0.7), env(c, 0, 0.9, 0.12, 0.25), o);
    },
  },
  wind: {
    dur: 4.0,
    variants: 1,
    gain: 0.45,
    seam: 0.15,
    build: (c: OAC, o: AudioNode) => {
      // うなる風（帯域をゆっくり上げ下げして、始めと終わりをそろえる）
      for (const [f0, f1, q, v] of [
        [320, 620, 1.6, 0.9],
        [900, 1500, 2.4, 0.35],
      ] as const) {
        const b = c.createBiquadFilter();
        b.type = 'bandpass';
        b.Q.value = q;
        b.frequency.setValueAtTime(f0, 0);
        b.frequency.linearRampToValueAtTime(f1, 1.6);
        b.frequency.linearRampToValueAtTime(f0 * 1.1, 2.7);
        b.frequency.linearRampToValueAtTime(f0, 4.0);
        const g = c.createGain();
        g.gain.value = v;
        chain(noise(c, 0, 4.0), b, g, o);
      }
      chain(noise(c, 0, 4.0, 'brown'), filt(c, 'lowpass', 260, 0.6), o);
    },
  },
  zap: {
    dur: 0.45,
    variants: 3,
    gain: 0.5,
    build: (c: OAC, o: AudioNode) => {
      // 乾いた放電の音
      chain(noise(c, 0, 0.3), filt(c, 'highpass', 2200, 0.8), env(c, 0, 0.002, 0.28, 0.9), o);
      for (let i = 0; i < 12; i++) click(c, o, rnd(0, 0.25), rnd(2500, 7000), 0.5, 0.008);
      const v = osc(c, 'square', rnd(110, 140), rnd(90, 110), 0, 0.3);
      chain(v, filt(c, 'bandpass', 900, 3), env(c, 0, 0.002, 0.3, 0.35), o);
    },
  },
  mortar: {
    dur: 0.9,
    variants: 2,
    gain: 0.75,
    build: (c: OAC, o: AudioNode) => {
      // 筒から抜ける、こもった発射音
      chain(osc(c, 'sine', 150, 50, 0, 0.35), env(c, 0, 0.002, 0.4, 1.2), o);
      chain(noise(c, 0, 0.5, 'brown'), filt(c, 'lowpass', 600, 0.8, 150, 0, 0.5), env(c, 0, 0.004, 0.5, 0.9), o);
      chain(noise(c, 0.02, 0.2), filt(c, 'bandpass', 1200, 1), env(c, 0.02, 0.002, 0.15, 0.3), o);
    },
  },
  scream: {
    dur: 1.2,
    variants: 3,
    gain: 0.42,
    build: (c: OAC, o: AudioNode) => {
      // 甲高く、かすれた叫び
      const f = rnd(560, 700);
      const v = c.createOscillator();
      v.type = 'sawtooth';
      v.frequency.setValueAtTime(f * 0.8, 0);
      v.frequency.linearRampToValueAtTime(f * 1.3, 0.18);
      v.frequency.linearRampToValueAtTime(f, 0.95);
      const lfo = c.createOscillator();
      lfo.frequency.value = rnd(9, 13);
      const lg = c.createGain();
      lg.gain.value = f * 0.05;
      lfo.connect(lg);
      lg.connect(v.frequency);
      lfo.start(0);
      lfo.stop(1.1);
      v.start(0);
      v.stop(1.1);
      chain(v, filt(c, 'bandpass', 1800, 3), drive(c, 3), env(c, 0, 0.05, 0.95, 0.55), o);
      chain(noise(c, 0, 1.0), filt(c, 'bandpass', 2600, 1.5), env(c, 0, 0.05, 0.9, 0.35), o);
      groanVoice(c, o, 0, 0.9, f * 0.5, 6);
    },
  },
  inhale: {
    dur: 2.8,
    variants: 1,
    gain: 0.8,
    build: (c: OAC, o: AudioNode) => {
      // 大きく吸い込む風
      chain(noise(c, 0, 2.7, 'brown'), filt(c, 'bandpass', 260, 1.2, 1300, 0, 2.5), env(c, 0, 1.5, 1.2, 1.0), o);
      chain(noise(c, 0, 2.7), filt(c, 'bandpass', 600, 2, 2600, 0, 2.5), env(c, 0, 1.7, 1.0, 0.35), o);
      groanVoice(c, o, 0.2, 2.3, 52, 4);
    },
  },
  split: {
    dur: 1.0,
    variants: 2,
    gain: 0.75,
    build: (c: OAC, o: AudioNode) => {
      // 肉の裂ける音
      chain(noise(c, 0, 0.5, 'brown'), filt(c, 'lowpass', 700, 1, 200, 0, 0.5), env(c, 0, 0.01, 0.5, 1), o);
      for (let i = 0; i < 10; i++) click(c, o, rnd(0, 0.45), rnd(300, 1200), 0.5, 0.04);
      chain(osc(c, 'sine', 120, 40, 0, 0.5), env(c, 0, 0.005, 0.5, 0.9), o);
      groanVoice(c, o, 0.1, 0.8, 70, 7);
    },
  },
  slam: {
    dur: 1.0,
    variants: 1,
    gain: 0.9,
    build: (c: OAC, o: AudioNode) => {
      chain(osc(c, 'sine', 90, 30, 0, 0.6), env(c, 0, 0.002, 0.7, 1.4), o);
      chain(noise(c, 0, 0.6, 'brown'), filt(c, 'lowpass', 900, 0.7, 200, 0, 0.5), env(c, 0, 0.002, 0.6, 1.0), o);
    },
  },
  golden: {
    dur: 1.2,
    variants: 1,
    gain: 0.3,
    build: (c: OAC, o: AudioNode) => {
      for (let i = 0; i < 14; i++) ping(c, o, rnd(2600, 4400), i * 0.06, 0.14, 0.3, 'triangle');
    },
  },
  heal: {
    dur: 0.8,
    variants: 1,
    gain: 0.35,
    build: (c: OAC, o: AudioNode) => {
      [784, 988, 1175].forEach((f, i) => ping(c, o, f, i * 0.09, 0.4, 0.4, 'sine'));
    },
  },
  heartbeat: {
    dur: 0.6,
    variants: 1,
    gain: 0.7,
    build: (c: OAC, o: AudioNode) => {
      chain(osc(c, 'sine', 70, 40, 0, 0.12), env(c, 0, 0.004, 0.14, 1), o);
      chain(osc(c, 'sine', 64, 38, 0.2, 0.12), env(c, 0.2, 0.004, 0.16, 0.8), o);
    },
  },
  stamp: {
    dur: 0.6,
    variants: 1,
    gain: 0.8,
    build: (c: OAC, o: AudioNode) => {
      chain(osc(c, 'sine', 150, 50, 0, 0.2), env(c, 0, 0.002, 0.25, 1.3), o);
      chain(noise(c, 0, 0.12), filt(c, 'lowpass', 1800, 0.7), env(c, 0, 0.001, 0.1, 0.8), o);
    },
  },
  tick: {
    dur: 0.06,
    variants: 1,
    gain: 0.22,
    build: (c: OAC, o: AudioNode) => chain(osc(c, 'square', 2200, 2200, 0, 0.02), filt(c, 'lowpass', 4000, 1), env(c, 0, 0.001, 0.02, 0.5), o),
  },
  burn: {
    dur: 0.9,
    variants: 2,
    gain: 0.4,
    build: (c: OAC, o: AudioNode) => {
      chain(noise(c, 0, 0.8), filt(c, 'bandpass', 900, 0.8, 3000, 0, 0.6), env(c, 0, 0.05, 0.7, 0.6), o);
      for (let i = 0; i < 6; i++) click(c, o, rnd(0, 0.6), rnd(2000, 5000), 0.2, 0.01);
    },
  },
  throw: {
    dur: 0.3,
    variants: 1,
    gain: 0.4,
    build: (c: OAC, o: AudioNode) => {
      click(c, o, 0, 4000, 0.5, 0.01);
      chain(noise(c, 0.02, 0.2), filt(c, 'bandpass', 700, 1.5, 1800, 0.02, 0.2), env(c, 0.02, 0.02, 0.18, 0.5), o);
    },
  },
  mineArm: {
    dur: 0.3,
    variants: 1,
    gain: 0.3,
    build: (c: OAC, o: AudioNode) => {
      ping(c, o, 1760, 0, 0.06, 0.4, 'square');
      ping(c, o, 2349, 0.08, 0.08, 0.4, 'square');
    },
  },
  fireLoop: {
    dur: 3.0,
    variants: 1,
    gain: 0.5,
    seam: 0.15,
    build: (c: OAC, o: AudioNode) => {
      chain(noise(c, 0, 3.0, 'brown'), filt(c, 'lowpass', 500, 0.7), o);
      for (let i = 0; i < 40; i++) click(c, o, rnd(0, 2.9), rnd(1200, 5000), rnd(0.05, 0.3), 0.008);
    },
  },
  ambNight: {
    dur: 4.0,
    variants: 1,
    gain: 0.35,
    seam: 0.2,
    build: (c: OAC, o: AudioNode) => {
      chain(noise(c, 0, 4.0, 'brown'), filt(c, 'lowpass', 260, 0.7), o);
      // 虫の声
      for (let i = 0; i < 18; i++) {
        const t = rnd(0, 3.8);
        const f = rnd(4200, 5200);
        const s = osc(c, 'sine', f, f, t, 0.12);
        const am = c.createGain();
        am.gain.value = 0;
        const lfo = osc(c, 'square', 38, 38, t, 0.12);
        const lg = c.createGain();
        lg.gain.value = 0.5;
        chain(lfo, lg);
        lg.connect(am.gain);
        chain(s, am, env(c, t, 0.01, 0.12, 0.08), o);
      }
    },
  },
  rain: {
    dur: 6.0,
    variants: 1,
    gain: 0.5,
    build: (c: OAC, o: AudioNode) => {
      // 6秒でひと巡りするゆるい強弱（始まりと終わりが同じ値なので、継ぎ目が出ない）
      const swell = c.createGain();
      const curve = new Float32Array(240);
      for (let i = 0; i < curve.length; i++) {
        const u = i / (curve.length - 1);
        curve[i] = 0.82 + 0.12 * Math.sin(u * Math.PI * 2) + 0.06 * Math.sin(u * Math.PI * 6 + 1.3);
      }
      swell.gain.setValueCurveAtTime(curve, 0, 6);
      swell.connect(o);
      // 遠くで降る「さー」。耳に刺さる高い音は二段で削る
      chain(longNoise(c, 6), filt(c, 'highpass', 260, 0.6), filt(c, 'lowpass', 1300, 0.6), filt(c, 'lowpass', 2200, 0.5), gainNode(c, 0.6), swell);
      // 地面に当たる低いざわめき
      chain(noise(c, 0, 6, 'brown'), filt(c, 'bandpass', 520, 0.7), gainNode(c, 0.35), swell);
      // まばらな雨粒
      for (let i = 0; i < 150; i++) click(c, swell, rnd(0.02, 5.94), rnd(700, 2200), rnd(0.01, 0.035), rnd(0.008, 0.018));
    },
  },
  ambDay: {
    dur: 4.0,
    variants: 1,
    gain: 0.25,
    seam: 0.25,
    build: (c: OAC, o: AudioNode) => {
      // 遠い風の音（以前は 4 秒の中で消えていく山で、繰り返すたびに大きく戻っていた。同じ平均の量で一定に）
      chain(noise(c, 0, 4.0, 'brown'), filt(c, 'lowpass', 400, 0.7), gainNode(c, 0.17), o);
      for (let i = 0; i < 6; i++) {
        const t = rnd(0, 3.6);
        for (let k = 0; k < 3; k++) {
          const tt = t + k * 0.09;
          const b = osc(c, 'sine', rnd(2800, 3600), rnd(2200, 2800), tt, 0.06);
          chain(b, env(c, tt, 0.004, 0.06, 0.06), o);
        }
      }
    },
  },
} satisfies Record<string, Recipe>;

export type SoundName = keyof typeof RECIPES;
