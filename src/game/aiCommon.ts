// 敵の行動で共通に使う部品（道順・接触・攻撃）
import { clamp } from '../core/math';
import { fx } from '../core/rng';
import { CELL, GRID, cellIndex, toCell, inGrid } from './constants';
import { isBossKind } from './defs';
import type { Structure, Zombie } from './entities';
import type { FlowField } from './flowfield';
import type { World } from './world';

/** フローフィールドに沿った進行方向（2マス先を見る） */
export function flowDir(f: FlowField, z: Zombie, gx: number, gy: number): { x: number; y: number } {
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

export function blockingStructCell(w: World, i: number): Structure | null {
  const s = w.structGrid[i];
  return s && s.def.blocks && !s.dead ? s : null;
}

/** 進行方向にある、接している施設 */
export function touchingStruct(w: World, z: Zombie, dirX: number, dirY: number): Structure | null {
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

export function attack(w: World, z: Zombie, target: 'player' | 'fire' | Structure, dt: number): void {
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
    w.hurtFire(z.dmg * (isBossKind(z.kind) ? 0.3 : 0.4), z.kind);
  } else {
    w.hurtStruct(target, z.dmg * z.def.structMul);
    w.juice.sound('structHit', target.x, target.y, 0.5, fx.range(0.9, 1.2));
    if (target.type === 'barricade' && target.level >= 3) {
      const lv = target.def.levels[2];
      w.damageZombie(z, (lv.dmg ?? 8) * w.stats.structDmg * (1 + 0.06 * (w.night - 1)), { silent: true, angle: Math.atan2(z.y - target.y, z.x - target.x), knock: 60, source: 'turret' });
    }
  }
}

