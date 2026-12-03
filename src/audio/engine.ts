import { RECIPES, type Recipe, type SoundName } from './sfx';

interface PlayOpts {
  vol?: number;
  rate?: number;
  pan?: number;
  /** 再生開始の遅れ（秒） */
  delay?: number;
}

interface VoiceRule {
  max: number;
  gap: number;
}

const RULES: Partial<Record<SoundName, VoiceRule>> = {
  hit: { max: 6, gap: 0.025 },
  hitCrit: { max: 4, gap: 0.03 },
  kill: { max: 5, gap: 0.03 },
  coin: { max: 8, gap: 0.018 },
  groan: { max: 3, gap: 0.35 },
  smg: { max: 4, gap: 0.03 },
  minigun: { max: 4, gap: 0.02 },
  turret: { max: 4, gap: 0.05 },
  pistol: { max: 4, gap: 0.04 },
  explosion: { max: 4, gap: 0.05 },
  burst: { max: 3, gap: 0.05 },
  zAttack: { max: 3, gap: 0.12 },
  bark: { max: 2, gap: 0.2 },
  spit: { max: 2, gap: 0.1 },
  tick: { max: 3, gap: 0.02 },
  slotTick: { max: 3, gap: 0.03 },
  burn: { max: 3, gap: 0.06 },
  fireHit: { max: 2, gap: 0.15 },
  structHit: { max: 3, gap: 0.08 },
  uiMove: { max: 2, gap: 0.03 },
};

/** 環境音の系統で鳴らすループ（設定の「環境音」で大きさを変えられる） */
const AMBIENT = new Set<SoundName>(['ambNight', 'ambDay', 'rain', 'wind', 'fireLoop']);

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  sfxBus!: GainNode;
  musicBus!: GainNode;
  ambBus!: GainNode;
  private buffers = new Map<SoundName, AudioBuffer[]>();
  private active = new Map<SoundName, number>();
  private lastPlay = new Map<SoundName, number>();
  private loops = new Map<string, { src: AudioBufferSourceNode; gain: GainNode }>();
  ready = false;
  private rendering: Promise<void> | null = null;

  volMaster = 0.8;
  volSfx = 0.9;
  volMusic = 0.6;
  volAmb = 0.8;

  /** 効果音を先に作っておく。OfflineAudioContext だけを使うので、ユーザー操作の前でもできる */
  prepare(): void {
    if (!this.rendering) this.rendering = this.renderAll();
  }

  /** 音が鳴らせる状態か（ブラウザは、ページを一度押すまで鳴らさせない） */
  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  /** ユーザー操作のあとに呼ぶ（ブラウザの自動再生制限のため） */
  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC({ latencyHint: 'interactive' });
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      this.master = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.ambBus = this.ctx.createGain();
      this.sfxBus.connect(comp);
      this.musicBus.connect(comp);
      this.ambBus.connect(comp);
      comp.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.applyVolumes();
      this.prepare();
    }
    // Safari は電話や別のアプリの音で 'interrupted' になることがある。動いていなければ、押されたときに起こし直す
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
  }

  /** 夜の早送りのあいだ、効果音の系統だけ少し下げる（音ごとの上限はあっても、重なりで平均が上がるため） */
  private sfxDuck = 1;

  setSfxDuck(k: number): void {
    if (k === this.sfxDuck) return;
    this.sfxDuck = k;
    this.applyVolumes();
  }

  applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volMaster, t, 0.02);
    this.sfxBus.gain.setTargetAtTime(this.volSfx * this.sfxDuck, t, 0.02);
    this.musicBus.gain.setTargetAtTime(this.volMusic * 0.8, t, 0.02);
    this.ambBus.gain.setTargetAtTime(this.volAmb * 0.7, t, 0.02);
  }

  private async renderAll(): Promise<void> {
    const sr = 44100;
    const names = Object.keys(RECIPES) as SoundName[];
    await Promise.all(
      names.map(async (name) => {
        const r: Recipe = RECIPES[name];
        const out: AudioBuffer[] = [];
        for (let v = 0; v < r.variants; v++) {
          const off = new OfflineAudioContext(1, Math.ceil(sr * r.dur), sr);
          const g = off.createGain();
          g.gain.value = r.gain ?? 1;
          g.connect(off.destination);
          r.build(off, g, v);
          try {
            const buf = await off.startRendering();
            out.push(r.seam ? seamLoop(buf, r.seam) : buf);
          } catch {
            /* 生成に失敗した音は鳴らさない */
          }
        }
        this.buffers.set(name, out);
      }),
    );
    this.ready = true;
  }

  async whenReady(): Promise<void> {
    if (this.rendering) await this.rendering;
  }

  play(name: SoundName, o: PlayOpts = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.ready) return;
    const list = this.buffers.get(name);
    if (!list || list.length === 0) return;
    const now = ctx.currentTime;
    const rule = RULES[name];
    if (rule) {
      const n = this.active.get(name) ?? 0;
      if (n >= rule.max) return;
      const last = this.lastPlay.get(name) ?? -1;
      if (now - last < rule.gap) return;
    }
    this.lastPlay.set(name, now);
    const buf = list[Math.floor(Math.random() * list.length)];
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = o.rate ?? 1;
    const g = ctx.createGain();
    g.gain.value = o.vol ?? 1;
    let node: AudioNode = g;
    if (o.pan !== undefined && o.pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, o.pan));
      g.connect(p);
      node = p;
    }
    src.connect(g);
    node.connect(this.sfxBus);
    this.active.set(name, (this.active.get(name) ?? 0) + 1);
    src.onended = () => {
      this.active.set(name, Math.max(0, (this.active.get(name) ?? 1) - 1));
      g.disconnect();
      node.disconnect();
    };
    src.start(now + (o.delay ?? 0));
  }

  /** ループ音（火炎放射・ミニガンの回転など） */
  loop(key: string, name: SoundName, on: boolean, vol = 1, rate = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.ready) return;
    const cur = this.loops.get(key);
    if (on) {
      if (cur) {
        cur.gain.gain.setTargetAtTime(vol, ctx.currentTime, 0.03);
        cur.src.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.05);
        return;
      }
      const list = this.buffers.get(name);
      if (!list || !list[0]) return;
      const src = ctx.createBufferSource();
      src.buffer = list[0];
      src.loop = true;
      src.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.value = 0;
      g.gain.setTargetAtTime(vol, ctx.currentTime, 0.03);
      src.connect(g);
      g.connect(AMBIENT.has(name) ? this.ambBus : this.sfxBus);
      src.start();
      this.loops.set(key, { src, gain: g });
    } else if (cur) {
      cur.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
      const s = cur.src;
      setTimeout(() => {
        try {
          s.stop();
        } catch {
          /* すでに止まっている */
        }
      }, 400);
      this.loops.delete(key);
    }
  }

  stopAllLoops(): void {
    for (const k of [...this.loops.keys()]) {
      const l = this.loops.get(k);
      if (l) this.loop(k, 'fireLoop', false);
    }
  }

  get time(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }
}

export const audio = new AudioEngine();

/** 繰り返す音の終わりを始まりに重ねて、つなぎ目をなめらかにする（長さは seam 秒だけ短くなる） */
function seamLoop(buf: AudioBuffer, seam: number): AudioBuffer {
  const n = Math.min(Math.floor(buf.sampleRate * seam), buf.length >> 2);
  if (n < 2) return buf;
  const len = buf.length - n;
  let out: AudioBuffer;
  try {
    out = new AudioBuffer({ length: len, sampleRate: buf.sampleRate, numberOfChannels: buf.numberOfChannels });
  } catch {
    return buf;
  }
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    const o = out.getChannelData(ch);
    o.set(d.subarray(0, len));
    // 同じ量のまま入れ替わるように（雑音どうしなので、足した強さが一定になる重ね方）
    for (let i = 0; i < n; i++) {
      const u = (i / n) * Math.PI * 0.5;
      o[i] = d[i] * Math.sin(u) + d[len + i] * Math.cos(u);
    }
  }
  return out;
}
