import { angleDamp, clamp, damp, dist2 } from '../core/math';
import { fx } from '../core/rng';
import { PT } from '../gfx/particles';
import { CELL, CX, CY, FIRE_RADIUS, GRID, PLAY_RADIUS, cellIndex, toCell, inGrid } from './constants';
import { collideCells, collideFire } from './collide';
import type { Zombie, Structure } from './entities';
import type { FlowField } from './flowfield';
import type { World } from './world';
import { spitAcid } from './combat';

const neigh: Zombie[] = [];

/** フローフィールドに沿った進行方向（2マス先を見る） */
function flowDir(f: FlowField, z: Zombie, gx: number, gy: number): { x: number; y: number } {
  const cx = toCell(z.x);
  const cy = toCell(z.y);
  let tx = gx;
  let ty = gy;
  if (inGrid(cx, cy)) {
    const c = cellIndex(cx, cy);
    const n = f.next[c];
    if (n >= 0) {
      const n2 = f.next[n];
      const t = n2 >= 0 ? n2 : n;
      tx = (t % GRID) * CELL + CELL / 2;
      ty = ((t / GRID) | 0) * CELL + CELL / 2;
      // 1マス目と2マス目の中間を狙って角を滑らかに
      if (n2 >= 0) {
        const ax = (n % GRID) * CELL + CELL / 2;
        const ay = ((n / GRID) | 0) * CELL + CELL / 2;
        tx = (tx + ax) * 0.5;
        ty = (ty + ay) * 0.5;
      }
    }
  }
  const dx = tx - z.x;
  const dy = ty - z.y;
  const d = Math.hypot(dx, dy) || 1;
  return { x: dx / d, y: dy / d };
}

function blockingStructCell(w: World, i: number): Structure | null {
  const s = w.structGrid[i];
  return s && s.def.blocks && !s.dead ? s : null;
}

/** 進行方向にある、接している施設 */
function touchingStruct(w: World, z: Zombie, dirX: number, dirY: number): Structure | null {
  const cx0 = toCell(z.x - z.r - 4);
  const cy0 = toCell(z.y - z.r - 4);
  const cx1 = toCell(z.x + z.r + 4);
  const cy1 = toCell(z.y + z.r + 4);
  let best: Structure | null = null;
  let bestDot = 0.15;
  for (let cy = cy0; cy <= cy1; cy++)
    for (let cx = cx0; cx <= cx1; cx++) {
      if (!inGrid(cx, cy)) continue;
      const s = blockingStructCell(w, cellIndex(cx, cy));
      if (!s) continue;
      const nx = clamp(z.x, cx * CELL, cx * CELL + CELL);
      const ny = clamp(z.y, cy * CELL, cy * CELL + CELL);
      const d = Math.hypot(z.x - nx, z.y - ny);
      if (d > z.r + 5) continue;
      const tx = s.x - z.x;
      const ty = s.y - z.y;
      const tl = Math.hypot(tx, ty) || 1;
      const dot = (tx / tl) * dirX + (ty / tl) * dirY;
      if (dot > bestDot) {
        bestDot = dot;
        best = s;
      }
    }
  return best;
}

function attack(w: World, z: Zombie, target: 'player' | 'fire' | Structure, dt: number): void {
  z.attacking = true;
  z.atkCd -= dt;
  if (z.atkCd > 0) return;
  const rate = z.def.atkRate > 0 ? z.def.atkRate : 1;
  z.atkCd = 1 / rate;
  z.lunge = 1;
  if (target === 'player') {
    const p = w.player;
    w.hurtPlayer(z.dmg, Math.atan2(p.y - z.y, p.x - z.x));
    w.juice.sound('zAttack', z.x, z.y, 0.7);
  } else if (target === 'fire') {
    w.hurtFire(z.dmg * (z.kind === 'nushi' ? 0.3 : 0.4), z.kind);
  } else {
    w.hurtStruct(target, z.dmg * z.def.structMul);
    w.juice.sound('structHit', target.x, target.y, 0.5, fx.range(0.9, 1.2));
    if (target.type === 'barricade' && target.level >= 3) {
      const lv = target.def.levels[2];
      w.damageZombie(z, (lv.dmg ?? 8) * w.stats.structDmg * (1 + 0.06 * (w.night - 1)), { silent: true, angle: Math.atan2(z.y - target.y, z.x - target.x), knock: 60, source: 'turret' });
    }
  }
}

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

    // 燃焼
    if (z.burn > 0) {
      z.burn -= dt;
      const d = z.burnDps * dt;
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
    else if (z.kind === 'nushi') bossAI(w, z, dt, playerOk);
    else basicAI(w, z, dt, playerOk);

    // 押し合い
    if (!z.dead) separate(w, z);
    if (!z.dead && z.r > 19) {
      // 体の大きい敵が地形に挟まったら、少しのあいだ地形をすり抜けさせる
      z.stuckT += dt;
      if (z.ghostT > 0) z.ghostT -= dt;
      if (z.stuckT > 1.4) {
        const moving = z.kind !== 'nushi' || z.state === 0;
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
      } else collideCells(z, (i) => w.map.blocked[i] === 1 || !!blockingStructCell(w, i));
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
  if (chase) {
    if (dP2 < 140 * 140 || big) {
      const d = Math.sqrt(dP2) || 1;
      dir = { x: (p.x - z.x) / d, y: (p.y - z.y) / d };
    } else dir = flowDir(w.pflow, z, p.x, p.y);
  } else {
    dir = flowDir(big ? w.bflow : w.flow, z, CX, CY);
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
  else {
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
  } else {
    z.atkCd = Math.max(z.atkCd - dt, 0.15);
  }

  // ときどき唸る
  if (fx.chance(dt * 0.05)) w.juice.sound(z.kind === 'dog' ? 'bark' : 'groan', z.x, z.y, 0.5, z.kind === 'brute' ? 0.7 : fx.range(0.85, 1.15));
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

/* ---- ボス「ヌシ」 ----
 * 0 歩く / 1 突進の溜め / 2 突進 / 3 叩きつけの溜め / 4 叩きつけ（衝撃波） / 5 隙 / 6 咆哮（仲間を呼ぶ）
 */
function bossAI(w: World, z: Zombie, dt: number, playerOk: boolean): void {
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
