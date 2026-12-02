import { blobPath, circlePath, domeFill, ellipsePath, makeCanvas, seeded, shade, type Ctx } from '../canvas';
import type { PropKind } from '../../game/map';

const RES = 2;
const OUT = '#0e110c';

export interface EnvSprite {
  c: HTMLCanvasElement;
  shadow: HTMLCanvasElement;
  /** 世界単位の一辺（正方形）。描くときは中心に合わせる */
  w: number;
  h: number;
}

function sprite(w: number, h: number, draw: (ctx: Ctx) => void, shadowLift = 1): EnvSprite {
  const [c, ctx] = makeCanvas(w * RES, h * RES);
  ctx.scale(RES, RES);
  ctx.translate(w / 2, h / 2);
  draw(ctx);
  // 影: 縮小→拡大でぼかしたシルエット
  const q = 6;
  const [sm, sctx] = makeCanvas(Math.max(2, (w * RES) / q), Math.max(2, (h * RES) / q));
  sctx.drawImage(c, 0, 0, sm.width, sm.height);
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = `rgba(0,0,0,${0.42 * shadowLift})`;
  sctx.fillRect(0, 0, sm.width, sm.height);
  const [sh, shctx] = makeCanvas(w * RES, h * RES);
  shctx.imageSmoothingEnabled = true;
  shctx.imageSmoothingQuality = 'high';
  shctx.drawImage(sm, 0, 0, sh.width, sh.height);
  return { c, shadow: sh, w, h };
}

const TREE_PAL: [string, string, string][] = [
  ['#1e2b19', '#2e4423', '#4b6a33'],
  ['#1b2a1a', '#2a4226', '#44663a'],
  ['#18241a', '#26392a', '#3c5a3e'],
  ['#4a3d14', '#7a6520', '#b5962e'],
  ['#4a2a12', '#8a4a1a', '#c4702a'],
  ['#3e1512', '#7a2418', '#b83a22'],
];

function tree(variant: number): EnvSprite {
  const rnd = seeded(variant * 977 + 5);
  const [base, mid, light] = TREE_PAL[variant % TREE_PAL.length];
  const R = 50;
  return sprite(R * 2.4, R * 2.4, (ctx) => {
    blobPath(ctx, 0, 0, R * 0.98, 15, 0.12, rnd);
    ctx.lineWidth = 3;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.fillStyle = base;
    ctx.fill();
    // 茂みの塊
    const clumps = 9;
    for (let i = 0; i < clumps; i++) {
      const a = (i / clumps) * Math.PI * 2 + rnd() * 0.5;
      const d = R * (0.35 + rnd() * 0.25);
      const r = R * (0.3 + rnd() * 0.14);
      const x = Math.cos(a) * d;
      const y = Math.sin(a) * d;
      blobPath(ctx, x, y, r, 9, 0.18, rnd);
      ctx.fillStyle = domeFill(ctx, x, y, r, mid, 0.2, -0.45);
      ctx.fill();
    }
    blobPath(ctx, 0, 0, R * 0.42, 10, 0.2, rnd);
    ctx.fillStyle = domeFill(ctx, 0, 0, R * 0.42, mid, 0.28, -0.3);
    ctx.fill();
    // 葉の細かい模様
    for (let i = 0; i < 160; i++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * R * 0.9;
      const x = Math.cos(a) * d;
      const y = Math.sin(a) * d;
      ctx.fillStyle = rnd() < 0.5 ? shade(base, -0.25) : shade(light, -0.1);
      ctx.globalAlpha = 0.55;
      ellipsePath(ctx, x, y, 2.2 + rnd() * 1.8, 1.2 + rnd(), rnd() * 3);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 光の当たる側
    for (let i = 0; i < 6; i++) {
      const x = -R * 0.3 + (rnd() - 0.5) * R * 0.6;
      const y = -R * 0.3 + (rnd() - 0.5) * R * 0.6;
      blobPath(ctx, x, y, R * (0.1 + rnd() * 0.1), 7, 0.25, rnd);
      ctx.fillStyle = light;
      ctx.globalAlpha = 0.55;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  });
}

const PINE_PAL: [string, string, string][] = [
  ['#132219', '#1f3a2c', '#2f5440'],
  ['#14201e', '#1d3634', '#2c4e4a'],
  ['#18231a', '#25392a', '#38563c'],
];

function pine(variant: number): EnvSprite {
  const rnd = seeded(variant * 613 + 9);
  const [a, b, c] = PINE_PAL[variant % PINE_PAL.length];
  const R = 46;
  return sprite(R * 2.4, R * 2.4, (ctx) => {
    const layer = (r: number, spikes: number, col: string, rot: number, outline: boolean): void => {
      ctx.beginPath();
      for (let i = 0; i <= spikes * 2; i++) {
        const ang = rot + (i / (spikes * 2)) * Math.PI * 2;
        const rr = i % 2 === 0 ? r : r * (0.62 + rnd() * 0.1);
        const x = Math.cos(ang) * rr;
        const y = Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      if (outline) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = OUT;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
      ctx.fillStyle = domeFill(ctx, 0, 0, r, col, 0.15, -0.4);
      ctx.fill();
    };
    layer(R, 13, a, rnd() * 3, true);
    layer(R * 0.74, 11, b, rnd() * 3, false);
    layer(R * 0.48, 9, c, rnd() * 3, false);
    layer(R * 0.24, 7, shade(c, 0.15), rnd() * 3, false);
    // 枝の筋
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + rnd() * 0.2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * 4, Math.sin(ang) * 4);
      ctx.lineTo(Math.cos(ang) * R * 0.85, Math.sin(ang) * R * 0.85);
      ctx.stroke();
    }
  });
}

function rock(variant: number): EnvSprite {
  const rnd = seeded(variant * 389 + 21);
  const R = 20;
  const col = ['#5d5a55', '#66625a', '#54524f', '#6b665e', '#5a5650'][variant % 5];
  return sprite(R * 2.6, R * 2.6, (ctx) => {
    blobPath(ctx, 0, 0, R, 9, 0.2, rnd, rnd() * 6);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.fillStyle = domeFill(ctx, 0, 0, R, col, 0.28, -0.45);
    ctx.fill();
    // 面
    ctx.fillStyle = 'rgba(255,250,240,0.08)';
    blobPath(ctx, -R * 0.25, -R * 0.25, R * 0.5, 6, 0.3, rnd);
    ctx.fill();
    // ひび
    ctx.strokeStyle = 'rgba(20,18,16,0.6)';
    ctx.lineWidth = 0.9;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      let x = (rnd() - 0.5) * R;
      let y = (rnd() - 0.5) * R;
      ctx.moveTo(x, y);
      for (let k = 0; k < 3; k++) {
        x += (rnd() - 0.5) * 9;
        y += (rnd() - 0.5) * 9;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // 苔
    if (variant % 2 === 0) {
      for (let i = 0; i < 10; i++) {
        ctx.fillStyle = rnd() < 0.5 ? 'rgba(70,96,40,0.7)' : 'rgba(96,120,50,0.6)';
        circlePath(ctx, R * 0.2 + (rnd() - 0.5) * R, R * 0.3 + (rnd() - 0.5) * R * 0.6, 1.5 + rnd() * 2.5);
        ctx.fill();
      }
    }
  });
}

function bush(variant: number): EnvSprite {
  const rnd = seeded(variant * 151 + 33);
  const R = 26;
  const col = ['#22341f', '#2a3a22', '#1f3024'][variant % 3];
  return sprite(R * 2.4, R * 2.4, (ctx) => {
    for (let i = 0; i < 6; i++) {
      const a = rnd() * Math.PI * 2;
      const d = rnd() * R * 0.45;
      const r = R * (0.38 + rnd() * 0.2);
      blobPath(ctx, Math.cos(a) * d, Math.sin(a) * d, r, 8, 0.2, rnd);
      ctx.lineWidth = 2;
      ctx.strokeStyle = OUT;
      ctx.stroke();
    }
    for (let i = 0; i < 6; i++) {
      const a = rnd() * Math.PI * 2;
      const d = rnd() * R * 0.45;
      const r = R * (0.36 + rnd() * 0.2);
      const x = Math.cos(a) * d;
      const y = Math.sin(a) * d;
      blobPath(ctx, x, y, r, 8, 0.2, rnd);
      ctx.fillStyle = domeFill(ctx, x, y, r, col, 0.25, -0.4);
      ctx.fill();
    }
    if (variant === 1) {
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = '#7a1e22';
        circlePath(ctx, (rnd() - 0.5) * R, (rnd() - 0.5) * R, 1.6);
        ctx.fill();
      }
    }
  }, 0.6);
}

function stump(variant: number): EnvSprite {
  const rnd = seeded(variant * 71 + 3);
  const R = 13;
  return sprite(R * 2.8, R * 2.8, (ctx) => {
    // 根
    ctx.strokeStyle = '#3a2a1c';
    ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      const a = rnd() * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * R * 0.6, Math.sin(a) * R * 0.6);
      ctx.lineTo(Math.cos(a) * R * 1.3, Math.sin(a) * R * 1.3);
      ctx.stroke();
    }
    circlePath(ctx, 0, 0, R);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.fillStyle = '#4a3624';
    ctx.fill();
    circlePath(ctx, 0, 0, R * 0.8);
    ctx.fillStyle = '#9a7a52';
    ctx.fill();
    ctx.strokeStyle = 'rgba(80,56,32,0.8)';
    ctx.lineWidth = 0.8;
    for (let r = R * 0.2; r < R * 0.8; r += R * 0.16) {
      circlePath(ctx, 0.5, 0.5, r);
      ctx.stroke();
    }
  });
}

function tent(variant: number): EnvSprite {
  const rnd = seeded(variant * 401 + 77);
  const col = ['#c0602c', '#2f5f8a', '#56703a'][variant % 3];
  const W = 74;
  const H = 66;
  return sprite(100, 100, (ctx) => {
    // 張り綱
    ctx.strokeStyle = 'rgba(200,190,170,0.5)';
    ctx.lineWidth = 0.8;
    for (const [x, y] of [
      [-W / 2, -H / 2],
      [W / 2, -H / 2],
      [-W / 2, H / 2],
      [W / 2, H / 2],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x * 0.9, y * 0.9);
      ctx.lineTo(x * 1.28, y * 1.28);
      ctx.stroke();
      ctx.fillStyle = '#8a8070';
      circlePath(ctx, x * 1.28, y * 1.28, 1.2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.rect(-W / 2, -H / 2, W, H);
    ctx.lineWidth = 3;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    // 日の当たる面と陰の面
    const gl = ctx.createLinearGradient(0, -H / 2, 0, 0);
    gl.addColorStop(0, shade(col, -0.05));
    gl.addColorStop(1, shade(col, 0.18));
    ctx.fillStyle = gl;
    ctx.fillRect(-W / 2, -H / 2, W, H / 2);
    const gd = ctx.createLinearGradient(0, 0, 0, H / 2);
    gd.addColorStop(0, shade(col, -0.25));
    gd.addColorStop(1, shade(col, -0.5));
    ctx.fillStyle = gd;
    ctx.fillRect(-W / 2, 0, W, H / 2);
    // 棟
    ctx.strokeStyle = shade(col, -0.6);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-W / 2, 0);
    ctx.lineTo(W / 2, 0);
    ctx.stroke();
    // 縫い目
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 0.8;
    for (let i = 1; i < 4; i++) {
      const x = -W / 2 + (W / 4) * i;
      ctx.beginPath();
      ctx.moveTo(x, -H / 2);
      ctx.lineTo(x, H / 2);
      ctx.stroke();
    }
    // 入口が裂けている
    ctx.fillStyle = '#120e0c';
    ctx.beginPath();
    ctx.moveTo(W / 2, -6);
    ctx.lineTo(W / 2 - 14, 0);
    ctx.lineTo(W / 2, 8);
    ctx.closePath();
    ctx.fill();
    // 汚れ・血
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = rnd() < 0.4 ? 'rgba(80,12,14,0.55)' : 'rgba(30,24,18,0.35)';
      ellipsePath(ctx, (rnd() - 0.5) * W * 0.8, (rnd() - 0.5) * H * 0.8, 3 + rnd() * 5, 2 + rnd() * 3, rnd() * 3);
      ctx.fill();
    }
  });
}

function car(variant: number): EnvSprite {
  const rnd = seeded(variant * 199 + 41);
  const body = ['#6d7a80', '#7f3a30', '#bdb6a4'][variant % 3];
  const W = 68;
  const L = 150;
  return sprite(110, 190, (ctx) => {
    const r = 14;
    const rr = (x: number, y: number, w: number, h: number, rad: number): void => {
      ctx.beginPath();
      ctx.moveTo(x + rad, y);
      ctx.arcTo(x + w, y, x + w, y + h, rad);
      ctx.arcTo(x + w, y + h, x, y + h, rad);
      ctx.arcTo(x, y + h, x, y, rad);
      ctx.arcTo(x, y, x + w, y, rad);
      ctx.closePath();
    };
    // タイヤ
    ctx.fillStyle = '#111';
    for (const [x, y] of [
      [-W / 2 - 3, -L / 2 + 22],
      [W / 2 - 5, -L / 2 + 22],
      [-W / 2 - 3, L / 2 - 42],
      [W / 2 - 5, L / 2 - 42],
    ]) {
      ctx.fillRect(x, y, 8, 22);
    }
    rr(-W / 2, -L / 2, W, L, r);
    ctx.lineWidth = 3;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    const g = ctx.createLinearGradient(-W / 2, 0, W / 2, 0);
    g.addColorStop(0, shade(body, -0.35));
    g.addColorStop(0.3, shade(body, 0.1));
    g.addColorStop(0.7, shade(body, 0.0));
    g.addColorStop(1, shade(body, -0.4));
    ctx.fillStyle = g;
    ctx.fill();
    // フロントガラス・リアガラス
    ctx.fillStyle = '#1c2a33';
    ctx.beginPath();
    ctx.moveTo(-W / 2 + 7, -L / 2 + 40);
    ctx.lineTo(W / 2 - 7, -L / 2 + 40);
    ctx.lineTo(W / 2 - 11, -L / 2 + 60);
    ctx.lineTo(-W / 2 + 11, -L / 2 + 60);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-W / 2 + 10, L / 2 - 46);
    ctx.lineTo(W / 2 - 10, L / 2 - 46);
    ctx.lineTo(W / 2 - 7, L / 2 - 30);
    ctx.lineTo(-W / 2 + 7, L / 2 - 30);
    ctx.closePath();
    ctx.fill();
    // ガラスのひび
    ctx.strokeStyle = 'rgba(200,220,230,0.5)';
    ctx.lineWidth = 0.7;
    const hx = 6;
    const hy = -L / 2 + 50;
    for (let i = 0; i < 7; i++) {
      const a = rnd() * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx + Math.cos(a) * 14, hy + Math.sin(a) * 8);
      ctx.stroke();
    }
    // 屋根
    rr(-W / 2 + 9, -L / 2 + 60, W - 18, L - 106, 6);
    ctx.fillStyle = shade(body, 0.12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // ボンネットの線
    ctx.beginPath();
    ctx.moveTo(-W / 2 + 8, -L / 2 + 8);
    ctx.lineTo(-W / 2 + 12, -L / 2 + 38);
    ctx.moveTo(W / 2 - 8, -L / 2 + 8);
    ctx.lineTo(W / 2 - 12, -L / 2 + 38);
    ctx.stroke();
    // ライト
    ctx.fillStyle = '#d8d0a0';
    ctx.fillRect(-W / 2 + 6, -L / 2 + 2, 12, 4);
    ctx.fillRect(W / 2 - 18, -L / 2 + 2, 12, 4);
    ctx.fillStyle = '#7a1c1c';
    ctx.fillRect(-W / 2 + 6, L / 2 - 6, 12, 4);
    ctx.fillRect(W / 2 - 18, L / 2 - 6, 12, 4);
    // ミラー
    ctx.fillStyle = shade(body, -0.3);
    ctx.fillRect(-W / 2 - 5, -L / 2 + 54, 5, 7);
    ctx.fillRect(W / 2, -L / 2 + 54, 5, 7);
    // さび
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(110,60,30,0.55)' : 'rgba(60,40,26,0.4)';
      ellipsePath(ctx, (rnd() - 0.5) * W * 0.9, (rnd() - 0.5) * L * 0.9, 2 + rnd() * 5, 1.5 + rnd() * 3, rnd() * 3);
      ctx.fill();
    }
    // 落ち葉
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = rnd() < 0.5 ? '#7a4a1e' : '#5a3a1a';
      ellipsePath(ctx, (rnd() - 0.5) * W * 0.6, -L / 2 + 64 + rnd() * 40, 2.4, 1.2, rnd() * 3);
      ctx.fill();
    }
  });
}

function cabin(variant: number): EnvSprite {
  const rnd = seeded(variant * 271 + 59);
  const W = 200;
  const H = 160;
  const roof = ['#4e3e32', '#3e3a38', '#5a3a2c'][variant % 3];
  return sprite(W + 20, H + 20, (ctx) => {
    ctx.beginPath();
    ctx.rect(-W / 2, -H / 2, W, H);
    ctx.lineWidth = 4;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    // 切妻屋根: 上半分は明るく下半分は暗い
    const rows = 9;
    for (let half = 0; half < 2; half++) {
      const y0 = half === 0 ? -H / 2 : 0;
      const base = half === 0 ? shade(roof, 0.12) : shade(roof, -0.3);
      ctx.fillStyle = base;
      ctx.fillRect(-W / 2, y0, W, H / 2);
      // 瓦（板）の段
      for (let r = 0; r < rows; r++) {
        const y = y0 + (r / rows) * (H / 2);
        const off = (r % 2) * 10;
        for (let x = -W / 2 - off; x < W / 2; x += 20) {
          ctx.fillStyle = shade(base, (rnd() - 0.5) * 0.12);
          ctx.fillRect(x + 1, y + 1, 18, H / 2 / rows - 1.5);
        }
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-W / 2, y);
        ctx.lineTo(W / 2, y);
        ctx.stroke();
      }
    }
    // 棟木
    ctx.fillStyle = shade(roof, -0.5);
    ctx.fillRect(-W / 2, -3, W, 6);
    // 煙突
    ctx.fillStyle = '#5c5650';
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.rect(W / 2 - 46, -H / 2 + 18, 20, 20);
    ctx.stroke();
    ctx.fill();
    ctx.fillStyle = '#1a1816';
    ctx.fillRect(W / 2 - 42, -H / 2 + 22, 12, 12);
    // 苔と落ち葉
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(70,90,40,0.45)' : 'rgba(120,70,30,0.5)';
      ellipsePath(ctx, (rnd() - 0.5) * W, (rnd() - 0.5) * H, 2 + rnd() * 4, 1 + rnd() * 2, rnd() * 3);
      ctx.fill();
    }
    // 屋根の穴
    ctx.fillStyle = '#0b0908';
    blobPath(ctx, -W * 0.22, H * 0.18, 12, 7, 0.35, rnd);
    ctx.fill();
  });
}

function table(): EnvSprite {
  return sprite(90, 70, (ctx) => {
    const plank = (x: number, y: number, w: number, h: number, col: string): void => {
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.lineWidth = 2;
      ctx.strokeStyle = OUT;
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 0.8;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(x, y + (h / 4) * i);
        ctx.lineTo(x + w, y + (h / 4) * i);
        ctx.stroke();
      }
    };
    plank(-38, -27, 76, 8, '#6a5038');
    plank(-38, 19, 76, 8, '#6a5038');
    plank(-36, -14, 72, 28, '#7d5e40');
  });
}

function logBench(variant: number): EnvSprite {
  const rnd = seeded(variant * 31 + 1);
  return sprite(76, 30, (ctx) => {
    ctx.beginPath();
    ctx.roundRect(-32, -8, 64, 16, 8);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    const g = ctx.createLinearGradient(0, -8, 0, 8);
    g.addColorStop(0, '#6a4a30');
    g.addColorStop(0.4, '#5a3e28');
    g.addColorStop(1, '#3a2718');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,12,8,0.5)';
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 10; i++) {
      const x = -28 + rnd() * 56;
      ctx.beginPath();
      ctx.moveTo(x, -6);
      ctx.lineTo(x + (rnd() - 0.5) * 6, 6);
      ctx.stroke();
    }
    for (const x of [-32, 32]) {
      ctx.fillStyle = '#a88660';
      ellipsePath(ctx, x, 0, 3, 7.5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(90,60,30,0.8)';
      ellipsePath(ctx, x, 0, 1.5, 4);
      ctx.stroke();
    }
  }, 0.7);
}

function crate(variant: number): EnvSprite {
  const col = variant === 0 ? '#7a5c3a' : '#6a5032';
  return sprite(46, 46, (ctx) => {
    ctx.beginPath();
    ctx.rect(-17, -17, 34, 34);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = shade(col, -0.4);
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(-17, -17 + i * 8.5);
      ctx.lineTo(17, -17 + i * 8.5);
      ctx.stroke();
    }
    ctx.lineWidth = 3;
    ctx.strokeStyle = shade(col, -0.2);
    ctx.beginPath();
    ctx.moveTo(-15, -15);
    ctx.lineTo(15, 15);
    ctx.stroke();
    ctx.strokeStyle = shade(col, 0.2);
    ctx.lineWidth = 2;
    ctx.strokeRect(-15.5, -15.5, 31, 31);
  });
}

function lamppost(): EnvSprite {
  return sprite(40, 40, (ctx) => {
    circlePath(ctx, 0, 0, 6);
    ctx.lineWidth = 2;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.fillStyle = '#3a3e42';
    ctx.fill();
    ctx.fillStyle = '#4a5056';
    ctx.fillRect(0, -2, 14, 4);
    ctx.fillStyle = '#2a2e30';
    ellipsePath(ctx, 15, 0, 5, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(200,210,190,0.35)';
    ellipsePath(ctx, 15, 0, 3, 2.4);
    ctx.fill();
  });
}

function sign(): EnvSprite {
  return sprite(120, 70, (ctx) => {
    // 支柱
    ctx.fillStyle = '#4a3624';
    ctx.fillRect(-44, -4, 6, 30);
    ctx.fillRect(38, -4, 6, 30);
    // 板
    ctx.beginPath();
    ctx.rect(-54, -26, 108, 30);
    ctx.lineWidth = 3;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    const g = ctx.createLinearGradient(0, -26, 0, 4);
    g.addColorStop(0, '#8a6a46');
    g.addColorStop(1, '#6a4e32');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.2)';
    ctx.lineWidth = 0.8;
    for (let i = 1; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(-54, -26 + i * 10);
      ctx.lineTo(54, -26 + i * 10);
      ctx.stroke();
    }
    ctx.fillStyle = '#f0e6d0';
    ctx.font = '700 13px "Zen Kaku Gothic New", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('灯ノ森キャンプ場', 0, -11);
    // 爪痕
    ctx.strokeStyle = 'rgba(30,10,8,0.75)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(14 + i * 5, -24);
      ctx.lineTo(24 + i * 5, 0);
      ctx.stroke();
    }
  });
}

const cache = new Map<string, EnvSprite>();

export function envSprite(kind: PropKind, variant: number): EnvSprite {
  const key = `${kind}:${variant}`;
  let s = cache.get(key);
  if (s) return s;
  switch (kind) {
    case 'tree':
      s = tree(variant);
      break;
    case 'pine':
      s = pine(variant % 3);
      break;
    case 'rock':
      s = rock(variant);
      break;
    case 'bush':
      s = bush(variant);
      break;
    case 'stump':
      s = stump(variant);
      break;
    case 'tent':
      s = tent(variant);
      break;
    case 'car':
      s = car(variant);
      break;
    case 'cabin':
      s = cabin(variant);
      break;
    case 'table':
      s = table();
      break;
    case 'log':
      s = logBench(variant);
      break;
    case 'crate':
      s = crate(variant);
      break;
    case 'lamppost':
      s = lamppost();
      break;
    case 'sign':
      s = sign();
      break;
  }
  cache.set(key, s);
  return s;
}

/** 小道具の「基準サイズ」（スプライトの R）。描画時の拡大率に使う */
export function envBaseSize(kind: PropKind): number {
  switch (kind) {
    case 'tree':
      return 50;
    case 'pine':
      return 46;
    case 'rock':
      return 20;
    case 'bush':
      return 26;
    case 'stump':
      return 13;
    default:
      return 0;
  }
}
