import { damp } from '../core/math';
import { fx } from '../core/rng';
import { PT } from '../gfx/particles';
import { ZOMBIES, isBossKind } from './defs';
import type { Coin } from './entities';
import type { World } from './world';

/** 連続で拾うと音が上がる（ヨナ抜きの音階） */
const STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31];

function collectCoin(w: World, c: Coin): void {
  c.dead = true;
  w.money += c.value;
  w.log.coins += c.value;
  w.run.coins += c.value;
  w.coinChain++;
  w.coinChainT = 0.55;
  const step = STEPS[Math.min(STEPS.length - 1, w.coinChain - 1)];
  const big = c.value >= 25;
  w.juice.sound(big ? 'coinBig' : 'coin', undefined, undefined, big ? 0.75 : 0.45, Math.pow(2, step / 12));
  w.juice.number(w.player.x, w.player.y - 26, c.value, false, -2, '#f2c14e');
  if (fx.chance(0.5)) w.juice.particles.spawn(PT.GOLD, c.x, c.y, fx.range(-40, 40), fx.range(-80, -20), 0.35, 2.5, { drag: 4 });
}

/** (x, y) から (x+sx, y+sy) へ動くあいだに、(px, py) から r の内側を通るか */
function passesWithin(x: number, y: number, sx: number, sy: number, px: number, py: number, r: number): boolean {
  const l2 = sx * sx + sy * sy;
  if (l2 <= 0) return false;
  let t = ((px - x) * sx + (py - y) * sy) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = x + sx * t - px;
  const qy = y + sy * t - py;
  return qx * qx + qy * qy < r * r;
}

/** コイン・回復・死体の更新。vacuum が true なら全部吸い寄せる（夜明け） */
export function updatePickups(w: World, dt: number, vacuum: boolean): void {
  const p = w.player;
  const mag = w.stats.magnet;
  w.coinChainT -= dt;
  if (w.coinChainT <= 0) w.coinChain = 0;

  for (let i = w.coins.length - 1; i >= 0; i--) {
    const c = w.coins[i];
    c.px = c.x;
    c.py = c.y;
    c.age += dt;
    // 跳ねる
    if (c.z > 0 || c.vz > 0) {
      c.vz -= 900 * dt;
      c.z += c.vz * dt;
      if (c.z <= 0) {
        c.z = 0;
        c.vz = c.vz < -140 ? -c.vz * 0.35 : 0;
      }
    }
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    const d = Math.hypot(dx, dy) || 1;
    if (!c.homing && c.age > 0.3 && (vacuum || (!p.downed && d < mag))) {
      c.homing = true;
      c.homeT = 0;
    }
    if (c.homing) {
      // 速さと曲がる強さは、吸い込み始めてからの時間で上げる。
      // 以前は落ちてからの時間で上げていたので、長く転がっていたコインほど 1万px/秒を超え、
      // プレイヤーを通り過ぎては戻り、拾われないまま周りを飛び回って残像のように見えていた
      c.homeT += dt;
      const sp = vacuum ? Math.min(1800, 600 + c.homeT * 1400) : Math.min(1200, 380 + c.homeT * 900);
      const turn = (vacuum ? 6 : 12) + c.homeT * 18;
      c.vx = damp(c.vx, (dx / d) * sp, turn, dt);
      c.vy = damp(c.vy, (dy / d) * sp, turn, dt);
      // このステップの通り道で判定する（速いコインがすり抜けないように）。長く追いかけても届かないものは、そこで拾う
      const reach = p.r + 10;
      if (d < reach || passesWithin(c.x, c.y, c.vx * dt, c.vy * dt, p.x, p.y, reach) || c.homeT > (vacuum ? 2.5 : 4)) {
        collectCoin(w, c);
      }
    } else {
      const f = Math.exp(-5 * dt);
      c.vx *= f;
      c.vy *= f;
    }
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    if (c.dead) {
      w.coins[i] = w.coins[w.coins.length - 1];
      w.coins.pop();
    }
  }

  for (let i = w.heals.length - 1; i >= 0; i--) {
    const h = w.heals[i];
    h.age += dt;
    if (h.z > 0 || h.vz > 0) {
      h.vz -= 700 * dt;
      h.z += h.vz * dt;
      if (h.z <= 0) {
        h.z = 0;
        h.vz = 0;
      }
    }
    const dx = p.x - h.x;
    const dy = p.y - h.y;
    const d = Math.hypot(dx, dy);
    if (!p.downed && (d < mag * 0.6 || vacuum)) {
      const sp = vacuum ? 600 : 300;
      h.x += (dx / (d || 1)) * sp * dt;
      h.y += (dy / (d || 1)) * sp * dt;
    }
    if (!p.downed && d < p.r + 12) {
      const before = p.hp;
      p.hp = Math.min(w.stats.maxHp, p.hp + h.value);
      w.juice.sound('heal', p.x, p.y, 0.7);
      w.juice.text(p.x, p.y - 30, `+${Math.round(p.hp - before)}`, '#9fe08a', 18, 0.9);
      w.juice.ring(p.x, p.y, 8, 50, 0.3, '#9fe08a', 2);
      h.dead = true;
    }
    if (h.age > 25) h.dead = true;
    if (h.dead) w.heals.splice(i, 1);
  }

  for (let i = w.corpses.length - 1; i >= 0; i--) {
    const c = w.corpses[i];
    c.t += dt;
    if (c.t < 0.25) {
      // 倒れ込み
      c.x += c.fallVx * dt;
      c.y += c.fallVy * dt;
      c.fallVx *= Math.exp(-9 * dt);
      c.fallVy *= Math.exp(-9 * dt);
    }
    if (c.burnt && fx.chance(dt * 6)) {
      w.juice.particles.spawn(PT.ASH, c.x + fx.range(-10, 10), c.y + fx.range(-10, 10), fx.range(-10, 10), fx.range(-40, -10), fx.range(0.8, 1.6), fx.range(2, 3.5), { drag: 1 });
    }
    if (c.t >= c.life) w.corpses.splice(i, 1);
  }
}

/** 夜明け: 残ったゾンビは日に焼かれて灰になる（コインは半分） */
export function burnAway(w: World, delayMax: number): void {
  for (const z of w.zombies) {
    if (z.dead) continue;
    z.state = isBossKind(z.kind) ? z.state : 0;
    z.burn = 99;
    z.burnDps = 0;
    z.fleeT = -fx.range(0, delayMax); // 焼け落ちるまでの時間として使う
  }
}

/** 夜明けの間、焼かれているゾンビを順に灰にする */
export function updateBurning(w: World, dt: number): void {
  for (const z of w.zombies) {
    if (z.dead) continue;
    // 夜明けのゾンビは動かない。前の位置を今の位置にそろえる（夜の最後の一歩との間を補間して、二重に見えないように）
    z.px = z.x;
    z.py = z.y;
    z.fleeT += dt;
    z.flash = Math.sin(z.fleeT * 30) > 0.6 ? 0.02 : 0;
    if (fx.chance(dt * 18)) {
      w.juice.particles.spawn(PT.FIRE, z.x + fx.range(-z.r, z.r) * 0.6, z.y + fx.range(-z.r, z.r) * 0.6, 0, -40, fx.range(0.25, 0.5), fx.range(6, 11));
    }
    if (z.fleeT >= 0.9) {
      z.dead = true;
      const coin = z.kind === 'golden' || isBossKind(z.kind) ? 0 : ZOMBIES[z.kind].coin * w.coinScale() * w.stats.coinGain * 0.5;
      if (coin >= 1) w.dropCoins(z.x, z.y, Math.round(coin), 2);
      w.juice.decals.stamp('ash', z.x, z.y, (z.r / 14) * fx.range(0.9, 1.2), fx.range(0, 6), 0.9);
      for (let k = 0; k < 8; k++) {
        w.juice.particles.spawn(PT.ASH, z.x + fx.range(-z.r, z.r), z.y + fx.range(-z.r, z.r), fx.range(-20, 20), fx.range(-60, -20), fx.range(1, 2), fx.range(2, 4), { drag: 1 });
      }
      w.juice.sound('burn', z.x, z.y, 0.5, fx.range(0.9, 1.2));
    }
  }
  let j = 0;
  for (const z of w.zombies) if (!z.dead) w.zombies[j++] = z;
  w.zombies.length = j;
}
