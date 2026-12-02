import { audio } from '../audio/engine';
import { input } from '../core/input';
import type { SoundName } from '../audio/sfx';
import { fx } from '../core/rng';
import type { Camera } from './camera';
import type { Decals } from './decals';
import { PT, type Particles } from './particles';

export interface TempLight {
  x: number;
  y: number;
  r: number;
  color: string;
  intensity: number;
  life: number;
  max: number;
  kind: 0 | 1;
  angle: number;
}

export interface FloatText {
  x: number;
  y: number;
  vy: number;
  text: string;
  value: number;
  color: string;
  size: number;
  t: number;
  life: number;
  key: number;
  pop: number;
  crit: boolean;
}

export interface Ring {
  x: number;
  y: number;
  r0: number;
  r1: number;
  t: number;
  dur: number;
  color: string;
  width: number;
}

export class Juice {
  lights: TempLight[] = [];
  floats: FloatText[] = [];
  rings: Ring[] = [];
  flashColor = '#ffffff';
  flashAlpha = 0;
  hitstop = 0;
  /** 音の定位の基準（プレイヤー） */
  lx = 0;
  ly = 0;
  /** ダメージ数字を出すか（設定） */
  showNumbers = true;
  /** 画面揺れの倍率（設定） */
  shakeMul = 1;
  private timers: { t: number; fn: () => void }[] = [];

  constructor(
    readonly particles: Particles,
    readonly decals: Decals,
    readonly cam: Camera,
  ) {}

  // ---- 音 ----
  sound(name: SoundName, x?: number, y?: number, vol = 1, rate = 1): void {
    let pan = 0;
    let v = vol;
    if (x !== undefined && y !== undefined) {
      const dx = x - this.lx;
      const dy = y - this.ly;
      const d = Math.hypot(dx, dy);
      pan = Math.max(-0.8, Math.min(0.8, dx / 700));
      v *= Math.max(0.12, Math.min(1, 1.2 - d / 1100));
    }
    audio.play(name, { vol: v, rate, pan });
  }

  // ---- 基本 ----
  light(x: number, y: number, r: number, color: string, intensity: number, life: number, kind: 0 | 1 = 0, angle = 0): void {
    if (this.lights.length > 120) this.lights.shift();
    this.lights.push({ x, y, r, color, intensity, life, max: life, kind, angle });
  }

  shake(t: number): void {
    const e = this.cam.addTrauma(t * this.shakeMul);
    // パッドも震わせる（小さな揺れは震わせない）
    if (e >= 0.06) input.rumble(e * 1.1, e * 1.4, 70 + e * 260);
  }

  stop(t: number): void {
    this.hitstop = Math.max(this.hitstop, t);
  }

  flash(color: string, alpha: number): void {
    this.flashColor = color;
    this.flashAlpha = Math.max(this.flashAlpha, alpha);
  }

  ring(x: number, y: number, r0: number, r1: number, dur: number, color: string, width = 4): void {
    this.rings.push({ x, y, r0, r1, t: 0, dur, color, width });
  }

  number(x: number, y: number, dmg: number, crit: boolean, key: number, color?: string): void {
    if (!this.showNumbers) return;
    // 同じ相手への連続ダメージは合算
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      if (f.key === key && key !== 0 && f.t < 0.35) {
        f.value += dmg;
        f.text = String(Math.round(f.value));
        f.t = Math.min(f.t, 0.05);
        f.pop = 1;
        f.x = x;
        f.y = y - 10;
        if (crit) {
          f.crit = true;
          f.color = '#ffd84a';
        }
        f.size = Math.min(34, (crit ? 22 : 16) + Math.log2(1 + f.value / 20) * 3);
        return;
      }
    }
    if (this.floats.length > 90) this.floats.shift();
    this.floats.push({
      x: x + fx.range(-6, 6),
      y: y - 10,
      vy: -60,
      text: String(Math.round(dmg)),
      value: dmg,
      color: color ?? (crit ? '#ffd84a' : '#f3ece0'),
      size: crit ? 22 : 16,
      t: 0,
      life: crit ? 0.9 : 0.7,
      key,
      pop: 1,
      crit,
    });
  }

  text(x: number, y: number, text: string, color: string, size = 18, life = 1.1): void {
    this.floats.push({ x, y, vy: -40, text, value: 0, color, size, t: 0, life, key: 0, pop: 1, crit: false });
  }

  // ---- 射撃まわり ----
  muzzle(x: number, y: number, angle: number, size: number, blue = false): void {
    this.light(x + Math.cos(angle) * 10, y + Math.sin(angle) * 10, size, blue ? '#9fd0ff' : '#ffc27a', 1.1, 0.06);
    const p = this.particles;
    for (let i = 0; i < 3; i++) {
      const a = angle + fx.range(-0.25, 0.25);
      const s = fx.range(300, 700);
      p.spawn(PT.SPARK, x, y, Math.cos(a) * s, Math.sin(a) * s, fx.range(0.05, 0.1), 1.6, { drag: 8 });
    }
    p.spawn(PT.SMOKE, x + Math.cos(angle) * 6, y + Math.sin(angle) * 6, Math.cos(angle) * 40, Math.sin(angle) * 40, fx.range(0.4, 0.7), fx.range(5, 8), { drag: 3 });
  }

  eject(x: number, y: number, angle: number, kind: 'casing' | 'shell'): void {
    const a = angle + Math.PI / 2 + fx.range(-0.3, 0.3);
    const s = fx.range(80, 150);
    this.particles.spawn(kind === 'casing' ? PT.CASING : PT.SHELL, x, y, Math.cos(a) * s, Math.sin(a) * s, 3, kind === 'casing' ? 3 : 4.5, {
      z: 8,
      vz: fx.range(120, 200),
      vr: fx.range(-20, 20),
      drag: 1.5,
    });
  }

  blood(x: number, y: number, angle: number, amount: number, spread = 0.7): void {
    const p = this.particles;
    for (let i = 0; i < amount; i++) {
      const a = angle + fx.range(-spread, spread);
      const s = fx.range(60, 320);
      p.spawn(PT.BLOOD, x, y, Math.cos(a) * s, Math.sin(a) * s, 1.2, fx.range(1.2, 3.2), { z: fx.range(4, 14), vz: fx.range(40, 160), drag: 3 });
    }
    p.spawn(PT.MIST, x, y, Math.cos(angle) * 60, Math.sin(angle) * 60, 0.35, fx.range(8, 13), { drag: 5 });
  }

  /** 弾が敵に当たった */
  hit(x: number, y: number, angle: number, crit: boolean, big: boolean): void {
    this.blood(x, y, angle, big ? 6 : 3, 0.6);
    if (crit) {
      for (let i = 0; i < 4; i++) {
        const a = angle + fx.range(-0.8, 0.8);
        const s = fx.range(250, 500);
        this.particles.spawn(PT.SPARK, x, y, Math.cos(a) * s, Math.sin(a) * s, 0.12, 1.8, { drag: 7 });
      }
    }
  }

  /** 弾が木や岩に当たった */
  wallHit(x: number, y: number, angle: number): void {
    const p = this.particles;
    for (let i = 0; i < 4; i++) {
      const a = angle + Math.PI + fx.range(-0.9, 0.9);
      const s = fx.range(150, 380);
      p.spawn(PT.SPARK, x, y, Math.cos(a) * s, Math.sin(a) * s, fx.range(0.08, 0.16), 1.3, { drag: 6 });
    }
    for (let i = 0; i < 2; i++) {
      const a = angle + Math.PI + fx.range(-0.9, 0.9);
      p.spawn(PT.DEBRIS, x, y, Math.cos(a) * 90, Math.sin(a) * 90, 2, 2.4, { z: 6, vz: fx.range(60, 140), vr: fx.range(-15, 15) });
    }
    p.spawn(PT.DUST, x, y, 0, 0, 0.5, 6);
  }

  /** 撃破の演出 */
  kill(x: number, y: number, angle: number, size: number, gore: number): void {
    this.blood(x, y, angle, 8 + gore * 6, 1.0);
    const p = this.particles;
    for (let i = 0; i < 2 + gore * 2; i++) {
      const a = angle + fx.range(-1.2, 1.2);
      const s = fx.range(80, 260);
      p.spawn(PT.GIB, x, y, Math.cos(a) * s, Math.sin(a) * s, 2, fx.range(1.6, 3.2), { z: 10, vz: fx.range(100, 260), vr: fx.range(-12, 12), drag: 2.5 });
    }
    this.decals.stamp('pool', x + Math.cos(angle) * size * 0.4, y + Math.sin(angle) * size * 0.4, (size / 26) * fx.range(0.7, 1.1), fx.range(0, 6), 0.95);
  }

  explosion(x: number, y: number, r: number, power = 1, color: 'fire' | 'acid' = 'fire'): void {
    const p = this.particles;
    const acid = color === 'acid';
    this.light(x, y, r * 3.2, acid ? '#b8ff6a' : '#ffb35a', 1.6, 0.35);
    this.ring(x, y, r * 0.2, r * 1.25, 0.32, acid ? '#c6ff7a' : '#ffd9a0', 6);
    for (let i = 0; i < 18 * power; i++) {
      const a = fx.range(0, Math.PI * 2);
      const s = fx.range(60, 260) * (r / 100);
      p.spawn(acid ? PT.ACID : PT.FIRE, x + Math.cos(a) * 10, y + Math.sin(a) * 10, Math.cos(a) * s, Math.sin(a) * s, fx.range(0.25, 0.55), fx.range(12, 22) * (r / 100), {
        drag: 4,
        z: acid ? fx.range(4, 10) : 0,
        vz: acid ? fx.range(40, 120) : 0,
      });
    }
    for (let i = 0; i < 14 * power; i++) {
      const a = fx.range(0, Math.PI * 2);
      const s = fx.range(300, 900);
      p.spawn(PT.SPARK, x, y, Math.cos(a) * s, Math.sin(a) * s, fx.range(0.15, 0.4), 2, { drag: 4 });
    }
    for (let i = 0; i < 8 * power; i++) {
      const a = fx.range(0, Math.PI * 2);
      const s = fx.range(30, 120);
      p.spawn(PT.SMOKE, x, y, Math.cos(a) * s, Math.sin(a) * s, fx.range(1.0, 1.8), fx.range(18, 30) * (r / 100), { drag: 2 });
    }
    for (let i = 0; i < 6 * power; i++) {
      const a = fx.range(0, Math.PI * 2);
      p.spawn(PT.DEBRIS, x, y, Math.cos(a) * fx.range(100, 300), Math.sin(a) * fx.range(100, 300), 2, fx.range(2, 4), {
        z: 6,
        vz: fx.range(150, 350),
        vr: fx.range(-20, 20),
      });
    }
    this.decals.stamp(acid ? 'acid' : 'scorch', x, y, (r / 60) * (acid ? 2 : 1), fx.range(0, 6), 0.9);
    this.shake(0.35 * power);
    this.sound('explosion', x, y, 0.9 * Math.min(1.4, power));
  }

  /** 小さく爆ぜる（炸裂弾）。連射で何度も起きるので、揺れも光もひかえめにする */
  burst(x: number, y: number, r: number): void {
    const p = this.particles;
    this.light(x, y, r * 2, '#ffb35a', 0.9, 0.16);
    this.ring(x, y, r * 0.2, r * 1.05, 0.18, '#ffd9a0', 3);
    for (let i = 0; i < 6; i++) {
      const a = fx.range(0, Math.PI * 2);
      const s = fx.range(60, 200) * (r / 100);
      p.spawn(PT.FIRE, x + Math.cos(a) * 6, y + Math.sin(a) * 6, Math.cos(a) * s, Math.sin(a) * s, fx.range(0.18, 0.35), fx.range(10, 16) * (r / 100), { drag: 4 });
    }
    for (let i = 0; i < 5; i++) {
      const a = fx.range(0, Math.PI * 2);
      const s = fx.range(250, 600);
      p.spawn(PT.SPARK, x, y, Math.cos(a) * s, Math.sin(a) * s, fx.range(0.1, 0.25), 2, { drag: 4 });
    }
    for (let i = 0; i < 2; i++) {
      const a = fx.range(0, Math.PI * 2);
      p.spawn(PT.SMOKE, x, y, Math.cos(a) * 40, Math.sin(a) * 40, fx.range(0.6, 1.0), fx.range(14, 20) * (r / 100), { drag: 2 });
    }
    if (fx.chance(0.3)) this.decals.stamp('scorch', x, y, (r / 60) * 0.7, fx.range(0, 6), 0.5);
    this.shake(0.04);
    this.sound('burst', x, y, 0.45, fx.range(0.9, 1.15));
  }

  dust(x: number, y: number, n: number, speed = 80): void {
    for (let i = 0; i < n; i++) {
      const a = fx.range(0, Math.PI * 2);
      this.particles.spawn(PT.DUST, x + fx.range(-6, 6), y + fx.range(-6, 6), Math.cos(a) * speed * fx.r(), Math.sin(a) * speed * fx.r(), fx.range(0.4, 0.8), fx.range(5, 10), { drag: 4 });
    }
  }

  sparkle(x: number, y: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = fx.range(0, Math.PI * 2);
      const s = fx.range(20, 120);
      this.particles.spawn(PT.GOLD, x, y, Math.cos(a) * s, Math.sin(a) * s, fx.range(0.3, 0.7), fx.range(3, 6), { drag: 4 });
    }
  }

  /** ゲームの時間で少しあとに行う（一時停止中は進まない） */
  after(t: number, fn: () => void): void {
    this.timers.push({ t, fn });
  }

  update(dt: number): void {
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const tm = this.timers[i];
      tm.t -= dt;
      if (tm.t <= 0) {
        this.timers.splice(i, 1);
        tm.fn();
      }
    }
    for (let i = this.lights.length - 1; i >= 0; i--) {
      const l = this.lights[i];
      l.life -= dt;
      if (l.life <= 0) this.lights.splice(i, 1);
    }
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.t += dt;
      f.y += f.vy * dt;
      f.vy *= Math.exp(-4 * dt);
      f.pop = Math.max(0, f.pop - dt * 6);
      if (f.t >= f.life) this.floats.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      if (r.t >= r.dur) this.rings.splice(i, 1);
    }
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 3);
  }

  clear(): void {
    this.timers.length = 0;
    this.lights.length = 0;
    this.floats.length = 0;
    this.rings.length = 0;
    this.flashAlpha = 0;
    this.hitstop = 0;
  }
}
