// 自動操縦（?debug=1 のときだけ使う。バランス確認と長時間の動作確認のため）
// 人よりは下手だが、夜を最後まで回せる程度には動く。
import { CELL, CX, CY } from './constants';
import { isBossKind } from './defs';
import { tendrilLen } from './bosses';
import type { Zombie } from './entities';
import type { Controls } from './player';
import { baseItems, buyBaseItem, buyBlueprint, buyOrUpgradeWeapon, hasBlueprint, weaponOffer } from './shop';
import { build, buildCost } from './structures';
import { WEAPON_ORDER } from './weapons';
import type { World } from './world';

export function botControls(w: World): Controls {
  const p = w.player;
  let target: Zombie | null = null;
  let best = Infinity;
  let nearest: Zombie | null = null;
  let nearD = Infinity;
  for (const z of w.zombies) {
    if (z.dead || z.spawnT < 0.6) continue;
    const dp = Math.hypot(z.x - p.x, z.y - p.y);
    if (dp < nearD) {
      nearD = dp;
      nearest = z;
    }
    if (dp > 640) continue;
    const df = Math.hypot(z.x - CX, z.y - CY);
    const score = Math.min(df * 0.9, dp) - (isBossKind(z.kind) ? 160 : 0) - (z.kind === 'golden' ? 120 : 0) - (z.kind === 'screamer' ? 90 : 0);
    if (score < best) {
      best = score;
      target = z;
    }
  }
  // 持っている中で一番強い武器（ミニガンは回転が要るので近距離が多いときだけ）
  let wi = 0;
  for (let i = 0; i < w.weapons.length; i++) if (WEAPON_ORDER.indexOf(w.weapons[i].id) > WEAPON_ORDER.indexOf(w.weapons[wi].id)) wi = i;
  const select = wi !== p.weapon ? wi : -1;

  // 動き: 篝火のそばで、狙う敵の側へ少し出る。近すぎる敵からは離れる
  let gx = CX;
  let gy = CY + 40;
  if (target) {
    const a = Math.atan2(target.y - CY, target.x - CX);
    gx = CX + Math.cos(a) * 90;
    gy = CY + Math.sin(a) * 90;
  }
  let mx = gx - p.x;
  let my = gy - p.y;
  const ml = Math.hypot(mx, my);
  if (ml < 24) {
    mx = 0;
    my = 0;
  } else {
    mx /= ml;
    my /= ml;
  }
  let dash = false;
  // ボスがいれば、火から離れた所で間合いを取って撃つ
  let boss: Zombie | null = null;
  for (const z of w.zombies) {
    if (z.dead || !isBossKind(z.kind)) continue;
    if (!boss || Math.hypot(z.x - p.x, z.y - p.y) < Math.hypot(boss.x - p.x, boss.y - p.y)) boss = z;
  }
  if (boss) {
    const bd = Math.hypot(boss.x - p.x, boss.y - p.y);
    const fa = Math.atan2(boss.y - CY, boss.x - CX);
    // 篝火から見てヌシの方向、少し横へずらした位置
    const side = Math.sin(w.time * 0.3) > 0 ? 1 : -1;
    const want = { x: CX + Math.cos(fa + side * 0.9) * 360, y: CY + Math.sin(fa + side * 0.9) * 360 };
    let vx = want.x - p.x;
    let vy = want.y - p.y;
    if (bd < 240) {
      vx = p.x - boss.x;
      vy = p.y - boss.y;
    }
    const vl = Math.hypot(vx, vy) || 1;
    if (vl > 20 || bd < 240) {
      mx = vx / vl;
      my = vy / vl;
    } else {
      mx = 0;
      my = 0;
    }
    if (boss.kind === 'nushi' && boss.state === 2 && bd < 260 && p.dashCd <= 0) {
      dash = true;
      const a = boss.angle + Math.PI / 2;
      mx = Math.cos(a);
      my = Math.sin(a);
    }
    // 大口が吸っているあいだは口から離れる
    if (boss.kind === 'ooguchi' && (boss.state === 1 || boss.state === 2)) {
      mx = (p.x - boss.x) / (bd || 1);
      my = (p.y - boss.y) / (bd || 1);
      if (bd < 220 && p.dashCd <= 0) dash = true;
    }
    // 群体の赤い筋の上にいたら、筋から横へ出る
    for (const z of w.zombies) {
      if (z.dead || z.state !== 1 || (z.kind !== 'guntai' && z.kind !== 'bunshin')) continue;
      for (const a of z.aims) {
        const c = Math.cos(a);
        const s = Math.sin(a);
        const rx = p.x - z.x;
        const ry = p.y - z.y;
        const along = rx * c + ry * s;
        const perp = -rx * s + ry * c;
        if (along > -20 && along < tendrilLen(z) + 20 && Math.abs(perp) < 22 + p.r + 14) {
          const side = perp >= 0 ? 1 : -1;
          mx = -s * side;
          my = c * side;
          if (p.dashCd <= 0 && z.stateT > 0.5) dash = true;
        }
      }
    }
    if (bd < 700) target = boss;
    // 篝火に取り付いた雑魚がいれば、ヌシが遠いうちに片付けに戻る
    let threat: Zombie | null = null;
    let td = 170;
    for (const z of w.zombies) {
      if (z.dead || z === boss) continue;
      const d = Math.hypot(z.x - CX, z.y - CY);
      if (d < td) {
        td = d;
        threat = z;
      }
    }
    if (threat && bd > 260) {
      target = threat;
      const vx = threat.x - p.x;
      const vy = threat.y - p.y;
      const vl = Math.hypot(vx, vy) || 1;
      if (vl > 150) {
        mx = vx / vl;
        my = vy / vl;
      }
    }
  }
  if (nearest && nearD < 70) {
    const ax = p.x - nearest.x;
    const ay = p.y - nearest.y;
    const al = Math.hypot(ax, ay) || 1;
    mx = ax / al;
    my = ay / al;
    dash = nearD < 40 && p.dashCd <= 0;
  }
  let aimX = p.x + Math.cos(p.angle) * 200;
  let aimY = p.y + Math.sin(p.angle) * 200;
  let fire = false;
  let grenade = false;
  if (target) {
    // 少しだけ先読み
    const lead = Math.hypot(target.x - p.x, target.y - p.y) / 900;
    aimX = target.x + (target.x - target.px) * 60 * lead;
    aimY = target.y + (target.y - target.py) * 60 * lead;
    fire = true;
    if (p.grenades > 0 && w.zombiesNear(target.x, target.y, 110).length >= 6) grenade = true;
  }
  return { mx, my, aimX, aimY, fire, dash, reload: false, grenade, select, cycle: 0 };
}

/** 昼の買い物と建設。毎日同じ順に考える */
export function botDay(w: World): string[] {
  const log: string[] = [];
  const spend = (label: string, ok: boolean): boolean => {
    if (ok) log.push(label);
    return ok;
  };
  // 篝火が減っていれば薪
  for (let i = 0; i < 3 && w.fire.hp < w.fire.max * 0.7; i++) if (!spend('薪', buyBaseItem(w, 'firewood'))) break;
  // 新しい武器（散弾 → 短機 → 狙撃 → 擲弾 → 機関）
  for (const id of ['shotgun', 'smg', 'rifle', 'launcher', 'minigun'] as const) {
    const o = weaponOffer(w, id);
    if (!o.owned && w.money >= o.cost + 60) {
      spend(`買う:${id}`, buyOrUpgradeWeapon(w, id) !== null);
      break;
    }
  }
  // 一番強い武器を強化
  for (let k = 0; k < 4; k++) {
    let top = w.weapons[0];
    for (const ws of w.weapons) if (WEAPON_ORDER.indexOf(ws.id) > WEAPON_ORDER.indexOf(top.id)) top = ws;
    const o = weaponOffer(w, top.id);
    if (o.cost <= 0 || w.money < o.cost) break;
    spend(`強化:${top.id}`, buyOrUpgradeWeapon(w, top.id) !== null);
  }
  if (w.night >= 3 && w.money > 500) spend('手榴弾', buyBaseItem(w, 'grenade'));
  if (w.money > 400) spend('炉', buyBaseItem(w, 'hearth'));
  // タレットを篝火の四方に
  const spots: [number, number][] = [
    [3, 0],
    [-3, 0],
    [0, 3],
    [0, -3],
    [3, 3],
    [-3, -3],
    [3, -3],
    [-3, 3],
  ];
  const fcx = Math.floor(CX / CELL);
  const fcy = Math.floor(CY / CELL);
  for (const [dx, dy] of spots) {
    if (w.money < buildCost(w, 'turret') + 40) break;
    if (w.structAt(fcx + dx, fcy + dy)) continue;
    spend('タレット', build(w, 'turret', fcx + dx, fcy + dy) !== null);
  }
  if (!hasBlueprint(w, 'mine') && w.money > 400) spend('設計図:地雷', buyBlueprint(w, 'mine'));
  // 新しい施設を一つずつ試す（早回しで動きを確かめるため）
  const extra = ['tesla', 'hibuki', 'mortar', 'bench'] as const;
  if (w.night >= 4 && w.money > 700) {
    const next = extra.find((id) => !hasBlueprint(w, id));
    if (next) spend('設計図:' + next, buyBlueprint(w, next));
  }
  const extraSpots: [number, number][] = [
    [2, 2],
    [-2, -2],
    [2, -2],
    [-2, 2],
  ];
  extra.forEach((id, i) => {
    if (!hasBlueprint(w, id) || w.structs.some((s) => s.type === id && !s.dead)) return;
    const [dx, dy] = extraSpots[i];
    if (w.money >= buildCost(w, id) + 60 && !w.structAt(fcx + dx, fcy + dy)) spend(id, build(w, id, fcx + dx, fcy + dy) !== null);
  });
  // 残りは鍛錬へ（翌日の薪代だけ残す）
  const keep = 120 + 10 * w.night;
  for (let i = 0; i < 40; i++) {
    const order = ['t_arm', 't_hand', 't_body'];
    let bought = false;
    for (const id of order) {
      const item = baseItems(w).find((x) => x.id === id);
      if (item && w.money - item.cost >= keep && buyBaseItem(w, id)) {
        log.push('鍛錬:' + id);
        bought = true;
        break;
      }
    }
    if (!bought) break;
  }
  return log;
}
