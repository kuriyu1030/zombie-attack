// 天候ごとの夜の出来事: 雷雨の落雷・強風の延焼・雪の冷え
import { fx } from '../core/rng';
import { PT } from '../gfx/particles';
import { CX, CY } from './constants';
import { isBossKind } from './defs';
import type { Zombie } from './entities';
import type { World } from './world';

/** 雪の夜、篝火からこれより離れると体が冷えはじめる */
export const COLD_R = 560;
/** 落雷の半径 */
export const STRIKE_R = 72;
/** 印が出てから落ちるまで */
const STRIKE_WARN = 1.05;
/** 寒さだけでは、これより下には減らない（最大体力に対する割合） */
const COLD_FLOOR = 0.15;

/** 雨や雷雨で、炎が弱まる */
export function isWet(w: World): boolean {
  return w.weather === 'rain' || w.weather === 'storm';
}

/** 燃える痛手の倍率（強風で増える） */
export function burnMul(w: World): number {
  return w.weather === 'wind' ? 1.3 : 1;
}

/** 生まれたときの足の速さの倍率 */
export function weatherSpeed(w: World, x: number, y: number): number {
  switch (w.weather) {
    case 'fullmoon':
      return 1.15;
    case 'snow':
      return 0.85;
    case 'wind': {
      // 風上から来る奴は、追い風で速い
      const toFire = Math.atan2(CY - y, CX - x);
      return 1 + 0.22 * Math.max(0, Math.cos(toFire - w.windA));
    }
    default:
      return 1;
  }
}

/** 落とすお金の倍率 */
export function weatherCoin(w: World): number {
  switch (w.weather) {
    case 'fog':
      return 1.3;
    case 'fullmoon':
      return 1.25;
    case 'horde':
      return 1.4;
    default:
      return 1;
  }
}

export function updateWeather(w: World, dt: number): void {
  if (w.weather === 'storm') updateStorm(w, dt);
  else if (w.weather === 'wind') updateWind(w, dt);
  else if (w.weather === 'snow') updateSnow(w, dt);
}

// ---------------------------------------------------------------- 雷雨
function updateStorm(w: World, dt: number): void {
  // 印が出てから落ちる
  let j = 0;
  for (const s of w.strikes) {
    s.t += dt;
    if (s.t >= s.dur) strike(w, s.x, s.y, s.r);
    else w.strikes[j++] = s;
  }
  w.strikes.length = j;

  // 遠くの稲光（雰囲気だけ）
  w.stormFlashT -= dt;
  if (w.stormFlashT <= 0) {
    w.stormFlashT = fx.range(5, 11);
    w.juice.flash('#c9d6ff', fx.range(0.08, 0.16));
    w.juice.sound('thunder', undefined, undefined, fx.range(0.25, 0.4), fx.range(0.75, 0.9));
  }

  w.stormT -= dt;
  if (w.stormT > 0) return;
  w.stormT = fx.range(4.5, 8);
  const p = w.player;
  let x: number;
  let y: number;
  if (!p.downed && fx.chance(0.3)) {
    // ときどき自分のそばにも落ちる（印を見て避ける）
    const a = fx.range(0, Math.PI * 2);
    const d = fx.range(0, 50);
    x = p.x + Math.cos(a) * d;
    y = p.y + Math.sin(a) * d;
  } else {
    // 群れの濃いところを狙う
    let best: Zombie | null = null;
    let bestN = -1;
    const n = w.zombies.length;
    for (let i = 0; i < 14 && n > 0; i++) {
      const z = w.zombies[fx.int(0, n - 1)];
      if (z.dead || z.spawnT < 0.8 || isBossKind(z.kind)) continue;
      if (Math.hypot(z.x - CX, z.y - CY) > 1000) continue;
      const c = w.zombiesNear(z.x, z.y, STRIKE_R).length;
      if (c > bestN) {
        bestN = c;
        best = z;
      }
    }
    if (!best) {
      w.stormT = 1.5;
      return;
    }
    x = best.x;
    y = best.y;
  }
  // 篝火の真上には落とさない
  if (Math.hypot(x - CX, y - CY) < 100) {
    w.stormT = 1;
    return;
  }
  w.strikes.push({ x, y, t: 0, dur: STRIKE_WARN, r: STRIKE_R });
  w.juice.sound('strikeWarn', x, y, 0.55);
}

function strike(w: World, x: number, y: number, r: number): void {
  const n = w.night;
  const k = 1 + 0.2 * (n - 1) + 0.018 * (n - 1) * (n - 1);
  const dmg = 48 * k;
  for (const z of w.zombiesNear(x, y, r)) {
    const ang = Math.atan2(z.y - y, z.x - x);
    const alive = !z.dead;
    w.damageZombie(z, dmg * (isBossKind(z.kind) ? 0.5 : 1), { angle: ang, knock: 260, source: 'blast', burn: 5 });
    if (alive && z.dead) w.log.skyKills++;
  }
  const p = w.player;
  if (!p.downed) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < r + p.r) {
      w.hurtPlayer(16 + 1.2 * n, Math.atan2(p.y - y, p.x - x));
      w.juice.text(p.x, p.y - 34, '打たれた', '#dfe8ff', 18, 1.1);
    }
  }
  // 空から落ちる稲妻（ぎざぎざの点の列）
  const pts: number[] = [];
  const top = y - 900;
  let bx = x + fx.range(-160, 160);
  for (let i = 0; i <= 7; i++) {
    const u = i / 7;
    const py = top + (y - top) * u;
    const px = i === 7 ? x : bx + (x - bx) * u + fx.range(-38, 38) * (1 - u);
    pts.push(px, py);
    if (i === 3) bx += fx.range(-40, 40);
  }
  w.bolts.push({ pts, t: 0, dur: 0.3 });
  w.juice.flash('#eef3ff', 0.42);
  w.juice.shake(0.42);
  w.juice.stop(0.04);
  w.juice.light(x, y, 900, '#cfe0ff', 1.8, 0.32);
  w.juice.ring(x, y, 10, r * 1.3, 0.3, '#e6efff', 5);
  w.juice.decals.stamp('scorch', x, y, 1.1, fx.range(0, 6), 0.9);
  for (let i = 0; i < 14; i++) {
    const a = fx.range(0, Math.PI * 2);
    w.juice.particles.spawn(PT.ELECTRIC, x, y, Math.cos(a) * fx.range(80, 260), Math.sin(a) * fx.range(80, 260), fx.range(0.2, 0.4), fx.range(1.5, 3), { drag: 4 });
  }
  w.juice.sound('thunder', x, y, 1, fx.range(0.95, 1.1));
}

// ---------------------------------------------------------------- 強風
function updateWind(w: World, dt: number): void {
  w.windT -= dt;
  if (w.windT > 0) return;
  w.windT = 0.25;
  // 燃えている奴から、風下の隣へ火が移る
  const ca = Math.cos(w.windA);
  const sa = Math.sin(w.windA);
  let spread = 0;
  for (const z of w.zombies) {
    if (z.dead || z.burn <= 0 || spread >= 6) continue;
    for (const o of w.zombiesNear(z.x + ca * 24, z.y + sa * 24, 40)) {
      if (o === z || o.dead || o.burn > 0 || isBossKind(o.kind)) continue;
      o.burn = 2.6;
      o.burnDps = Math.max(o.burnDps, z.burnDps * 0.85);
      spread++;
      w.juice.particles.spawn(PT.FIRE, o.x, o.y, ca * 40, sa * 40 - 20, 0.4, 9);
      break;
    }
  }
}

// ---------------------------------------------------------------- 雪
function updateSnow(w: World, dt: number): void {
  const p = w.player;
  if (p.downed) {
    w.cold = Math.max(0, w.cold - dt);
    return;
  }
  const far = Math.hypot(p.x - CX, p.y - CY) > COLD_R;
  const before = w.cold;
  if (far) w.cold = Math.min(1, w.cold + dt / 3.5);
  else w.cold = Math.max(0, w.cold - dt / 1.2);
  if (before < 1 && w.cold >= 1) w.juice.text(p.x, p.y - 36, '体が冷えてきた', '#cfe4ff', 17, 1.4);
  if (w.cold >= 1) {
    const floor = w.stats.maxHp * COLD_FLOOR;
    if (p.hp > floor) p.hp = Math.max(floor, p.hp - w.stats.maxHp * 0.025 * dt);
  }
}
