// ボスの行動: ヌシ・大口・群体（と分かれた体）
import { angleDamp } from '../core/math';
import { fx } from '../core/rng';
import { PT } from '../gfx/particles';
import { CX, CY, FIRE_RADIUS, PLAY_RADIUS } from './constants';
import { collideCells } from './collide';
import { attack, flowDir, touchingStruct } from './aiCommon';
import { lobAcid } from './combat';
import { isBossKind } from './defs';
import type { Zombie } from './entities';
import type { World } from './world';

/** 点と線分の距離 */
function segDist(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / l2));
  return Math.hypot(px - (x0 + dx * t), py - (y0 + dy * t));
}

/** ボス共通: 誰を狙うか。撃たれたら追い、長引いたら篝火へ直進する */
function bossTarget(w: World, z: Zombie, dt: number, playerOk: boolean, near: number): { chase: boolean; tx: number; ty: number; dT: number; dP: number; desperate: boolean } {
  const p = w.player;
  z.stateT += dt;
  z.age += dt;
  if (z.aggroT > 0) z.aggroT -= dt;
  if (z.cueT > 0) z.cueT -= dt;
  // 安全装置: どの状態でも8秒以上は続けない
  if (z.state !== 0 && z.stateT > 8) {
    z.state = 0;
    z.stateT = 0;
    z.windup = 0;
  }
  // 安全装置: 長引いたら地形を無視して篝火へまっすぐ向かう（必ず決着がつくように）
  const desperate = z.age > 150;
  if (desperate) z.ghostT = Math.max(z.ghostT, 0.3);
  const dP = playerOk ? Math.hypot(p.x - z.x, p.y - z.y) : Infinity;
  const chase = playerOk && (dP < near || (z.aggroT > 0 && dP < 1100 && !desperate));
  const tx = chase ? p.x : CX;
  const ty = chase ? p.y : CY;
  const dT = chase ? dP : Math.hypot(CX - z.x, CY - z.y);
  return { chase, tx, ty, dT, dP, desperate };
}

/** ボス共通: 歩いて、触れたものを殴る */
function bossWalk(w: World, z: Zombie, dt: number, playerOk: boolean, t: ReturnType<typeof bossTarget>, speed: number): void {
  const p = w.player;
  const dir = t.chase || t.desperate ? { x: (t.tx - z.x) / (t.dT || 1), y: (t.ty - z.y) / (t.dT || 1) } : flowDir(w.bflow, z, CX, CY);
  z.x += (dir.x * speed * z.slowMul + z.kx * 0.2) * dt;
  z.y += (dir.y * speed * z.slowMul + z.ky * 0.2) * dt;
  z.angle = angleDamp(z.angle, Math.atan2(dir.y, dir.x), 4, dt);
  z.anim += dt * (speed / 40);
  const dF = Math.hypot(z.x - CX, z.y - CY);
  if (dF < FIRE_RADIUS + z.r + 8) attack(w, z, 'fire', dt);
  else if (playerOk && t.dP < z.r + p.r + 10) attack(w, z, 'player', dt);
  else {
    const s = touchingStruct(w, z, dir.x, dir.y);
    if (s) attack(w, z, s, dt);
  }
  if (fx.chance(dt * 3)) w.juice.dust(z.x - Math.cos(z.angle) * z.r * 0.6, z.y - Math.sin(z.angle) * z.r * 0.6, 1, 40);
}

function toState(z: Zombie, s: number, windup = 0): void {
  z.state = s;
  z.stateT = 0;
  z.windup = windup;
}

/** 輪の外へ出ないように置く */
function clampToPlay(x: number, y: number, margin = 80): { x: number; y: number } {
  const dx = x - CX;
  const dy = y - CY;
  const d = Math.hypot(dx, dy);
  const R = PLAY_RADIUS - margin;
  if (d <= R) return { x, y };
  return { x: CX + (dx / d) * R, y: CY + (dy / d) * R };
}

/** 周りに手下を出す */
function spawnBrood(w: World, z: Zombie, kind: 'crawler' | 'walker' | 'runner', n: number, r: number): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + fx.range(-0.3, 0.3);
    let { x, y } = clampToPlay(z.x + Math.cos(a) * r, z.y + Math.sin(a) * r);
    if (w.map.isBlockedAt(x, y)) {
      x = z.x;
      y = z.y;
    }
    const m = w.spawnZombie(kind, x, y);
    m.spawnT = 0.5;
    m.kx = Math.cos(a) * 260;
    m.ky = Math.sin(a) * 260;
  }
}

/* ---- ボス「ヌシ」 ----
 * 0 歩く / 1 突進の溜め / 2 突進 / 3 叩きつけの溜め / 4 叩きつけ（衝撃波） / 5 隙 / 6 咆哮（仲間を呼ぶ）
 */
export function nushiAI(w: World, z: Zombie, dt: number, playerOk: boolean): void {
  const p = w.player;
  const enraged = z.hp < z.maxHp * 0.45;
  z.stateT += dt;
  z.age += dt;
  if (z.aggroT > 0) z.aggroT -= dt;
  // 安全装置: どの状態でも8秒以上は続けない
  if (z.state !== 0 && z.stateT > 8) {
    z.state = 0;
    z.stateT = 0;
    z.windup = 0;
  }
  // 安全装置: 長引いたら地形を無視して篝火へまっすぐ向かう（必ず決着がつくように）
  const desperate = z.age > 150;
  if (desperate) z.ghostT = Math.max(z.ghostT, 0.3);
  // 近くにいる者か、撃ってきた者を追う。どちらでもなければ篝火へ
  const dP = playerOk ? Math.hypot(p.x - z.x, p.y - z.y) : Infinity;
  const chase = playerOk && (dP < 280 || (z.aggroT > 0 && dP < 1100 && !desperate));
  const tx = chase ? p.x : CX;
  const ty = chase ? p.y : CY;
  const dT = chase ? dP : Math.hypot(CX - z.x, CY - z.y);
  switch (z.state) {
    case 0: {
      const dir = chase || desperate ? { x: (tx - z.x) / (dT || 1), y: (ty - z.y) / (dT || 1) } : flowDir(w.bflow, z, CX, CY);
      const sp = z.speed * (enraged ? 1.25 : 1);
      z.x += (dir.x * sp + z.kx * 0.2) * dt;
      z.y += (dir.y * sp + z.ky * 0.2) * dt;
      z.angle = angleDamp(z.angle, Math.atan2(dir.y, dir.x), 4, dt);
      z.anim += dt * 1.6;
      // 触れているものを殴る
      const dF = Math.hypot(z.x - CX, z.y - CY);
      if (dF < FIRE_RADIUS + z.r + 8) attack(w, z, 'fire', dt);
      else if (playerOk && dT < z.r + p.r + 10) attack(w, z, 'player', dt);
      else {
        const s = touchingStruct(w, z, dir.x, dir.y);
        if (s) attack(w, z, s, dt);
      }
      if (fx.chance(dt * 3)) w.juice.dust(z.x - Math.cos(z.angle) * 30, z.y - Math.sin(z.angle) * 30, 1, 40);
      const wait = enraged ? 2.0 : 3.0;
      if (z.stateT > wait && z.spawnT >= 1) {
        if (enraged && z.buff === 0) {
          z.buff = 1;
          z.state = 6;
        } else if (chase && dT > 230) {
          z.state = 1;
        } else if (dT < 330) {
          z.state = 3;
        } else {
          // まだ遠い: 歩き続けて、1秒後にまた考える
          z.stateT = wait - 1;
          break;
        }
        z.stateT = 0;
        z.windup = 0;
        if (z.state === 1) w.juice.sound('bossRoar', z.x, z.y, 0.8, 1.1);
      }
      break;
    }
    case 1: {
      // 突進の溜め: 最初の6割は狙いを追う
      const dur = enraged ? 0.75 : 1.0;
      if (z.stateT < dur * 0.6) {
        z.tx = tx;
        z.ty = ty;
        z.angle = angleDamp(z.angle, Math.atan2(ty - z.y, tx - z.x), 10, dt);
      }
      z.x += z.kx * 0.1 * dt;
      z.y += z.ky * 0.1 * dt;
      if (fx.chance(dt * 12)) w.juice.dust(z.x, z.y, 1, 90);
      if (z.stateT >= dur) {
        z.state = 2;
        z.stateT = 0;
        z.windup = 0;
        w.juice.shake(0.3);
      }
      break;
    }
    case 2: {
      const sp = enraged ? 640 : 560;
      const cx = Math.cos(z.angle);
      const cy = Math.sin(z.angle);
      const bx = z.x;
      const by = z.y;
      z.x += cx * sp * dt;
      z.y += cy * sp * dt;
      z.anim += dt * 5;
      if (fx.chance(0.8)) w.juice.dust(z.x - cx * 40, z.y - cy * 40, 1, 60);
      // プレイヤー
      if (playerOk && z.windup === 0 && Math.hypot(p.x - z.x, p.y - z.y) < z.r + p.r) {
        z.windup = 1;
        w.hurtPlayer(z.dmg * 1.3, z.angle);
        p.vx += cx * 500;
        p.vy += cy * 500;
      }
      // 施設を吹き飛ばす
      for (const s of w.structs) {
        if (s.dead) continue;
        if (Math.hypot(s.x - z.x, s.y - z.y) < z.r + 22) {
          w.hurtStruct(s, 280 * (1 + 0.1 * w.night));
          w.juice.shake(0.25);
        }
      }
      // 雑魚も弾き飛ばす
      for (const o of w.zombiesNear(z.x, z.y, z.r)) {
        if (o === z) continue;
        o.kx += cx * 400;
        o.ky += cy * 400;
      }
      // 地形・篝火にぶつかった
      const before = { x: z.x, y: z.y };
      collideCells(z, (i) => w.map.blocked[i] === 1);
      const hitWall = Math.hypot(before.x - z.x, before.y - z.y) > 2;
      const hitFire = Math.hypot(z.x - CX, z.y - CY) < FIRE_RADIUS + z.r + 4;
      if (hitFire) w.hurtFire(z.dmg * 0.5, 'nushi');
      if (hitWall || hitFire || z.stateT > 1.15) {
        z.state = 5;
        z.stateT = 0;
        z.windup = hitWall || hitFire ? 1.6 : 0.9;
        if (hitWall || hitFire) {
          w.juice.shake(0.6);
          w.juice.sound('slam', z.x, z.y, 1);
          w.juice.dust(z.x + cx * 40, z.y + cy * 40, 14, 200);
          w.juice.text(z.x, z.y - z.r - 20, '隙あり', '#ffe08a', 22);
        }
      }
      void bx;
      void by;
      break;
    }
    case 3: {
      const dur = enraged ? 0.6 : 0.85;
      z.angle = angleDamp(z.angle, Math.atan2(ty - z.y, tx - z.x), 6, dt);
      if (z.stateT >= dur) {
        z.state = 4;
        z.stateT = 0;
        z.windup = 0;
        w.juice.sound('slam', z.x, z.y, 1.1);
        w.juice.shake(0.7);
        w.juice.ring(z.x, z.y, 30, 300, 0.45, '#ffcf8a', 8);
        w.juice.dust(z.x, z.y, 24, 260);
        w.juice.decals.stamp('scorch', z.x, z.y, 1.2, fx.range(0, 6), 0.5);
        for (const s of w.structs) if (!s.dead && Math.hypot(s.x - z.x, s.y - z.y) < 300) w.hurtStruct(s, 70 * (1 + 0.1 * w.night));
        if (Math.hypot(CX - z.x, CY - z.y) < 300) w.hurtFire(10, 'nushi');
      }
      break;
    }
    case 4: {
      // 衝撃波（輪の帯に入っていたら当たる。ダッシュの無敵でかわせる）
      const R = 300 * Math.min(1, z.stateT / 0.45);
      if (playerOk && z.windup === 0) {
        const d = Math.hypot(p.x - z.x, p.y - z.y);
        if (Math.abs(d - R) < 30) {
          z.windup = 1;
          w.hurtPlayer(z.dmg, Math.atan2(p.y - z.y, p.x - z.x));
        }
      }
      if (z.stateT >= 0.45) {
        z.state = 5;
        z.stateT = 0;
        z.windup = 0.8;
      }
      break;
    }
    case 5: {
      // 隙（被ダメ1.5倍）
      z.x += z.kx * 0.15 * dt;
      z.y += z.ky * 0.15 * dt;
      if (z.stateT >= z.windup) {
        z.state = 0;
        z.stateT = 0;
        z.windup = 0;
      }
      break;
    }
    case 6: {
      // 咆哮: 周りに仲間を呼ぶ
      if (z.windup === 0) {
        z.windup = 1;
        w.juice.sound('bossRoar', z.x, z.y, 1, 0.9);
        w.juice.shake(0.8);
        w.juice.ring(z.x, z.y, 20, 500, 0.8, '#ff6a4a', 5);
        w.juice.text(z.x, z.y - z.r - 24, '仲間を呼んだ', '#ff8a6a', 22);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const r = 560 + fx.range(0, 120);
          let sx = z.x + Math.cos(a) * r;
          let sy = z.y + Math.sin(a) * r;
          if (w.map.isBlockedAt(sx, sy)) {
            sx = CX + Math.cos(a) * 980;
            sy = CY + Math.sin(a) * 980;
          }
          const m = w.spawnZombie(i % 2 === 0 ? 'runner' : 'walker', sx, sy);
          m.buff = 1;
        }
      }
      if (z.stateT > 1.6) {
        z.state = 0;
        z.stateT = 0;
        z.windup = 0;
      }
      break;
    }
  }
}

/* ---- ボス「大口」 ----
 * 0 歩く / 1 吸い込みの溜め / 2 吸い込み / 3 吐き出しの溜め / 4 吐き出し / 5 隙 / 6 産み落とし
 * 口を開けて吸っているあいだは、正面から撃つと2倍効く（危ないほど得をする）
 */
export function ooguchiAI(w: World, z: Zombie, dt: number, playerOk: boolean): void {
  const p = w.player;
  const enraged = z.hp < z.maxHp * 0.4;
  const t = bossTarget(w, z, dt, playerOk, 300);
  // 体力が 2/3・1/3 を切ったら、腹から手下を吐き出す（z.buff に回数を数える）
  const births = z.hp < z.maxHp / 3 ? 2 : z.hp < (z.maxHp * 2) / 3 ? 1 : 0;
  if (births > z.buff && (z.state === 0 || z.state === 5)) {
    z.buff++;
    toState(z, 6);
  }
  switch (z.state) {
    case 0: {
      bossWalk(w, z, dt, playerOk, t, z.speed * (enraged ? 1.2 : 1));
      const wait = enraged ? 2.2 : 3.0;
      if (z.stateT > wait && z.spawnT >= 1) {
        if (playerOk && t.dP < 560 && (t.chase || t.dP < 420)) {
          toState(z, 1);
          w.juice.sound('bossRoar', z.x, z.y, 0.5, 1.5);
        } else if (t.dT < 640) {
          toState(z, 3);
        } else z.stateT = wait - 1;
      }
      break;
    }
    case 1: {
      // 吸い込みの溜め: プレイヤーへ向き直る
      const dur = enraged ? 0.7 : 0.95;
      if (playerOk) z.angle = angleDamp(z.angle, Math.atan2(p.y - z.y, p.x - z.x), 6, dt);
      z.x += z.kx * 0.1 * dt;
      z.y += z.ky * 0.1 * dt;
      if (z.stateT >= dur) {
        toState(z, 2);
        w.juice.sound('inhale', z.x, z.y, 1);
        w.juice.shake(0.2);
      }
      break;
    }
    case 2: {
      // 吸い込み: 口へ引き寄せる。口に触れたら噛まれる
      const dur = enraged ? 3.0 : 2.5;
      if (playerOk) z.angle = angleDamp(z.angle, Math.atan2(p.y - z.y, p.x - z.x), 1.4, dt);
      const c = Math.cos(z.angle);
      const s = Math.sin(z.angle);
      const mx = z.x + c * z.r * 0.8;
      const my = z.y + s * z.r * 0.8;
      if (playerOk && z.windup === 0) {
        const dx = mx - p.x;
        const dy = my - p.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < 640) {
          const front = Math.max(0, -(dx * c + dy * s) / d);
          const pull = (95 + 175 * (1 - d / 640)) * (0.4 + 0.6 * front) * (enraged ? 1.15 : 1) * (p.dashT > 0 ? 0.3 : 1);
          p.x += (dx / d) * pull * dt;
          p.y += (dy / d) * pull * dt;
          collideCells(p, (i) => w.map.blocked[i] === 1);
        }
        if (d < 30 + p.r) {
          z.windup = 1;
          w.hurtPlayer(z.dmg * 1.5, Math.atan2(-dy, -dx));
          p.vx = (-dx / d) * 640;
          p.vy = (-dy / d) * 640;
          w.juice.shake(0.7);
          w.juice.sound('slam', z.x, z.y, 1, 1.3);
          w.juice.text(mx, my - 30, '噛まれた', '#ff8a6a', 22);
        }
      }
      // 小物も吸い寄せる
      for (const o of w.zombiesNear(mx, my, 300)) {
        if (o === z || isBossKind(o.kind)) continue;
        const dx = mx - o.x;
        const dy = my - o.y;
        const d = Math.hypot(dx, dy) || 1;
        o.kx += (dx / d) * 500 * dt;
        o.ky += (dy / d) * 500 * dt;
      }
      // 吸い込まれる風
      for (let i = 0; i < 3; i++) {
        if (!fx.chance(0.7)) continue;
        const a = z.angle + fx.range(-0.75, 0.75);
        const r = fx.range(120, 520);
        const x = mx + Math.cos(a) * r;
        const y = my + Math.sin(a) * r;
        w.juice.particles.spawn(PT.DUST, x, y, (mx - x) * 2.2, (my - y) * 2.2, fx.range(0.3, 0.45), fx.range(3, 6), { drag: 0.5 });
      }
      if (z.stateT >= dur || z.windup === 1) toState(z, 5, z.windup === 1 ? 0.9 : 1.3);
      break;
    }
    case 3: {
      // 吐き出しの溜め: 腹が膨らむ
      const dur = enraged ? 0.6 : 0.8;
      z.angle = angleDamp(z.angle, Math.atan2(t.ty - z.y, t.tx - z.x), 6, dt);
      if (fx.chance(dt * 10)) w.juice.particles.spawn(PT.ACID, z.x + fx.range(-20, 20), z.y + fx.range(-20, 20), 0, -30, 0.4, 3);
      if (z.stateT >= dur) {
        toState(z, 4);
        const n = enraged ? 7 : 5;
        const base = Math.atan2(t.ty - z.y, t.tx - z.x);
        const dist = Math.max(170, Math.min(520, t.dT));
        const sx = z.x + Math.cos(z.angle) * z.r * 0.8;
        const sy = z.y + Math.sin(z.angle) * z.r * 0.8;
        for (let i = 0; i < n; i++) {
          const a = base + (i / (n - 1) - 0.5) * 1.1 + fx.range(-0.06, 0.06);
          const d = dist * fx.range(0.75, 1.1);
          const pt = clampToPlay(z.x + Math.cos(a) * d, z.y + Math.sin(a) * d, 40);
          lobAcid(w, sx, sy, pt.x, pt.y, z.dmg * 0.45);
        }
        w.juice.sound('spit', z.x, z.y, 1, 0.6);
        w.juice.shake(0.25);
      }
      break;
    }
    case 4:
      if (z.stateT >= 0.4) toState(z, 5, 0.8);
      break;
    case 5:
      // 隙（被ダメ1.5倍）
      z.x += z.kx * 0.15 * dt;
      z.y += z.ky * 0.15 * dt;
      if (z.stateT >= z.windup) toState(z, 0);
      break;
    case 6: {
      // 産み落とし
      if (fx.chance(dt * 20)) w.juice.shake(0.06);
      if (z.windup === 0 && z.stateT >= 0.7) {
        z.windup = 1;
        w.juice.sound('split', z.x, z.y, 1);
        w.juice.text(z.x, z.y - z.r - 24, '腹から這い出た', '#ff8a6a', 22);
        w.juice.kill(z.x, z.y, z.angle, z.r * 1.2, 2);
        spawnBrood(w, z, w.night >= 11 ? 'crawler' : 'walker', enraged ? 8 : 6, z.r + 20);
      }
      if (z.stateT >= 1.4) toState(z, 0);
      break;
    }
  }
}

/* ---- ボス「群体」と、分かれた体 ----
 * 0 歩く / 1 触手の溜め（赤い筋） / 2 叩きつけ / 5 隙 / 6 剥がれ落ち（這う者を落とす）
 * 群体は体力が半分になると三つに分かれる（World.splitColony）
 */
export const TENDRIL_W = 22;
export function tendrilLen(z: Zombie): number {
  return z.kind === 'guntai' ? 400 : 300;
}

export function guntaiAI(w: World, z: Zombie, dt: number, playerOk: boolean): void {
  const p = w.player;
  const main = z.kind === 'guntai';
  if (main && z.hp <= z.maxHp * 0.5) {
    w.splitColony(z);
    return;
  }
  const t = bossTarget(w, z, dt, playerOk, main ? 300 : 360);
  switch (z.state) {
    case 0: {
      bossWalk(w, z, dt, playerOk, t, z.speed);
      const wait = main ? 2.5 : 1.7 + (z.variant % 3) * 0.35;
      if (z.stateT > wait && z.spawnT >= 1) {
        if (t.dT < (main ? 430 : 330)) {
          toState(z, 1);
          const base = Math.atan2(t.ty - z.y, t.tx - z.x);
          z.aims.length = 0;
          if (!main) z.aims.push(base);
          else if (z.buff % 3 === 2) {
            // 三回に一度は全周
            for (let i = 0; i < 6; i++) z.aims.push(base + (i / 6) * Math.PI * 2);
          } else z.aims.push(base, base - 0.8, base + 0.8);
          z.buff++;
          w.juice.sound('groan', z.x, z.y, 0.8, main ? 0.6 : 0.8);
        } else if (main && z.cueT <= 0) {
          z.cueT = 10;
          toState(z, 6);
        } else z.stateT = wait - 0.8;
      }
      break;
    }
    case 1: {
      // 溜め: 筋の向きは決まったまま（見えたら避けられる）
      const dur = main ? 1.0 : 0.8;
      z.x += z.kx * 0.1 * dt;
      z.y += z.ky * 0.1 * dt;
      z.angle = angleDamp(z.angle, z.aims[0] ?? z.angle, 5, dt);
      if (z.stateT >= dur) toState(z, 2);
      break;
    }
    case 2: {
      if (z.windup === 0) {
        z.windup = 1;
        const L = tendrilLen(z);
        let hitP = false;
        for (const a of z.aims) {
          const c = Math.cos(a);
          const s = Math.sin(a);
          const x0 = z.x + c * z.r * 0.4;
          const y0 = z.y + s * z.r * 0.4;
          const x1 = z.x + c * L;
          const y1 = z.y + s * L;
          if (playerOk && !hitP && p.inv <= 0 && segDist(p.x, p.y, x0, y0, x1, y1) < TENDRIL_W + p.r) {
            hitP = true;
            w.hurtPlayer(z.dmg * 1.1, a);
            p.vx += c * 380;
            p.vy += s * 380;
          }
          if (segDist(CX, CY, x0, y0, x1, y1) < TENDRIL_W + FIRE_RADIUS) w.hurtFire(z.dmg * 0.45, z.kind);
          for (const st of w.structs) {
            if (!st.dead && segDist(st.x, st.y, x0, y0, x1, y1) < TENDRIL_W + 16) w.hurtStruct(st, 110 * (1 + 0.1 * w.night));
          }
          for (const o of w.zombiesNear((x0 + x1) / 2, (y0 + y1) / 2, L / 2)) {
            if (o === z || isBossKind(o.kind)) continue;
            if (segDist(o.x, o.y, x0, y0, x1, y1) < TENDRIL_W + o.r) {
              o.kx += -s * 300;
              o.ky += c * 300;
            }
          }
          for (let k = 0; k < 8; k++) {
            const u = fx.r();
            w.juice.dust(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, 1, 120);
          }
          w.juice.decals.stamp('scorch', x0 + (x1 - x0) * 0.6, y0 + (y1 - y0) * 0.6, main ? 0.8 : 0.6, a, 0.35);
        }
        w.juice.sound('slam', z.x, z.y, main ? 1 : 0.7, main ? 0.9 : 1.2);
        w.juice.shake(main ? 0.5 : 0.3);
      }
      if (z.stateT >= 0.3) toState(z, 5, main ? 1.0 : 0.7);
      break;
    }
    case 5:
      z.x += z.kx * 0.15 * dt;
      z.y += z.ky * 0.15 * dt;
      if (z.stateT >= z.windup) toState(z, 0);
      break;
    case 6: {
      // 体の一部が剥がれ落ちて這い出す
      if (fx.chance(dt * 16)) w.juice.shake(0.05);
      if (z.windup === 0 && z.stateT >= 0.6) {
        z.windup = 1;
        w.juice.sound('split', z.x, z.y, 0.8, 1.2);
        w.juice.text(z.x, z.y - z.r - 24, '剥がれ落ちた', '#ff8ad0', 22);
        spawnBrood(w, z, 'crawler', 4, z.r + 16);
      }
      if (z.stateT >= 1.2) toState(z, 0);
      break;
    }
  }
}
