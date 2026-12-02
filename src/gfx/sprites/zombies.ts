import { circlePath, domeFill, ellipsePath, makeCanvas, seeded, shade, whiteSilhouette, tintSilhouette, type Ctx } from '../canvas';

/** スプライトの解像度（px / 世界単位） */
export const SPR = 2;
const OUTLINE = '#15110f';

export type ZombieKind =
  | 'walker'
  | 'runner'
  | 'brute'
  | 'bloater'
  | 'spitter'
  | 'dog'
  | 'golden'
  | 'screamer'
  | 'shield'
  | 'crawler'
  | 'nushi'
  | 'ooguchi'
  | 'guntai'
  | 'bunshin';

export interface ZSprite {
  c: HTMLCanvasElement;
  flash: HTMLCanvasElement;
  corpse: HTMLCanvasElement;
  /** 世界単位での一辺 */
  size: number;
  eyes: { x: number; y: number }[];
}

interface Part {
  path: (ctx: Ctx) => void;
  fill: (ctx: Ctx) => string | CanvasGradient;
  lw?: number;
}

const SKINS = ['#8a9a78', '#7f8c6c', '#9aa287', '#a3a58c', '#7c8a78', '#8f9478', '#93876f'];
const CLOTHES = ['#4b5a6e', '#6e4a3c', '#5a5f4b', '#7a3e3e', '#3e4a3c', '#8a8478', '#384052', '#6b6b6b', '#5c4a5e'];
const RUNNER_CLOTHES = ['#5a6470', '#7d3434', '#2f4a5a', '#6a6a3a', '#3a3a44'];

function drawParts(ctx: Ctx, parts: Part[], outline = OUTLINE, lw = 1.6): void {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = outline;
  for (const p of parts) {
    p.path(ctx);
    ctx.lineWidth = (p.lw ?? lw) * 2;
    ctx.stroke();
  }
  for (const p of parts) {
    p.path(ctx);
    ctx.fillStyle = p.fill(ctx);
    ctx.fill();
  }
}

/** 太い線（腕・脚）のパス。輪郭は描画側で */
function limb(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, w: number, color: string, outline = OUTLINE): void {
  ctx.lineCap = 'round';
  ctx.strokeStyle = outline;
  ctx.lineWidth = w + 3.2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function stains(ctx: Ctx, rnd: () => number, cx: number, cy: number, rx: number, ry: number, n: number, color = 'rgba(70,10,14,0.75)'): void {
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * 0.8;
    ctx.fillStyle = color;
    ellipsePath(ctx, cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, 1.2 + rnd() * 2.6, 0.9 + rnd() * 1.8, rnd() * 3);
    ctx.fill();
  }
}

function tears(ctx: Ctx, rnd: () => number, cx: number, cy: number, rx: number, ry: number, n: number, base: string): void {
  ctx.strokeStyle = shade(base, -0.45);
  ctx.lineWidth = 0.9;
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 0.3 + rnd() * 0.6;
    const x = cx + Math.cos(a) * rx * d;
    const y = cy + Math.sin(a) * ry * d;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 5, y + (rnd() - 0.5) * 5);
    ctx.lineTo(x + (rnd() - 0.5) * 6, y + (rnd() - 0.5) * 6);
    ctx.stroke();
  }
}

function head(ctx: Ctx, rnd: () => number, x: number, y: number, r: number, skin: string, hair: string | null): void {
  // 耳
  ctx.fillStyle = shade(skin, -0.15);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1;
  for (const s of [-1, 1]) {
    ellipsePath(ctx, x - r * 0.15, y + s * r * 0.95, r * 0.28, r * 0.2);
    ctx.stroke();
    ctx.fill();
  }
  circlePath(ctx, x, y, r);
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.fillStyle = domeFill(ctx, x, y, r, skin, 0.25, -0.35);
  ctx.fill();
  if (hair) {
    // 後頭部寄りに髪（まだら）
    ctx.save();
    circlePath(ctx, x, y, r);
    ctx.clip();
    ctx.fillStyle = hair;
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * 0.5 + rnd() * Math.PI;
      const d = r * (0.2 + rnd() * 0.7);
      circlePath(ctx, x + Math.cos(a) * d - r * 0.25, y + Math.sin(a) * d, r * (0.25 + rnd() * 0.3));
      ctx.fill();
    }
    ctx.restore();
  }
  // 傷
  if (rnd() < 0.7) {
    ctx.fillStyle = 'rgba(90,12,16,0.85)';
    ellipsePath(ctx, x + (rnd() - 0.3) * r * 0.8, y + (rnd() - 0.5) * r, r * 0.25, r * 0.16, rnd() * 3);
    ctx.fill();
  }
  // 頭頂のハイライト
  ctx.fillStyle = 'rgba(255,255,235,0.10)';
  circlePath(ctx, x - r * 0.25, y - r * 0.25, r * 0.4);
  ctx.fill();
}

function finish(draw: (ctx: Ctx) => void, size: number, eyes: { x: number; y: number }[]): ZSprite {
  const [c, ctx] = makeCanvas(size * SPR, size * SPR);
  ctx.scale(SPR, SPR);
  ctx.translate(size / 2, size / 2);
  draw(ctx);
  const flash = whiteSilhouette(c);
  const corpse = tintSilhouette(c, '#1a0606', 0.38);
  return { c, flash, corpse, size, eyes };
}

function walkerLike(seed: number, frame: number, kind: 'walker' | 'golden'): ZSprite {
  const rnd = seeded(seed * 7919 + 13);
  const skin = kind === 'golden' ? '#9ba184' : SKINS[Math.floor(rnd() * SKINS.length)];
  const cloth = kind === 'golden' ? '#23262f' : CLOTHES[Math.floor(rnd() * CLOTHES.length)];
  const hair = rnd() < 0.75 ? (rnd() < 0.5 ? '#2a221d' : '#4a3a2c') : null;
  const ph = (frame / 4) * Math.PI * 2;
  const step = Math.sin(ph) * 4;
  const sway = Math.sin(ph) * 2;
  const bodyRot = Math.sin(ph) * 0.06;
  return finish(
    (ctx) => {
      // 足
      ctx.fillStyle = '#1f1a17';
      for (const [s, st] of [
        [-1, step],
        [1, -step],
      ] as const) {
        ellipsePath(ctx, -2 + st, s * 5, 3.6, 2.4);
        ctx.fill();
      }
      ctx.save();
      ctx.rotate(bodyRot);
      if (kind === 'golden') {
        // 金の入った袋を抱える
        limb(ctx, 0, -9, 8, -4, 4.2, cloth);
        limb(ctx, 0, 9, 8, 4, 4.2, cloth);
        drawParts(ctx, [
          { path: (c) => ellipsePath(c, -1, 0, 8, 12.5), fill: (c) => domeFill(c, -1, 0, 12, cloth, 0.18, -0.4) },
        ]);
        // ワイシャツと金のネックレス
        ctx.fillStyle = '#d9d4c6';
        ellipsePath(ctx, 1.5, 0, 3, 4.6);
        ctx.fill();
        // 袋
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 2.2;
        ellipsePath(ctx, 11, 0, 6.5, 7.5);
        ctx.stroke();
        ctx.fillStyle = domeFill(ctx, 11, 0, 7.5, '#b59a62', 0.2, -0.35);
        ctx.fill();
        ctx.fillStyle = '#f2c14e';
        for (let i = 0; i < 5; i++) {
          circlePath(ctx, 11 + (rnd() - 0.5) * 6, (rnd() - 0.5) * 8, 1.6);
          ctx.fill();
        }
        // 手
        ctx.fillStyle = skin;
        circlePath(ctx, 8, -4.5, 2.4);
        ctx.fill();
        circlePath(ctx, 8, 4.5, 2.4);
        ctx.fill();
        ctx.fillStyle = '#f2c14e';
        circlePath(ctx, 6.5, -5, 1.3);
        ctx.fill();
      } else {
        // 前へ伸ばした腕
        const ax = 15;
        limb(ctx, 1, -9.5, ax + sway, -6.5, 4.4, skin);
        limb(ctx, 1, 9.5, ax - sway, 6.5, 4.4, skin);
        // 袖
        limb(ctx, 0, -9.5, 6 + sway * 0.4, -8.5, 5.2, cloth);
        limb(ctx, 0, 9.5, 6 - sway * 0.4, 8.5, 5.2, cloth);
        ctx.fillStyle = shade(skin, -0.1);
        circlePath(ctx, ax + sway + 1, -6.5, 2.6);
        ctx.fill();
        circlePath(ctx, ax - sway + 1, 6.5, 2.6);
        ctx.fill();
        drawParts(ctx, [
          { path: (c) => ellipsePath(c, -1, 0, 8, 12.5), fill: (c) => domeFill(c, -1, 0, 12, cloth, 0.2, -0.4) },
        ]);
        tears(ctx, rnd, -1, 0, 8, 12, 5, cloth);
        stains(ctx, rnd, -1, 0, 7, 11, 3 + Math.floor(rnd() * 3));
      }
      // 首まわりの陰
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ellipsePath(ctx, 2, 0, 5, 6.5);
      ctx.fill();
      head(ctx, rnd, 3, 0, 6.2, skin, kind === 'golden' ? '#141414' : hair);
      if (kind === 'golden') {
        // サングラスと金の鎖
        ctx.fillStyle = '#0b0b0d';
        ctx.fillRect(6.2, -4.2, 2.6, 8.4);
        ctx.strokeStyle = '#f2c14e';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(3, 0, 8, -1.2, 1.2);
        ctx.stroke();
        ctx.fillStyle = '#fff1b0';
        circlePath(ctx, 8.6, -3, 0.8);
        ctx.fill();
      }
      ctx.restore();
    },
    64,
    kind === 'golden' ? [] : [
      { x: 8.4, y: -2.3 },
      { x: 8.4, y: 2.3 },
    ],
  );
}

function runner(seed: number, frame: number): ZSprite {
  const rnd = seeded(seed * 104729 + 7);
  const skin = SKINS[Math.floor(rnd() * SKINS.length)];
  const cloth = RUNNER_CLOTHES[Math.floor(rnd() * RUNNER_CLOTHES.length)];
  const ph = (frame / 4) * Math.PI * 2;
  const step = Math.sin(ph) * 6;
  const pump = Math.sin(ph) * 5;
  return finish(
    (ctx) => {
      ctx.fillStyle = '#1f1a17';
      ellipsePath(ctx, -1 + step, -4, 3.6, 2.2);
      ctx.fill();
      ellipsePath(ctx, -1 - step, 4, 3.6, 2.2);
      ctx.fill();
      // 振る腕
      limb(ctx, 0, -8, 4 + pump, -10, 3.6, skin);
      limb(ctx, 0, 8, 4 - pump, 10, 3.6, skin);
      limb(ctx, -1, -8, 1 + pump * 0.5, -9.5, 4.4, cloth);
      limb(ctx, -1, 8, 1 - pump * 0.5, 9.5, 4.4, cloth);
      drawParts(ctx, [{ path: (c) => ellipsePath(c, -1, 0, 6.5, 10), fill: (c) => domeFill(c, -1, 0, 10, cloth, 0.2, -0.4) }]);
      tears(ctx, rnd, -1, 0, 6, 9, 4, cloth);
      stains(ctx, rnd, -1, 0, 6, 9, 3);
      head(ctx, rnd, 5.5, 0, 5.4, skin, rnd() < 0.6 ? '#2b231e' : null);
    },
    56,
    [
      { x: 10.2, y: -2 },
      { x: 10.2, y: 2 },
    ],
  );
}

function brute(seed: number, frame: number): ZSprite {
  const rnd = seeded(seed * 15485863 + 3);
  const skin = ['#6f6a78', '#76705e', '#6a7466'][Math.floor(rnd() * 3)];
  const cloth = '#2c2a2a';
  const ph = (frame / 4) * Math.PI * 2;
  const step = Math.sin(ph) * 5;
  const sway = Math.sin(ph) * 3;
  return finish(
    (ctx) => {
      ctx.fillStyle = '#1a1614';
      ellipsePath(ctx, -4 + step, -9, 6, 4);
      ctx.fill();
      ellipsePath(ctx, -4 - step, 9, 6, 4);
      ctx.fill();
      // 太い腕
      limb(ctx, 2, -17, 24 + sway, -13, 9, skin);
      limb(ctx, 2, 17, 24 - sway, 13, 9, skin);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      for (const [x, y] of [
        [25 + sway, -13],
        [25 - sway, 13],
      ]) {
        circlePath(ctx, x, y, 6);
        ctx.stroke();
        ctx.fillStyle = domeFill(ctx, x, y, 6, shade(skin, -0.05));
        ctx.fill();
      }
      drawParts(ctx, [
        { path: (c) => ellipsePath(c, -3, 0, 13, 21), fill: (c) => domeFill(c, -3, 0, 20, skin, 0.2, -0.45) },
        { path: (c) => circlePath(c, 3, -15, 8.5), fill: (c) => domeFill(c, 3, -15, 8.5, skin, 0.25, -0.35) },
        { path: (c) => circlePath(c, 3, 15, 8.5), fill: (c) => domeFill(c, 3, 15, 8.5, skin, 0.25, -0.35) },
      ], OUTLINE, 2);
      // タンクトップ
      ctx.fillStyle = cloth;
      ellipsePath(ctx, -5, 0, 9, 12);
      ctx.fill();
      tears(ctx, rnd, -5, 0, 8, 11, 4, cloth);
      // 背中の骨の突起
      ctx.fillStyle = '#d8cfb8';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const y = -9 + i * 6;
        ctx.beginPath();
        ctx.moveTo(-12, y - 2);
        ctx.lineTo(-19, y);
        ctx.lineTo(-12, y + 2);
        ctx.closePath();
        ctx.stroke();
        ctx.fill();
      }
      // 傷跡
      ctx.strokeStyle = 'rgba(210,190,170,0.5)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        const x = 2 + rnd() * 4;
        const y = (rnd() - 0.5) * 30;
        ctx.moveTo(x - 3, y - 2);
        ctx.lineTo(x + 3, y + 2);
        ctx.stroke();
      }
      stains(ctx, rnd, -3, 0, 12, 18, 5);
      head(ctx, rnd, 7, 0, 7, skin, null);
    },
    84,
    [
      { x: 12.5, y: -2.5 },
      { x: 12.5, y: 2.5 },
    ],
  );
}

function bloater(seed: number, frame: number): ZSprite {
  const rnd = seeded(seed * 32452843 + 5);
  const skin = ['#9aa06a', '#a3a072', '#8f9a68'][Math.floor(rnd() * 3)];
  const ph = (frame / 4) * Math.PI * 2;
  const breathe = 1 + Math.sin(ph) * 0.03;
  const step = Math.sin(ph) * 3;
  return finish(
    (ctx) => {
      ctx.fillStyle = '#1f1a17';
      ellipsePath(ctx, -3 + step, -8, 4, 3);
      ctx.fill();
      ellipsePath(ctx, -3 - step, 8, 4, 3);
      ctx.fill();
      limb(ctx, 4, -12, 11, -15, 4, skin);
      limb(ctx, 4, 12, 11, 15, 4, skin);
      drawParts(ctx, [
        { path: (c) => circlePath(c, -1, 0, 15.5 * breathe), fill: (c) => domeFill(c, -1, 0, 15.5, skin, 0.25, -0.4) },
      ], OUTLINE, 2);
      // 血管
      ctx.strokeStyle = 'rgba(80,60,90,0.55)';
      ctx.lineWidth = 0.8;
      for (let i = 0; i < 7; i++) {
        const a = rnd() * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(-1 + Math.cos(a) * 4, Math.sin(a) * 4);
        ctx.quadraticCurveTo(
          -1 + Math.cos(a + 0.4) * 9,
          Math.sin(a + 0.4) * 9,
          -1 + Math.cos(a + 0.2) * 14,
          Math.sin(a + 0.2) * 14,
        );
        ctx.stroke();
      }
      // できもの（光る）
      for (let i = 0; i < 9; i++) {
        const a = rnd() * Math.PI * 2;
        const d = rnd() * 11;
        const r = 1.6 + rnd() * 2.6;
        const x = -1 + Math.cos(a) * d;
        const y = Math.sin(a) * d;
        ctx.fillStyle = '#5a6a20';
        circlePath(ctx, x, y, r + 0.7);
        ctx.fill();
        ctx.fillStyle = domeFill(ctx, x, y, r, '#c8e070', 0.4, -0.2);
        circlePath(ctx, x, y, r);
        ctx.fill();
      }
      head(ctx, rnd, 12, 0, 5, skin, null);
    },
    64,
    [
      { x: 16, y: -1.8 },
      { x: 16, y: 1.8 },
    ],
  );
}

function spitter(seed: number, frame: number): ZSprite {
  const rnd = seeded(seed * 49979687 + 11);
  const skin = ['#8a957a', '#7e8a7a'][Math.floor(rnd() * 2)];
  const cloth = ['#3a4440', '#4a3a3a'][Math.floor(rnd() * 2)];
  const ph = (frame / 4) * Math.PI * 2;
  const step = Math.sin(ph) * 4;
  return finish(
    (ctx) => {
      ctx.fillStyle = '#1f1a17';
      ellipsePath(ctx, -3 + step, -5, 3.4, 2.2);
      ctx.fill();
      ellipsePath(ctx, -3 - step, 5, 3.4, 2.2);
      ctx.fill();
      limb(ctx, -1, -9, -6 + step * 0.4, -12, 3.4, skin);
      limb(ctx, -1, 9, -6 - step * 0.4, 12, 3.4, skin);
      drawParts(ctx, [
        { path: (c) => ellipsePath(c, -3, 0, 7, 10.5), fill: (c) => domeFill(c, -3, 0, 10, cloth, 0.2, -0.4) },
        { path: (c) => ellipsePath(c, 3.5, 0, 5, 3.2), fill: () => shade(skin, -0.1) },
      ]);
      // 背中の酸の袋
      for (let i = 0; i < 3; i++) {
        const y = -5 + i * 5;
        ctx.fillStyle = '#3d5a14';
        circlePath(ctx, -8, y, 3.2);
        ctx.fill();
        ctx.fillStyle = domeFill(ctx, -8, y, 2.6, '#9cd43a', 0.4, -0.2);
        circlePath(ctx, -8, y, 2.6);
        ctx.fill();
      }
      head(ctx, rnd, 9, 0, 5.2, skin, null);
      // 口から垂れる酸
      ctx.fillStyle = '#8fd12e';
      ellipsePath(ctx, 14, 0, 2.6, 2.2);
      ctx.fill();
    },
    56,
    [
      { x: 13.4, y: -2 },
      { x: 13.4, y: 2 },
    ],
  );
}

function dog(seed: number, frame: number): ZSprite {
  const rnd = seeded(seed * 86028121 + 17);
  const fur = ['#4a4038', '#3d3a36', '#5a4a3a'][Math.floor(rnd() * 3)];
  const ph = (frame / 4) * Math.PI * 2;
  const g1 = Math.sin(ph) * 5;
  const g2 = Math.sin(ph + Math.PI) * 5;
  return finish(
    (ctx) => {
      // 脚
      ctx.fillStyle = shade(fur, -0.3);
      for (const [x, y, g] of [
        [8, -6, g1],
        [8, 6, g2],
        [-9, -6, g2],
        [-9, 6, g1],
      ] as const) {
        ellipsePath(ctx, x + g, y, 3.4, 2);
        ctx.fill();
      }
      // しっぽ
      limb(ctx, -14, 0, -21, Math.sin(ph * 2) * 4, 2.6, fur);
      drawParts(ctx, [
        { path: (c) => ellipsePath(c, -2, 0, 14, 6.8), fill: (c) => domeFill(c, -2, 0, 12, fur, 0.2, -0.4) },
        { path: (c) => ellipsePath(c, 12.5, 0, 6, 5), fill: (c) => domeFill(c, 12.5, 0, 6, fur, 0.25, -0.3) },
        { path: (c) => ellipsePath(c, 18, 0, 3.6, 2.6), fill: () => shade(fur, -0.15) },
      ]);
      // あばら（むき出し）
      ctx.strokeStyle = '#b8665a';
      ctx.lineWidth = 1.1;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-4 + i * 3, -5);
        ctx.quadraticCurveTo(-3 + i * 3, 0, -4 + i * 3, 5);
        ctx.stroke();
      }
      // 耳
      ctx.fillStyle = shade(fur, -0.25);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(10, s * 3);
        ctx.lineTo(8, s * 8);
        ctx.lineTo(13, s * 5);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#120f0e';
      circlePath(ctx, 21.2, 0, 1.4);
      ctx.fill();
      stains(ctx, rnd, -2, 0, 12, 5, 3);
    },
    56,
    [
      { x: 15.4, y: -2.2 },
      { x: 15.4, y: 2.2 },
    ],
  );
}

function nushi(seed: number, frame: number): ZSprite {
  const rnd = seeded(seed * 2147483647 + 19);
  const fur = '#3b2a20';
  const ph = (frame / 4) * Math.PI * 2;
  const g1 = Math.sin(ph) * 8;
  const g2 = Math.sin(ph + Math.PI) * 8;
  return finish(
    (ctx) => {
      // 脚と爪
      for (const [x, y, g] of [
        [24, -26, g1],
        [24, 26, g2],
        [-30, -24, g2],
        [-30, 24, g1],
      ] as const) {
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 3;
        ellipsePath(ctx, x + g, y, 12, 9);
        ctx.stroke();
        ctx.fillStyle = domeFill(ctx, x + g, y, 11, shade(fur, -0.1), 0.15, -0.4);
        ctx.fill();
        if (x > 0) {
          ctx.strokeStyle = '#e8e0cc';
          ctx.lineWidth = 1.6;
          for (let k = -1; k <= 1; k++) {
            ctx.beginPath();
            ctx.moveTo(x + g + 9, y + k * 4);
            ctx.quadraticCurveTo(x + g + 15, y + k * 4.5, x + g + 16, y + k * 6);
            ctx.stroke();
          }
        }
      }
      drawParts(ctx, [
        { path: (c) => ellipsePath(c, -6, 0, 40, 32), fill: (c) => domeFill(c, -6, 0, 38, fur, 0.18, -0.45) },
        { path: (c) => ellipsePath(c, 28, 0, 17, 15.5), fill: (c) => domeFill(c, 28, 0, 16, fur, 0.2, -0.35) },
        { path: (c) => ellipsePath(c, 43, 0, 8.5, 7.5), fill: (c) => domeFill(c, 43, 0, 8, '#5a4232', 0.2, -0.3) },
        { path: (c) => circlePath(c, 24, -14, 5.5), fill: () => shade(fur, -0.15) },
        { path: (c) => circlePath(c, 24, 14, 5.5), fill: () => shade(fur, -0.15) },
      ], OUTLINE, 2.4);
      // 毛並み
      ctx.lineCap = 'round';
      for (let i = 0; i < 260; i++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd());
        const x = -6 + Math.cos(a) * 36 * d;
        const y = Math.sin(a) * 28 * d;
        ctx.strokeStyle = rnd() < 0.5 ? 'rgba(20,12,8,0.5)' : 'rgba(110,80,56,0.4)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 4 - rnd() * 3, y + (rnd() - 0.5) * 2);
        ctx.stroke();
      }
      // むき出しの肉とあばら
      ctx.fillStyle = '#7a2a26';
      ctx.beginPath();
      ctx.ellipse(-12, 10, 14, 9, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e2d6c0';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(-22 + i * 5, 4);
        ctx.quadraticCurveTo(-20 + i * 5, 11, -22 + i * 5, 17);
        ctx.stroke();
      }
      // 背中に刺さった折れた矢・棒
      ctx.strokeStyle = '#6e5a3a';
      ctx.lineWidth = 2;
      for (const [x, y, a] of [
        [-20, -12, -2.4],
        [-4, -18, -2.0],
        [-30, 2, 2.8],
      ]) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * 16, y + Math.sin(a) * 16);
        ctx.stroke();
        ctx.fillStyle = '#c9c2b0';
        circlePath(ctx, x + Math.cos(a) * 16, y + Math.sin(a) * 16, 2);
        ctx.fill();
      }
      // 鼻・牙
      ctx.fillStyle = '#0e0b0a';
      ellipsePath(ctx, 50, 0, 3, 3.6);
      ctx.fill();
      ctx.fillStyle = '#efe6d0';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(46, s * 6);
        ctx.lineTo(50, s * 8);
        ctx.lineTo(46, s * 8.5);
        ctx.closePath();
        ctx.fill();
      }
      stains(ctx, rnd, 10, 0, 30, 24, 8, 'rgba(80,10,12,0.7)');
    },
    128,
    [
      { x: 36, y: -6 },
      { x: 36, y: 6 },
    ],
  );
}

/** 叫ぶ者: 痩せた体、長い髪、開いた口 */
function screamer(seed: number, frame: number): ZSprite {
  const rnd = seeded(seed * 2654435 + 29);
  const skin = ['#b9b4a2', '#aeb09a', '#c2b9a6'][Math.floor(rnd() * 3)];
  const gown = ['#cfc8b6', '#b9b7a8', '#c9bfae'][Math.floor(rnd() * 3)];
  const ph = (frame / 4) * Math.PI * 2;
  const step = Math.sin(ph) * 4;
  const sway = Math.sin(ph) * 2.5;
  return finish(
    (ctx) => {
      ctx.fillStyle = '#1f1a17';
      ellipsePath(ctx, -3 + step, -4, 3.2, 2);
      ctx.fill();
      ellipsePath(ctx, -3 - step, 4, 3.2, 2);
      ctx.fill();
      // 後ろへ流した細い腕
      limb(ctx, 0, -7.5, -9 + sway, -15, 2.8, skin);
      limb(ctx, 0, 7.5, -9 - sway, 15, 2.8, skin);
      ctx.fillStyle = shade(skin, -0.12);
      circlePath(ctx, -9.5 + sway, -15.5, 2);
      ctx.fill();
      circlePath(ctx, -9.5 - sway, 15.5, 2);
      ctx.fill();
      drawParts(ctx, [{ path: (c) => ellipsePath(c, -2, 0, 6.2, 9.2), fill: (c) => domeFill(c, -2, 0, 9, gown, 0.15, -0.35) }]);
      tears(ctx, rnd, -2, 0, 6, 9, 5, gown);
      stains(ctx, rnd, -2, 0, 6, 9, 4);
      head(ctx, rnd, 5, 0, 5.6, skin, null);
      // 長い髪（後ろへ垂れる）
      ctx.strokeStyle = '#1b1715';
      ctx.lineCap = 'round';
      for (let i = 0; i < 16; i++) {
        const y0 = (rnd() - 0.5) * 9;
        ctx.lineWidth = 1 + rnd() * 1.2;
        ctx.beginPath();
        ctx.moveTo(4 + rnd() * 2, y0 * 0.7);
        ctx.quadraticCurveTo(-2, y0 * 1.3, -10 - rnd() * 6, y0 * 1.6 + (rnd() - 0.5) * 3 + sway * 0.4);
        ctx.stroke();
      }
      // 開いた口
      ctx.fillStyle = '#140405';
      ellipsePath(ctx, 9, 0, 2.2, 2.9);
      ctx.fill();
      ctx.fillStyle = '#5a1016';
      ellipsePath(ctx, 8.6, 0, 1.2, 1.7);
      ctx.fill();
    },
    60,
    [
      { x: 7.6, y: -2.2 },
      { x: 7.6, y: 2.2 },
    ],
  );
}

/** 盾持ち: 戸板を両手で構える（板は別に描く）。古いヘルメット */
function shieldBearer(seed: number, frame: number): ZSprite {
  const rnd = seeded(seed * 9737333 + 31);
  const skin = SKINS[Math.floor(rnd() * SKINS.length)];
  const cloth = ['#5a5040', '#3f4a52', '#56483c'][Math.floor(rnd() * 3)];
  const ph = (frame / 4) * Math.PI * 2;
  const step = Math.sin(ph) * 4;
  return finish(
    (ctx) => {
      ctx.fillStyle = '#1f1a17';
      ellipsePath(ctx, -4 + step, -6, 4, 2.6);
      ctx.fill();
      ellipsePath(ctx, -4 - step, 6, 4, 2.6);
      ctx.fill();
      // 板を押さえる腕
      limb(ctx, 1, -10, 12, -8, 4.6, skin);
      limb(ctx, 1, 10, 12, 8, 4.6, skin);
      limb(ctx, 0, -10, 6, -10, 5.6, cloth);
      limb(ctx, 0, 10, 6, 10, 5.6, cloth);
      drawParts(ctx, [{ path: (c) => ellipsePath(c, -2, 0, 9, 13.5), fill: (c) => domeFill(c, -2, 0, 13, cloth, 0.2, -0.4) }]);
      tears(ctx, rnd, -2, 0, 8, 12, 5, cloth);
      stains(ctx, rnd, -2, 0, 8, 12, 4);
      // 反射材の帯（くすんだ）
      ctx.fillStyle = 'rgba(190,170,90,0.45)';
      ctx.fillRect(-6, -12.5, 2.2, 25);
      head(ctx, rnd, 3, 0, 6.4, skin, null);
      // へこんだヘルメット
      drawParts(ctx, [
        { path: (c) => ellipsePath(c, 2.4, 0, 7.6, 7.9), fill: (c) => domeFill(c, 2.4, 0, 7.6, '#a8873a', 0.25, -0.4) },
      ], OUTLINE, 1.2);
      ctx.strokeStyle = 'rgba(40,30,10,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-2, 0);
      ctx.lineTo(7, 0);
      ctx.stroke();
      ctx.fillStyle = 'rgba(40,30,10,0.35)';
      ellipsePath(ctx, 4.5, -3.5, 2, 1.2, 0.6);
      ctx.fill();
    },
    64,
    [
      { x: 8.8, y: -2.3 },
      { x: 8.8, y: 2.3 },
    ],
  );
}

const shieldCache: HTMLCanvasElement[] = [];
/** 盾持ちの戸板（+x が正面。原点が板の中心）。0: 無傷 / 1: ひび */
export function shieldSprite(cracked: number): HTMLCanvasElement {
  const k = cracked ? 1 : 0;
  if (shieldCache[k]) return shieldCache[k];
  const W = 16;
  const H = 46;
  const [c, ctx] = makeCanvas(W * SPR, H * SPR);
  ctx.scale(SPR, SPR);
  ctx.translate(W / 2, H / 2);
  const rnd = seeded(77 + k);
  const wood = '#7a5f40';
  ctx.lineJoin = 'round';
  // 板3枚
  for (let i = 0; i < 3; i++) {
    const y0 = -20 + i * 13.4;
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(-4.6, y0 - 0.6, 9.2, 14.6);
    ctx.fillStyle = shade(wood, (i - 1) * 0.07);
    ctx.fillRect(-3.4, y0 + 0.4, 6.8, 12.4);
    ctx.strokeStyle = 'rgba(40,26,14,0.5)';
    ctx.lineWidth = 0.6;
    for (let j = 0; j < 3; j++) {
      ctx.beginPath();
      ctx.moveTo(-3, y0 + 2 + j * 4 + rnd() * 2);
      ctx.lineTo(3, y0 + 2 + j * 4 + rnd() * 2);
      ctx.stroke();
    }
  }
  // 当て木と釘
  ctx.fillStyle = '#4a3a2a';
  ctx.fillRect(-4.2, -12.5, 8.4, 3);
  ctx.fillRect(-4.2, 9.5, 8.4, 3);
  ctx.fillStyle = '#c8c0b0';
  for (const y of [-11, 11]) {
    for (const x of [-2.4, 2.4]) {
      circlePath(ctx, x, y, 0.7);
      ctx.fill();
    }
  }
  // 色あせた赤の印
  ctx.strokeStyle = 'rgba(150,40,30,0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-1.5, -5);
  ctx.lineTo(1.5, 5);
  ctx.moveTo(1.5, -5);
  ctx.lineTo(-1.5, 5);
  ctx.stroke();
  if (k) {
    ctx.strokeStyle = '#1a120c';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-3.5, -6);
    ctx.lineTo(0, -1);
    ctx.lineTo(-1, 4);
    ctx.lineTo(3.4, 9);
    ctx.moveTo(0, -1);
    ctx.lineTo(3.4, -3);
    ctx.stroke();
    ctx.fillStyle = 'rgba(10,8,6,0.6)';
    ctx.fillRect(1.5, -20, 2.4, 5);
  }
  shieldCache[k] = c;
  return c;
}

/** 這う者: 脚がなく、腕で体を引きずる */
function crawler(seed: number, frame: number): ZSprite {
  const rnd = seeded(seed * 7368787 + 37);
  const skin = ['#7f8a74', '#8a8f78', '#77826e'][Math.floor(rnd() * 3)];
  const cloth = ['#3b3a35', '#45382f', '#33393a'][Math.floor(rnd() * 3)];
  const ph = (frame / 4) * Math.PI * 2;
  const a = Math.sin(ph);
  return finish(
    (ctx) => {
      // 引きずった跡（はらわた）
      ctx.strokeStyle = '#4a1014';
      ctx.lineCap = 'round';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.quadraticCurveTo(-16, 3 * a, -22, -1);
      ctx.stroke();
      ctx.strokeStyle = '#7a2a2e';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-10, 1);
      ctx.quadraticCurveTo(-15, -3 * a, -19, 2);
      ctx.stroke();
      // 交互に伸ばす腕（肩→肘→手）
      for (const s of [-1, 1]) {
        const reach = s < 0 ? a : -a;
        const ex = 6 + reach * 3;
        const ey = s * (12 - reach * 2);
        const hx = 14 + reach * 6;
        const hy = s * (8 + reach * 1.5);
        limb(ctx, 2, s * 6, ex, ey, 3.8, skin);
        limb(ctx, ex, ey, hx, hy, 3.4, skin);
        ctx.fillStyle = shade(skin, -0.15);
        circlePath(ctx, hx + 1, hy, 2.4);
        ctx.fill();
      }
      drawParts(ctx, [{ path: (c) => ellipsePath(c, -3, 0, 9.5, 7.4), fill: (c) => domeFill(c, -3, 0, 9, cloth, 0.18, -0.4) }]);
      tears(ctx, rnd, -3, 0, 8, 6.5, 5, cloth);
      // ちぎれた腰
      ctx.fillStyle = '#5a1418';
      ellipsePath(ctx, -11, 0, 2.6, 5.2);
      ctx.fill();
      ctx.fillStyle = '#d8cfb8';
      circlePath(ctx, -11.5, -1.5, 1.1);
      ctx.fill();
      circlePath(ctx, -11.5, 1.8, 1);
      ctx.fill();
      stains(ctx, rnd, -3, 0, 8, 6, 4);
      head(ctx, rnd, 7, 0, 5, skin, rnd() < 0.5 ? '#2a221d' : null);
    },
    52,
    [
      { x: 10.4, y: -1.8 },
      { x: 10.4, y: 1.8 },
    ],
  );
}

/** ボス「大口」: 谷ほどの口を持つ、膨れた何か */
function ooguchi(seed: number, frame: number): ZSprite {
  const rnd = seeded(seed * 1500450271 + 41);
  const skin = '#a39a74';
  const ph = (frame / 4) * Math.PI * 2;
  const g1 = Math.sin(ph) * 5;
  const g2 = Math.sin(ph + Math.PI) * 5;
  const breathe = 1 + Math.sin(ph) * 0.015;
  return finish(
    (ctx) => {
      // 足
      for (const [x, y, g] of [
        [14, -36, g1],
        [14, 36, g2],
        [-26, -32, g2],
        [-26, 32, g1],
      ] as const) {
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 3;
        ellipsePath(ctx, x + g, y, 11, 8);
        ctx.stroke();
        ctx.fillStyle = domeFill(ctx, x + g, y, 10, shade(skin, -0.25), 0.1, -0.4);
        ctx.fill();
      }
      // 胴（巨大な袋）
      drawParts(ctx, [
        { path: (c) => ellipsePath(c, -6, 0, 40 * breathe, 37 * breathe), fill: (c) => domeFill(c, -6, 0, 38, skin, 0.2, -0.45) },
        { path: (c) => ellipsePath(c, 22, 0, 22, 31), fill: (c) => domeFill(c, 22, 0, 26, shade(skin, 0.05), 0.2, -0.35) },
      ], OUTLINE, 2.6);
      // まだらの染み
      for (let i = 0; i < 26; i++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * 30;
        ctx.fillStyle = rnd() < 0.5 ? 'rgba(70,64,40,0.35)' : 'rgba(120,70,60,0.25)';
        ellipsePath(ctx, -6 + Math.cos(a) * d, Math.sin(a) * d * 0.9, 2 + rnd() * 5, 1.5 + rnd() * 3.5, rnd() * 3);
        ctx.fill();
      }
      // しわ
      ctx.strokeStyle = 'rgba(50,44,26,0.45)';
      ctx.lineWidth = 1.3;
      for (let i = 0; i < 7; i++) {
        const y = -24 + i * 8;
        ctx.beginPath();
        ctx.moveTo(-36, y);
        ctx.quadraticCurveTo(-28, y + 3, -20, y - 1);
        ctx.stroke();
      }
      // 背中から突き出た、呑まれた者の腕
      for (const [x, y, ang] of [
        [-24, -14, 2.5],
        [-30, 8, 3.4],
        [-14, 20, 2.0],
      ]) {
        const ex = x + Math.cos(ang) * 14;
        const ey = y + Math.sin(ang) * 14;
        limb(ctx, x, y, ex, ey, 3.6, '#8a947a');
        ctx.fillStyle = '#7a8468';
        circlePath(ctx, ex, ey, 2.6);
        ctx.fill();
      }
      // 小さな腕
      for (const s of [-1, 1]) {
        limb(ctx, 14, s * 28, 30, s * 34, 6, shade(skin, -0.1));
        ctx.strokeStyle = '#e8e0cc';
        ctx.lineWidth = 1.4;
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath();
          ctx.moveTo(32, s * 34 + k * 2.5);
          ctx.lineTo(37, s * 34 + k * 3.5);
          ctx.stroke();
        }
      }
      // 閉じた口（裂け目）
      ctx.strokeStyle = '#1a0608';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(30, -26);
      ctx.quadraticCurveTo(44, 0, 30, 26);
      ctx.stroke();
      ctx.strokeStyle = '#e8dfc8';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 9; i++) {
        const t = -1 + (i / 8) * 2;
        const y = t * 24;
        const x = 30 + (1 - t * t) * 7;
        ctx.beginPath();
        ctx.moveTo(x - 2, y);
        ctx.lineTo(x + 1.5, y + 1.2);
        ctx.stroke();
      }
      stains(ctx, rnd, -4, 0, 32, 30, 9, 'rgba(80,10,12,0.6)');
    },
    128,
    [
      { x: 14, y: -11 },
      { x: 14, y: 11 },
      { x: 6, y: -17 },
      { x: 6, y: 17 },
    ],
  );
}

/** ボス「群体」とその分かれた体: 寄り集まった屍の塊 */
function colony(seed: number, frame: number, big: boolean): ZSprite {
  const rnd = seeded(seed * (big ? 433494437 : 2971215073) + 43);
  const R = big ? 36 : 21;
  const ph = (frame / 4) * Math.PI * 2;
  const blobs: { x: number; y: number; r: number; col: string }[] = [];
  const nB = big ? 15 : 7;
  for (let i = 0; i < nB; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * R * 0.62;
    const r = R * (0.3 + rnd() * 0.22);
    const pal = rnd() < 0.55 ? SKINS : CLOTHES;
    blobs.push({ x: Math.cos(a) * d, y: Math.sin(a) * d * 0.92, r, col: shade(pal[Math.floor(rnd() * pal.length)], -0.08) });
  }
  const arms: { a: number; len: number }[] = [];
  const nA = big ? 11 : 6;
  for (let i = 0; i < nA; i++) arms.push({ a: (i / nA) * Math.PI * 2 + (rnd() - 0.5) * 0.4, len: R * (0.45 + rnd() * 0.3) });
  const heads: { x: number; y: number; r: number }[] = [];
  const nH = big ? 6 : 3;
  for (let i = 0; i < nH; i++) {
    const a = (i / nH) * Math.PI * 2 + rnd() * 0.6 - (big ? 0 : 0.3);
    const d = R * (0.45 + rnd() * 0.3);
    heads.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: big ? 6 + rnd() * 1.6 : 5.2 });
  }
  // 正面（+x）に一番大きな顔
  heads.push({ x: R * 0.62, y: 0, r: big ? 8.5 : 6.2 });
  const eyes: { x: number; y: number }[] = [];
  for (const hd of heads) {
    const a = Math.atan2(hd.y, hd.x);
    const ex = hd.x + Math.cos(a) * hd.r * 0.45;
    const ey = hd.y + Math.sin(a) * hd.r * 0.45;
    const px = -Math.sin(a) * hd.r * 0.36;
    const py = Math.cos(a) * hd.r * 0.36;
    eyes.push({ x: ex + px, y: ey + py }, { x: ex - px, y: ey - py });
  }
  return finish(
    (ctx) => {
      // 外へ伸びる腕（蠢く）
      for (let i = 0; i < arms.length; i++) {
        const { a, len } = arms[i];
        const wig = Math.sin(ph + i * 1.7) * 0.18;
        const x0 = Math.cos(a) * R * 0.6;
        const y0 = Math.sin(a) * R * 0.6;
        const x1 = Math.cos(a + wig) * (R * 0.6 + len);
        const y1 = Math.sin(a + wig) * (R * 0.6 + len);
        limb(ctx, x0, y0, x1, y1, big ? 4.6 : 3.6, SKINS[i % SKINS.length]);
        ctx.fillStyle = shade(SKINS[i % SKINS.length], -0.15);
        circlePath(ctx, x1, y1, big ? 3 : 2.4);
        ctx.fill();
      }
      // 体のかたまり（輪郭をまとめて描く）
      drawParts(
        ctx,
        blobs.map((b) => ({ path: (c: Ctx) => circlePath(c, b.x, b.y, b.r), fill: (c: Ctx) => domeFill(c, b.x, b.y, b.r, b.col, 0.18, -0.4) })),
        OUTLINE,
        big ? 2.6 : 2,
      );
      // 継ぎ目の肉
      ctx.strokeStyle = 'rgba(122,48,52,0.7)';
      ctx.lineWidth = big ? 2 : 1.4;
      for (let i = 0; i < blobs.length - 1; i++) {
        const a = blobs[i];
        const b = blobs[i + 1];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo((a.x + b.x) / 2 + (rnd() - 0.5) * 8, (a.y + b.y) / 2 + (rnd() - 0.5) * 8, b.x, b.y);
        ctx.stroke();
      }
      // あばら
      ctx.strokeStyle = '#ddd2bb';
      ctx.lineWidth = 1.3;
      for (let i = 0; i < (big ? 3 : 1); i++) {
        const cx = (rnd() - 0.5) * R * 0.8;
        const cy = (rnd() - 0.5) * R * 0.8;
        for (let k = 0; k < 4; k++) {
          ctx.beginPath();
          ctx.moveTo(cx - 6 + k * 4, cy - 5);
          ctx.quadraticCurveTo(cx - 5 + k * 4, cy, cx - 6 + k * 4, cy + 5);
          ctx.stroke();
        }
      }
      stains(ctx, rnd, 0, 0, R * 0.8, R * 0.8, big ? 10 : 5, 'rgba(80,10,12,0.65)');
      for (const hd of heads) head(ctx, rnd, hd.x, hd.y, hd.r, SKINS[Math.floor(rnd() * SKINS.length)], rnd() < 0.5 ? '#2a221d' : null);
    },
    big ? 128 : 84,
    eyes,
  );
}

const cache = new Map<string, ZSprite>();

export const VARIANTS: Record<ZombieKind, number> = {
  walker: 7,
  runner: 5,
  brute: 3,
  bloater: 3,
  spitter: 2,
  dog: 3,
  golden: 1,
  screamer: 3,
  shield: 3,
  crawler: 3,
  nushi: 1,
  ooguchi: 1,
  guntai: 1,
  bunshin: 3,
};

export function zombieSprite(kind: ZombieKind, variant: number, frame: number): ZSprite {
  const v = variant % VARIANTS[kind];
  const key = `${kind}:${v}:${frame}`;
  let s = cache.get(key);
  if (s) return s;
  const seed = v * 31 + 1;
  switch (kind) {
    case 'walker':
      s = walkerLike(seed, frame, 'walker');
      break;
    case 'golden':
      s = walkerLike(seed, frame, 'golden');
      break;
    case 'runner':
      s = runner(seed, frame);
      break;
    case 'brute':
      s = brute(seed, frame);
      break;
    case 'bloater':
      s = bloater(seed, frame);
      break;
    case 'spitter':
      s = spitter(seed, frame);
      break;
    case 'dog':
      s = dog(seed, frame);
      break;
    case 'nushi':
      s = nushi(seed, frame);
      break;
    case 'screamer':
      s = screamer(seed, frame);
      break;
    case 'shield':
      s = shieldBearer(seed, frame);
      break;
    case 'crawler':
      s = crawler(seed, frame);
      break;
    case 'ooguchi':
      s = ooguchi(seed, frame);
      break;
    case 'guntai':
      s = colony(seed, frame, true);
      break;
    case 'bunshin':
      s = colony(seed, frame, false);
      break;
  }
  cache.set(key, s);
  return s;
}

/** 起動時にまとめて作っておく（途中でカクつかないように） */
export function prewarmZombies(): void {
  (Object.keys(VARIANTS) as ZombieKind[]).forEach((k) => {
    for (let v = 0; v < VARIANTS[k]; v++) for (let f = 0; f < 4; f++) zombieSprite(k, v, f);
  });
}
