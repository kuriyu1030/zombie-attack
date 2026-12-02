import { angleDamp, damp, dist2 } from '../core/math';
import { burnMul } from './weather';
import { fx } from '../core/rng';
import { PT } from '../gfx/particles';
import { CX, CY, FIRE_RADIUS, PLAY_RADIUS, cellIndex, toCell, inGrid } from './constants';
import { collideCells, collideFire } from './collide';
import type { Zombie, Structure } from './entities';
import type { World } from './world';
import { spitAcid } from './combat';
import { attack, blockingStructCell, flowDir, touchingStruct } from './aiCommon';
import { guntaiAI, nushiAI, ooguchiAI } from './bosses';
import { isBossKind } from './defs';

const neigh: Zombie[] = [];

export function updateZombies(w: World, dt: number): void {
  const p = w.player;
  const playerOk = !p.downed && w.phase === 'night';
  w.grid.clear();
  for (const z of w.zombies) if (!z.dead) w.grid.insert(z);

  for (const z of w.zombies) {
    if (z.dead) continue;
    z.px = z.x;
    z.py = z.y;
    z.spawnT = Math.min(1, z.spawnT + dt * 1.6);
    z.flash -= dt;
    z.hurtT += dt;
    z.lunge = damp(z.lunge, 0, 9, dt);
    z.attacking = false;
    if (z.shieldFlash > 0) z.shieldFlash -= dt;
    // 叫ぶ者の強化は時間で切れる
    if (z.buffT > 0) {
      z.buffT -= dt;
      if (z.buffT <= 0) z.buff = 0;
    }

    // 燃焼
    if (z.burn > 0) {
      z.burn -= dt;
      const d = z.burnDps * dt * burnMul(w);
      z.hp -= d;
      if (fx.chance(dt * 14)) {
        w.juice.particles.spawn(PT.FIRE, z.x + fx.range(-z.r, z.r) * 0.6, z.y + fx.range(-z.r, z.r) * 0.6, 0, -30, fx.range(0.25, 0.45), fx.range(6, 10));
      }
      if (z.hp <= 0) {
        w.killZombie(z, z.angle + Math.PI, 'fire', 10);
        continue;
      }
    }

    // ノックバックの減衰
    const kd = Math.exp(-11 * dt);
    z.kx *= kd;
    z.ky *= kd;

    if (z.kind === 'golden') goldenAI(w, z, dt, playerOk);
    else if (z.kind === 'nushi') nushiAI(w, z, dt, playerOk);
    else if (z.kind === 'ooguchi') ooguchiAI(w, z, dt, playerOk);
    else if (z.kind === 'guntai' || z.kind === 'bunshin') guntaiAI(w, z, dt, playerOk);
    else if (z.kind === 'screamer') screamerAI(w, z, dt, playerOk);
    else basicAI(w, z, dt, playerOk);

    // 押し合い
    if (!z.dead) separate(w, z);
    if (!z.dead && z.r > 19) {
      // 体の大きい敵が地形に挟まったら、少しのあいだ地形をすり抜けさせる
      z.stuckT += dt;
      if (z.ghostT > 0) z.ghostT -= dt;
      if (z.stuckT > 1.4) {
        const moving = !isBossKind(z.kind) || z.state === 0;
        if (moving && !z.attacking && Math.hypot(z.x - z.sx, z.y - z.sy) < 16) z.ghostT = 1.2;
        z.stuckT = 0;
        z.sx = z.x;
        z.sy = z.y;
      }
    }
    if (!z.dead) {
      if (z.ghostT > 0) {
        collideCells(z, (i) => !!blockingStructCell(w, i));
        if (w.map.isBlockedAt(z.x, z.y) && fx.chance(dt * 10)) {
          w.juice.particles.spawn(PT.DEBRIS, z.x + fx.range(-z.r, z.r), z.y + fx.range(-z.r, z.r), fx.range(-120, 120), fx.range(-120, 120), fx.range(0.4, 0.8), fx.range(3, 6), { drag: 2, vr: fx.range(-8, 8) });
          if (fx.chance(0.3)) w.juice.shake(0.08);
        }
      } else if (z.kind === 'crawler') collideCells(z, (i) => w.map.blocked[i] === 1);
      else collideCells(z, (i) => w.map.blocked[i] === 1 || !!blockingStructCell(w, i));
      collideFire(z);
      // 遊べる範囲の外へ出ない
      const dx = z.x - CX;
      const dy = z.y - CY;
      const d = Math.hypot(dx, dy);
      if (d > PLAY_RADIUS + 60) {
        z.x = CX + (dx / d) * (PLAY_RADIUS + 60);
        z.y = CY + (dy / d) * (PLAY_RADIUS + 60);
      }
    }
    z.vuln = 0;
    z.slowMul = 1;
  }

  // 死んだものを片付ける
  let j = 0;
  for (let i = 0; i < w.zombies.length; i++) {
    const z = w.zombies[i];
    if (!z.dead) w.zombies[j++] = z;
  }
  w.zombies.length = j;
}

function separate(w: World, z: Zombie): void {
  const list = w.grid.query(z.x, z.y, z.r * 2, neigh);
  for (const o of list) {
    if (o === z || o.dead) continue;
    const dx = z.x - o.x;
    const dy = z.y - o.y;
    const rr = z.r + o.r;
    const d2 = dx * dx + dy * dy;
    if (d2 >= rr * rr || d2 < 1e-6) continue;
    const d = Math.sqrt(d2);
    const overlap = rr - d;
    const ratio = o.def.mass / (z.def.mass + o.def.mass);
    const push = overlap * ratio * 0.6;
    z.x += (dx / d) * push;
    z.y += (dy / d) * push;
  }
}

function basicAI(w: World, z: Zombie, dt: number, playerOk: boolean): void {
  const p = w.player;
  const def = z.def;
  const dP2 = playerOk ? dist2(z.x, z.y, p.x, p.y) : Infinity;
  const chase = dP2 < def.aggro * def.aggro;
  z.aim = chase ? 'player' : 'fire';
  let dir: { x: number; y: number };
  const big = z.r > 19;
  const crawl = z.kind === 'crawler';
  if (chase) {
    if (dP2 < 140 * 140 || big || crawl) {
      const d = Math.sqrt(dP2) || 1;
      dir = { x: (p.x - z.x) / d, y: (p.y - z.y) / d };
    } else dir = flowDir(w.pflow, z, p.x, p.y);
  } else {
    dir = flowDir(big ? w.bflow : crawl ? w.cflow : w.flow, z, CX, CY);
  }
  // 這う者は柵の下をくぐる（くぐっているあいだは遅い）
  if (crawl) {
    const cx = toCell(z.x);
    const cy = toCell(z.y);
    if (inGrid(cx, cy) && blockingStructCell(w, cellIndex(cx, cy))) z.slowMul *= 0.45;
  }

  // 吐く者: 射程に入ったら止まって溜める
  if (z.kind === 'spitter') {
    const tx = chase ? p.x : CX;
    const ty = chase ? p.y : CY;
    const d = Math.hypot(tx - z.x, ty - z.y);
    z.atkCd -= dt;
    if (z.windup > 0) {
      z.windup += dt;
      z.angle = angleDamp(z.angle, Math.atan2(ty - z.y, tx - z.x), 10, dt);
      if (z.windup > 0.75) {
        z.windup = 0;
        z.atkCd = 2.8;
        spitAcid(w, z, tx, ty);
      }
      z.x += z.kx * dt;
      z.y += z.ky * dt;
      z.anim += dt * 0.5;
      return;
    }
    if (d < (def.range ?? 360) && z.atkCd <= 0 && z.spawnT >= 1) {
      z.windup = 0.001;
      return;
    }
  }

  // 膨れ: 目標に触れたら膨らんで破裂
  if (z.kind === 'bloater' && z.windup > 0) {
    z.windup += dt;
    if (z.windup > 0.55) {
      z.dead = true;
      w.explode(z.x, z.y, 100, 70 * (1 + 0.06 * (w.night - 1)), { color: 'acid', hurtsPlayer: true, hurtsFire: true, hurtsStructs: true, depth: 1 });
      w.juice.decals.stamp('pool', z.x, z.y, 1, 0, 0.7);
    }
    return;
  }

  const speed = z.speed * z.slowMul * (1 + z.buff * 0.4) * (z.attacking ? 0.2 : 1) * (0.25 + z.spawnT * 0.75);
  z.x += (dir.x * speed + z.kx) * dt;
  z.y += (dir.y * speed + z.ky) * dt;
  z.anim += dt * (speed / 28);
  z.angle = angleDamp(z.angle, Math.atan2(dir.y, dir.x), 7, dt);

  // 攻撃
  const contactP = chase && dP2 < (z.r + p.r + 7) * (z.r + p.r + 7);
  const dF = Math.hypot(z.x - CX, z.y - CY);
  const contactF = dF < FIRE_RADIUS + z.r + 7;
  let target: 'player' | 'fire' | Structure | null = null;
  if (contactP) target = 'player';
  else if (contactF) target = 'fire';
  else if (!crawl) {
    const s = touchingStruct(w, z, dir.x, dir.y);
    if (s) target = s;
  }
  if (target) {
    if (z.kind === 'bloater') {
      z.windup = 0.001;
      w.juice.sound('groan', z.x, z.y, 0.6, 1.4);
      return;
    }
    attack(w, z, target, dt);
    const tx = target === 'player' ? p.x : target === 'fire' ? CX : target.x;
    const ty = target === 'player' ? p.y : target === 'fire' ? CY : target.y;
    z.angle = angleDamp(z.angle, Math.atan2(ty - z.y, tx - z.x), 12, dt);
  } else if (z.kind !== 'spitter') {
    // 触れていない間は、触れてすぐ殴れるところ（0.15秒）まで待ちを減らす。
    // 吐く者は同じ待ちを「吐くまで」に使うので、ここで止めない（止めると、いつまでも吐けない）
    z.atkCd = Math.max(z.atkCd - dt, 0.15);
  }

  // ときどき唸る
  if (fx.chance(dt * 0.05)) w.juice.sound(z.kind === 'dog' ? 'bark' : 'groan', z.x, z.y, 0.5, z.kind === 'brute' ? 0.7 : z.kind === 'crawler' ? 1.3 : fx.range(0.85, 1.15));
}

/** 叫ぶ者: 群れの後ろに控え、叫んで周りを速くする。近寄られると逃げる */
const SCREAM_R = 320;
function screamerAI(w: World, z: Zombie, dt: number, playerOk: boolean): void {
  const p = w.player;
  const dP = playerOk ? Math.hypot(p.x - z.x, p.y - z.y) : Infinity;
  const dF = Math.hypot(z.x - CX, z.y - CY);
  z.atkCd -= dt;
  if (z.windup > 0) {
    // 叫ぶ前の溜め（口が光る）
    z.windup += dt;
    z.x += z.kx * dt;
    z.y += z.ky * dt;
    z.anim += dt * 0.3;
    if (z.windup >= 0.85) {
      z.windup = 0;
      z.atkCd = 7;
      let n = 0;
      for (const o of w.zombiesNear(z.x, z.y, SCREAM_R)) {
        if (o === z || isBossKind(o.kind) || o.kind === 'golden' || o.kind === 'screamer') continue;
        o.buff = 1;
        o.buffT = Math.max(o.buffT, 6);
        n++;
      }
      w.juice.ring(z.x, z.y, 16, SCREAM_R, 0.6, '#e3b8ff', 4);
      w.juice.sound('scream', z.x, z.y, 0.9, fx.range(0.95, 1.08));
      if (n > 0) w.juice.text(z.x, z.y - 26, '叫んだ', '#e3b8ff', 18);
    }
    return;
  }
  // 周りに仲間がいたら叫ぶ
  if (z.atkCd <= 0 && z.spawnT >= 1 && dF < 820) {
    let n = 0;
    for (const o of w.zombiesNear(z.x, z.y, SCREAM_R)) if (o !== z && !isBossKind(o.kind)) n++;
    if (n >= 3) {
      z.windup = 0.001;
      return;
    }
  }
  let dx: number;
  let dy: number;
  let speed = z.speed * z.slowMul * (0.25 + z.spawnT * 0.75);
  if (dP < 220) {
    // 逃げる（外側へ出すぎないよう少し横へ）
    let a = Math.atan2(z.y - p.y, z.x - p.x);
    if (dF > PLAY_RADIUS - 180) a += Math.sin(a - Math.atan2(z.y - CY, z.x - CX)) > 0 ? 1.2 : -1.2;
    dx = Math.cos(a);
    dy = Math.sin(a);
    speed *= 1.1;
  } else if (dF > 400) {
    const d = flowDir(w.flow, z, CX, CY);
    dx = d.x;
    dy = d.y;
  } else {
    // 火から一定の距離で、ゆっくり回る
    const a = Math.atan2(z.y - CY, z.x - CX) + 0.5;
    dx = CX + Math.cos(a) * 400 - z.x;
    dy = CY + Math.sin(a) * 400 - z.y;
    const l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
    speed *= 0.35;
  }
  z.x += (dx * speed + z.kx) * dt;
  z.y += (dy * speed + z.ky) * dt;
  z.anim += dt * (speed / 26);
  z.angle = angleDamp(z.angle, Math.atan2(dy, dx), 7, dt);
  if (playerOk && dP < z.r + p.r + 7) attack(w, z, 'player', dt);
  else if (dF < FIRE_RADIUS + z.r + 7) attack(w, z, 'fire', dt);
}

function goldenAI(w: World, z: Zombie, dt: number, playerOk: boolean): void {
  const p = w.player;
  z.fleeT += dt;
  if (z.fleeT > 26) {
    z.dead = true;
    w.juice.sparkle(z.x, z.y, 20);
    w.juice.text(z.x, z.y - 20, '逃げられた', '#d9c9a0', 18);
    w.emit({ type: 'goldenEscaped' });
    return;
  }
  if (fx.chance(dt * 8)) w.juice.particles.spawn(PT.GOLD, z.x + fx.range(-10, 10), z.y + fx.range(-10, 10), 0, -20, 0.5, 3);
  const dP = playerOk ? Math.hypot(p.x - z.x, p.y - z.y) : Infinity;
  let dx: number;
  let dy: number;
  let speed = z.speed * z.slowMul;
  if (dP < 430) {
    dx = z.x - p.x;
    dy = z.y - p.y;
    // 外周へ逃げすぎないよう、少し横へ
    const toC = Math.atan2(CY - z.y, CX - z.x);
    const away = Math.atan2(dy, dx);
    const wob = Math.sin(z.fleeT * 2.3) * 0.6;
    const d = Math.hypot(z.x - CX, z.y - CY);
    const ang = d > PLAY_RADIUS - 160 ? toC + Math.PI / 2 * Math.sign(Math.sin(away - toC) || 1) : away + wob;
    dx = Math.cos(ang);
    dy = Math.sin(ang);
  } else {
    // うろうろしながら火の周りを回る
    const a = Math.atan2(z.y - CY, z.x - CX) + 0.5;
    const r = 380;
    const tx = CX + Math.cos(a) * r;
    const ty = CY + Math.sin(a) * r;
    dx = tx - z.x;
    dy = ty - z.y;
    speed *= 0.6;
  }
  const l = Math.hypot(dx, dy) || 1;
  z.x += ((dx / l) * speed + z.kx) * dt;
  z.y += ((dy / l) * speed + z.ky) * dt;
  z.angle = angleDamp(z.angle, Math.atan2(dy, dx), 8, dt);
  z.anim += dt * (speed / 26);
}

