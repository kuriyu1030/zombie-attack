// 周回をまたぐ要素: 生存者（キャラ）・継承（火種で買う永続強化）・難しさ
import { CELL, CX, CY } from './constants';
import type { Meta } from './save';
import type { Mod } from './stats';
import { STRUCTS, type StructId } from './defs';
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

/** 継承の並びの見出し */
export type LegacyGroup = 'body' | 'fire' | 'base' | 'plan';

export const LEGACY_GROUPS: { id: LegacyGroup; name: string }[] = [
  { id: 'body', name: '体' },
  { id: 'fire', name: '火' },
  { id: 'base', name: '備え' },
  { id: 'plan', name: '設計図' },
];

export interface Legacy {
  id: string;
  group: LegacyGroup;
  name: string;
  desc: string;
  max: number;
  cost: (lv: number) => number;
}

/** 最初から設計図を持って始められる施設（継承の id は bp_ + 施設） */
const PLAN_COST: [StructId, number][] = [
  ['mine', 15],
  ['wire', 20],
  ['flood', 15],
  ['lantern', 25],
  ['hibuki', 25],
  ['bench', 25],
  ['tesla', 35],
  ['mortar', 40],
];

export const LEGACY: Legacy[] = [
  { id: 'scar', group: 'body', name: '古傷', desc: '最大HP +10', max: 4, cost: (lv) => 8 + lv * 8 },
  { id: 'walk', group: 'body', name: '山歩き', desc: '移動速度 +4%', max: 3, cost: (lv) => 10 + lv * 10 },
  { id: 'arm', group: 'body', name: '腕の覚え', desc: '攻撃 +5%', max: 3, cost: (lv) => 15 + lv * 15 },
  { id: 'loader', group: 'body', name: '弾込めの癖', desc: '装填の速さ +10%', max: 3, cost: (lv) => 10 + lv * 10 },
  { id: 'partner', group: 'body', name: '使い込んだ相棒', desc: '最初の武器が一段強い', max: 2, cost: (lv) => 20 + lv * 20 },
  { id: 'grenade', group: 'body', name: '手榴弾の心得', desc: '手榴弾を最初から持っている', max: 1, cost: () => 35 },
  { id: 'wood', group: 'fire', name: '乾いた薪の山', desc: '篝火の最大火力 +15', max: 4, cost: (lv) => 8 + lv * 8 },
  { id: 'keeper', group: 'fire', name: '火の番', desc: '夜明けに戻る篝火の火力 +10%', max: 2, cost: (lv) => 15 + lv * 15 },
  { id: 'ember', group: 'fire', name: '残り火', desc: '篝火が消えても、一度だけ燃え直す', max: 1, cost: () => 90 },
  { id: 'funds', group: 'base', name: '蓄え', desc: '初めの所持金 +60', max: 5, cost: (lv) => 6 + lv * 6 },
  { id: 'dawn', group: 'base', name: '早起き', desc: '夜明けの報酬 +15%', max: 3, cost: (lv) => 15 + lv * 15 },
  { id: 'pocket', group: 'base', name: '拾い癖', desc: 'コインを引き寄せる範囲 +30', max: 3, cost: (lv) => 8 + lv * 8 },
  { id: 'carpenter', group: 'base', name: '大工の手ほどき', desc: '建設と強化の費用 -5%', max: 3, cost: (lv) => 15 + lv * 15 },
  { id: 'care', group: 'base', name: '手入れの習い', desc: '夜明けに施設の耐久が 8% 戻る', max: 3, cost: (lv) => 12 + lv * 12 },
  { id: 'luck', group: 'base', name: 'お守り', desc: '運 +1（籤とカードに効く）', max: 3, cost: (lv) => 20 + lv * 20 },
  { id: 'reroll', group: 'base', name: '目利きの勘', desc: 'カードの引き直しが、毎晩一度ただになる', max: 1, cost: () => 40 },
  ...PLAN_COST.map(([id, c]): Legacy => ({ id: 'bp_' + id, group: 'plan', name: `${STRUCTS[id].name}の設計図`, desc: `${STRUCTS[id].name}を最初から置ける`, max: 1, cost: () => c })),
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

const LEGACY_BY_ID = new Map(LEGACY.map((l) => [l.id, l]));

/** 継いだ段（壊れた値・上限を超えた値は、0 から上限の間に収める） */
export function legacyLevel(meta: Meta, id: string): number {
  const v = meta.legacy[id];
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  const l = LEGACY_BY_ID.get(id);
  return Math.max(0, Math.min(l ? l.max : 0, Math.floor(v)));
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
  if (lv('walk')) mods.push({ stat: 'moveSpeed', mul: 0.04 * lv('walk') });
  if (lv('arm')) mods.push({ stat: 'damage', mul: 0.05 * lv('arm') });
  if (lv('loader')) mods.push({ stat: 'reload', mul: 0.1 * lv('loader') });
  if (lv('keeper')) mods.push({ stat: 'fireHeal', add: 0.1 * lv('keeper') });
  if (lv('ember')) mods.push({ stat: 'phoenix', add: 1 });
  if (lv('pocket')) mods.push({ stat: 'magnet', add: 30 * lv('pocket') });
  if (lv('carpenter')) mods.push({ stat: 'buildCost', mul: -0.05 * lv('carpenter') });
  if (lv('care')) mods.push({ stat: 'autoRepair', add: 0.08 * lv('care') });
  if (mods.length) w.addMods(mods);
  w.money += 60 * lv('funds');
  if (lv('reroll')) w.perks.freeReroll = 1;
  for (const [id] of PLAN_COST) if (lv('bp_' + id) && STRUCTS[id].blueprint > 0) w.unlocked.add('bp:' + id);
  if (lv('grenade')) w.unlocked.add('ab:grenade');
  if (s.weapon) {
    w.addWeapon(s.weapon);
    w.player.weapon = w.weapons.length - 1;
  }
  // 使い込んだ相棒: 手に持って始める武器が一段（二段）強い
  if (lv('partner')) {
    const held = w.weapons[w.player.weapon];
    if (held) held.level = Math.min(3, held.level + lv('partner'));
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
