import { angleDamp, angleDiff, dist2 } from '../core/math';
import { fx } from '../core/rng';
import { PT } from '../gfx/particles';
import { CELL } from './constants';
import { STRUCTS, type StructId } from './defs';
import type { Structure } from './entities';
import type { World } from './world';
import { spawnBullet } from './combat';

const nightScale = (w: World): number => 1 + 0.08 * (w.night - 1);

export function updateStructures(w: World, dt: number): void {
  const night = w.phase === 'night';
  for (const s of w.structs) {
    if (s.dead) continue;
    s.flash -= dt;
    s.hitT -= dt;
    s.muzzle -= dt;
    const lv = s.def.levels[s.level - 1];
    switch (s.type) {
      case 'turret': {
        if (!night) {
          // 昼はゆっくり見回す
          s.angle += Math.sin(w.time * 0.6 + s.id) * dt * 0.4;
          break;
        }
        s.retarget -= dt;
        if (s.retarget <= 0 || !s.target || s.target.dead) {
          s.retarget = 0.2;
          s.target = w.nearestZombie(s.x, s.y, lv.range ?? 300);
        }
        s.cd -= dt;
        const t = s.target;
        if (t && !t.dead) {
          const want = Math.atan2(t.y - s.y, t.x - s.x);
          s.angle = angleDamp(s.angle, want, 12, dt);
          if (s.cd <= 0 && Math.abs(angleDiff(s.angle, want)) < 0.25) {
            const rof = (lv.rof ?? 5) * w.stats.turretRate;
            s.cd = 1 / rof;
            s.barrel = (s.barrel + 1) % Math.max(1, s.level);
            const side = s.level > 1 ? (s.barrel - (s.level - 1) / 2) * 5 : 0;
            const c = Math.cos(s.angle);
            const sn = Math.sin(s.angle);
            const mx = s.x + c * 20 - sn * side;
            const my = s.y + sn * 20 + c * side;
            const crit = fx.chance(w.stats.crit * 0.5);
            spawnBullet(w, mx, my, s.angle + fx.range(-0.05, 0.05), 1300, (lv.range ?? 300) + 60, (lv.dmg ?? 7) * w.stats.structDmg * nightScale(w) * (crit ? w.stats.critDmg : 1), {
              kind: 2,
              knock: 40,
              crit,
            });
            s.muzzle = 0.05;
            w.juice.light(mx, my, 110, '#ffd08a', 0.9, 0.05);
            w.juice.particles.spawn(PT.SPARK, mx, my, c * 400, sn * 400, 0.06, 1.4, { drag: 8 });
            w.juice.eject(s.x, s.y, s.angle, 'casing');
            w.juice.sound('turret', s.x, s.y, 0.55, fx.range(0.95, 1.08));
          }
        }
        break;
      }
      case 'mine': {
        if (!night || !s.armed) break;
        const zs = w.zombiesNear(s.x, s.y, 16);
        if (zs.length > 0) {
          s.armed = false;
          w.explode(s.x, s.y, lv.radius ?? 90, (lv.dmg ?? 140) * w.stats.structDmg * nightScale(w), { color: 'fire', depth: 1, knock: 420 });
          w.juice.stop(0.03);
        }
        break;
      }
      case 'wire': {
        if (!night) break;
        const zs = w.zombiesNear(s.x, s.y, CELL * 0.55);
        for (const z of zs) {
          z.slowMul = Math.min(z.slowMul, lv.slow ?? 0.5);
          const d = (lv.dmg ?? 6) * w.stats.structDmg * nightScale(w) * dt;
          z.hp -= d;
          if (fx.chance(dt * 3)) w.juice.blood(z.x, z.y, fx.range(0, 6), 1, 1);
          if (z.hp <= 0) w.killZombie(z, z.angle + Math.PI, 'turret', 5);
          s.hp -= 2.5 * dt * z.def.mass;
        }
        if (s.hp <= 0) w.destroyStruct(s);
        break;
      }
      case 'flood': {
        if (!night) break;
        const r = lv.radius ?? 300;
        const vul = lv.dmg ?? 0.2;
        for (const z of w.zombiesNear(s.x, s.y, r)) z.vuln = Math.max(z.vuln, vul);
        // 一番近い群れの方へゆっくり向く
        const t = w.nearestZombie(s.x, s.y, r);
        if (t) s.angle = angleDamp(s.angle, Math.atan2(t.y - s.y, t.x - s.x), 1.5, dt);
        break;
      }
      case 'lantern':
        break;
      case 'barricade':
        break;
    }
  }
}

// ---------------- 昼の操作 ----------------

/** 同じ種類を並べるほど高くなる（タレットと投光器） */
const ESCALATE: Partial<Record<StructId, number>> = { turret: 0.22, flood: 0.15 };

export function buildCost(w: World, type: StructId): number {
  const base = STRUCTS[type].cost;
  const mul = w.stats.buildCost * (w.charId === 'genzo' ? 0.8 : 1);
  const k = ESCALATE[type];
  let esc = 1;
  if (k) {
    let have = 0;
    for (const s of w.structs) if (s.type === type && !s.dead) have++;
    esc = 1 + k * have;
  }
  return Math.max(1, Math.round(base * mul * esc));
}

export function canUse(w: World, type: StructId): boolean {
  return STRUCTS[type].blueprint === 0 || w.unlocked.has('bp:' + type);
}

export function build(w: World, type: StructId, cx: number, cy: number): Structure | null {
  if (!canUse(w, type)) return null;
  if (!w.canBuildAt(cx, cy)) return null;
  const cost = buildCost(w, type);
  if (w.money < cost) return null;
  w.money -= cost;
  const s = w.placeStruct(type, cx, cy, STRUCTS[type]);
  s.invested = cost;
  s.builtToday = true;
  w.run.structuresBuilt++;
  w.juice.sound(type === 'mine' ? 'mineArm' : 'build', s.x, s.y, 0.9);
  w.juice.dust(s.x, s.y, 8, 90);
  return s;
}

export function upgradeCost(w: World, s: Structure): number {
  const lv = s.def.levels[s.level - 1];
  if (s.level >= s.def.levels.length) return 0;
  return Math.round(lv.up * w.stats.buildCost * (w.charId === 'genzo' ? 0.8 : 1));
}

export function upgrade(w: World, s: Structure): boolean {
  const cost = upgradeCost(w, s);
  if (cost <= 0 || w.money < cost) return false;
  w.money -= cost;
  s.invested += cost;
  const ratio = s.hp / s.maxHp;
  s.level++;
  const lv = s.def.levels[s.level - 1];
  s.maxHp = Math.round(lv.hp * (s.type === 'mine' ? 1 : w.stats.structHp));
  s.hp = Math.max(1, Math.round(s.maxHp * Math.max(ratio, 0.999)));
  w.flowDirty = true;
  w.juice.sound('upgrade', s.x, s.y, 0.9);
  w.juice.sparkle(s.x, s.y, 14);
  return true;
}

/** 撤去したときに戻る額（その日に建てたものは全額） */
export function refund(s: Structure): number {
  return s.builtToday ? s.invested : Math.floor(s.invested * 0.5);
}

export function sell(w: World, s: Structure): number {
  const r = refund(s);
  w.money += r;
  w.structGrid[s.cy * (2400 / CELL) + s.cx] = null;
  s.dead = true;
  w.structs = w.structs.filter((o) => o !== s);
  w.flowDirty = true;
  w.juice.sound('uiBack', s.x, s.y, 0.8);
  w.juice.dust(s.x, s.y, 6, 80);
  return r;
}

export function repairCost(w: World, s: Structure): number {
  if (s.type === 'mine') return s.armed ? 0 : Math.round(buildCost(w, 'mine') * 0.6 * s.level);
  const missing = s.maxHp - s.hp;
  if (missing <= 0.5) return 0;
  return Math.max(1, Math.round(missing * 0.12 * (1 + (s.level - 1) * 0.3)));
}

export function repair(w: World, s: Structure): boolean {
  const cost = repairCost(w, s);
  if (cost <= 0 || w.money < cost) return false;
  w.money -= cost;
  if (s.type === 'mine') s.armed = true;
  else s.hp = s.maxHp;
  w.juice.sound('build', s.x, s.y, 0.6, 1.3);
  return true;
}

export function repairAllCost(w: World): number {
  let c = 0;
  for (const s of w.structs) c += repairCost(w, s);
  return c;
}

/** 払える分だけ、壊れているものから順に直す */
export function repairAll(w: World): number {
  let n = 0;
  const list = [...w.structs].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
  for (const s of list) if (repair(w, s)) n++;
  return n;
}

/** 夜明けの自動修理（カード） */
export function autoRepair(w: World, ratio: number): void {
  if (ratio <= 0) return;
  for (const s of w.structs) {
    if (s.type === 'mine') continue;
    s.hp = Math.min(s.maxHp, s.hp + s.maxHp * ratio);
  }
}

export function nearestStructTo(w: World, x: number, y: number, r: number): Structure | null {
  let best: Structure | null = null;
  let bd = r * r;
  for (const s of w.structs) {
    const d = dist2(x, y, s.x, s.y);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}
