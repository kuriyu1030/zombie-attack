export type Ctx = CanvasRenderingContext2D;

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('canvas 2d が使えません');
  return [c, ctx];
}

// ---- 色 ----
export interface RGB {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: string): RGB {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

const clamp255 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

export function rgbToHex(c: RGB): string {
  return '#' + ((1 << 24) | (clamp255(c.r) << 16) | (clamp255(c.g) << 8) | clamp255(c.b)).toString(16).slice(1);
}

/** amount: -1（黒へ）〜 +1（白へ） */
export function shade(hex: string, amount: number): string {
  const c = hexToRgb(hex);
  if (amount >= 0) {
    return rgbToHex({ r: c.r + (255 - c.r) * amount, g: c.g + (255 - c.g) * amount, b: c.b + (255 - c.b) * amount });
  }
  const k = 1 + amount;
  return rgbToHex({ r: c.r * k, g: c.g * k, b: c.b * k });
}

export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex({ r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t });
}

export function rgba(hex: string, a: number): string {
  const c = hexToRgb(hex);
  return `rgba(${c.r},${c.g},${c.b},${a})`;
}

// ---- 形を描く小道具 ----
export function ellipsePath(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, Math.PI * 2);
}

export function circlePath(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.01, r), 0, Math.PI * 2);
}

/** ドーム状の陰影（中心が明るく縁が暗い）。回転しても破綻しない */
export function domeFill(ctx: Ctx, x: number, y: number, r: number, base: string, light = 0.22, dark = -0.35): CanvasGradient {
  const g = ctx.createRadialGradient(x - r * 0.15, y - r * 0.15, r * 0.05, x, y, r * 1.05);
  g.addColorStop(0, shade(base, light));
  g.addColorStop(0.55, base);
  g.addColorStop(1, shade(base, dark));
  return g;
}

/** 輪郭つきの塗り（先に太い線で輪郭、後で塗り） */
export function fillOutlined(ctx: Ctx, fill: string | CanvasGradient, outline: string, lw: number): void {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = outline;
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.fillStyle = fill;
  ctx.fill();
}

/** 不規則な塊（岩・血だまり・葉の茂み）のパス */
export function blobPath(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  points: number,
  jitter: number,
  rnd: () => number,
  rot = 0,
): void {
  const pts: [number, number][] = [];
  for (let i = 0; i < points; i++) {
    const a = rot + (i / points) * Math.PI * 2;
    const rr = r * (1 - jitter + rnd() * jitter * 2);
    pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
  }
  ctx.beginPath();
  for (let i = 0; i < points; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % points];
    const mx = (p0[0] + p1[0]) / 2;
    const my = (p0[1] + p1[1]) / 2;
    if (i === 0) {
      const pl = pts[points - 1];
      ctx.moveTo((pl[0] + p0[0]) / 2, (pl[1] + p0[1]) / 2);
    }
    ctx.quadraticCurveTo(p0[0], p0[1], mx, my);
  }
  ctx.closePath();
}

/** 白いシルエット（被弾フラッシュ用）を作る */
export function whiteSilhouette(src: HTMLCanvasElement): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(src.width, src.height);
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/** 単色シルエット（影・燃えカス用） */
export function tintSilhouette(src: HTMLCanvasElement, color: string, alpha = 1): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(src.width, src.height);
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/** 小さな乱数（スプライト生成用・シード固定） */
export function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}
