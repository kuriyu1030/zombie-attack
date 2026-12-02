import { circlePath, domeFill, ellipsePath, makeCanvas, seeded, shade, whiteSilhouette, tintSilhouette, type Ctx } from '../canvas';

/** スプライトの解像度（px / 世界単位） */
export const SPR = 2;
const OUTLINE = '#15110f';

export type ZombieKind = 'walker' | 'runner' | 'brute' | 'bloater' | 'spitter' | 'dog' | 'golden' | 'nushi';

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

const cache = new Map<string, ZSprite>();

export const VARIANTS: Record<ZombieKind, number> = {
  walker: 7,
  runner: 5,
  brute: 3,
  bloater: 3,
  spitter: 2,
  dog: 3,
  golden: 1,
  nushi: 1,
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
