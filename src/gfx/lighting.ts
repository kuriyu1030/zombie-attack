import type { Camera } from './camera';
import { makeCanvas, hexToRgb, type Ctx, type RGB } from './canvas';

export interface Light {
  x: number;
  y: number;
  r: number;
  color: string;
  intensity: number;
  /** 0: 点光源 / 1: 円錐（懐中電灯） */
  kind: 0 | 1;
  angle: number;
}

const SPRITE = 256;
/** 円錐スプライトの 高さ/長さ */
const CONE_ASPECT = 1.5;

function makePointSprite(color: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(SPRITE, SPRITE);
  const { r, g, b } = hexToRgb(color);
  const h = SPRITE / 2;
  const grad = ctx.createRadialGradient(h, h, 0, h, h, h);
  const stops: [number, number][] = [
    [0, 1],
    [0.18, 0.82],
    [0.4, 0.46],
    [0.62, 0.2],
    [0.82, 0.06],
    [1, 0],
  ];
  for (const [t, a] of stops) grad.addColorStop(t, `rgba(${r},${g},${b},${a})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SPRITE, SPRITE);
  return c;
}

/** 左端中央が原点、右に伸びる円錐 */
function makeConeSprite(color: string, halfAngle: number): HTMLCanvasElement {
  const W = SPRITE * 2;
  const H = Math.round(SPRITE * 2 * CONE_ASPECT);
  const [c, ctx] = makeCanvas(W, H);
  const { r, g, b } = hexToRgb(color);
  const ox = 0;
  const oy = H / 2;
  const layers = 9;
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    const ang = halfAngle * (0.55 + t * 0.75);
    const grad = ctx.createRadialGradient(ox, oy, 0, ox, oy, W);
    grad.addColorStop(0, `rgba(${r},${g},${b},${0.16})`);
    grad.addColorStop(0.12, `rgba(${r},${g},${b},${0.15})`);
    grad.addColorStop(0.45, `rgba(${r},${g},${b},${0.08})`);
    grad.addColorStop(0.8, `rgba(${r},${g},${b},${0.02})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.arc(ox, oy, W, -ang, ang);
    ctx.closePath();
    ctx.fill();
  }
  return c;
}

export class Lighting {
  readonly canvas: HTMLCanvasElement;
  private ctx: Ctx;
  private lights: Light[] = [];
  private count = 0;
  private points = new Map<string, HTMLCanvasElement>();
  private cones = new Map<string, HTMLCanvasElement>();
  ambient: RGB = { r: 255, g: 255, b: 255 };
  /** 光マップの解像度（画面に対する比率） */
  scale = 0.5;

  constructor() {
    [this.canvas, this.ctx] = makeCanvas(16, 16);
    for (let i = 0; i < 256; i++) this.lights.push({ x: 0, y: 0, r: 0, color: '#ffffff', intensity: 0, kind: 0, angle: 0 });
  }

  pointSprite(color: string): HTMLCanvasElement {
    let s = this.points.get(color);
    if (!s) {
      s = makePointSprite(color);
      this.points.set(color, s);
    }
    return s;
  }

  private coneSprite(color: string): HTMLCanvasElement {
    let s = this.cones.get(color);
    if (!s) {
      s = makeConeSprite(color, 0.46);
      this.cones.set(color, s);
    }
    return s;
  }

  begin(): void {
    this.count = 0;
  }

  add(x: number, y: number, r: number, color: string, intensity: number, kind: 0 | 1 = 0, angle = 0): void {
    if (intensity <= 0.01 || r <= 1) return;
    if (this.count >= this.lights.length) return;
    const l = this.lights[this.count++];
    l.x = x;
    l.y = y;
    l.r = r;
    l.color = color;
    l.intensity = intensity;
    l.kind = kind;
    l.angle = angle;
  }

  /** 環境光がほぼ白なら合成を省く */
  get active(): boolean {
    return this.ambient.r < 250 || this.ambient.g < 250 || this.ambient.b < 250;
  }

  render(main: Ctx, cam: Camera, devW: number, devH: number): void {
    if (!this.active) return;
    const w = Math.max(16, Math.round(devW * this.scale));
    const h = Math.max(16, Math.round(devH * this.scale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const a = this.ambient;
    ctx.fillStyle = `rgb(${a.r | 0},${a.g | 0},${a.b | 0})`;
    ctx.fillRect(0, 0, w, h);

    // ワールド→光マップの変換（カメラと同じ、ただし縮小）
    const k = this.scale;
    ctx.save();
    cam.apply(ctx, k);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.count; i++) {
      const l = this.lights[i];
      ctx.globalAlpha = Math.min(1, l.intensity);
      if (l.kind === 0) {
        ctx.drawImage(this.pointSprite(l.color), l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
        if (l.intensity > 1) {
          ctx.globalAlpha = Math.min(1, l.intensity - 1);
          ctx.drawImage(this.pointSprite(l.color), l.x - l.r * 0.6, l.y - l.r * 0.6, l.r * 1.2, l.r * 1.2);
        }
      } else {
        const sp = this.coneSprite(l.color);
        ctx.save();
        ctx.translate(l.x, l.y);
        ctx.rotate(l.angle);
        ctx.drawImage(sp, 0, -l.r * CONE_ASPECT * 0.5, l.r, l.r * CONE_ASPECT);
        ctx.restore();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    main.save();
    main.setTransform(1, 0, 0, 1, 0, 0);
    main.globalCompositeOperation = 'multiply';
    main.imageSmoothingEnabled = true;
    main.drawImage(this.canvas, 0, 0, devW, devH);
    main.restore();
  }

  /** 合成後に重ねる発光（加算） */
  glow(ctx: Ctx, x: number, y: number, r: number, color: string, alpha: number): void {
    if (alpha <= 0.01) return;
    const prev = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(this.pointSprite(color), x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = prev;
  }
}
