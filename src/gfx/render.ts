import { clamp, damp, lerp, noise1 } from '../core/math';
import { fx } from '../core/rng';
import { CELL, CX, CY, FIRE_RADIUS } from '../game/constants';
import { MORTAR_MIN, STRUCTS, isBossKind, structReach, type StructId } from '../game/defs';
import { TENDRIL_W, tendrilLen } from '../game/bosses';
import type { Zombie } from '../game/entities';
import type { World } from '../game/world';
import { COLD_R } from '../game/weather';
import { WEAPONS } from '../game/weapons';
import type { Camera } from './camera';
import { makeCanvas, type Ctx, type RGB } from './canvas';
import type { Decals } from './decals';
import type { Ground } from './ground';
import type { Juice } from './juice';
import type { Lighting } from './lighting';
import type { Particles } from './particles';
import { envBaseSize, envSprite } from './sprites/env';
import { LOOKS, drawPlayerBody } from './sprites/player';
import { bonfireBase, coinSprite, drawFloodHead, drawHibukiHead, drawLantern, drawMortarHead, drawTeslaHead, drawTurretHead, healSprite, structSprite } from './sprites/props';
import { shieldSprite, zombieSprite } from './sprites/zombies';

export interface BuildGhost {
  type: StructId;
  cx: number;
  cy: number;
  ok: boolean;
}

const AMBIENT: Record<string, RGB> = {
  clear: { r: 46, g: 54, b: 88 },
  fog: { r: 62, g: 68, b: 84 },
  rain: { r: 36, g: 42, b: 64 },
  fullmoon: { r: 70, g: 82, b: 118 },
  quiet: { r: 40, g: 48, b: 80 },
  horde: { r: 42, g: 46, b: 76 },
  bloodmoon: { r: 78, g: 30, b: 34 },
  storm: { r: 30, g: 36, b: 58 },
  wind: { r: 42, g: 50, b: 80 },
  snow: { r: 86, g: 96, b: 128 },
  fireflies: { r: 36, g: 54, b: 64 },
};
const DAY: RGB = { r: 255, g: 248, b: 236 };
const DUSK: RGB = { r: 196, g: 120, b: 112 };

/** 冷えたときの画面の縁（霜） */
function makeFrost(W: number, H: number): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(W, H);
  const r = Math.hypot(W, H) / 2;
  const g = ctx.createRadialGradient(W / 2, H / 2, r * 0.55, W / 2, H / 2, r * 1.02);
  g.addColorStop(0, 'rgba(200,225,255,0)');
  g.addColorStop(0.65, 'rgba(190,215,250,0.14)');
  g.addColorStop(1, 'rgba(225,240,255,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // 縁にだけ、細かい氷の粒と短い筋
  const s = Math.max(W, H) / 1600;
  const band = 70 * s;
  const edgePoint = (): [number, number] => {
    const e = Math.floor(Math.random() * 4);
    const d = Math.pow(Math.random(), 2) * band;
    if (e === 0) return [d, Math.random() * H];
    if (e === 1) return [W - d, Math.random() * H];
    if (e === 2) return [Math.random() * W, d];
    return [Math.random() * W, H - d];
  };
  ctx.fillStyle = 'rgba(240,248,255,0.5)';
  for (let i = 0; i < 900; i++) {
    const [x, y] = edgePoint();
    ctx.fillRect(x, y, (0.8 + Math.random() * 1.6) * s, (0.8 + Math.random() * 1.6) * s);
  }
  ctx.strokeStyle = 'rgba(235,245,255,0.28)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 140; i++) {
    const [x, y] = edgePoint();
    const a = Math.random() * Math.PI * 2;
    const len = (5 + Math.random() * 14) * s;
    ctx.lineWidth = (0.6 + Math.random() * 0.8) * s;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.moveTo(x + Math.cos(a) * len * 0.5, y + Math.sin(a) * len * 0.5);
    ctx.lineTo(x + Math.cos(a + 0.7) * len * 0.9, y + Math.sin(a + 0.7) * len * 0.9);
    ctx.stroke();
  }
  return c;
}

function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  return { r: lerp(a.r, b.r, t), g: lerp(a.g, b.g, t), b: lerp(a.b, b.b, t) };
}

export class Renderer {
  readonly ctx: Ctx;
  darkness = 0;
  /** タイトル画面などで外周を暗くする */
  ghost: BuildGhost | null = null;
  selected: import('../game/entities').Structure | null = null;
  showBuildRadius = false;
  time = 0;
  /** 直前のフレームの経過時間（描画中の発生量を時間で決めるため） */
  frameDt = 0;
  devW = 1;
  devH = 1;
  private shadow: HTMLCanvasElement;
  private vignette: HTMLCanvasElement | null = null;
  private grainPat: CanvasPattern | null = null;
  private grain: HTMLCanvasElement;
  private fogTex: HTMLCanvasElement;
  private rain: { x: number; y: number; l: number; s: number }[] = [];
  private snow: { x: number; y: number; s: number; r: number; ph: number }[] = [];
  private leaves: { x: number; y: number; s: number; rot: number; vr: number; size: number; tone: number; ph: number }[] = [];
  private flies: { x: number; y: number; ph: number; sp: number }[] = [];
  private frost: HTMLCanvasElement | null = null;
  grainOn = true;
  /** 照準カーソル（ワールド座標） */
  cursor: { x: number; y: number } | null = null;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly cam: Camera,
    readonly lighting: Lighting,
    public ground: Ground,
    readonly decals: Decals,
    readonly particles: Particles,
    readonly juice: Juice,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('canvas 2d が使えません');
    this.ctx = ctx;
    // 影
    const [sc, sctx] = makeCanvas(64, 64);
    const g = sctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.3)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    sctx.fillStyle = g;
    sctx.fillRect(0, 0, 64, 64);
    this.shadow = sc;
    // フィルムグレイン
    const [gc, gctx] = makeCanvas(256, 256);
    const img = gctx.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 128 + (Math.random() - 0.5) * 120;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    gctx.putImageData(img, 0, 0);
    this.grain = gc;
    // 霧
    const [fc, fctx] = makeCanvas(512, 512);
    for (let i = 0; i < 40; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = 60 + Math.random() * 120;
      for (const [ox, oy] of [
        [0, 0],
        [512, 0],
        [-512, 0],
        [0, 512],
        [0, -512],
      ]) {
        const gg = fctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        gg.addColorStop(0, 'rgba(200,205,215,0.22)');
        gg.addColorStop(1, 'rgba(200,205,215,0)');
        fctx.fillStyle = gg;
        fctx.fillRect(0, 0, 512, 512);
      }
    }
    this.fogTex = fc;
  }

  private sizeKey = '';

  resize(cssW: number, cssH: number, dpr: number): void {
    // 大きさも倍率も同じなら作り直さない（設定のつまみを動かすたびに、雨や雪が配り直されないように）
    const key = `${cssW}x${cssH}@${dpr}`;
    if (key === this.sizeKey) return;
    this.sizeKey = key;
    this.devW = Math.round(cssW * dpr);
    this.devH = Math.round(cssH * dpr);
    this.canvas.width = this.devW;
    this.canvas.height = this.devH;
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    this.cam.setScreen(cssW, cssH, dpr);
    // ビネット
    const [vc, vctx] = makeCanvas(this.devW, this.devH);
    const r = Math.hypot(this.devW, this.devH) / 2;
    const g = vctx.createRadialGradient(this.devW / 2, this.devH / 2, r * 0.45, this.devW / 2, this.devH / 2, r * 1.05);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.75)');
    vctx.fillStyle = g;
    vctx.fillRect(0, 0, this.devW, this.devH);
    this.vignette = vc;
    this.rain = [];
    this.snow = [];
    this.leaves = [];
    this.frost = makeFrost(this.devW, this.devH);
  }

  private ambient(w: World): RGB {
    const night = AMBIENT[w.weather] ?? AMBIENT.clear;
    const d = this.darkness;
    if (d < 0.5) return lerpRgb(DAY, DUSK, d * 2);
    return lerpRgb(DUSK, night, (d - 0.5) * 2);
  }

  render(w: World, alpha: number, dt: number): void {
    this.time += dt;
    this.frameDt = dt;
    const ctx = this.ctx;
    const cam = this.cam;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#0b0d0a';
    ctx.fillRect(0, 0, this.devW, this.devH);
    cam.apply(ctx);
    const b = cam.bounds(60);
    const lerpPos = (o: { x: number; y: number; px: number; py: number }): [number, number] => [
      o.px + (o.x - o.px) * alpha,
      o.py + (o.y - o.py) * alpha,
    ];

    this.ground.draw(ctx, b.x0, b.y0, b.x1, b.y1, 2);
    // 雪の夜は、地面がうっすら白くなる
    if (w.weather === 'snow' && this.darkness > 0.05) {
      ctx.globalAlpha = Math.min(1, this.darkness * 1.4) * 0.3;
      ctx.fillStyle = '#e6edf7';
      ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      ctx.globalAlpha = 1;
    }
    this.decals.draw(ctx, b.x0, b.y0, b.x1, b.y1);

    // 酸だまり
    for (const pd of w.puddles) {
      const k = 1 - pd.t / pd.life;
      ctx.globalAlpha = Math.min(1, k * 2) * 0.45;
      ctx.fillStyle = '#7fae2a';
      ctx.beginPath();
      ctx.ellipse(pd.x, pd.y, pd.r, pd.r * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 建設範囲
    if (this.showBuildRadius) {
      ctx.save();
      ctx.setLineDash([14, 10]);
      ctx.lineDashOffset = -this.time * 20;
      ctx.strokeStyle = 'rgba(255,214,150,0.45)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(CX, CY, w.buildRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 小道具の影（昼ほど濃い）
    const props = w.map.props;
    const shadowA = 0.25 + (1 - this.darkness) * 0.75;
    ctx.globalAlpha = shadowA;
    for (const pr of props) {
      if (pr.x + 200 < b.x0 || pr.x - 200 > b.x1 || pr.y + 200 < b.y0 || pr.y - 200 > b.y1) continue;
      const sp = envSprite(pr.kind, pr.variant);
      const base = envBaseSize(pr.kind);
      const s = base ? pr.size / base : 1;
      const off = pr.tall ? 14 : 4;
      ctx.save();
      ctx.translate(pr.x + off, pr.y + off * 1.3);
      ctx.rotate(pr.rot);
      ctx.drawImage(sp.shadow, (-sp.w / 2) * s, (-sp.h / 2) * s, sp.w * s, sp.h * s);
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // 低い小道具
    for (const pr of props) {
      if (pr.tall) continue;
      if (pr.x + 120 < b.x0 || pr.x - 120 > b.x1 || pr.y + 120 < b.y0 || pr.y - 120 > b.y1) continue;
      this.drawProp(ctx, pr);
    }

    // 篝火の土台
    const fb = bonfireBase();
    ctx.drawImage(fb, CX - 55, CY - 55, 110, 110);

    // 施設
    for (const s of w.structs) {
      if (s.x + 60 < b.x0 || s.x - 60 > b.x1 || s.y + 60 < b.y0 || s.y - 60 > b.y1) continue;
      this.drawStruct(ctx, w, s);
    }

    // 死体
    for (const c of w.corpses) {
      if (!c.sprite) continue;
      const k = c.t < c.life - 2 ? 1 : Math.max(0, (c.life - c.t) / 2);
      ctx.globalAlpha = k;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.angle + Math.PI);
      const s = c.size * c.scale;
      ctx.drawImage(c.sprite, -s / 2, -s / 2, s, s);
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // 影（動くもの）
    ctx.globalAlpha = 0.85;
    for (const z of w.zombies) {
      if (z.x < b.x0 || z.x > b.x1 || z.y < b.y0 || z.y > b.y1) continue;
      const [x, y] = lerpPos(z);
      const r = z.r * 1.25;
      ctx.drawImage(this.shadow, x - r + 2, y - r * 0.8 + 4, r * 2, r * 1.7);
    }
    {
      const [x, y] = lerpPos(w.player);
      ctx.drawImage(this.shadow, x - 16 + 2, y - 13 + 4, 32, 27);
    }
    ctx.globalAlpha = 1;

    // コイン・回復
    for (const c of w.coins) {
      const [x, y] = lerpPos(c);
      if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
      const tier = c.value >= 25 ? 2 : c.value >= 5 ? 1 : 0;
      const spr = coinSprite(tier);
      const sz = spr.width / 2;
      const sx = Math.abs(Math.cos(c.spin + this.time * 6)) * 0.7 + 0.3;
      ctx.globalAlpha = 0.5;
      ctx.drawImage(this.shadow, x - sz * 0.4, y - sz * 0.2, sz * 0.8, sz * 0.5);
      ctx.globalAlpha = 1;
      ctx.drawImage(spr, x - (sz * sx) / 2, y - sz / 2 - c.z, sz * sx, sz);
    }
    for (const h of w.heals) {
      const bob = Math.sin(this.time * 4 + h.x) * 2;
      ctx.drawImage(healSprite(), h.x - 14, h.y - 14 - h.z + bob, 28, 28);
    }

    // ゾンビ
    for (const z of w.zombies) {
      if (z.x + 80 < b.x0 || z.x - 80 > b.x1 || z.y + 80 < b.y0 || z.y - 80 > b.y1) continue;
      const [x, y] = lerpPos(z);
      const frame = Math.floor(z.anim) & 3;
      const spr = zombieSprite(z.kind, z.variant, frame);
      let size = spr.size * (z.elite === 2 ? 1.12 : 1);
      if (z.kind === 'bloater' && z.windup > 0) size *= 1 + z.windup * 0.5 + Math.sin(z.windup * 40) * 0.04;
      if (z.kind === 'nushi' && z.state === 3) size *= 1 + Math.min(1, z.stateT / 0.8) * 0.12;
      if (z.kind === 'ooguchi' && z.state === 3) size *= 1 + Math.min(1, z.stateT / 0.7) * 0.08;
      if (z.kind === 'screamer' && z.windup > 0) size *= 1 + Math.sin(z.windup * 50) * 0.03;
      const lunge = z.lunge * 6;
      let jx = 0;
      let jy = 0;
      // 群体の溜め: 震える
      if ((z.kind === 'guntai' || z.kind === 'bunshin') && z.state === 1) {
        jx = fx.range(-2, 2);
        jy = fx.range(-2, 2);
      }
      ctx.save();
      ctx.translate(x + Math.cos(z.angle) * lunge + jx, y + Math.sin(z.angle) * lunge + jy);
      ctx.rotate(z.angle);
      ctx.globalAlpha = Math.min(1, z.spawnT * 1.5);
      const img = z.flash > 0 ? spr.flash : spr.c;
      ctx.drawImage(img, -size / 2, -size / 2, size, size);
      if (z.kind === 'ooguchi') this.drawMouth(ctx, z, size / spr.size);
      if (z.kind === 'shield' && z.shieldHp > 0) {
        const sc = size / spr.size;
        const sh = shieldSprite(z.shieldHp < z.shieldMax * 0.5 ? 1 : 0);
        const px = (z.r / sc + 2) * sc;
        ctx.drawImage(sh, px - 8 * sc, -23 * sc, 16 * sc, 46 * sc);
        if (z.shieldFlash > 0) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.5;
          ctx.drawImage(sh, px - 8 * sc, -23 * sc, 16 * sc, 46 * sc);
          ctx.globalCompositeOperation = 'source-over';
        }
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // プレイヤー
    this.drawPlayer(ctx, w, alpha);

    // グレネード・酸
    for (const g of w.grenades) {
      const k = Math.min(1, g.t / g.dur);
      const h = Math.sin(k * Math.PI) * (g.shell ? 170 : g.thrown ? 60 : 26);
      if (g.shell) {
        // 迫撃砲の落ちる所
        ctx.globalAlpha = 0.2 + k * 0.5;
        ctx.strokeStyle = '#ffb070';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(g.tx, g.ty, g.radius * (0.4 + k * 0.6), 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.globalAlpha = 0.5;
      ctx.drawImage(this.shadow, g.x - 6, g.y - 4, 12, 8);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#2f3527';
      ctx.beginPath();
      ctx.arc(g.x, g.y - h, g.shell ? 5.5 : g.thrown ? 4.5 : 4, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const a of w.acids) {
      const k = Math.min(1, a.t / a.dur);
      const h = Math.sin(k * Math.PI) * (a.big ? 90 : 50);
      if (a.big) {
        // 落ちる所の印
        ctx.globalAlpha = 0.25 + k * 0.45;
        ctx.strokeStyle = '#b8ff4a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(a.tx, a.ty, 56 * (0.55 + k * 0.45), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.5;
      ctx.drawImage(this.shadow, a.x - 7, a.y - 5, 14, 10);
      ctx.globalAlpha = 1;
      ctx.fillStyle = a.rock ? '#6a645c' : '#8fd12e';
      ctx.beginPath();
      ctx.arc(a.x, a.y - h, a.rock ? 9 : a.big ? 8 : 5, 0, Math.PI * 2);
      ctx.fill();
    }

    this.particles.drawLit(ctx, b.x0, b.y0, b.x1, b.y1);

    // 霧（照らされたところだけ白く浮かぶ）
    if (w.weather === 'fog' && this.darkness > 0.3) {
      ctx.save();
      ctx.globalAlpha = 0.9 * this.darkness;
      const off = (this.time * 12) % 512;
      for (let x = Math.floor(b.x0 / 512) * 512 - 512; x < b.x1 + 512; x += 512)
        for (let y = Math.floor(b.y0 / 512) * 512 - 512; y < b.y1 + 512; y += 512) ctx.drawImage(this.fogTex, x + off, y, 512, 512);
      ctx.restore();
    }

    // 高い小道具（樹冠・屋根）
    const p = w.player;
    for (const pr of props) {
      if (!pr.tall) continue;
      if (pr.x + 220 < b.x0 || pr.x - 220 > b.x1 || pr.y + 220 < b.y0 || pr.y - 220 > b.y1) continue;
      const near = Math.hypot(p.x - pr.x, p.y - pr.y) < pr.size * 0.95;
      pr.fade = damp(pr.fade, near ? 0.32 : 1, 8, dt);
      ctx.globalAlpha = pr.fade;
      this.drawProp(ctx, pr);
    }
    ctx.globalAlpha = 1;

    // ---- 光 ----
    if (this.darkness > 0.02) {
      this.lighting.ambient = this.ambient(w);
      this.lighting.begin();
      this.addLights(w);
      this.lighting.render(ctx, cam, this.devW, this.devH);
      cam.apply(ctx);
    } else {
      this.lighting.ambient = DAY;
    }

    // ---- 発光物 ----
    this.drawEmissive(ctx, w, alpha, b);
    this.particles.drawEmissive(ctx, b.x0, b.y0, b.x1, b.y1);

    // 建設のゴースト
    if (this.ghost) this.drawGhost(ctx, w, this.ghost);
    if (this.selected && !this.selected.dead) this.drawSelected(ctx, w, this.selected);

    // ---- 画面空間 ----
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if ((w.weather === 'rain' || w.weather === 'storm') && this.darkness > 0.1) this.drawRain(ctx, dt, w.weather === 'storm' ? 1.7 : 1);
    if (w.weather === 'snow' && this.darkness > 0.1) this.drawSnow(ctx, dt);
    if (w.weather === 'wind' && this.darkness > 0.1) this.drawWind(ctx, dt, w.windA);
    this.drawFloats(ctx);
    this.drawPost(ctx, w);
  }

  private drawProp(ctx: Ctx, pr: import('../game/map').Prop): void {
    const sp = envSprite(pr.kind, pr.variant);
    const base = envBaseSize(pr.kind);
    const s = base ? pr.size / base : 1;
    ctx.save();
    ctx.translate(pr.x, pr.y);
    if (pr.kind !== 'sign') ctx.rotate(pr.rot);
    ctx.drawImage(sp.c, (-sp.w / 2) * s, (-sp.h / 2) * s, sp.w * s, sp.h * s);
    ctx.restore();
  }

  private drawStruct(ctx: Ctx, w: World, s: import('../game/entities').Structure): void {
    const shake = s.hitT > 0 ? fx.range(-1.5, 1.5) : 0;
    const spr = structSprite(s.type, s.level, s.armed);
    const size = spr.width / 2;
    ctx.save();
    ctx.translate(s.x + shake, s.y + shake);
    ctx.drawImage(spr, -size / 2, -size / 2, size, size);
    if (s.type === 'turret') {
      ctx.rotate(s.angle);
      drawTurretHead(ctx, s.level, s.muzzle > 0);
    } else if (s.type === 'flood') {
      ctx.rotate(s.angle);
      drawFloodHead(ctx, s.level, this.darkness > 0.3);
    } else if (s.type === 'hibuki') {
      ctx.rotate(s.angle);
      drawHibukiHead(ctx, s.level, s.muzzle > 0);
    } else if (s.type === 'mortar') {
      ctx.rotate(s.angle);
      drawMortarHead(ctx, s.level, s.recoil);
    } else if (s.type === 'tesla') {
      drawTeslaHead(ctx, s.level, s.charge);
    } else if (s.type === 'lantern') {
      const sway = Math.sin(this.time * 1.7 + s.id) * 0.15;
      ctx.translate(0, -14);
      ctx.rotate(sway);
      ctx.translate(0, 9);
      drawLantern(ctx, s.level, this.darkness);
    }
    ctx.restore();
    // 損傷
    if (s.type !== 'mine' && s.hp < s.maxHp) {
      const k = s.hp / s.maxHp;
      if (k < 0.66) {
        ctx.strokeStyle = 'rgba(10,6,4,0.7)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(s.x - 10, s.y - 8);
        ctx.lineTo(s.x - 2, s.y);
        ctx.lineTo(s.x - 6, s.y + 9);
        if (k < 0.33) {
          ctx.moveTo(s.x + 12, s.y - 10);
          ctx.lineTo(s.x + 3, s.y - 2);
          ctx.lineTo(s.x + 9, s.y + 6);
        }
        ctx.stroke();
      }
    }
    if (s.flash > 0) {
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(s.x - 20, s.y - 20, 40, 40);
      ctx.globalAlpha = 1;
    }
    void w;
  }

  private drawPlayer(ctx: Ctx, w: World, alpha: number): void {
    const p = w.player;
    const x = p.px + (p.x - p.px) * alpha;
    const y = p.py + (p.y - p.py) * alpha;
    const look = LOOKS[w.charId] ?? LOOKS.haruto;
    ctx.save();
    ctx.translate(x, y);
    if (p.downed) {
      ctx.globalAlpha = 0.85;
      ctx.rotate(p.angle + Math.PI / 2);
      ctx.scale(1, 0.8);
    } else {
      ctx.rotate(p.angle);
    }
    if (p.inv > 0 && !p.downed && p.dashT <= 0 && Math.floor(this.time * 20) % 2 === 0) ctx.globalAlpha = 0.55;
    if (p.dashT > 0) ctx.scale(1.12, 0.9);
    drawPlayerBody(ctx, look, {
      walk: p.walk,
      recoil: p.recoil,
      weapon: w.weapon.id,
      spin: this.time * 40 * p.spin,
      moving: Math.hypot(p.vx, p.vy) > 30,
      sitting: p.sitting,
      dash: p.dashT,
      t: this.time,
    });
    ctx.restore();
  }

  private addLights(w: World): void {
    const L = this.lighting;
    const d = this.darkness;
    const t = this.time;
    // 篝火
    const fr = w.fireRatio();
    const flick = 0.92 + noise1(t * 7, 1) * 0.06 + noise1(t * 17, 2) * 0.03;
    const fireR = (170 + 300 * Math.sqrt(fr)) * flick * (w.weather === 'rain' ? 0.85 : 1);
    L.add(CX, CY - 8, fireR, '#ff9a4a', 1.25 * d, 0);
    L.add(CX, CY - 4, fireR * 0.45, '#ffd8a0', 0.7 * d, 0);
    // プレイヤー
    const p = w.player;
    if (!p.downed) {
      const vision = w.stats.vision * (w.weather === 'fog' ? 0.62 : 1);
      L.add(p.x + Math.cos(p.angle) * 10, p.y + Math.sin(p.angle) * 10, 600 * vision, '#fff3d6', 0.95 * d, 1, p.angle);
      L.add(p.x, p.y, 125, '#ffe9c8', 0.55 * d, 0);
    } else {
      L.add(p.x, p.y, 90, '#ff7a6a', 0.5 * d, 0);
    }
    // 施設（投光器・誘導灯は遊びに関わる明かりなので、光の数の上限（256）より先に入れる）
    for (const s of w.structs) {
      if (s.type === 'flood') {
        const lv = s.def.levels[s.level - 1];
        L.add(s.x, s.y, (lv.radius ?? 300) * 1.25, '#e8f0ff', 0.9 * d, 1, s.angle);
        L.add(s.x, s.y, 110, '#e8f0ff', 0.5 * d, 0);
      } else if (s.type === 'lantern') {
        const pulse = 0.85 + Math.sin(t * 2 + s.id) * 0.1;
        L.add(s.x, s.y - 6, 220 + s.level * 40, '#ff8a5a', 0.85 * d * pulse, 0);
      } else if (s.type === 'mine' && s.armed) {
        if (Math.floor(t * 2 + s.id) % 2 === 0) L.add(s.x, s.y, 30, '#ff3020', 0.6 * d, 0);
      }
    }
    // 一時的な光（撃った瞬間・爆発）
    for (const l of this.juice.lights) {
      L.add(l.x, l.y, l.r, l.color, l.intensity * (l.life / l.max) * Math.max(0.35, d), l.kind, l.angle);
    }
    // 燃えているゾンビ・変異体
    for (const z of w.zombies) {
      if (z.burn > 0) L.add(z.x, z.y, 110, '#ff8a3a', 0.7 * d, 0);
      else if (z.kind === 'golden') L.add(z.x, z.y, 120, '#ffd56a', 0.6 * d, 0);
      else if (z.kind === 'bloater') L.add(z.x, z.y, 50, '#b8ff6a', 0.3 * d, 0);
    }
    for (const pd of w.puddles) L.add(pd.x, pd.y, pd.r * 2, '#a8e050', 0.35 * d, 0);
    for (const g of w.grenades) L.add(g.x, g.y, 40, '#ff6a3a', 0.4 * d, 0);
  }

  private drawEmissive(ctx: Ctx, w: World, alpha: number, b: { x0: number; y0: number; x1: number; y1: number }): void {
    const L = this.lighting;
    const d = this.darkness;
    const t = this.time;
    ctx.globalCompositeOperation = 'lighter';

    // 篝火の炎
    this.drawFlames(ctx, w);

    // 変異体のオーラ・攻撃の予兆
    for (const z of w.zombies) {
      if (z.x + 100 < b.x0 || z.x - 100 > b.x1 || z.y + 100 < b.y0 || z.y - 100 > b.y1) continue;
      const x = z.px + (z.x - z.px) * alpha;
      const y = z.py + (z.y - z.py) * alpha;
      if (z.elite) {
        const col = z.elite === 1 ? '#ff4a3a' : z.elite === 2 ? '#b46aff' : '#ffd24a';
        ctx.globalAlpha = 0.55 + Math.sin(t * 6 + z.id) * 0.15;
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, y, z.r * 1.5, 0, Math.PI * 2);
        ctx.stroke();
        L.glow(ctx, x, y, z.r * 3, col, 0.25);
      }
      // 目
      const spr = zombieSprite(z.kind, z.variant, 0);
      if (spr.eyes.length && d > 0.15) {
        const c = Math.cos(z.angle);
        const s = Math.sin(z.angle);
        const sc = z.elite === 2 ? 1.12 : 1;
        const eyeCol = z.elite === 1 ? '#ff2a1a' : z.def.eye;
        const glowA = (0.55 + 0.45 * d) * Math.min(1, z.spawnT * 2);
        for (const e of spr.eyes) {
          const ex = x + (e.x * c - e.y * s) * sc + Math.cos(z.angle) * z.lunge * 6;
          const ey = y + (e.x * s + e.y * c) * sc + Math.sin(z.angle) * z.lunge * 6;
          // 群体は目が多いので、一つずつは小さく
          const many = z.kind === 'guntai' || z.kind === 'bunshin';
          const er = many ? 1.4 : isBossKind(z.kind) ? 3.2 : 1.6;
          ctx.globalAlpha = glowA;
          ctx.fillStyle = eyeCol;
          ctx.fillRect(ex - er * 0.6, ey - er * 0.6, er * 1.2, er * 1.2);
          L.glow(ctx, ex, ey, er * (many ? 3.2 : 5), eyeCol, glowA * (many ? 0.45 : 0.7));
        }
      }
      // 吐く者の溜め
      if (z.kind === 'spitter' && z.windup > 0) {
        const k = Math.min(1, z.windup / 0.75);
        L.glow(ctx, x + Math.cos(z.angle) * 10, y + Math.sin(z.angle) * 10, 10 + k * 30, '#b8ff4a', 0.4 + k * 0.6);
      }
      // 膨れの破裂前
      if (z.kind === 'bloater' && z.windup > 0) {
        L.glow(ctx, x, y, 40 + z.windup * 80, '#c8ff6a', 0.6);
      }
      // 叫ぶ者の溜め・叫ばれて速くなった者
      if (z.kind === 'screamer' && z.windup > 0) {
        const k = Math.min(1, z.windup / 0.85);
        L.glow(ctx, x + Math.cos(z.angle) * 9, y + Math.sin(z.angle) * 9, 8 + k * 34, '#e3b8ff', 0.35 + k * 0.6);
      }
      if (z.buffT > 0) L.glow(ctx, x, y, z.r * 2.4, '#c58aff', 0.16 + Math.min(1, z.buffT) * 0.1);
      // ボスの予兆
      if (z.kind === 'nushi') this.drawBossTells(ctx, z, x, y);
      else if (z.kind === 'ooguchi') this.drawMawTells(ctx, z, x, y);
      else if (z.kind === 'guntai' || z.kind === 'bunshin') this.drawTendrilTells(ctx, z, x, y);
      // 体力バー
      if ((z.hurtT < 2 && z.hp < z.maxHp && (!isBossKind(z.kind) || z.kind === 'bunshin')) || (z.elite && z.hp < z.maxHp)) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = Math.min(1, 2 - z.hurtT) * 0.9;
        const wbar = Math.max(18, z.r * 1.8);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(x - wbar / 2 - 1, y - z.r - 12, wbar + 2, 5);
        ctx.fillStyle = z.elite ? '#ffb04a' : '#d8443a';
        ctx.fillRect(x - wbar / 2, y - z.r - 11, wbar * clamp(z.hp / z.maxHp, 0, 1), 3);
        ctx.globalCompositeOperation = 'lighter';
      }
    }
    ctx.globalAlpha = 1;

    // 弾（曳光）
    for (const bl of w.bullets) {
      if (bl.kind === 1) continue;
      const sp = Math.hypot(bl.vx, bl.vy) || 1;
      const len = Math.min(42, sp * 0.022);
      const tx = bl.x - (bl.vx / sp) * len;
      const ty = bl.y - (bl.vy / sp) * len;
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = bl.kind === 2 ? '#ffc06a' : bl.crit ? '#fff0a0' : '#fff6e0';
      ctx.lineWidth = bl.crit ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(bl.x, bl.y);
      ctx.stroke();
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#ffb060';
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 銃口の閃光
    const p = w.player;
    const wdef = WEAPONS[w.weapon.id];
    if (!p.downed && p.recoil > wdef.recoil * 0.55 && wdef.kind !== 'flame') {
      const c = Math.cos(p.angle);
      const s = Math.sin(p.angle);
      const reach = w.weapon.id === 'pistol' ? 26 : w.weapon.id === 'rifle' ? 40 : w.weapon.id === 'minigun' ? 40 : 34;
      const mx = p.x + c * reach;
      const my = p.y + s * reach;
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(p.angle + fx.range(-0.2, 0.2));
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#fff4c8';
      const fl = 10 + wdef.recoil * 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -3);
      ctx.lineTo(fl, 0);
      ctx.lineTo(0, 3);
      ctx.lineTo(fl * 0.3, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      L.glow(ctx, mx, my, 26 + wdef.recoil * 2, '#ffc27a', 0.8);
    }

    // 火炎放射器の種火
    if (w.weapon.id === 'flamer' && !p.downed) {
      const c = Math.cos(p.angle);
      const s = Math.sin(p.angle);
      L.glow(ctx, p.x + c * 36, p.y + s * 36, 8, w.weapon.level >= 5 ? '#7ab8ff' : '#ff9a3c', 0.9);
    }

    // グレネードの点滅
    for (const g of w.grenades) {
      if (Math.floor(t * 12) % 2 === 0) {
        const k = Math.min(1, g.t / g.dur);
        const h = Math.sin(k * Math.PI) * (g.shell ? 170 : g.thrown ? 60 : 26);
        L.glow(ctx, g.x, g.y - h, 10, '#ff3a2a', 0.9);
      }
    }

    // 提灯の灯り・施設の灯
    for (const s of w.structs) {
      if (s.type === 'lantern') L.glow(ctx, s.x, s.y - 6, 22, '#ffb070', 0.35 + d * 0.4);
      if (s.type === 'mine' && s.armed && Math.floor(t * 2 + s.id) % 2 === 0) L.glow(ctx, s.x, s.y, 6, '#ff3020', 0.9);
      if (s.type === 'hibuki') {
        const c = Math.cos(s.angle);
        const sn = Math.sin(s.angle);
        const tip = 19 + s.level * 2;
        L.glow(ctx, s.x + c * tip, s.y + sn * tip, s.muzzle > 0 ? 16 : 6, '#ff8a3a', 0.8);
      }
      if (s.type === 'tesla' && w.phase === 'night') L.glow(ctx, s.x, s.y, 8 + s.charge * 14, '#9fd4ff', 0.3 + s.charge * 0.5);
      if (s.type === 'bench' && s.muzzle > 0) L.glow(ctx, s.x, s.y, 20, '#ffd08a', 0.35);
    }

    // 落雷の印
    for (const s of w.strikes) {
      const k = s.t / s.dur;
      const flick = Math.floor(t * 22) % 2 === 0 ? 1 : 0.55;
      ctx.globalAlpha = (0.3 + 0.55 * k) * flick;
      ctx.strokeStyle = '#e3ecff';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -t * 40;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.04 + 0.14 * k;
      ctx.fillStyle = '#9fb8ff';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * (0.3 + 0.7 * k), 0, Math.PI * 2);
      ctx.fill();
      // 中で、ちりちりと火花
      for (let i = 0; i < 2 + Math.floor(k * 4); i++) {
        const a = fx.range(0, Math.PI * 2);
        const rr = Math.sqrt(fx.r()) * s.r;
        L.glow(ctx, s.x + Math.cos(a) * rr, s.y + Math.sin(a) * rr, 6, '#cfe0ff', 0.7);
      }
    }
    ctx.globalAlpha = 1;
    if (w.weather === 'fireflies' && d > 0.3) this.drawFireflies(ctx, b);
    // 雪の夜: 火の温もりが届く輪（離れかけたときだけ見せる）
    if (w.weather === 'snow' && w.phase === 'night') {
      const pd = Math.hypot(w.player.x - CX, w.player.y - CY);
      const k = clamp((pd - (COLD_R - 220)) / 200, 0, 1);
      if (k > 0) {
        ctx.globalAlpha = 0.35 * k;
        ctx.strokeStyle = '#ffb070';
        ctx.lineWidth = 3;
        ctx.setLineDash([14, 12]);
        ctx.lineDashOffset = -t * 10;
        ctx.beginPath();
        ctx.arc(CX, CY, COLD_R, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
    }

    // 放電塔の雷（毎フレーム形を変えて、ちらつかせる）
    for (const bo of w.bolts) {
      const a = 1 - bo.t / bo.dur;
      for (const [width, col, al] of [
        [7, '#4a8adf', 0.35],
        [2.2, '#f0f8ff', 0.95],
      ] as const) {
        ctx.globalAlpha = a * al;
        ctx.strokeStyle = col;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(bo.pts[0], bo.pts[1]);
        for (let i = 2; i < bo.pts.length; i += 2) {
          const x0 = bo.pts[i - 2];
          const y0 = bo.pts[i - 1];
          const x1 = bo.pts[i];
          const y1 = bo.pts[i + 1];
          const nx = -(y1 - y0);
          const ny = x1 - x0;
          const len = Math.hypot(nx, ny) || 1;
          for (let k = 1; k <= 5; k++) {
            const u = k / 6;
            const off = fx.range(-1, 1) * Math.min(14, len * 0.12);
            ctx.lineTo(x0 + (x1 - x0) * u + (nx / len) * off, y0 + (y1 - y0) * u + (ny / len) * off);
          }
          ctx.lineTo(x1, y1);
        }
        ctx.stroke();
      }
      for (let i = 2; i < bo.pts.length; i += 2) L.glow(ctx, bo.pts[i], bo.pts[i + 1], 22, '#9fd4ff', a * 0.8);
    }
    ctx.globalAlpha = 1;

    // 衝撃波の輪
    for (const r of this.juice.rings) {
      const k = r.t / r.dur;
      const rad = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - k, 2));
      ctx.globalAlpha = (1 - k) * 0.9;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width * (1 - k * 0.6);
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /** 大口の開いた口（ゾンビの向きに回した座標で描く） */
  private drawMouth(ctx: Ctx, z: Zombie, sc: number): void {
    const m =
      z.state === 1 ? Math.min(1, z.stateT / 0.8) : z.state === 2 ? 1 : z.state === 3 ? Math.min(1, z.stateT / 0.7) * 0.55 : z.state === 4 ? 0.75 : 0;
    if (m < 0.03) return;
    const cx = 34 * sc;
    const rx = (6 + 9 * m) * sc;
    const ry = (12 + 15 * m) * sc;
    const pulse = z.state === 2 ? Math.sin(this.time * 30) * 0.6 : 0;
    ctx.fillStyle = '#160304';
    ctx.beginPath();
    ctx.ellipse(cx, 0, rx + pulse, ry + pulse, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4a0c14';
    ctx.beginPath();
    ctx.ellipse(cx - rx * 0.25, 0, rx * 0.45, ry * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // 歯（内向き）
    ctx.fillStyle = '#e6dcc4';
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const ex = cx + Math.cos(a) * rx;
      const ey = Math.sin(a) * ry;
      const ix = cx + Math.cos(a) * rx * 0.72;
      const iy = Math.sin(a) * ry * 0.72;
      const tx = -Math.sin(a) * 2.2 * sc;
      const ty = Math.cos(a) * 2.2 * sc;
      ctx.beginPath();
      ctx.moveTo(ex + tx, ey + ty);
      ctx.lineTo(ix, iy);
      ctx.lineTo(ex - tx, ey - ty);
      ctx.closePath();
      ctx.fill();
    }
  }

  /** 大口: 吸い込みの予兆と風 */
  private drawMawTells(ctx: Ctx, z: Zombie, x: number, y: number): void {
    if (z.state !== 1 && z.state !== 2) return;
    const t = this.time;
    const k = z.state === 1 ? Math.min(1, z.stateT / 0.8) : 1;
    const c = Math.cos(z.angle);
    const s = Math.sin(z.angle);
    const mx = x + c * z.r * 0.8;
    const my = y + s * z.r * 0.8;
    ctx.strokeStyle = '#dfe8f0';
    ctx.lineWidth = 3;
    // 口へ向かって縮んでいく弧
    for (let i = 0; i < 6; i++) {
      const ph = (i / 6 + t * (z.state === 2 ? 1.4 : 0.5)) % 1;
      const r = 560 * (1 - ph);
      if (r < 30) continue;
      ctx.globalAlpha = k * (z.state === 2 ? 0.32 : 0.18) * Math.min(1, ph * 3) * (1 - ph * 0.4);
      ctx.beginPath();
      ctx.arc(mx, my, r, z.angle - 0.75, z.angle + 0.75);
      ctx.stroke();
    }
    if (z.state === 2) this.lighting.glow(ctx, mx, my, 60, '#ff6a4a', 0.35 + Math.sin(t * 20) * 0.1);
    void s;
  }

  /** 群体: 触手の筋（溜め＝赤い帯、叩きつけ＝光る帯） */
  private drawTendrilTells(ctx: Ctx, z: Zombie, x: number, y: number): void {
    if (z.state !== 1 && !(z.state === 2 && z.stateT < 0.3)) return;
    const L = tendrilLen(z);
    const dur = z.kind === 'guntai' ? 1.0 : 0.8;
    const k = z.state === 1 ? Math.min(1, z.stateT / dur) : 1 - z.stateT / 0.3;
    for (const a of z.aims) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      const x0 = z.r * 0.4;
      if (z.state === 1) {
        ctx.globalAlpha = 0.1 + k * 0.22 + Math.sin(this.time * 24) * 0.05 * k;
        ctx.fillStyle = '#ff2a1a';
        ctx.fillRect(x0, -TENDRIL_W, (L - x0) * (0.35 + 0.65 * Math.min(1, k * 1.6)), TENDRIL_W * 2);
        ctx.globalAlpha = 0.35 + k * 0.4;
        ctx.fillStyle = '#ff6a4a';
        ctx.fillRect(x0, -TENDRIL_W, L - x0, 2);
        ctx.fillRect(x0, TENDRIL_W - 2, L - x0, 2);
      } else {
        ctx.globalAlpha = k * 0.9;
        ctx.fillStyle = '#ffd0e8';
        ctx.fillRect(x0, -TENDRIL_W * 0.7, L - x0, TENDRIL_W * 1.4);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  private drawBossTells(ctx: Ctx, z: Zombie, x: number, y: number): void {
    const t = this.time;
    if (z.state === 1) {
      // 突進の予告: 赤い矢印
      const len = 640;
      const c = Math.cos(z.angle);
      const s = Math.sin(z.angle);
      const pulse = 0.5 + Math.sin(t * 20) * 0.25;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(z.angle);
      ctx.globalAlpha = pulse * 0.6;
      ctx.fillStyle = '#ff2a1a';
      ctx.fillRect(z.r, -z.r * 0.9, len, z.r * 1.8);
      ctx.globalAlpha = pulse;
      ctx.beginPath();
      ctx.moveTo(z.r + len, -z.r * 1.4);
      ctx.lineTo(z.r + len + 50, 0);
      ctx.lineTo(z.r + len, z.r * 1.4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      void c;
      void s;
    } else if (z.state === 3) {
      const k = Math.min(1, z.stateT / 0.85);
      ctx.globalAlpha = 0.25 + k * 0.4;
      ctx.strokeStyle = '#ff4a2a';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(x, y, 300 * k, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = '#ff2a1a';
      ctx.beginPath();
      ctx.arc(x, y, 300, 0, Math.PI * 2);
      ctx.fill();
    } else if (z.state === 5) {
      // 隙: 頭の上に星
      for (let i = 0; i < 3; i++) {
        const a = t * 4 + (i * Math.PI * 2) / 3;
        this.lighting.glow(ctx, x + Math.cos(a) * 26, y - z.r - 10 + Math.sin(a) * 8, 10, '#ffe08a', 0.9);
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawFlames(ctx: Ctx, w: World): void {
    const t = this.time;
    const fr = w.fireRatio();
    const sc = 0.3 + 0.7 * Math.sqrt(fr);
    const L = this.lighting;
    const hit = w.fire.hitT > 0 ? 1.25 : 1;
    const windy = w.weather === 'wind' && w.phase === 'night';
    const wvx = windy ? Math.cos(w.windA) : 0;
    const wvy = windy ? Math.sin(w.windA) : 0;
    // 炭火
    for (let i = 0; i < 9; i++) {
      const a = i * 2.39;
      const r = 10 + (i % 3) * 7;
      const fl = 0.5 + 0.5 * noise1(t * 3 + i, i);
      L.glow(ctx, CX + Math.cos(a) * r, CY + Math.sin(a) * r, 10, '#ff5a1a', 0.35 + fl * 0.35);
    }
    if (fr <= 0) return;
    // 炎の舌（しずく形を外・中・芯の3層で重ねる）
    const layers: [number, number, number, number, string][] = [
      // 本数, 高さ, 幅, 揺れ, 色
      [5, 50, 15, 1.0, 'rgba(214,62,18,0.55)'],
      [5, 36, 11, 0.8, 'rgba(255,138,40,0.7)'],
      [3, 22, 7.5, 0.6, 'rgba(255,226,160,0.85)'],
    ];
    for (let li = 0; li < layers.length; li++) {
      const [n, hh, ww, sway, col] = layers[li];
      ctx.fillStyle = col;
      for (let i = 0; i < n; i++) {
        const u = n === 1 ? 0 : i / (n - 1) - 0.5;
        const seed = li * 7 + i * 3.1;
        const nA = noise1(t * 3.1 + seed, seed);
        const nB = noise1(t * 5.7 + seed * 1.3, seed + 11);
        const center = 1 - Math.abs(u) * 1.2;
        const hgt = hh * (0.55 + 0.45 * center) * (0.75 + nB * 0.5) * sc * hit;
        const wdt = ww * (0.7 + 0.3 * center) * sc;
        const bx = CX + u * 26 * sc + (nA - 0.5) * 3;
        const by = CY + 6;
        const tx = bx + (nA - 0.5) * wdt * 2.2 * sway + Math.sin(t * 2.2 + seed) * 2 + wvx * hgt * 0.45;
        const ty = by - hgt + wvy * hgt * 0.35;
        ctx.beginPath();
        ctx.moveTo(bx - wdt, by);
        ctx.bezierCurveTo(bx - wdt * 1.05, by - hgt * 0.42, tx - wdt * 0.22, ty + hgt * 0.3, tx, ty);
        ctx.bezierCurveTo(tx + wdt * 0.22, ty + hgt * 0.3, bx + wdt * 1.05, by - hgt * 0.42, bx + wdt, by);
        ctx.quadraticCurveTo(bx, by + wdt * 0.9, bx - wdt, by);
        ctx.closePath();
        ctx.fill();
      }
    }
    L.glow(ctx, CX, CY - 10 * sc, 54 * sc, '#ffb060', 0.55);
    L.glow(ctx, CX, CY - 2, 22 * sc, '#fff4d0', 0.7);
    // 火の粉・煙（時間あたりの量を一定に）
    const dt = this.frameDt;
    if (fx.chance(dt * (14 + 26 * sc))) {
      this.particles.spawn(4 /* EMBER */, CX + fx.range(-14, 14), CY + fx.range(-6, 6), fx.range(-30, 30) + wvx * 140, fx.range(-90, -40) + wvy * 140, fx.range(1, 2.2), fx.range(1.6, 2.8), { drag: 0.8, vr: fx.range(-3, 3) });
    }
    if (fx.chance(dt * 6)) {
      this.particles.spawn(2 /* SMOKE */, CX + fx.range(-10, 10), CY - 24, fx.range(-8, 8) + wvx * 90, -26 + wvy * 90, fx.range(2, 3), fx.range(10, 16), { drag: 0.6 });
    }
    void FIRE_RADIUS;
  }

  private drawGhost(ctx: Ctx, w: World, g: BuildGhost): void {
    const x = (g.cx + 0.5) * CELL;
    const y = (g.cy + 0.5) * CELL;
    ctx.save();
    ctx.globalAlpha = 0.55 + Math.sin(this.time * 6) * 0.1;
    const spr = structSprite(g.type, 1, true);
    const size = spr.width / 2;
    ctx.drawImage(spr, x - size / 2, y - size / 2, size, size);
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = g.ok ? '#9fe08a' : '#ff5a4a';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x - CELL / 2 + 2, y - CELL / 2 + 2, CELL - 4, CELL - 4);
    // 射程の目安
    const lv = STRUCTS[g.type].levels[0];
    const r = structReach(g.type, lv);
    if (r) {
      ctx.globalAlpha = 0.5;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      if (g.type === 'mortar') {
        ctx.moveTo(x + MORTAR_MIN, y);
        ctx.arc(x, y, MORTAR_MIN, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    void w;
  }

  private drawSelected(ctx: Ctx, w: World, s: import('../game/entities').Structure): void {
    ctx.save();
    ctx.strokeStyle = '#ffd58a';
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.8 + Math.sin(this.time * 8) * 0.2;
    ctx.strokeRect(s.x - CELL / 2 + 1, s.y - CELL / 2 + 1, CELL - 2, CELL - 2);
    const lv = s.def.levels[s.level - 1];
    const r = structReach(s.type, lv);
    if (r) {
      if (s.type === 'mortar') {
        ctx.globalAlpha = 0.3;
        ctx.setLineDash([4, 8]);
        ctx.beginPath();
        ctx.arc(s.x, s.y, MORTAR_MIN, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.45;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    void w;
  }

  private drawRain(ctx: Ctx, dt: number, density = 1): void {
    const W = this.devW;
    const H = this.devH;
    const want = Math.round((this.cssArea() / 2250) * density);
    while (this.rain.length < want) this.rain.push({ x: Math.random() * W, y: Math.random() * H, l: 12 + Math.random() * 18, s: 900 + Math.random() * 500 });
    const slant = density > 1 ? 0.3 : 0.18;
    ctx.strokeStyle = 'rgba(170,190,220,0.35)';
    ctx.lineWidth = 1.2 * this.cam.dpr;
    ctx.beginPath();
    for (let i = 0; i < want; i++) {
      const r = this.rain[i];
      r.y += r.s * dt * this.cam.dpr;
      r.x -= r.s * slant * dt * this.cam.dpr;
      if (r.y > H) {
        r.y = -20;
        r.x = Math.random() * W * 1.2;
      }
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(r.x + r.l * slant * this.cam.dpr, r.y - r.l * this.cam.dpr);
    }
    ctx.stroke();
  }

  /** 画面の見た目の広さ（解像度の設定で、雨や雪の量が変わらないように） */
  private cssArea(): number {
    const d = this.cam.dpr || 1;
    return (this.devW * this.devH) / (d * d);
  }

  /** 雪（画面の上を、ゆれながら流れる） */
  private drawSnow(ctx: Ctx, dt: number): void {
    const W = this.devW;
    const H = this.devH;
    const dpr = this.cam.dpr;
    const want = Math.round(this.cssArea() / 1625);
    while (this.snow.length < want) this.snow.push({ x: Math.random() * W, y: Math.random() * H, s: 40 + Math.random() * 80, r: 0.8 + Math.random() * 2.2, ph: Math.random() * 6.28 });
    ctx.fillStyle = 'rgba(232,240,255,0.72)';
    ctx.beginPath();
    for (let i = 0; i < want; i++) {
      const f = this.snow[i];
      f.y += f.s * dt * dpr;
      f.x += (Math.sin(this.time * 1.3 + f.ph) * 22 - 14) * dt * dpr;
      if (f.y > H + 6) {
        f.y = -6;
        f.x = Math.random() * W * 1.1;
      }
      if (f.x < -6) f.x += W + 12;
      ctx.moveTo(f.x + f.r * dpr, f.y);
      ctx.arc(f.x, f.y, f.r * dpr, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  /** 強風（枯れ葉が風の向きに飛ぶ） */
  private drawWind(ctx: Ctx, dt: number, a: number): void {
    const W = this.devW;
    const H = this.devH;
    const dpr = this.cam.dpr;
    const vx = Math.cos(a);
    const vy = Math.sin(a);
    const want = Math.round(this.cssArea() / 5000);
    while (this.leaves.length < want)
      this.leaves.push({ x: Math.random() * W, y: Math.random() * H, s: 360 + Math.random() * 360, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 12, size: 2.4 + Math.random() * 3.2, tone: Math.floor(Math.random() * 3), ph: Math.random() * 6.28 });
    const TONES = ['rgba(92,74,40,0.85)', 'rgba(110,58,30,0.85)', 'rgba(70,78,40,0.85)'];
    // 風の筋
    ctx.strokeStyle = 'rgba(205,215,235,0.1)';
    ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath();
    for (let i = 0; i < want; i++) {
      const l = this.leaves[i];
      const wob = Math.sin(this.time * 3 + l.ph) * 60;
      l.x += (vx * l.s - vy * wob) * dt * dpr;
      l.y += (vy * l.s + vx * wob) * dt * dpr;
      l.rot += l.vr * dt;
      if (l.x < -30) l.x += W + 60;
      if (l.x > W + 30) l.x -= W + 60;
      if (l.y < -30) l.y += H + 60;
      if (l.y > H + 30) l.y -= H + 60;
      if (i % 3 === 0) {
        ctx.moveTo(l.x - vx * 150 * dpr, l.y - vy * 150 * dpr);
        ctx.lineTo(l.x - vx * 20 * dpr, l.y - vy * 20 * dpr);
      }
    }
    ctx.stroke();
    for (let i = 0; i < want; i++) {
      const l = this.leaves[i];
      ctx.save();
      ctx.translate(l.x, l.y);
      ctx.rotate(l.rot);
      ctx.scale(1, 0.45 + 0.4 * Math.abs(Math.sin(l.rot * 0.7)));
      ctx.fillStyle = TONES[l.tone];
      ctx.beginPath();
      ctx.ellipse(0, 0, l.size * dpr, l.size * 0.5 * dpr, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /** 蛍（ワールド座標。見えている範囲のまわりにだけ飛ばす） */
  private drawFireflies(ctx: Ctx, b: { x0: number; y0: number; x1: number; y1: number }): void {
    const L = this.lighting;
    const dt = this.frameDt;
    const want = 70;
    const pad = 160;
    const inView = (f: { x: number; y: number }): boolean => f.x > b.x0 - pad && f.x < b.x1 + pad && f.y > b.y0 - pad && f.y < b.y1 + pad;
    while (this.flies.length < want) this.flies.push({ x: 0, y: 0, ph: Math.random() * 100, sp: 0 });
    for (const f of this.flies) {
      if (!inView(f)) {
        f.x = b.x0 + Math.random() * (b.x1 - b.x0);
        f.y = b.y0 + Math.random() * (b.y1 - b.y0);
        f.sp = 14 + Math.random() * 22;
      }
      const dir = noise1(this.time * 0.25 + f.ph, f.ph) * Math.PI * 4;
      f.x += Math.cos(dir) * f.sp * dt;
      f.y += Math.sin(dir) * f.sp * dt;
      const blink = Math.max(0, Math.sin(this.time * 1.6 + f.ph * 3));
      if (blink < 0.05) continue;
      L.glow(ctx, f.x, f.y, 13, '#c8ff6a', 0.6 * blink * blink);
      L.glow(ctx, f.x, f.y, 3, '#f4ffd0', 0.95 * blink);
    }
  }

  private drawFloats(ctx: Ctx): void {
    const cam = this.cam;
    const dpr = cam.dpr;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of this.juice.floats) {
      const s = cam.worldToScreen(f.x, f.y);
      const k = f.t / f.life;
      const a = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      const scale = 1 + f.pop * (f.crit ? 0.6 : 0.35);
      const size = f.size * scale * dpr * Math.min(1.25, cam.zoom);
      ctx.globalAlpha = a;
      ctx.font = `${Math.round(size)}px "Dela Gothic One", sans-serif`;
      ctx.lineWidth = Math.max(2, size * 0.16);
      ctx.strokeStyle = 'rgba(12,8,6,0.9)';
      ctx.lineJoin = 'round';
      ctx.strokeText(f.text, s.x * dpr, s.y * dpr);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, s.x * dpr, s.y * dpr);
    }
    ctx.globalAlpha = 1;
  }

  private drawPost(ctx: Ctx, w: World): void {
    const W = this.devW;
    const H = this.devH;
    if (this.vignette) {
      ctx.globalAlpha = 0.55 + this.darkness * 0.35;
      ctx.drawImage(this.vignette, 0, 0);
      ctx.globalAlpha = 1;
    }
    if (w.cold > 0 && this.frost) {
      ctx.globalAlpha = Math.min(1, w.cold * 1.1) * (0.75 + 0.1 * Math.sin(this.time * 2));
      ctx.drawImage(this.frost, 0, 0);
      ctx.globalAlpha = 1;
    }
    if (w.weather === 'bloodmoon' && this.darkness > 0.3) {
      ctx.globalAlpha = 0.12 * this.darkness;
      ctx.fillStyle = '#5a0a0a';
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    // 瀕死
    const p = w.player;
    const hpk = p.hp / w.stats.maxHp;
    if (w.phase === 'night' && !p.downed && hpk < 0.3) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 6);
      ctx.globalAlpha = (1 - hpk / 0.3) * (0.35 + pulse * 0.25);
      ctx.drawImage(this.vignette!, 0, 0);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(140,0,0,0.25)';
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    if (this.juice.flashAlpha > 0) {
      ctx.globalAlpha = this.juice.flashAlpha;
      ctx.fillStyle = this.juice.flashColor;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    if (this.grainOn) {
      // 粒は模様でいちどに塗る（タイルを何十枚も重ねると、overlay の合成が重い）
      this.grainPat ??= ctx.createPattern(this.grain, 'repeat');
      if (this.grainPat) {
        const ox = Math.floor(Math.random() * 256);
        const oy = Math.floor(Math.random() * 256);
        ctx.save();
        ctx.globalAlpha = 0.05;
        ctx.globalCompositeOperation = 'overlay';
        ctx.translate(-ox, -oy);
        ctx.fillStyle = this.grainPat;
        ctx.fillRect(ox, oy, W, H);
        ctx.restore();
      }
    }
  }
}
