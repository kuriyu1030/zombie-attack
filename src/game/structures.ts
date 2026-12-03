import { angleDamp, angleDiff, dist2 } from '../core/math';
import { fx } from '../core/rng';
import { PT } from '../gfx/particles';
import { CELL, CX, CY } from './constants';
import { MORTAR_MIN, STRUCTS, isBossKind, type StructId } from './defs';
import { Grenade, type Structure, type Zombie } from './entities';
import type { World } from './world';
import { spawnBullet } from './combat';
import { isWet } from './weather';

const nightScale = (w: World): number => 1 + 0.08 * (w.night - 1);

/**
 * 夜明けや倒れたあとなど、施設を動かさない場面でも、光・放電の残像・撃った瞬間・叩かれた瞬間の見た目だけは消していく
 * （そのままだと、夜の最後の一瞬の見た目が、昼まで止まって残る）
 */
export function fadeVisuals(w: World, dt: number): void {
  let bj = 0;
  for (const b of w.bolts) {
    b.t += dt;
    if (b.t < b.dur) w.bolts[bj++] = b;
  }
  w.bolts.length = bj;
  for (const s of w.structs) {
    if (s.dead) continue;
    s.flash -= dt;
    s.hitT -= dt;
    s.muzzle -= dt;
    s.recoil = Math.max(0, s.recoil - dt * 3);
  }
  w.fire.hitT -= dt;
}

export function updateStructures(w: World, dt: number): void {
  const night = w.phase === 'night';
  // 雷の残像
  let bj = 0;
  for (const b of w.bolts) {
    b.t += dt;
    if (b.t < b.dur) w.bolts[bj++] = b;
  }
  w.bolts.length = bj;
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
      case 'hibuki': {
        if (!night) {
          s.angle += Math.sin(w.time * 0.5 + s.id) * dt * 0.3;
          break;
        }
        const R = lv.range ?? 150;
        s.retarget -= dt;
        if (s.retarget <= 0 || !s.target || s.target.dead) {
          s.retarget = 0.2;
          s.target = w.nearestZombie(s.x, s.y, R + 20);
        }
        s.cd -= dt;
        s.soundT -= dt;
        const t = s.target;
        if (t && !t.dead) {
          const want = Math.atan2(t.y - s.y, t.x - s.x);
          s.angle = angleDamp(s.angle, want, 9, dt);
          if (s.cd <= 0 && Math.abs(angleDiff(s.angle, want)) < 0.4) {
            s.cd = 1 / (lv.rof ?? 12);
            const c = Math.cos(s.angle);
            const sn = Math.sin(s.angle);
            const mx = s.x + c * 20;
            const my = s.y + sn * 20;
            const k = w.stats.structDmg * nightScale(w) * (isWet(w) ? 0.75 : 1);
            spawnBullet(w, mx, my, s.angle + fx.range(-0.22, 0.22), 380 * fx.range(0.85, 1.1), R * fx.range(0.8, 1), (lv.dmg ?? 3) * k, {
              pierce: 99,
              knock: 8,
              kind: 1,
              burn: 6 * k,
              fromStruct: true,
            });
            s.muzzle = 0.06;
            w.juice.light(mx, my, 120, '#ff9a3c', 0.7, 0.06);
            if (s.soundT <= 0) {
              s.soundT = 0.3;
              w.juice.sound('burn', mx, my, 0.3, fx.range(0.9, 1.1));
            }
          }
        }
        break;
      }
      case 'mortar': {
        s.recoil = Math.max(0, s.recoil - dt * 3);
        if (!night) break;
        s.cd -= dt;
        s.retarget -= dt;
        if (s.cd > 0 || s.retarget > 0) break;
        s.retarget = 0.4;
        const R = lv.range ?? 640;
        const rad = lv.radius ?? 85;
        // 一番固まっている所を探す（候補は最大40体）
        let best: Zombie | null = null;
        let bestN = 0;
        let n = 0;
        for (const z of w.zombies) {
          if (z.dead || z.spawnT < 0.6) continue;
          const d = Math.hypot(z.x - s.x, z.y - s.y);
          if (d < MORTAR_MIN || d > R) continue;
          if (++n > 40) break;
          const c = w.zombiesNear(z.x, z.y, rad).length + (isBossKind(z.kind) ? 4 : 0);
          if (c > bestN) {
            bestN = c;
            best = z;
          }
        }
        if (!best) break;
        // 群れの中心へ。篝火へ向かう分だけ先回りする
        let tx = 0;
        let ty = 0;
        let k = 0;
        for (const o of w.zombiesNear(best.x, best.y, rad)) {
          tx += o.x;
          ty += o.y;
          k++;
        }
        tx /= k || 1;
        ty /= k || 1;
        const flight = 1.0 + Math.hypot(tx - s.x, ty - s.y) / 1400;
        const toFire = Math.atan2(CY - ty, CX - tx);
        tx += Math.cos(toFire) * 32 * flight;
        ty += Math.sin(toFire) * 32 * flight;
        s.angle = Math.atan2(ty - s.y, tx - s.x);
        const g = new Grenade();
        g.x = g.px = g.sx = s.x + Math.cos(s.angle) * 14;
        g.y = g.py = g.sy = s.y + Math.sin(s.angle) * 14;
        g.tx = tx;
        g.ty = ty;
        g.dur = flight;
        g.dmg = (lv.dmg ?? 90) * w.stats.structDmg * nightScale(w);
        g.radius = rad;
        g.knock = 280;
        g.thrown = true;
        g.shell = true;
        w.grenades.push(g);
        s.cd = 1 / (lv.rof ?? 0.3);
        s.recoil = 1;
        w.juice.sound('mortar', s.x, s.y, 0.8, fx.range(0.95, 1.05));
        w.juice.shake(0.04);
        for (let i = 0; i < 5; i++) w.juice.particles.spawn(PT.SMOKE, g.x, g.y, fx.range(-30, 30), fx.range(-60, -20), fx.range(0.6, 1), fx.range(6, 10), { drag: 2 });
        break;
      }
      case 'tesla': {
        if (!night) {
          s.charge = 0;
          break;
        }
        const rof = lv.rof ?? 0.8;
        s.cd -= dt;
        s.charge = Math.min(1, s.charge + dt * rof);
        if (s.cd > 0) break;
        const first = w.nearestZombie(s.x, s.y, lv.range ?? 230);
        if (!first) {
          s.cd = 0.15;
          break;
        }
        s.cd = 1 / rof;
        s.charge = 0;
        const hit: number[] = [];
        const pts: number[] = [s.x, s.y - 10];
        let cur: Zombie | null = first;
        let dmg = (lv.dmg ?? 26) * w.stats.structDmg * nightScale(w);
        const jumps = (lv.chain ?? 3) + 1;
        for (let i = 0; i < jumps && cur; i++) {
          const z: Zombie = cur;
          hit.push(z.id);
          pts.push(z.x, z.y);
          // 雷は盾を回り込む（向きを渡さない）
          w.damageZombie(z, dmg, { silent: true, source: 'turret' });
          z.kx *= 0.2;
          z.ky *= 0.2;
          dmg *= 0.85;
          let next: Zombie | null = null;
          let bd = 150 * 150;
          for (const o of w.zombiesNear(z.x, z.y, 150)) {
            if (o.dead || hit.includes(o.id)) continue;
            const d = dist2(z.x, z.y, o.x, o.y);
            if (d < bd) {
              bd = d;
              next = o;
            }
          }
          cur = next;
        }
        w.bolts.push({ pts, t: 0, dur: 0.18 });
        w.juice.sound('zap', s.x, s.y, 0.55, fx.range(0.9, 1.15));
        w.juice.light(s.x, s.y - 10, 170, '#bfe6ff', 0.9, 0.1);
        break;
      }
      case 'bench': {
        if (!night) break;
        s.cd -= dt;
        if (s.cd > 0) break;
        s.cd = 0.5;
        const R = lv.radius ?? 170;
        const amount = (lv.dmg ?? 6) * 0.5 * (1 + 0.05 * (w.night - 1));
        let any = false;
        for (const o of w.structs) {
          if (o.dead || o === s || o.type === 'mine' || o.hp >= o.maxHp) continue;
          if (Math.hypot(o.x - s.x, o.y - s.y) > R) continue;
          o.hp = Math.min(o.maxHp, o.hp + amount);
          any = true;
          if (fx.chance(0.6)) w.juice.particles.spawn(PT.SPARK, o.x + fx.range(-12, 12), o.y + fx.range(-12, 12), fx.range(-60, 60), fx.range(-90, -30), 0.3, 1.6, { drag: 4 });
        }
        if (any) {
          s.muzzle = 0.25;
          if (fx.chance(0.35)) w.juice.sound('structHit', s.x, s.y, 0.18, 1.9);
        }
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
const ESCALATE: Partial<Record<StructId, number>> = { turret: 0.22, flood: 0.15, hibuki: 0.18, mortar: 0.25, tesla: 0.22, bench: 0.3 };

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

/** quiet: まとめて強化のとき。音は呼んだ側で一度だけ鳴らし、上がった段を施設の上に出す */
export function upgrade(w: World, s: Structure, quiet = false): boolean {
  const cost = upgradeCost(w, s);
  if (cost <= 0 || w.money < cost) return false;
  w.money -= cost;
  s.invested += cost;
  s.level++;
  const lv = s.def.levels[s.level - 1];
  s.maxHp = Math.round(lv.hp * (s.type === 'mine' ? 1 : w.stats.structHp));
  // 強化すると、建て直したのと同じく満タンになる（以前は 99.9% で止まり、直す必要があるように見えていた）
  s.hp = s.maxHp;
  w.flowDirty = true;
  if (quiet) {
    w.juice.sparkle(s.x, s.y, 8);
    w.juice.text(s.x, s.y - 26, `Lv${s.level}`, '#ffd27a', 15, 0.9);
  } else {
    w.juice.sound('upgrade', s.x, s.y, 0.9);
    w.juice.sparkle(s.x, s.y, 14);
  }
  return true;
}

/** まとめて強化で上げる並び: まだ上げられるものを、低い段から（同じ段なら安いものから）。type が null ならすべての種類 */
export function upgradeTargets(w: World, type: StructId | null): Structure[] {
  return w.structs
    .filter((s) => !s.dead && (type === null || s.type === type) && upgradeCost(w, s) > 0)
    .sort((a, b) => a.level - b.level || upgradeCost(w, a) - upgradeCost(w, b));
}

export interface UpgradePlan {
  /** まだ上げられるものの数と、すべて一段ずつ上げたときの費用 */
  all: number;
  allCost: number;
  /** いまの所持金で、低い段から上げていくと上がる数と費用 */
  n: number;
  cost: number;
}

/** まとめて強化を押したら何が起きるか（押す前に見せる） */
export function upgradePlan(w: World, type: StructId | null): UpgradePlan {
  const plan: UpgradePlan = { all: 0, allCost: 0, n: 0, cost: 0 };
  let money = w.money;
  for (const s of upgradeTargets(w, type)) {
    const c = upgradeCost(w, s);
    plan.all++;
    plan.allCost += c;
    if (c <= money) {
      money -= c;
      plan.n++;
      plan.cost += c;
    }
  }
  return plan;
}

/** まとめて強化: 低い段から一段ずつ、払える分だけ上げる。上げた数を返す */
export function upgradeAll(w: World, type: StructId | null): number {
  let n = 0;
  for (const s of upgradeTargets(w, type)) if (upgrade(w, s, true)) n++;
  if (n > 0) w.juice.sound('upgrade', undefined, undefined, 0.9);
  return n;
}

/** 撤去したときに戻る額（その日に建てたものは全額） */
export function refund(s: Structure): number {
  return s.builtToday ? s.invested : Math.floor(s.invested * 0.5);
}

export function sell(w: World, s: Structure): number {
  const r = refund(s);
  // その日に建てて、その日のうちに撤去したもの（全額戻る）は、建てた数にも数えない（建てては壊して「普請」を取れないように）
  if (s.builtToday) w.run.structuresBuilt = Math.max(0, w.run.structuresBuilt - 1);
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
