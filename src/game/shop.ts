import { STRUCTS, STRUCT_ORDER, type StructId } from './defs';
import type { Mod } from './stats';
import { MAX_LEVEL, WEAPONS, WEAPON_ORDER, type WeaponId } from './weapons';
import type { World } from './world';

// ---------------- 武器 ----------------

export interface WeaponOffer {
  id: WeaponId;
  owned: boolean;
  level: number;
  /** 次に払う額（購入 or 強化）。0 は最大 */
  cost: number;
  /** 次の強化の内容 */
  note: string;
  awakenNext: boolean;
}

export function weaponOffer(w: World, id: WeaponId): WeaponOffer {
  const def = WEAPONS[id];
  const ws = w.weapons.find((x) => x.id === id);
  if (!ws) return { id, owned: false, level: 0, cost: def.price, note: '購入', awakenNext: false };
  if (ws.level >= MAX_LEVEL) return { id, owned: true, level: ws.level, cost: 0, note: '最大', awakenNext: false };
  const up = def.upgrades[ws.level - 1];
  return { id, owned: true, level: ws.level, cost: up.cost, note: up.note, awakenNext: ws.level === MAX_LEVEL - 1 };
}

export function buyOrUpgradeWeapon(w: World, id: WeaponId): 'bought' | 'upgraded' | null {
  const o = weaponOffer(w, id);
  if (o.cost <= 0 || w.money < o.cost) return null;
  w.money -= o.cost;
  if (!o.owned) {
    w.addWeapon(id);
    return 'bought';
  }
  const ws = w.weapons.find((x) => x.id === id)!;
  ws.level++;
  ws.ammo = w.magSize(ws);
  return 'upgraded';
}

export const ALL_WEAPONS = WEAPON_ORDER;

// ---------------- 設計図 ----------------

export function blueprintCost(type: StructId): number {
  return STRUCTS[type].blueprint;
}

export function hasBlueprint(w: World, type: StructId): boolean {
  return STRUCTS[type].blueprint === 0 || w.unlocked.has('bp:' + type);
}

export function buyBlueprint(w: World, type: StructId): boolean {
  if (hasBlueprint(w, type)) return false;
  const c = blueprintCost(type);
  if (w.money < c) return false;
  w.money -= c;
  w.unlocked.add('bp:' + type);
  return true;
}

export const BLUEPRINTS = STRUCT_ORDER.filter((t) => STRUCTS[t].blueprint > 0);

// ---------------- 拠点 ----------------

export interface BaseItem {
  id: string;
  name: string;
  desc: string;
  cost: number;
  /** 買えない理由（null なら買える状態。お金が足りないかは別に判定） */
  blocked: string | null;
  /** 段階（表示用） */
  stage?: string;
}

const HEARTH_MAX = 5;
const POUCH_MAX = 3;

export function firewoodAmount(w: World): number {
  return Math.round(w.fire.max * 0.3);
}

export function firewoodCost(w: World): number {
  return 20 + 4 * w.night;
}

export function baseItems(w: World): BaseItem[] {
  const items: BaseItem[] = [];
  const fireMissing = w.fire.max - w.fire.hp;
  items.push({
    id: 'firewood',
    name: '薪をくべる',
    desc: `篝火の火力を ${Math.min(firewoodAmount(w), Math.ceil(fireMissing))} 戻す`,
    cost: firewoodCost(w),
    blocked: fireMissing < 1 ? '火は十分' : null,
  });
  const hearth = w.perks.hearth ?? 0;
  items.push({
    id: 'hearth',
    name: '炉を組み直す',
    desc: '篝火の最大火力 +20',
    cost: Math.round(150 * Math.pow(1.6, hearth)),
    blocked: hearth >= HEARTH_MAX ? 'これ以上は無理' : null,
    stage: `${hearth}/${HEARTH_MAX}`,
  });
  if (!w.unlocked.has('ab:grenade')) {
    items.push({ id: 'grenade', name: '手榴弾', desc: '右クリック / G で投げる。毎夜 3個', cost: 350, blocked: null });
  } else {
    const pouch = w.perks.pouch ?? 0;
    items.push({
      id: 'pouch',
      name: '手榴弾ポーチ',
      desc: '毎夜の手榴弾 +1',
      cost: Math.round(260 * Math.pow(1.7, pouch)),
      blocked: pouch >= POUCH_MAX ? 'これ以上は持てない' : null,
      stage: `${pouch}/${POUCH_MAX}`,
    });
  }
  items.push({
    id: 'expand',
    name: '縄張りを広げる',
    desc: '施設を置ける範囲が広がる',
    cost: 600,
    blocked: w.unlocked.has('ab:expand') ? '済み' : null,
  });
  // 鍛錬: 上限なし。鍛えるほど高くなる
  for (const t of TRAINING) {
    const k = w.perks[t.id] ?? 0;
    items.push({ id: t.id, name: t.name, desc: t.desc, cost: trainingCost(t.base, k), blocked: null, stage: k > 0 ? `${k}回` : undefined });
  }
  return items;
}

interface Training {
  id: string;
  name: string;
  desc: string;
  base: number;
  mod: Mod;
}

const TRAINING: Training[] = [
  { id: 't_arm', name: '腕を磨く', desc: '攻撃 +6%', base: 240, mod: { stat: 'damage', mul: 0.06 } },
  { id: 't_body', name: '体を鍛える', desc: '最大HP +12', base: 200, mod: { stat: 'maxHp', add: 12 } },
  { id: 't_hand', name: '手を早める', desc: '連射 +4%', base: 260, mod: { stat: 'fireRate', mul: 0.04 } },
];

function trainingCost(base: number, k: number): number {
  return Math.round((base * Math.pow(1.45, k)) / 10) * 10;
}

export function buyBaseItem(w: World, id: string): boolean {
  const item = baseItems(w).find((i) => i.id === id);
  if (!item || item.blocked || w.money < item.cost) return false;
  w.money -= item.cost;
  switch (id) {
    case 'firewood':
      w.fire.hp = Math.min(w.fire.max, w.fire.hp + firewoodAmount(w));
      break;
    case 'hearth':
      w.perks.hearth = (w.perks.hearth ?? 0) + 1;
      w.addMods([{ stat: 'fireMax', add: 20 }]);
      break;
    case 'grenade':
      w.unlocked.add('ab:grenade');
      break;
    case 'pouch':
      w.perks.pouch = (w.perks.pouch ?? 0) + 1;
      w.addMods([{ stat: 'grenadeMax', add: 1 }]);
      break;
    case 'expand':
      w.unlocked.add('ab:expand');
      break;
    default: {
      const t = TRAINING.find((x) => x.id === id);
      if (t) {
        w.perks[t.id] = (w.perks[t.id] ?? 0) + 1;
        w.addMods([t.mod]);
      }
    }
  }
  return true;
}

// ---------------- 夜明けの報酬 ----------------

export interface Reward {
  label: string;
  value: number;
  note?: string;
}

export function dawnRewards(w: World): Reward[] {
  const n = w.night;
  const out: Reward[] = [];
  out.push({ label: '夜明けの報酬', value: Math.round((80 + 20 * n) * w.stats.dawnBonus) });
  if (w.log.fireDamage <= 0.01) out.push({ label: '篝火 無傷', value: 50 + 10 * n });
  if (w.log.maxCombo >= 15) out.push({ label: `最大 ${w.log.maxCombo} 連`, value: Math.min(400, w.log.maxCombo * 2) });
  if (w.log.downs === 0) out.push({ label: '一度も倒れず', value: 20 + 5 * n });
  if (w.stats.interest > 0) {
    const v = Math.min(Math.round(w.money * w.stats.interest), 60 + 15 * n);
    if (v > 0) out.push({ label: 'へそくりの利子', value: v });
  }
  return out;
}
