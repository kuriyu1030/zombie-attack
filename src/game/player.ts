import { angleDamp, clamp, damp } from '../core/math';
import { fx } from '../core/rng';
import { PT } from '../gfx/particles';
import { CX, CY, cellIndex, toCell, inGrid } from './constants';
import { collideCells, collideFire } from './collide';
import { WEAPONS, weaponParams } from './weapons';
import type { World } from './world';
import { fireWeapon, throwGrenade } from './combat';

export interface Controls {
  mx: number;
  my: number;
  aimX: number;
  aimY: number;
  fire: boolean;
  dash: boolean;
  reload: boolean;
  grenade: boolean;
  /** 0..6 の武器番号、-1 は変更なし */
  select: number;
  /** +1 / -1 で前後の武器 */
  cycle: number;
}

export class Player {
  x = 0;
  y = 0;
  px = 0;
  py = 0;
  vx = 0;
  vy = 0;
  r = 13;
  angle = 0;
  hp = 100;
  inv = 0;
  dashT = 0;
  dashCd = 0;
  dashX = 0;
  dashY = 0;
  downed = false;
  downT = 0;
  downs = 0;
  weapon = 0;
  fireCd = 0;
  reloadT = 0;
  reloadDur = 0;
  spin = 0;
  walk = 0;
  recoil = 0;
  hurtT = 99;
  grenades = 0;
  firing = false;
  shotCount = 0;
  aimX = 0;
  aimY = 0;
  regenAcc = 0;
  /** 昼は篝火のそばに座る */
  sitting = false;
  /** 直前の装填の状態（音を鳴らすため） */
  lastReload = 0;
}

const BASE_SPEED = 232;

export function updatePlayer(w: World, c: Controls, dt: number): void {
  const p = w.player;
  const st = w.stats;
  p.px = p.x;
  p.py = p.y;
  p.hurtT += dt;
  p.recoil = damp(p.recoil, 0, 20, dt);
  p.inv = Math.max(0, p.inv - dt);
  p.dashCd = Math.max(0, p.dashCd - dt);

  if (p.downed) {
    p.downT -= dt;
    p.firing = false;
    if (p.downT <= 0) {
      p.downed = false;
      p.hp = Math.round(st.maxHp * 0.6);
      p.inv = 2;
      const a = Math.atan2(p.y - CY, p.x - CX);
      p.x = p.px = CX + Math.cos(a) * 70;
      p.y = p.py = CY + Math.sin(a) * 70;
      w.emit({ type: 'revived' });
      w.juice.sound('heal', p.x, p.y, 0.8);
      w.juice.ring(p.x, p.y, 10, 120, 0.4, '#ffd9a0', 3);
    }
    return;
  }

  // 自然回復
  if (st.regen > 0 && p.hp < st.maxHp) {
    p.hp = Math.min(st.maxHp, p.hp + st.regen * dt);
  }

  // ---- 照準 ----
  p.aimX = c.aimX;
  p.aimY = c.aimY;
  const targetAngle = Math.atan2(c.aimY - p.y, c.aimX - p.x);
  p.angle = angleDamp(p.angle, targetAngle, 40, dt);

  // ---- 武器の切り替え ----
  const nW = w.weapons.length;
  let next = p.weapon;
  if (c.select >= 0 && c.select < nW) next = c.select;
  if (c.cycle !== 0) next = (p.weapon + c.cycle + nW) % nW;
  if (next !== p.weapon) {
    p.weapon = next;
    p.reloadT = 0;
    p.spin = 0;
    p.fireCd = Math.max(p.fireCd, 0.12);
    w.juice.sound('reloadOut', p.x, p.y, 0.6, 1.3);
  }
  const ws = w.weapon;
  const def = WEAPONS[ws.id];
  const prm = weaponParams(ws.id, ws.level);
  const mag = w.magSize(ws);

  // ---- 装填 ----
  if (p.reloadT > 0) {
    p.reloadT -= dt;
    if (p.reloadT <= 0) {
      p.reloadT = 0;
      ws.ammo = mag;
      w.juice.sound('reloadIn', p.x, p.y, 0.8);
    }
  } else if ((c.reload && ws.ammo < mag) || (ws.ammo <= 0 && !p.firing)) {
    startReload(w);
  }

  // ---- ダッシュ ----
  const mlen = Math.hypot(c.mx, c.my);
  if (c.dash && p.dashCd <= 0) {
    const dx = mlen > 0.1 ? c.mx / mlen : Math.cos(p.angle);
    const dy = mlen > 0.1 ? c.my / mlen : Math.sin(p.angle);
    p.dashX = dx;
    p.dashY = dy;
    p.dashT = 0.17;
    p.inv = Math.max(p.inv, 0.24);
    p.dashCd = 1.1 * st.dashCd * (w.charId === 'haruto' ? 0.85 : 1);
    w.juice.sound('dash', p.x, p.y, 0.7);
    w.juice.dust(p.x, p.y, 6, 60);
  }

  // ---- 移動 ----
  let speed = BASE_SPEED * st.moveSpeed;
  if (p.firing) speed *= def.moveMul;
  // 自分の柵の上は少し遅い（乗り越える）
  const cx = toCell(p.x);
  const cy = toCell(p.y);
  if (inGrid(cx, cy)) {
    const s = w.structGrid[cellIndex(cx, cy)];
    if (s && s.def.blocks) speed *= 0.55;
  }
  if (p.dashT > 0) {
    p.dashT -= dt;
    p.vx = p.dashX * 780;
    p.vy = p.dashY * 780;
    if (fx.chance(0.6)) w.juice.particles.spawn(PT.DUST, p.x, p.y, -p.dashX * 40, -p.dashY * 40, 0.4, 7, { drag: 4 });
  } else {
    const tx = c.mx * speed;
    const ty = c.my * speed;
    const acc = mlen > 0.1 ? 16 : 12;
    p.vx = damp(p.vx, tx, acc, dt);
    p.vy = damp(p.vy, ty, acc, dt);
  }
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  collideCells(p, (i) => w.map.blocked[i] === 1);
  collideFire(p);
  const sp = Math.hypot(p.vx, p.vy);
  p.walk += dt * clamp(sp / 60, 0, 6);
  // 足音のほこり
  if (sp > 150 && fx.chance(dt * 6)) w.juice.particles.spawn(PT.DUST, p.x, p.y + 4, 0, 0, 0.4, 4, { drag: 4 });

  // ---- 射撃 ----
  p.fireCd -= dt;
  const wantFire = c.fire && p.reloadT <= 0;
  if (def.spinUp > 0) {
    if (c.fire && p.reloadT <= 0) p.spin = Math.min(1, p.spin + dt / def.spinUp);
    else p.spin = Math.max(0, p.spin - dt / (def.spinUp * 0.8));
  }
  p.firing = false;
  if (wantFire) {
    if (ws.ammo > 0) {
      p.firing = true;
      const rof = prm.rof * st.fireRate * (def.spinUp > 0 ? Math.max(0.05, p.spin) : 1);
      if (def.spinUp > 0 && p.spin < 0.35) {
        // 回り始め
      } else if (p.fireCd <= 0) {
        // 押しっぱなしで撃ち続ける。取りこぼし防止に少し蓄積を許す
        let shots = 0;
        while (p.fireCd <= 0 && ws.ammo > 0 && shots < 3) {
          fireWeapon(w);
          ws.ammo--;
          p.fireCd += 1 / rof;
          shots++;
        }
        if (p.fireCd < -0.05) p.fireCd = 0;
      }
    } else if (p.fireCd <= 0) {
      w.juice.sound('empty', p.x, p.y, 0.6);
      p.fireCd = 0.25;
      startReload(w);
    }
  } else if (p.fireCd < 0) {
    p.fireCd = 0;
  }

  // ---- 手榴弾 ----
  if (c.grenade && p.grenades > 0) {
    p.grenades--;
    throwGrenade(w, c.aimX, c.aimY);
  }
}

export function startReload(w: World): void {
  const p = w.player;
  const ws = w.weapon;
  if (p.reloadT > 0) return;
  if (ws.ammo >= w.magSize(ws)) return;
  const prm = weaponParams(ws.id, ws.level);
  p.reloadDur = prm.reload / w.stats.reload;
  p.reloadT = p.reloadDur;
  w.juice.sound('reloadOut', p.x, p.y, 0.7);
}
