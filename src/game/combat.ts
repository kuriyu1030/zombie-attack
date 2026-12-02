import { segmentCircleT, clamp } from '../core/math';
import { isWet } from './weather';
import { fx } from '../core/rng';
import { PT } from '../gfx/particles';
import type { Zombie } from './entities';
import { Bullet, Grenade, Acid, Puddle } from './entities';
import { CX, CY, FIRE_RADIUS } from './constants';
import { WEAPONS, weaponParams } from './weapons';
import type { World } from './world';

const hitList: { t: number; z: Zombie }[] = [];
const tmpZ: Zombie[] = [];

function damageMul(w: World): number {
  const st = w.stats;
  const p = w.player;
  let m = st.damage;
  if (st.berserk > 0 && p.hp / st.maxHp <= 0.3) m *= 1 + st.berserk;
  return m;
}

export function spawnBullet(
  w: World,
  x: number,
  y: number,
  angle: number,
  speed: number,
  range: number,
  dmg: number,
  o: Partial<Pick<Bullet, 'pierce' | 'knock' | 'crit' | 'kind' | 'burn' | 'ricochet' | 'explosive' | 'blue' | 'weapon' | 'fromStruct'>> = {},
): Bullet {
  const b = new Bullet();
  b.x = b.px = x;
  b.y = b.py = y;
  b.vx = Math.cos(angle) * speed;
  b.vy = Math.sin(angle) * speed;
  b.travel = range;
  b.dmg = dmg;
  Object.assign(b, o);
  w.bullets.push(b);
  return b;
}

export function fireWeapon(w: World): void {
  const p = w.player;
  const ws = w.weapon;
  const def = WEAPONS[ws.id];
  const prm = weaponParams(ws.id, ws.level);
  const st = w.stats;
  const awake = ws.level >= 5;
  const ang = p.angle;
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const mx = p.x + cos * 26 - sin * 3;
  const my = p.y + sin * 26 + cos * 3;
  const dm = damageMul(w);
  w.run.shots++;
  p.shotCount++;

  if (def.kind === 'gun') {
    let pellets = prm.pellets + st.extraPellets;
    if (st.doubleShot > 0 && fx.chance(st.doubleShot)) pellets += 1;
    const spreadAll = prm.pellets > 1;
    for (let i = 0; i < pellets; i++) {
      let a: number;
      if (spreadAll) {
        a = ang + (pellets === 1 ? 0 : (i / (pellets - 1) - 0.5) * 2 * prm.spread) + fx.range(-0.035, 0.035);
      } else {
        a = ang + fx.range(-prm.spread, prm.spread) + (i > 0 ? (i % 2 === 0 ? 1 : -1) * (0.07 + 0.03 * i) : 0);
      }
      const crit = fx.chance(st.crit);
      const dmg = prm.dmg * dm * (crit ? st.critDmg : 1);
      const explosive = ws.id === 'minigun' && awake && p.shotCount % 5 === 0 ? 1 : 0;
      spawnBullet(w, mx, my, a, prm.speed * (spreadAll ? fx.range(0.88, 1.08) : 1), prm.range * (spreadAll ? fx.range(0.85, 1.1) : 1), dmg, {
        pierce: prm.pierce + st.pierce + (ws.id === 'smg' && awake ? 1 : 0) + (ws.id === 'rifle' && awake ? 99 : 0),
        knock: prm.knock,
        crit,
        kind: 0,
        weapon: ws.id,
        burn: ws.id === 'shotgun' && awake ? 7 : 0,
        ricochet: ws.id === 'pistol' && awake ? 1 : 0,
        explosive,
      });
    }
    if (def.casing) w.juice.eject(p.x + cos * 8, p.y + sin * 8, ang, def.casing);
  } else if (def.kind === 'flame') {
    const blue = awake;
    for (let i = 0; i < 2; i++) {
      const a = ang + fx.range(-prm.spread, prm.spread);
      const crit = fx.chance(st.crit * 0.5);
      // 炎は減速しながら進むので、射程が伸びたぶん弾速も上げる（でないと射程の強化が届かない）
      const reach = prm.range / def.range;
      spawnBullet(w, mx, my, a, prm.speed * reach * fx.range(0.8, 1.1), prm.range * fx.range(0.75, 1.0), prm.dmg * dm * (blue ? 2 : 1) * (crit ? st.critDmg : 1) * (isWet(w) ? 0.75 : 1), {
        pierce: 99,
        knock: prm.knock,
        crit,
        kind: 1,
        weapon: ws.id,
        // 雨では燃え続ける分も弱まる（予報の「炎の威力 -25%」）
        burn: (def.burn ?? 8) * (blue ? 2 : 1) * dm * (isWet(w) ? 0.75 : 1),
        blue,
      });
    }
    w.juice.light(mx, my, 160, blue ? '#8fc6ff' : '#ff9a3c', 0.9, 0.08);
  } else {
    // グレネードランチャー
    const d = clamp(Math.hypot(p.aimX - mx, p.aimY - my), 60, prm.range);
    const g = new Grenade();
    g.x = g.px = g.sx = mx;
    g.y = g.py = g.sy = my;
    const a = ang + fx.range(-prm.spread, prm.spread);
    g.tx = mx + Math.cos(a) * d;
    g.ty = my + Math.sin(a) * d;
    g.dur = d / prm.speed;
    const crit = fx.chance(st.crit);
    g.dmg = prm.dmg * dm * (crit ? st.critDmg : 1);
    g.radius = (def.blast ?? 100) * (1 + st.extraPellets * 0.1);
    g.knock = prm.knock;
    g.cluster = awake ? 3 : 0;
    w.grenades.push(g);
  }

  w.juice.muzzle(mx, my, ang, def.muzzle, ws.id === 'flamer' && awake);
  w.juice.cam.kick(-cos * def.recoil * 0.6, -sin * def.recoil * 0.6);
  w.juice.shake(def.shake);
  p.recoil = Math.max(p.recoil, def.recoil);
  if (ws.id !== 'flamer') {
    const snd = ws.id === 'launcher' ? 'launcher' : ws.id;
    w.juice.sound(snd as 'pistol', p.x, p.y, 0.9, fx.range(0.94, 1.06));
  }
}

export function throwGrenade(w: World, tx: number, ty: number): void {
  const p = w.player;
  const d = clamp(Math.hypot(tx - p.x, ty - p.y), 40, 440);
  const a = Math.atan2(ty - p.y, tx - p.x);
  const g = new Grenade();
  g.x = g.px = g.sx = p.x;
  g.y = g.py = g.sy = p.y;
  g.tx = p.x + Math.cos(a) * d;
  g.ty = p.y + Math.sin(a) * d;
  g.dur = 0.45 + d / 900;
  g.dmg = 130 * damageMul(w) * (1 + 0.08 * (w.night - 1));
  g.radius = 120;
  g.knock = 420;
  g.thrown = true;
  w.grenades.push(g);
  w.juice.sound('throw', p.x, p.y, 0.8);
}

/** 弾の線のうち、壁に入ったかを調べる位置（0..1） */
const WALL_SAMPLES = [0.25, 0.5, 0.75, 1];

export function updateBullets(w: World, dt: number): void {
  const map = w.map;
  for (let i = w.bullets.length - 1; i >= 0; i--) {
    const b = w.bullets[i];
    b.px = b.x;
    b.py = b.y;
    b.age += dt;
    const sp = Math.hypot(b.vx, b.vy);
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.travel -= sp * dt;
    if (b.kind === 1) {
      // 炎は減速して広がる
      b.vx *= Math.exp(-1.6 * dt);
      b.vy *= Math.exp(-1.6 * dt);
      // 止まりかけた炎は消す（残りの射程が尽きないまま、その場で燃え続けて光が大きくなっていくのを防ぐ）
      if (b.age > 1.8 || Math.hypot(b.vx, b.vy) < 70) b.dead = true;
      else if (fx.chance(0.5)) {
        w.juice.particles.spawn(b.blue ? PT.BLUEFIRE : PT.FIRE, b.x, b.y, b.vx * 0.3, b.vy * 0.3, fx.range(0.18, 0.32), fx.range(7, 12) + Math.min(b.age, 1.2) * 30, { drag: 3 });
      }
    }
    // 地形: このステップで進んだ線のどこで壁に入るか（壁の手前にいる敵には、先に当てる）
    let wallT = 2;
    for (const t of WALL_SAMPLES) {
      if (map.stopsBulletAt(b.px + (b.x - b.px) * t, b.py + (b.y - b.py) * t)) {
        wallT = t;
        break;
      }
    }
    if (!b.dead) {
      // ゾンビ
      const cands = w.grid.querySegment(b.px, b.py, b.x, b.y, b.kind === 1 ? 16 : 4, tmpZ);
      hitList.length = 0;
      for (const z of cands) {
        if (z.dead || z.spawnT < 0.3) continue;
        if (b.hits.includes(z.id)) continue;
        const t = segmentCircleT(b.px, b.py, b.x, b.y, z.x, z.y, z.r + (b.kind === 1 ? 10 : 2));
        if (t >= 0 && t <= wallT) hitList.push({ t, z });
      }
      if (hitList.length > 1) hitList.sort((a, c) => a.t - c.t);
      for (const { t, z } of hitList) {
        const hx = b.px + (b.x - b.px) * t;
        const hy = b.py + (b.y - b.py) * t;
        const ang = Math.atan2(b.vy, b.vx);
        b.hits.push(z.id);
        if (b.kind === 1) {
          w.damageZombie(z, b.dmg, { crit: b.crit, angle: ang, knock: b.knock, burn: b.burn, flame: true, silent: !b.crit, source: b.fromStruct ? 'turret' : 'player' });
        } else {
          w.damageZombie(z, b.dmg, { crit: b.crit, angle: ang, knock: b.knock, burn: b.burn, source: b.kind === 2 ? 'turret' : 'player' });
        }
        if (b.explosive) w.explode(hx, hy, 60, b.dmg * 2.2, { depth: 1, knock: 160, small: true });
        if (b.pierce > 0) {
          b.pierce--;
          b.dmg *= 0.85;
          continue;
        }
        b.dead = true;
        b.x = hx;
        b.y = hy;
        if (b.ricochet > 0) {
          const next = w.nearestZombie(hx, hy, 280, b.hits);
          if (next) {
            const a2 = Math.atan2(next.y - hy, next.x - hx);
            const nb = spawnBullet(w, hx, hy, a2, sp, 320, b.dmg * 0.75, { kind: 3, knock: b.knock * 0.5, crit: false, weapon: b.weapon, ricochet: b.ricochet - 1 });
            nb.hits = [...b.hits];
            w.juice.particles.spawn(PT.SPARK, hx, hy, Math.cos(a2) * 300, Math.sin(a2) * 300, 0.1, 1.6, { drag: 6 });
          }
        }
        break;
      }
    }
    if (!b.dead && wallT <= 1) {
      const wx = b.px + (b.x - b.px) * wallT;
      const wy = b.py + (b.y - b.py) * wallT;
      if (b.kind !== 1) w.juice.wallHit(wx, wy, Math.atan2(b.vy, b.vx));
      b.x = wx;
      b.y = wy;
      b.dead = true;
    }
    if (b.travel <= 0) b.dead = true;
    if (b.dead) {
      w.bullets[i] = w.bullets[w.bullets.length - 1];
      w.bullets.pop();
    }
  }
}

export function updateGrenades(w: World, dt: number): void {
  for (let i = w.grenades.length - 1; i >= 0; i--) {
    const g = w.grenades[i];
    g.px = g.x;
    g.py = g.y;
    g.t += dt;
    g.spin += dt * 14;
    const k = Math.min(1, g.t / g.dur);
    g.x = g.sx + (g.tx - g.sx) * k;
    g.y = g.sy + (g.ty - g.sy) * k;
    let boom = k >= 1;
    // 撃ち出した弾は途中で敵に当たっても爆発
    if (!g.thrown && !boom && g.t > 0.05) {
      for (const z of w.zombiesNear(g.x, g.y, 6)) {
        if (z.spawnT > 0.3) {
          boom = true;
          break;
        }
      }
      if (w.map.stopsBulletAt(g.x, g.y)) boom = true;
    }
    if (fx.chance(0.6)) w.juice.particles.spawn(PT.SMOKE, g.x, g.y, 0, 0, 0.5, 4, { drag: 2 });
    if (boom) {
      g.dead = true;
      w.explode(g.x, g.y, g.radius, g.dmg, { knock: g.knock, color: 'fire' });
      w.juice.stop(0.03);
      if (g.cluster > 0) {
        for (let k2 = 0; k2 < g.cluster; k2++) {
          const a = fx.range(0, Math.PI * 2);
          const d = fx.range(70, 120);
          const c = new Grenade();
          c.x = c.px = c.sx = g.x;
          c.y = c.py = c.sy = g.y;
          c.tx = g.x + Math.cos(a) * d;
          c.ty = g.y + Math.sin(a) * d;
          c.dur = 0.35 + k2 * 0.08;
          c.dmg = g.dmg * 0.45;
          c.radius = g.radius * 0.6;
          c.knock = g.knock * 0.5;
          c.thrown = true;
          w.grenades.push(c);
        }
      }
      w.grenades[i] = w.grenades[w.grenades.length - 1];
      w.grenades.pop();
    }
  }
}

export function spitAcid(w: World, z: Zombie, tx: number, ty: number): void {
  const a = new Acid();
  a.x = a.px = a.sx = z.x + Math.cos(z.angle) * 14;
  a.y = a.py = a.sy = z.y + Math.sin(z.angle) * 14;
  // 少し先読み
  a.tx = tx + fx.range(-20, 20);
  a.ty = ty + fx.range(-20, 20);
  a.dur = clamp(Math.hypot(a.tx - a.sx, a.ty - a.sy) / 480, 0.35, 0.95);
  a.dmg = z.dmg;
  w.acids.push(a);
  w.juice.sound('spit', z.x, z.y, 0.8);
}

/** 放物線で酸の塊を投げる（ボス用。落ちる所に印が出る） */
export function lobAcid(w: World, sx: number, sy: number, tx: number, ty: number, dmg: number): void {
  const a = new Acid();
  a.x = a.px = a.sx = sx;
  a.y = a.py = a.sy = sy;
  a.tx = tx;
  a.ty = ty;
  a.dur = clamp(Math.hypot(tx - sx, ty - sy) / 420, 0.55, 1.15);
  a.dmg = dmg;
  a.big = true;
  w.acids.push(a);
}

export function updateAcids(w: World, dt: number): void {
  const p = w.player;
  for (let i = w.acids.length - 1; i >= 0; i--) {
    const a = w.acids[i];
    a.px = a.x;
    a.py = a.y;
    a.t += dt;
    const k = Math.min(1, a.t / a.dur);
    a.x = a.sx + (a.tx - a.sx) * k;
    a.y = a.sy + (a.ty - a.sy) * k;
    if (fx.chance(0.7)) w.juice.particles.spawn(PT.ACID, a.x, a.y - Math.sin(k * Math.PI) * 50, 0, 0, 0.25, 3);
    if (k >= 1) {
      a.dead = true;
      const r = a.rock ? 60 : a.big ? 56 : 46;
      if (Math.hypot(p.x - a.x, p.y - a.y) < r + p.r) w.hurtPlayer(a.dmg, Math.atan2(p.y - a.y, p.x - a.x));
      if (Math.hypot(CX - a.x, CY - a.y) < r + FIRE_RADIUS) w.hurtFire(a.dmg * 0.6, 'acid');
      for (const s of w.structs) if (!s.dead && Math.hypot(s.x - a.x, s.y - a.y) < r + 16) w.hurtStruct(s, a.dmg * 2.5);
      if (!a.rock) {
        const pd = new Puddle();
        pd.x = a.x;
        pd.y = a.y;
        pd.r = a.big ? 54 : 44;
        pd.life = 3.5;
        pd.dps = 7 + w.night * 0.4;
        w.puddles.push(pd);
        w.juice.decals.stamp('acid', a.x, a.y, 1.1, fx.range(0, 6), 0.8);
        w.juice.sound('sizzle', a.x, a.y, 0.7);
        for (let k2 = 0; k2 < 10; k2++) {
          const an = fx.range(0, Math.PI * 2);
          w.juice.particles.spawn(PT.ACID, a.x, a.y, Math.cos(an) * fx.range(40, 140), Math.sin(an) * fx.range(40, 140), 0.5, 3, { z: 4, vz: fx.range(60, 140) });
        }
      } else {
        w.juice.dust(a.x, a.y, 10, 160);
        w.juice.shake(0.2);
        w.juice.sound('slam', a.x, a.y, 0.6);
      }
      w.acids[i] = w.acids[w.acids.length - 1];
      w.acids.pop();
    }
  }
  for (let i = w.puddles.length - 1; i >= 0; i--) {
    const pd = w.puddles[i];
    pd.t += dt;
    if (!p.downed && p.inv <= 0 && w.phase === 'night' && Math.hypot(p.x - pd.x, p.y - pd.y) < pd.r) {
      const d = pd.dps * dt * (1 - w.stats.armor);
      p.hp -= d;
      w.log.hurt += d;
      p.hurtT = Math.min(p.hurtT, 0.2);
      if (p.hp <= 0) {
        p.hp = 0.01;
        w.hurtPlayer(1, 0);
      }
    }
    if (fx.chance(dt * 6)) w.juice.particles.spawn(PT.ACID, pd.x + fx.range(-pd.r, pd.r) * 0.7, pd.y + fx.range(-pd.r, pd.r) * 0.7, 0, -20, 0.5, 2);
    if (pd.t >= pd.life) w.puddles.splice(i, 1);
  }
}
