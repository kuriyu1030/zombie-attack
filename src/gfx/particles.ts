import { makeCanvas, type Ctx } from './canvas';
import type { Decals } from './decals';

export const enum PT {
  SPARK = 0,
  BLOOD = 1,
  SMOKE = 2,
  DUST = 3,
  EMBER = 4,
  FIRE = 5,
  CASING = 6,
  SHELL = 7,
  GIB = 8,
  ASH = 9,
  GOLD = 10,
  ACID = 11,
  DEBRIS = 12,
  MIST = 13,
  BLUEFIRE = 14,
  ELECTRIC = 15,
}

/** 光の影響を受けずに光って見える種類 */
const EMISSIVE = new Set<number>([PT.SPARK, PT.EMBER, PT.FIRE, PT.GOLD, PT.ACID, PT.BLUEFIRE, PT.ELECTRIC]);

function softSprite(r: number, g: number, b: number, hard = 0.0): HTMLCanvasElement {
  const S = 64;
  const [c, ctx] = makeCanvas(S, S);
  const grad = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(Math.max(0.01, hard), `rgba(${r},${g},${b},0.85)`);
  grad.addColorStop(0.6, `rgba(${r},${g},${b},0.35)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  return c;
}

function flameSprite(inner: [number, number, number], outer: [number, number, number]): HTMLCanvasElement {
  const S = 64;
  const [c, ctx] = makeCanvas(S, S);
  const grad = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, `rgba(255,255,235,1)`);
  grad.addColorStop(0.2, `rgba(${inner[0]},${inner[1]},${inner[2]},0.95)`);
  grad.addColorStop(0.55, `rgba(${outer[0]},${outer[1]},${outer[2]},0.5)`);
  grad.addColorStop(1, `rgba(${outer[0]},${outer[1]},${outer[2]},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  return c;
}

export class Particles {
  readonly max: number;
  n = 0;
  private type: Uint8Array;
  private x: Float32Array;
  private y: Float32Array;
  private z: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private vz: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private size: Float32Array;
  private rot: Float32Array;
  private vr: Float32Array;
  private drag: Float32Array;
  private bounce: Uint8Array;

  private smoke = softSprite(120, 118, 114);
  private dust = softSprite(120, 100, 76);
  private mist = softSprite(120, 16, 22, 0.2);
  private fireA = flameSprite([255, 210, 110], [255, 90, 20]);
  private fireB = flameSprite([255, 170, 70], [200, 40, 10]);
  private fireBlue = flameSprite([160, 220, 255], [40, 90, 255]);
  private glowSprite = softSprite(255, 255, 255, 0.1);
  private acidSprite = softSprite(160, 230, 60, 0.15);
  private goldSprite = softSprite(255, 214, 110, 0.15);
  private elecSprite = softSprite(150, 200, 255, 0.15);

  constructor(
    max: number,
    private decals: Decals,
  ) {
    this.max = max;
    this.type = new Uint8Array(max);
    this.x = new Float32Array(max);
    this.y = new Float32Array(max);
    this.z = new Float32Array(max);
    this.vx = new Float32Array(max);
    this.vy = new Float32Array(max);
    this.vz = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.rot = new Float32Array(max);
    this.vr = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.bounce = new Uint8Array(max);
  }

  /** 品質設定に合わせて上限を変える（0..1） */
  budget = 1;

  spawn(
    t: PT,
    x: number,
    y: number,
    vx: number,
    vy: number,
    life: number,
    size: number,
    opts: { z?: number; vz?: number; drag?: number; rot?: number; vr?: number } = {},
  ): void {
    const cap = Math.floor(this.max * this.budget);
    let i: number;
    if (this.n < cap) {
      i = this.n++;
    } else {
      // 満杯なら古いものを上書き（ランダムに）
      i = Math.floor(Math.random() * this.n);
    }
    this.type[i] = t;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = opts.z ?? 0;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = opts.vz ?? 0;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size[i] = size;
    this.rot[i] = opts.rot ?? Math.random() * Math.PI * 2;
    this.vr[i] = opts.vr ?? 0;
    this.drag[i] = opts.drag ?? 2;
    this.bounce[i] = 0;
  }

  private kill(i: number): void {
    const last = --this.n;
    if (i === last) return;
    this.type[i] = this.type[last];
    this.x[i] = this.x[last];
    this.y[i] = this.y[last];
    this.z[i] = this.z[last];
    this.vx[i] = this.vx[last];
    this.vy[i] = this.vy[last];
    this.vz[i] = this.vz[last];
    this.life[i] = this.life[last];
    this.maxLife[i] = this.maxLife[last];
    this.size[i] = this.size[last];
    this.rot[i] = this.rot[last];
    this.vr[i] = this.vr[last];
    this.drag[i] = this.drag[last];
    this.bounce[i] = this.bounce[last];
  }

  update(dt: number): void {
    for (let i = this.n - 1; i >= 0; i--) {
      const t = this.type[i];
      this.life[i] -= dt;
      const d = Math.exp(-this.drag[i] * dt);
      this.vx[i] *= d;
      this.vy[i] *= d;
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;
      this.rot[i] += this.vr[i] * dt;
      // 高さのある粒（落ちてくる）
      if (t === PT.BLOOD || t === PT.CASING || t === PT.SHELL || t === PT.GIB || t === PT.ACID || t === PT.DEBRIS) {
        this.vz[i] -= 900 * dt;
        this.z[i] += this.vz[i] * dt;
        if (this.z[i] <= 0) {
          this.z[i] = 0;
          if ((t === PT.CASING || t === PT.SHELL || t === PT.DEBRIS) && this.bounce[i] < 2 && this.vz[i] < -60) {
            this.vz[i] = -this.vz[i] * 0.35;
            this.vx[i] *= 0.5;
            this.vy[i] *= 0.5;
            this.vr[i] *= 0.5;
            this.bounce[i]++;
          } else {
            this.land(i);
            this.kill(i);
            continue;
          }
        }
      } else if (t === PT.SMOKE || t === PT.EMBER || t === PT.FIRE || t === PT.BLUEFIRE || t === PT.ASH) {
        // 上へ昇る（画面上は -y 方向に少し流れる）
        this.vy[i] -= (t === PT.SMOKE ? 14 : t === PT.ASH ? 10 : 30) * dt;
      }
      if (this.life[i] <= 0) this.kill(i);
    }
  }

  private land(i: number): void {
    const t = this.type[i];
    const x = this.x[i];
    const y = this.y[i];
    if (t === PT.BLOOD) {
      if (this.size[i] > 2.2) this.decals.stamp('bloodSmall', x, y, this.size[i] / 4, this.rot[i], 0.9);
      else this.decals.stamp('bloodSmall', x, y, 0.35, this.rot[i], 0.8);
    } else if (t === PT.CASING) this.decals.stamp('casing', x, y, 1, this.rot[i]);
    else if (t === PT.SHELL) this.decals.stamp('shell', x, y, 1, this.rot[i]);
    else if (t === PT.GIB) this.decals.stamp('gib', x, y, this.size[i] / 3, this.rot[i]);
    else if (t === PT.ACID) this.decals.stamp('acid', x, y, this.size[i] / 8, this.rot[i], 0.8);
  }

  /** 光の影響を受ける粒（暗闇では暗く見える） */
  drawLit(ctx: Ctx, x0: number, y0: number, x1: number, y1: number): void {
    for (let i = 0; i < this.n; i++) {
      const t = this.type[i];
      if (EMISSIVE.has(t)) continue;
      const x = this.x[i];
      const y = this.y[i] - this.z[i];
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const k = this.life[i] / this.maxLife[i];
      const s = this.size[i];
      switch (t) {
        case PT.BLOOD: {
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#6e0d14';
          ctx.fillRect(x - s * 0.5, y - s * 0.5, s, s);
          break;
        }
        case PT.MIST: {
          const r = s * (1.4 - k * 0.6);
          ctx.globalAlpha = k * 0.55;
          ctx.drawImage(this.mist, x - r, y - r, r * 2, r * 2);
          break;
        }
        case PT.SMOKE: {
          const r = s * (1.8 - k);
          ctx.globalAlpha = Math.min(1, k * 1.6) * 0.32;
          ctx.drawImage(this.smoke, x - r, y - r, r * 2, r * 2);
          break;
        }
        case PT.DUST: {
          const r = s * (1.6 - k * 0.8);
          ctx.globalAlpha = k * 0.45;
          ctx.drawImage(this.dust, x - r, y - r, r * 2, r * 2);
          break;
        }
        case PT.ASH: {
          ctx.globalAlpha = Math.min(1, k * 2) * 0.8;
          ctx.fillStyle = k > 0.5 ? '#3a3633' : '#6d6760';
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(this.rot[i]);
          ctx.fillRect(-s * 0.5, -s * 0.25, s, s * 0.5);
          ctx.restore();
          break;
        }
        case PT.CASING:
        case PT.SHELL:
        case PT.DEBRIS:
        case PT.GIB: {
          ctx.globalAlpha = 1;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(this.rot[i]);
          ctx.fillStyle = t === PT.CASING ? '#d6aa4a' : t === PT.SHELL ? '#b33a2a' : t === PT.DEBRIS ? '#6e5236' : '#5a1714';
          if (t === PT.GIB) {
            ctx.beginPath();
            ctx.ellipse(0, 0, s, s * 0.7, 0, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillRect(-s * 0.5, -s * 0.25, s, s * 0.5);
          }
          ctx.restore();
          break;
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  /** 光る粒（ライティング合成のあとに加算で描く） */
  drawEmissive(ctx: Ctx, x0: number, y0: number, x1: number, y1: number): void {
    const prev = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.n; i++) {
      const t = this.type[i];
      if (!EMISSIVE.has(t)) continue;
      const x = this.x[i];
      const y = this.y[i] - this.z[i];
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const k = this.life[i] / this.maxLife[i];
      const s = this.size[i];
      switch (t) {
        case PT.SPARK: {
          const vx = this.vx[i];
          const vy = this.vy[i];
          const sp = Math.hypot(vx, vy) || 1;
          const len = Math.min(18, sp * 0.02) * k + 1;
          ctx.globalAlpha = Math.min(1, k * 1.5);
          ctx.strokeStyle = k > 0.5 ? '#fff1c4' : '#ffae4a';
          ctx.lineWidth = s;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - (vx / sp) * len, y - (vy / sp) * len);
          ctx.stroke();
          break;
        }
        case PT.EMBER: {
          const fl = 0.6 + 0.4 * Math.sin(this.rot[i] * 7 + this.life[i] * 20);
          ctx.globalAlpha = Math.min(1, k * 2) * fl;
          ctx.fillStyle = k > 0.6 ? '#ffd27a' : '#ff7a2a';
          ctx.fillRect(x - s * 0.5, y - s * 0.5, s, s);
          ctx.globalAlpha *= 0.35;
          ctx.drawImage(this.goldSprite, x - s * 3, y - s * 3, s * 6, s * 6);
          break;
        }
        case PT.FIRE:
        case PT.BLUEFIRE: {
          const life = 1 - k;
          const r = s * (0.6 + life * 1.1);
          ctx.globalAlpha = Math.min(1, k * 2.2) * 0.75;
          const sp = t === PT.BLUEFIRE ? this.fireBlue : k > 0.5 ? this.fireA : this.fireB;
          ctx.drawImage(sp, x - r, y - r, r * 2, r * 2);
          break;
        }
        case PT.GOLD: {
          const r = s * (0.5 + k);
          ctx.globalAlpha = k;
          ctx.drawImage(this.goldSprite, x - r, y - r, r * 2, r * 2);
          ctx.strokeStyle = '#fff4c8';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x - r, y);
          ctx.lineTo(x + r, y);
          ctx.moveTo(x, y - r);
          ctx.lineTo(x, y + r);
          ctx.stroke();
          break;
        }
        case PT.ACID: {
          const r = s * 1.6;
          ctx.globalAlpha = 0.7;
          ctx.drawImage(this.acidSprite, x - r, y - r, r * 2, r * 2);
          break;
        }
        case PT.ELECTRIC: {
          const r = s * (0.6 + k);
          ctx.globalAlpha = k;
          ctx.drawImage(this.elecSprite, x - r, y - r, r * 2, r * 2);
          break;
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = prev;
  }

  get glow(): HTMLCanvasElement {
    return this.glowSprite;
  }

  clear(): void {
    this.n = 0;
  }
}
