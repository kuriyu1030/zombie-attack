// 周回をまたぐ要素: 生存者（キャラ）・継承（火種で買う永続強化）・難しさ
import { CELL, CX, CY } from './constants';
import type { Meta } from './save';
import type { Mod } from './stats';
import { STRUCTS } from './defs';
import type { WeaponId } from './weapons';
import type { World } from './world';

export interface Survivor {
  id: string;
  name: string;
  /** 元の仕事 */
  role: string;
  lines: string[];
  /** 迎えるのに要る火種（0 は最初から） */
  cost: number;
  weapon?: WeaponId;
  mods: Mod[];
  note: string;
}

export const SURVIVORS: Survivor[] = [
  { id: 'haruto', name: 'ハルト', role: '元配達員', lines: ['ダッシュの間隔 -15%'], cost: 0, mods: [], note: 'この山道なら、目をつむっても走れる。' },
  {
    id: 'genzo',
    name: 'ゲンゾウ',
    role: '大工',
    lines: ['建設費 -20%', '施設の耐久 +30%', '移動速度 -5%'],
    cost: 30,
    mods: [
      { stat: 'structHp', mul: 0.3 },
      { stat: 'moveSpeed', mul: -0.05 },
    ],
    note: '柵の一本で、夜の長さが変わる。',
  },
  { id: 'saki', name: 'サキ', role: '猟師', lines: ['ライフルを持って始める', '会心率 +10%'], cost: 45, weapon: 'rifle', mods: [{ stat: 'crit', add: 0.1 }], note: '一発で足りる。二発目は外したときだけ。' },
  {
    id: 'takeshi',
    name: 'タケシ',
    role: '消防士',
    lines: ['火炎放射器を持って始める', '最大HP +20%', '篝火の最大火力 +20'],
    cost: 60,
    weapon: 'flamer',
    mods: [
      { stat: 'maxHp', mul: 0.2 },
      { stat: 'fireMax', add: 20 },
    ],
    note: '火の扱いなら、誰にも負けない。',
  },
  { id: 'minami', name: 'ミナミ', role: '整備士', lines: ['タレットを1基持って始める', '施設の攻撃 +25%'], cost: 60, mods: [{ stat: 'structDmg', mul: 0.25 }], note: '止まった機械は、まだ死んでない。' },
  { id: 'yuki', name: 'ユキ', role: '看護師', lines: ['HP が少しずつ戻る', '夜明けの篝火の回復が増える'], cost: 45, mods: [{ stat: 'regen', add: 0.8 }], note: '生きてさえいれば、なんとかする。' },
];

export const SURVIVOR_BY_ID = new Map(SURVIVORS.map((s) => [s.id, s]));

export interface Legacy {
  id: string;
  name: string;
  desc: string;
  max: number;
  cost: (lv: number) => number;
}

export const LEGACY: Legacy[] = [
  { id: 'funds', name: '蓄え', desc: '初めの所持金 +60', max: 5, cost: (lv) => 6 + lv * 6 },
  { id: 'wood', name: '乾いた薪の山', desc: '篝火の最大火力 +15', max: 4, cost: (lv) => 8 + lv * 8 },
  { id: 'scar', name: '古傷', desc: '最大HP +10', max: 4, cost: (lv) => 8 + lv * 8 },
  { id: 'dawn', name: '早起き', desc: '夜明けの報酬 +15%', max: 3, cost: (lv) => 15 + lv * 15 },
  { id: 'luck', name: 'お守り', desc: '運 +1（籤とカードに効く）', max: 3, cost: (lv) => 20 + lv * 20 },
  { id: 'reroll', name: '目利きの勘', desc: 'カードの引き直しが、毎晩一度ただになる', max: 1, cost: () => 40 },
  { id: 'bp_mine', name: '地雷の設計図', desc: '地雷を最初から置ける', max: 1, cost: () => 15 },
  { id: 'bp_wire', name: '有刺鉄線の設計図', desc: '有刺鉄線を最初から置ける', max: 1, cost: () => 20 },
  { id: 'grenade', name: '手榴弾の心得', desc: '手榴弾を最初から持っている', max: 1, cost: () => 35 },
];

export interface Difficulty {
  id: number;
  name: string;
  desc: string;
  /** 火種の倍率 */
  reward: number;
  /** この夜を越えると山を下りられる（踏破）。0 は終わりがない */
  lastNight: number;
}

export const DIFFICULTIES: Difficulty[] = [
  { id: 0, name: 'ふつう', desc: '三十夜を越えれば、山を下りられる', reward: 1, lastNight: 30 },
  { id: 1, name: 'きびしい', desc: '敵が硬く、多く、痛い。三十夜まで。火種 ×1.5', reward: 1.5, lastNight: 30 },
  { id: 2, name: '地獄', desc: '夜が明けきることはない。火種 ×2', reward: 2, lastNight: 0 },
];

/** 踏破の夜（0 は終わりがない） */
export function finalNight(d: number): number {
  return (DIFFICULTIES[d] ?? DIFFICULTIES[0]).lastNight;
}

/** 節目: その難しさで、この夜を初めて越えると短冊が出て、次の難しさが開く */
export interface Milestone {
  diff: number;
  night: number;
  /** 越えた印（Meta.marks に残す） */
  mark: string;
  /** 開く難しさ */
  opens: number;
}

export const MILESTONES: Milestone[] = [
  { diff: 0, night: 10, mark: 'm10', opens: 1 },
  { diff: 1, night: 15, mark: 'm15', opens: 2 },
];

/** 難しさが選べるか。選べないなら条件の文を返す（open1・open2 は、前の決まりで開いていた印） */
export function difficultyLock(meta: Meta, d: number): string | null {
  const has = (k: string): boolean => meta.marks.includes(k);
  if (d === 1 && !has('m10') && !has('open1')) return 'ふつうで第十夜を越えると開く';
  if (d === 2 && !has('m15') && !has('open2')) return 'きびしいで第十五夜を越えると開く';
  return null;
}

export function hasSurvivor(meta: Meta, id: string): boolean {
  return id === 'haruto' || meta.survivors.includes(id);
}

export function legacyLevel(meta: Meta, id: string): number {
  return meta.legacy[id] ?? 0;
}

/** 火種を払って継承を一段上げる */
export function buyLegacy(meta: Meta, id: string): boolean {
  const l = LEGACY.find((x) => x.id === id);
  if (!l) return false;
  const lv = legacyLevel(meta, id);
  if (lv >= l.max) return false;
  const c = l.cost(lv);
  if (meta.hidane < c) return false;
  meta.hidane -= c;
  meta.legacy[id] = lv + 1;
  return true;
}

export function buySurvivor(meta: Meta, id: string): boolean {
  const s = SURVIVOR_BY_ID.get(id);
  if (!s || hasSurvivor(meta, id) || meta.hidane < s.cost) return false;
  meta.hidane -= s.cost;
  meta.survivors.push(id);
  return true;
}

/** 新しい周回の始めに、生存者と継承を反映する（夜を始める前に呼ぶ） */
export function applyRunStart(w: World, meta: Meta, charId: string, difficulty: number): void {
  const s = SURVIVOR_BY_ID.get(charId) ?? SURVIVORS[0];
  w.charId = s.id;
  w.difficulty = difficulty;
  const mods: Mod[] = [...s.mods];
  const lv = (id: string): number => legacyLevel(meta, id);
  if (lv('wood')) mods.push({ stat: 'fireMax', add: 15 * lv('wood') });
  if (lv('scar')) mods.push({ stat: 'maxHp', add: 10 * lv('scar') });
  if (lv('dawn')) mods.push({ stat: 'dawnBonus', mul: 0.15 * lv('dawn') });
  if (lv('luck')) mods.push({ stat: 'luck', add: lv('luck') });
  if (mods.length) w.addMods(mods);
  w.money += 60 * lv('funds');
  if (lv('reroll')) w.perks.freeReroll = 1;
  if (lv('bp_mine') && STRUCTS.mine.blueprint > 0) w.unlocked.add('bp:mine');
  if (lv('bp_wire') && STRUCTS.wire.blueprint > 0) w.unlocked.add('bp:wire');
  if (lv('grenade')) w.unlocked.add('ab:grenade');
  if (s.weapon) {
    w.addWeapon(s.weapon);
    w.player.weapon = w.weapons.length - 1;
  }
  if (s.id === 'minami') {
    const cx = Math.floor(CX / CELL) + 2;
    const cy = Math.floor(CY / CELL) - 2;
    if (w.canBuildAt(cx, cy)) {
      const t = w.placeStruct('turret', cx, cy, STRUCTS.turret);
      t.invested = 0;
    }
  }
  w.recomputeStats();
  w.player.hp = w.stats.maxHp;
  w.fire.hp = w.fire.max;
}

/** ゲームオーバーで得る火種 */
/** 踏破したときに足す火種（難しさの倍率を掛けたもの） */
export function clearBonus(w: World): number {
  const d = DIFFICULTIES[w.difficulty] ?? DIFFICULTIES[0];
  return Math.round(40 * d.reward);
}

/** 周回の終わりに残る火種。cleared: 最後の夜まで越えた（踏破。越えた夜に今の夜も数え、踏破の分を足す） */
export function hidaneEarned(w: World, cleared = false): number {
  const nights = cleared ? w.night : w.night - 1;
  const base = nights * 3 + Math.floor(w.run.kills / 60) + w.run.bosses * 10;
  const d = DIFFICULTIES[w.difficulty] ?? DIFFICULTIES[0];
  return Math.max(0, Math.round(base * d.reward)) + (cleared ? clearBonus(w) : 0);
}
