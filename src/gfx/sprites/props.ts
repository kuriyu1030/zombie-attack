import type { StructId } from '../../game/defs';
import { blobPath, circlePath, domeFill, ellipsePath, makeCanvas, seeded, shade, type Ctx } from '../canvas';

const RES = 2;
const OUT = '#121010';

function sprite(w: number, h: number, draw: (ctx: Ctx) => void): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(w * RES, h * RES);
  ctx.scale(RES, RES);
  ctx.translate(w / 2, h / 2);
  draw(ctx);
  return c;
}

// ---------- 篝火 ----------
let fireBase: HTMLCanvasElement | null = null;
export function bonfireBase(): HTMLCanvasElement {
  if (fireBase) return fireBase;
  const rnd = seeded(77);
  fireBase = sprite(110, 110, (ctx) => {
    // 灰
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 40);
    g.addColorStop(0, 'rgba(30,24,20,1)');
    g.addColorStop(0.7, 'rgba(46,40,36,0.9)');
    g.addColorStop(1, 'rgba(46,40,36,0)');
    ctx.fillStyle = g;
    circlePath(ctx, 0, 0, 40);
    ctx.fill();
    // 石組み
    const n = 12;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.1;
      const x = Math.cos(a) * 33;
      const y = Math.sin(a) * 33;
      blobPath(ctx, x, y, 7 + rnd() * 2.5, 7, 0.22, rnd, a);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = OUT;
      ctx.stroke();
      ctx.fillStyle = domeFill(ctx, x, y, 8, ['#6a655e', '#5d5953', '#76706a'][i % 3], 0.3, -0.45);
      ctx.fill();
    }
    // 薪
    const logs: [number, number, number][] = [
      [0.4, 0, 0],
      [-0.5, 2, -1],
      [1.6, -1, 2],
      [2.6, 1, -2],
    ];
    for (const [a, ox, oy] of logs) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.roundRect(-24, -4.5, 48, 9, 4);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = OUT;
      ctx.stroke();
      const lg = ctx.createLinearGradient(-24, 0, 24, 0);
      lg.addColorStop(0, '#1a1410');
      lg.addColorStop(0.25, '#5a3e28');
      lg.addColorStop(0.5, '#2a1c14');
      lg.addColorStop(0.75, '#5a3e28');
      lg.addColorStop(1, '#1a1410');
      ctx.fillStyle = lg;
      ctx.fill();
      ctx.restore();
    }
  });
  return fireBase;
}

// ---------- 施設 ----------
const cache = new Map<string, HTMLCanvasElement>();

function plank(ctx: Ctx, x: number, y: number, w: number, h: number, rot: number, col: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  ctx.rect(-w / 2, -h / 2, w, h);
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.fillStyle = col;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(-w / 2 + 2, -h * 0.15);
  ctx.lineTo(w / 2 - 2, -h * 0.1);
  ctx.stroke();
  // 釘
  ctx.fillStyle = '#9a9a9a';
  circlePath(ctx, -w / 2 + 3, 0, 0.9);
  ctx.fill();
  circlePath(ctx, w / 2 - 3, 0, 0.9);
  ctx.fill();
  ctx.restore();
}

function barricade(level: number): HTMLCanvasElement {
  const rnd = seeded(level * 11 + 3);
  return sprite(56, 56, (ctx) => {
    if (level === 1) {
      plank(ctx, 0, -9, 40, 9, rnd() * 0.1 - 0.05, '#7a5a3a');
      plank(ctx, 0, 1, 40, 9, rnd() * 0.1 - 0.05, '#6e5034');
      plank(ctx, 0, 11, 40, 8, rnd() * 0.1 - 0.05, '#82603e');
      plank(ctx, 0, 0, 44, 6, 0.75, '#5e4430');
    } else {
      // 波板の鉄板
      ctx.beginPath();
      ctx.rect(-19, -19, 38, 38);
      ctx.lineWidth = 3;
      ctx.strokeStyle = OUT;
      ctx.stroke();
      const g = ctx.createLinearGradient(-19, 0, 19, 0);
      for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, i % 2 === 0 ? '#7a8088' : '#4e545b');
      ctx.fillStyle = g;
      ctx.fill();
      // さび
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = 'rgba(120,64,30,0.45)';
        ellipsePath(ctx, (rnd() - 0.5) * 34, (rnd() - 0.5) * 34, 2 + rnd() * 4, 1.5 + rnd() * 2, rnd() * 3);
        ctx.fill();
      }
      ctx.fillStyle = '#b9bcc0';
      for (const [x, y] of [
        [-16, -16],
        [16, -16],
        [-16, 16],
        [16, 16],
      ]) {
        circlePath(ctx, x, y, 1.3);
        ctx.fill();
      }
      if (level >= 3) {
        // 棘
        ctx.fillStyle = '#c9ccd0';
        ctx.strokeStyle = OUT;
        ctx.lineWidth = 1;
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const x = Math.cos(a) * 19;
          const y = Math.sin(a) * 19;
          ctx.beginPath();
          ctx.moveTo(x - Math.sin(a) * 3, y + Math.cos(a) * 3);
          ctx.lineTo(x + Math.cos(a) * 8, y + Math.sin(a) * 8);
          ctx.lineTo(x + Math.sin(a) * 3, y - Math.cos(a) * 3);
          ctx.closePath();
          ctx.stroke();
          ctx.fill();
        }
      }
    }
  });
}

function turretBase(level: number): HTMLCanvasElement {
  return sprite(50, 50, (ctx) => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const x = Math.cos(a) * 18;
      const y = Math.sin(a) * 18;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.lineWidth = 3;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.fillStyle = domeFill(ctx, 0, 0, 18, level >= 3 ? '#4a5a4a' : '#4a4e54', 0.15, -0.4);
    ctx.fill();
    // 土のう
    ctx.fillStyle = '#7a6a4a';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ellipsePath(ctx, Math.cos(a) * 19, Math.sin(a) * 19, 6, 4, a + Math.PI / 2);
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = OUT;
      ctx.stroke();
      ctx.fill();
    }
  });
}

/** タレットの頭（+x 向き） */
export function drawTurretHead(ctx: Ctx, level: number, muzzle: boolean): void {
  const barrels = level;
  for (let i = 0; i < barrels; i++) {
    const y = (i - (barrels - 1) / 2) * 5;
    ctx.beginPath();
    ctx.rect(4, y - 1.6, 18 + level * 2, 3.2);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.fillStyle = '#2a2d31';
    ctx.fill();
  }
  ctx.beginPath();
  ctx.roundRect(-9, -8, 16, 16, 3);
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.fillStyle = domeFill(ctx, -1, 0, 10, '#5d636b', 0.25, -0.4);
  ctx.fill();
  ctx.fillStyle = muzzle ? '#ffd08a' : '#8a1c1c';
  circlePath(ctx, 3, 0, 1.6);
  ctx.fill();
}

function mine(armed: boolean, level: number): HTMLCanvasElement {
  return sprite(30, 30, (ctx) => {
    if (!armed) {
      ctx.fillStyle = 'rgba(20,16,12,0.8)';
      blobPath(ctx, 0, 0, 10, 8, 0.3, seeded(5));
      ctx.fill();
      return;
    }
    circlePath(ctx, 0, 0, 9 + level);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.fillStyle = domeFill(ctx, 0, 0, 10, '#4a4f3a', 0.2, -0.4);
    ctx.fill();
    ctx.fillStyle = '#2b2e22';
    circlePath(ctx, 0, 0, 4);
    ctx.fill();
  });
}

function wire(level: number): HTMLCanvasElement {
  const rnd = seeded(level * 31);
  return sprite(56, 56, (ctx) => {
    // 杭
    ctx.fillStyle = '#5a4430';
    for (const [x, y] of [
      [-16, -16],
      [16, 16],
      [-16, 16],
      [16, -16],
    ]) {
      circlePath(ctx, x, y, 2.4);
      ctx.fill();
    }
    ctx.strokeStyle = '#8f9499';
    ctx.lineWidth = 1.1;
    for (let k = 0; k < 2 + level; k++) {
      ctx.beginPath();
      for (let i = 0; i <= 18; i++) {
        const t = i / 18;
        const a = t * Math.PI * 6 + k;
        const x = -20 + t * 40 + Math.cos(a) * 4;
        const y = (k - 1) * 8 + Math.sin(a) * 5 + (rnd() - 0.5) * 1.5;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // とげ
    ctx.strokeStyle = '#c4c8cc';
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 18; i++) {
      const x = (rnd() - 0.5) * 40;
      const y = (rnd() - 0.5) * 30;
      ctx.beginPath();
      ctx.moveTo(x - 1.5, y - 1.5);
      ctx.lineTo(x + 1.5, y + 1.5);
      ctx.moveTo(x + 1.5, y - 1.5);
      ctx.lineTo(x - 1.5, y + 1.5);
      ctx.stroke();
    }
  });
}

function floodBase(): HTMLCanvasElement {
  return sprite(44, 44, (ctx) => {
    for (const a of [0.5, 2.6, 4.7]) {
      ctx.strokeStyle = OUT;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 17, Math.sin(a) * 17);
      ctx.stroke();
      ctx.strokeStyle = '#6a6f76';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    circlePath(ctx, 0, 0, 5);
    ctx.fillStyle = '#3a3e44';
    ctx.fill();
  });
}

export function drawFloodHead(ctx: Ctx, level: number, on: boolean): void {
  ctx.beginPath();
  ctx.roundRect(-7, -9 - level, 14, 18 + level * 2, 3);
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.fillStyle = '#4a4f56';
  ctx.fill();
  ctx.fillStyle = on ? '#fff6d8' : '#8a8a80';
  ctx.fillRect(5, -7 - level, 3, 14 + level * 2);
}

function lanternPole(): HTMLCanvasElement {
  return sprite(40, 40, (ctx) => {
    circlePath(ctx, 0, 0, 4);
    ctx.fillStyle = '#4a3624';
    ctx.fill();
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -14);
    ctx.stroke();
    ctx.strokeStyle = '#5a4430';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  });
}

/** 提灯（赤い紙張り） */
export function drawLantern(ctx: Ctx, level: number, glow: number): void {
  const h = 11 + level;
  ellipsePath(ctx, 0, 0, 6.5 + level * 0.5, h * 0.5);
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  const g = ctx.createRadialGradient(0, 0, 1, 0, 0, h * 0.6);
  g.addColorStop(0, shade('#ffcf7a', glow * 0.2));
  g.addColorStop(0.5, '#d0402a');
  g.addColorStop(1, '#7a1a14');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,10,8,0.6)';
  ctx.lineWidth = 0.7;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(-6, i * (h / 6));
    ctx.lineTo(6, i * (h / 6));
    ctx.stroke();
  }
  ctx.fillStyle = '#1a1210';
  ctx.fillRect(-3.5, -h * 0.5 - 1.5, 7, 2);
  ctx.fillRect(-3.5, h * 0.5 - 0.5, 7, 2);
}


// ---------- 火吹き台 ----------
function hibukiBase(level: number): HTMLCanvasElement {
  return sprite(50, 50, (ctx) => {
    // ドラム缶を寝かせた土台と、燃料のボンベ
    ellipsePath(ctx, -4, 0, 17, 15);
    ctx.lineWidth = 3;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.fillStyle = domeFill(ctx, -4, 0, 17, level >= 3 ? '#6a3424' : '#7a3a26', 0.18, -0.45);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,10,6,0.55)';
    ctx.lineWidth = 1.4;
    for (const r of [8, 13]) {
      ctx.beginPath();
      ctx.ellipse(-4, 0, r, r * 0.88, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // さび
    const rnd = seeded(level * 13 + 3);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = 'rgba(150,80,40,0.45)';
      ellipsePath(ctx, -4 + (rnd() - 0.5) * 24, (rnd() - 0.5) * 22, 2 + rnd() * 3, 1.4 + rnd() * 2, rnd() * 3);
      ctx.fill();
    }
    // ボンベ
    for (const y of [-13, 13]) {
      ellipsePath(ctx, -16, y, 6, 4.4);
      ctx.lineWidth = 2;
      ctx.strokeStyle = OUT;
      ctx.stroke();
      ctx.fillStyle = domeFill(ctx, -16, y, 6, '#c9a23a', 0.3, -0.4);
      ctx.fill();
    }
  });
}

/** 火吹き台の筒（+x 向き） */
export function drawHibukiHead(ctx: Ctx, level: number, firing: boolean): void {
  ctx.beginPath();
  ctx.roundRect(-6, -5, 14, 10, 3);
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.fillStyle = '#3a3a3e';
  ctx.fill();
  // 筒先が広がった管
  ctx.beginPath();
  ctx.moveTo(6, -2.6);
  ctx.lineTo(18 + level * 2, -3.6 - level * 0.4);
  ctx.lineTo(18 + level * 2, 3.6 + level * 0.4);
  ctx.lineTo(6, 2.6);
  ctx.closePath();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.fillStyle = '#56585c';
  ctx.fill();
  ctx.fillStyle = firing ? '#ffd08a' : '#ff7a2a';
  circlePath(ctx, 19 + level * 2, 0, 1.6);
  ctx.fill();
}

// ---------- 迫撃砲 ----------
function mortarBase(level: number): HTMLCanvasElement {
  return sprite(56, 56, (ctx) => {
    // 土のうの輪
    ctx.fillStyle = '#7a6a4a';
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      ellipsePath(ctx, Math.cos(a) * 21, Math.sin(a) * 21, 7, 4.6, a + Math.PI / 2);
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = OUT;
      ctx.stroke();
      ctx.fill();
    }
    // 台座
    circlePath(ctx, 0, 0, 12);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.fillStyle = domeFill(ctx, 0, 0, 12, level >= 3 ? '#4a5a4a' : '#4e5248', 0.15, -0.4);
    ctx.fill();
    ctx.fillStyle = '#2a2c28';
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      circlePath(ctx, Math.cos(a) * 8, Math.sin(a) * 8, 1.2);
      ctx.fill();
    }
  });
}

/** 迫撃砲の筒（+x へ傾く。recoil で少し沈む） */
export function drawMortarHead(ctx: Ctx, level: number, recoil: number): void {
  const len = 14 + level * 2 - recoil * 4;
  // 二脚
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(len * 0.55, 0);
  ctx.lineTo(len * 0.3, -9);
  ctx.moveTo(len * 0.55, 0);
  ctx.lineTo(len * 0.3, 9);
  ctx.stroke();
  ctx.strokeStyle = '#6a6f6a';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // 筒
  ctx.beginPath();
  ctx.roundRect(-4, -4.6, len + 4, 9.2, 3);
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.fillStyle = domeFill(ctx, len * 0.4, 0, len * 0.6, '#5a6152', 0.25, -0.35);
  ctx.fill();
  // 筒口
  ellipsePath(ctx, len, 0, 3.2, 4.6);
  ctx.fillStyle = '#121210';
  ctx.fill();
}

// ---------- 放電塔 ----------
function teslaBase(): HTMLCanvasElement {
  return sprite(44, 44, (ctx) => {
    // 四本脚の鉄塔
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 3.4;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 17, Math.sin(a) * 17);
      ctx.stroke();
    }
    ctx.strokeStyle = '#6a6f76';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 17, Math.sin(a) * 17);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(106,111,118,0.8)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-9, -9, 18, 18);
  });
}

/** 放電塔の頭: 銅の巻き線と碍子（charge 0..1 で先端が光る） */
export function drawTeslaHead(ctx: Ctx, level: number, charge: number): void {
  const r = 9 + level;
  circlePath(ctx, 0, 0, r);
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.fillStyle = domeFill(ctx, 0, 0, r, '#b8733a', 0.3, -0.35);
  ctx.fill();
  ctx.strokeStyle = 'rgba(70,36,14,0.7)';
  ctx.lineWidth = 1;
  for (let k = 3; k < r; k += 2.2) {
    ctx.beginPath();
    ctx.arc(0, 0, k, 0, Math.PI * 2);
    ctx.stroke();
  }
  // 碍子
  circlePath(ctx, 0, 0, 4);
  ctx.fillStyle = '#d9d2c2';
  ctx.fill();
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  circlePath(ctx, 0, 0, 2);
  ctx.fillStyle = charge > 0.5 ? '#e8f6ff' : '#6a8aa0';
  ctx.fill();
}

// ---------- 作業台 ----------
function bench(level: number): HTMLCanvasElement {
  return sprite(48, 48, (ctx) => {
    // 天板
    ctx.beginPath();
    ctx.rect(-17, -12, 34, 24);
    ctx.lineWidth = 3;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.fillStyle = level >= 3 ? '#8a6a44' : '#7a5c3a';
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,24,10,0.45)';
    ctx.lineWidth = 0.8;
    for (const y of [-6, 0, 6]) {
      ctx.beginPath();
      ctx.moveTo(-16, y);
      ctx.lineTo(16, y + 0.5);
      ctx.stroke();
    }
    // 万力
    ctx.fillStyle = '#4a4e54';
    ctx.fillRect(10, -14, 8, 7);
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(10, -14, 8, 7);
    // 金づち
    ctx.save();
    ctx.translate(-6, 3);
    ctx.rotate(-0.5);
    ctx.fillStyle = '#6a4a2a';
    ctx.fillRect(-1, -1.2, 13, 2.4);
    ctx.fillStyle = '#3a3c40';
    ctx.fillRect(10, -3.6, 4, 7.2);
    ctx.restore();
    // スパナ
    ctx.save();
    ctx.translate(4, 6);
    ctx.rotate(0.3);
    ctx.fillStyle = '#9aa0a6';
    ctx.fillRect(-6, -1, 11, 2);
    ctx.beginPath();
    ctx.arc(6, 0, 2.6, 0.6, Math.PI * 2 - 0.6);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#9aa0a6';
    ctx.stroke();
    ctx.restore();
    // 釘の箱
    ctx.fillStyle = '#5a4a3a';
    ctx.fillRect(-15, -10, 7, 5);
    ctx.fillStyle = '#b8b0a0';
    for (let i = 0; i < 4; i++) ctx.fillRect(-14 + i * 1.6, -9, 0.8, 3);
    if (level >= 2) {
      // 予備の板
      ctx.fillStyle = '#9a7a52';
      ctx.fillRect(-16, 8, 14, 3);
      ctx.strokeStyle = OUT;
      ctx.lineWidth = 1;
      ctx.strokeRect(-16, 8, 14, 3);
    }
  });
}

export function structSprite(type: StructId, level: number, armed = true): HTMLCanvasElement {
  const key = `${type}:${level}:${armed ? 1 : 0}`;
  let c = cache.get(key);
  if (c) return c;
  switch (type) {
    case 'barricade':
      c = barricade(level);
      break;
    case 'turret':
      c = turretBase(level);
      break;
    case 'mine':
      c = mine(armed, level);
      break;
    case 'wire':
      c = wire(level);
      break;
    case 'flood':
      c = floodBase();
      break;
    case 'lantern':
      c = lanternPole();
      break;
    case 'hibuki':
      c = hibukiBase(level);
      break;
    case 'mortar':
      c = mortarBase(level);
      break;
    case 'tesla':
      c = teslaBase();
      break;
    case 'bench':
      c = bench(level);
      break;
  }
  cache.set(key, c);
  return c;
}

// ---------- コイン ----------
const coinCache = new Map<string, HTMLCanvasElement>();
export function coinSprite(tier: number): HTMLCanvasElement {
  const key = String(tier);
  let c = coinCache.get(key);
  if (c) return c;
  const r = tier === 0 ? 4.2 : tier === 1 ? 5.6 : 7.2;
  const base = tier === 0 ? '#c98a3a' : tier === 1 ? '#f2c14e' : '#ffe08a';
  c = sprite(r * 3, r * 3, (ctx) => {
    circlePath(ctx, 0, 0, r);
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#3a2408';
    ctx.stroke();
    ctx.fillStyle = domeFill(ctx, 0, 0, r, base, 0.45, -0.3);
    ctx.fill();
    ctx.strokeStyle = shade(base, -0.35);
    ctx.lineWidth = 0.8;
    circlePath(ctx, 0, 0, r * 0.62);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,240,0.7)';
    ellipsePath(ctx, -r * 0.35, -r * 0.35, r * 0.25, r * 0.15, -0.7);
    ctx.fill();
    if (tier === 2) {
      // 角穴（古銭風）
      ctx.fillStyle = '#3a2408';
      ctx.fillRect(-r * 0.2, -r * 0.2, r * 0.4, r * 0.4);
    }
  });
  coinCache.set(key, c);
  return c;
}

let healSpr: HTMLCanvasElement | null = null;
export function healSprite(): HTMLCanvasElement {
  if (healSpr) return healSpr;
  healSpr = sprite(28, 28, (ctx) => {
    ctx.beginPath();
    ctx.roundRect(-9, -7, 18, 14, 2);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.fillStyle = '#e8e2d4';
    ctx.fill();
    ctx.fillStyle = '#c0242c';
    ctx.fillRect(-1.8, -5, 3.6, 10);
    ctx.fillRect(-5, -1.8, 10, 3.6);
  });
  return healSpr;
}
