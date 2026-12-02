import { WORLD } from '../game/constants';
import { blobPath, makeCanvas, seeded, type Ctx } from './canvas';

const CHUNK = 400;
const N = WORLD / CHUNK;

export type DecalKind = 'blood' | 'bloodSmall' | 'pool' | 'scorch' | 'acid' | 'casing' | 'shell' | 'gib' | 'ash' | 'oil';

interface DecalSprite {
  c: HTMLCanvasElement;
  /** スプライトの世界単位での半径 */
  r: number;
}

const RES = 2; // スプライトの解像度（px / 世界単位）

function makeSplat(seed: number, r: number, colA: string, colB: string, drops: number): DecalSprite {
  const rnd = seeded(seed);
  const size = r * 2.6;
  const [c, ctx] = makeCanvas(size * RES, size * RES);
  ctx.scale(RES, RES);
  const cx = size / 2;
  const cy = size / 2;
  // 本体
  blobPath(ctx, cx, cy, r * 0.62, 11, 0.35, rnd, rnd() * 6);
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 0.8);
  g.addColorStop(0, colB);
  g.addColorStop(1, colA);
  ctx.fillStyle = g;
  ctx.fill();
  // しずく
  for (let i = 0; i < drops; i++) {
    const a = rnd() * Math.PI * 2;
    const d = r * (0.55 + rnd() * 0.6);
    const rr = r * (0.05 + rnd() * 0.12);
    ctx.fillStyle = colA;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rr, 0, Math.PI * 2);
    ctx.fill();
    // 飛び散りの筋
    if (rnd() < 0.5) {
      ctx.strokeStyle = colA;
      ctx.lineWidth = rr * 0.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.4, cy + Math.sin(a) * r * 0.4);
      ctx.lineTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d);
      ctx.stroke();
    }
  }
  // 濡れたつや
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(255,200,200,0.06)';
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.15, cy - r * 0.2, r * 0.3, r * 0.15, -0.6, 0, Math.PI * 2);
  ctx.fill();
  return { c, r: size / 2 };
}

function makeScorch(seed: number, r: number): DecalSprite {
  const rnd = seeded(seed);
  const size = r * 2.4;
  const [c, ctx] = makeCanvas(size * RES, size * RES);
  ctx.scale(RES, RES);
  const cx = size / 2;
  const cy = size / 2;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, 'rgba(8,6,5,0.85)');
  g.addColorStop(0.5, 'rgba(18,14,12,0.6)');
  g.addColorStop(1, 'rgba(20,16,14,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  // 放射状のすす
  ctx.strokeStyle = 'rgba(10,8,6,0.5)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 18; i++) {
    const a = rnd() * Math.PI * 2;
    const l = r * (0.6 + rnd() * 0.5);
    ctx.lineWidth = 1 + rnd() * 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.3, cy + Math.sin(a) * r * 0.3);
    ctx.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l);
    ctx.stroke();
  }
  return { c, r: size / 2 };
}

export class Decals {
  private chunks: (HTMLCanvasElement | null)[] = new Array(N * N).fill(null);
  private ctxs: (Ctx | null)[] = new Array(N * N).fill(null);
  private sprites = new Map<DecalKind, DecalSprite[]>();
  /** 何もデカールがない状態なら描画を省く */
  private used = new Uint8Array(N * N);

  constructor(private scale = 0.75) {
    const blood: DecalSprite[] = [];
    for (let i = 0; i < 6; i++) blood.push(makeSplat(100 + i, 16, 'rgba(70,8,12,0.88)', 'rgba(96,14,18,0.9)', 7));
    this.sprites.set('blood', blood);
    const small: DecalSprite[] = [];
    for (let i = 0; i < 6; i++) small.push(makeSplat(200 + i, 6, 'rgba(76,10,14,0.85)', 'rgba(96,16,20,0.85)', 3));
    this.sprites.set('bloodSmall', small);
    const pool: DecalSprite[] = [];
    for (let i = 0; i < 4; i++) pool.push(makeSplat(300 + i, 26, 'rgba(52,6,10,0.9)', 'rgba(80,10,14,0.92)', 10));
    this.sprites.set('pool', pool);
    const acid: DecalSprite[] = [];
    for (let i = 0; i < 4; i++) acid.push(makeSplat(400 + i, 18, 'rgba(70,96,20,0.75)', 'rgba(118,150,30,0.8)', 6));
    this.sprites.set('acid', acid);
    const oil: DecalSprite[] = [];
    for (let i = 0; i < 3; i++) oil.push(makeSplat(450 + i, 14, 'rgba(14,16,12,0.7)', 'rgba(26,30,22,0.7)', 4));
    this.sprites.set('oil', oil);
    const gib: DecalSprite[] = [];
    for (let i = 0; i < 4; i++) gib.push(makeSplat(500 + i, 4, 'rgba(60,20,18,0.95)', 'rgba(110,40,36,0.95)', 1));
    this.sprites.set('gib', gib);
    const scorch: DecalSprite[] = [];
    for (let i = 0; i < 3; i++) scorch.push(makeScorch(600 + i, 60));
    this.sprites.set('scorch', scorch);
    const ash: DecalSprite[] = [];
    for (let i = 0; i < 3; i++) ash.push(makeSplat(700 + i, 14, 'rgba(40,38,36,0.7)', 'rgba(70,66,60,0.6)', 8));
    this.sprites.set('ash', ash);
  }

  private chunkCtx(ci: number, cj: number): Ctx | null {
    if (ci < 0 || cj < 0 || ci >= N || cj >= N) return null;
    const k = cj * N + ci;
    let ctx = this.ctxs[k];
    if (!ctx) {
      const [c, cctx] = makeCanvas(CHUNK * this.scale, CHUNK * this.scale);
      this.chunks[k] = c;
      this.ctxs[k] = cctx;
      ctx = cctx;
    }
    this.used[k] = 1;
    return ctx;
  }

  /** 任意の描画関数をデカール層に焼き込む（world 座標で描く） */
  paint(x: number, y: number, radius: number, fn: (ctx: Ctx) => void): void {
    const ci0 = Math.floor((x - radius) / CHUNK);
    const cj0 = Math.floor((y - radius) / CHUNK);
    const ci1 = Math.floor((x + radius) / CHUNK);
    const cj1 = Math.floor((y + radius) / CHUNK);
    for (let cj = cj0; cj <= cj1; cj++)
      for (let ci = ci0; ci <= ci1; ci++) {
        const ctx = this.chunkCtx(ci, cj);
        if (!ctx) continue;
        const s = this.scale;
        ctx.setTransform(s, 0, 0, s, -ci * CHUNK * s, -cj * CHUNK * s);
        fn(ctx);
      }
  }

  stamp(kind: DecalKind, x: number, y: number, size = 1, rot = 0, alpha = 1): void {
    if (kind === 'casing' || kind === 'shell') {
      this.paint(x, y, 4, (ctx) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.globalAlpha = 0.85 * alpha;
        ctx.fillStyle = kind === 'casing' ? '#b08a3e' : '#9c2f22';
        ctx.fillRect(kind === 'casing' ? -1.6 : -2.4, -0.8, kind === 'casing' ? 3.2 : 4.8, kind === 'casing' ? 1.6 : 2);
        ctx.restore();
      });
      return;
    }
    const list = this.sprites.get(kind);
    if (!list) return;
    const sp = list[Math.floor(Math.random() * list.length)];
    const r = sp.r * size;
    this.paint(x, y, r, (ctx) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = alpha;
      ctx.drawImage(sp.c, -r, -r, r * 2, r * 2);
      ctx.restore();
    });
  }

  draw(ctx: Ctx, x0: number, y0: number, x1: number, y1: number): void {
    const ci0 = Math.max(0, Math.floor(x0 / CHUNK));
    const cj0 = Math.max(0, Math.floor(y0 / CHUNK));
    const ci1 = Math.min(N - 1, Math.floor(x1 / CHUNK));
    const cj1 = Math.min(N - 1, Math.floor(y1 / CHUNK));
    for (let cj = cj0; cj <= cj1; cj++)
      for (let ci = ci0; ci <= ci1; ci++) {
        const k = cj * N + ci;
        const ch = this.chunks[k];
        if (!ch || !this.used[k]) continue;
        ctx.drawImage(ch, ci * CHUNK, cj * CHUNK, CHUNK, CHUNK);
      }
  }

  /** 夜明けごとに薄める（amount: 消える割合） */
  fade(amount: number): void {
    for (let k = 0; k < this.ctxs.length; k++) {
      const ctx = this.ctxs[k];
      if (!ctx) continue;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = `rgba(0,0,0,${amount})`;
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  clearAll(): void {
    for (let k = 0; k < this.ctxs.length; k++) {
      const ctx = this.ctxs[k];
      if (!ctx) continue;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      this.used[k] = 0;
    }
  }
}
