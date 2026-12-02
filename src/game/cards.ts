import type { Rng } from '../core/rng';
import { STAT_LABEL, computeStats, type Mod, type StatKey, type Stats } from './stats';
import type { World } from './world';

export type Rarity = 'common' | 'rare' | 'epic' | 'legend' | 'curse';

export const RARITY: Record<Rarity, { name: string; label: string; color: string; ink: string }> = {
  common: { name: '並', label: '並', color: '#9b958a', ink: '#5d584f' },
  rare: { name: '良', label: '良', color: '#7fa7d9', ink: '#2f5a8a' },
  epic: { name: '極', label: '極', color: '#b77de0', ink: '#5d2f86' },
  legend: { name: '伝', label: '伝', color: '#f2c14e', ink: '#8a5a12' },
  curse: { name: '呪', label: '呪', color: '#d13a3a', ink: '#5a0c10' },
};

export interface CardDef {
  id: string;
  rarity: Rarity;
  name: string;
  /** 効果の短い説明（1〜2行） */
  lines: string[];
  /** 一言（手書き風の注記） */
  note?: string;
  mods?: Mod[];
  /** 取れる回数の上限 */
  max?: number;
  /** 出てくる条件 */
  cond?: (w: World) => boolean;
  /** その場で起きること */
  apply?: (w: World) => void;
}

const m = (stat: StatKey, add?: number, mul?: number): Mod => ({ stat, add, mul });

export const CARDS: CardDef[] = [
  // ---- 並 ----
  { id: 'c_hp', rarity: 'common', name: '厚手の上着', lines: ['最大HP +15'], mods: [m('maxHp', 15)], note: '寒さにも、牙にも。' },
  { id: 'c_dmg', rarity: 'common', name: '重い弾', lines: ['攻撃 +8%'], mods: [m('damage', 0, 0.08)] },
  { id: 'c_move', rarity: 'common', name: '軽い靴', lines: ['移動速度 +6%'], mods: [m('moveSpeed', 0, 0.06)] },
  { id: 'c_rof', rarity: 'common', name: '指が覚えた', lines: ['連射 +7%'], mods: [m('fireRate', 0, 0.07)] },
  { id: 'c_reload', rarity: 'common', name: '早込め', lines: ['装填速度 +12%'], mods: [m('reload', 0, 0.12)] },
  { id: 'c_coin', rarity: 'common', name: '小銭入れ', lines: ['金運 +10%'], mods: [m('coinGain', 0, 0.1)] },
  { id: 'c_magnet', rarity: 'common', name: '磁石', lines: ['コインを吸い寄せる範囲 +30%'], mods: [m('magnet', 0, 0.3)] },
  { id: 'c_fire', rarity: 'common', name: '乾いた薪', lines: ['篝火の最大火力 +15'], mods: [m('fireMax', 15)], note: 'よく燃える。' },
  { id: 'c_struct', rarity: 'common', name: '補強材', lines: ['施設の耐久 +15%'], mods: [m('structHp', 0, 0.15)] },
  { id: 'c_cost', rarity: 'common', name: '廃材集め', lines: ['建設費 -8%'], mods: [m('buildCost', 0, -0.08)] },

  // ---- 良 ----
  { id: 'r_crit', rarity: 'rare', name: '急所', lines: ['会心率 +6%'], mods: [m('crit', 0.06)] },
  { id: 'r_critdmg', rarity: 'rare', name: '深手', lines: ['会心ダメージ +30%'], mods: [m('critDmg', 0.3)] },
  { id: 'r_mag', rarity: 'rare', name: '拡張弾倉', lines: ['装弾数 +25%'], mods: [m('magSize', 0, 0.25)] },
  { id: 'r_pierce', rarity: 'rare', name: '徹甲', lines: ['弾が 1体多く貫く'], mods: [m('pierce', 1)], max: 3 },
  { id: 'r_lifesteal', rarity: 'rare', name: '生き汚さ', lines: ['倒すたびに HP +1'], mods: [m('lifesteal', 1)], note: 'しぶとく生きろ。' },
  { id: 'r_interest', rarity: 'rare', name: 'へそくり', lines: ['夜明けに所持金の 8% が増える', '（上限あり）'], mods: [m('interest', 0.08)], max: 3 },
  { id: 'r_turret', rarity: 'rare', name: '油差し', lines: ['タレットの連射 +15%'], mods: [m('turretRate', 0, 0.15)] },
  { id: 'r_dash', rarity: 'rare', name: '身軽', lines: ['ダッシュの間隔 -25%'], mods: [m('dashCd', 0, -0.25)], max: 2 },
  { id: 'r_berserk', rarity: 'rare', name: '火事場', lines: ['HP 30% 以下のとき 攻撃 +40%'], mods: [m('berserk', 0.4)] },
  { id: 'r_combo', rarity: 'rare', name: '息継ぎ', lines: ['コンボが途切れるまで +0.8秒'], mods: [m('comboTime', 0.8)], max: 3 },
  { id: 'r_regen', rarity: 'rare', name: '手当て', lines: ['HP が毎秒 0.6 回復'], mods: [m('regen', 0.6)] },
  {
    id: 'r_grenade',
    rarity: 'rare',
    name: '予備の手榴弾',
    lines: ['手榴弾の所持数 +1'],
    mods: [m('grenadeMax', 1)],
    max: 3,
    cond: (w) => w.unlocked.has('ab:grenade'),
  },

  // ---- 極 ----
  { id: 'e_explode', rarity: 'epic', name: '火薬袋', lines: ['倒した敵が 10% で爆ぜる'], mods: [m('explodeOnKill', 0.1)], max: 3 },
  { id: 'e_double', rarity: 'epic', name: '二連', lines: ['15% で弾がもう1発出る'], mods: [m('doubleShot', 0.15)], max: 3 },
  { id: 'e_armor', rarity: 'epic', name: '鉄の胸当て', lines: ['受けるダメージ -15%'], mods: [m('armor', 0.15)], max: 3 },
  { id: 'e_choice', rarity: 'epic', name: '目利き', lines: ['カードの選択肢 +1'], mods: [m('cardChoices', 1)], max: 2 },
  { id: 'e_mutant', rarity: 'epic', name: '変異狩り', lines: ['変異体が 50% 多く出る', '変異体の報酬 +50%'], mods: [m('eliteRate', 0, 0.5), m('eliteReward', 0, 0.5)] },
  { id: 'e_repair', rarity: 'epic', name: '夜なべ', lines: ['夜明けに 施設を 50% 直す'], mods: [m('autoRepair', 0.5)], max: 2 },
  { id: 'e_structdmg', rarity: 'epic', name: '改造', lines: ['施設の攻撃 +25%'], mods: [m('structDmg', 0, 0.25)] },

  // ---- 伝 ----
  { id: 'l_phoenix', rarity: 'legend', name: '不死鳥', lines: ['篝火が一度だけ蘇る'], mods: [m('phoenix', 1)], note: '灰の中から、もう一度。' },
  { id: 'l_oni', rarity: 'legend', name: '鬼神', lines: ['攻撃 +30%', '移動速度 +10%'], mods: [m('damage', 0, 0.3), m('moveSpeed', 0, 0.1)] },
  { id: 'l_gold', rarity: 'legend', name: '黄金の夜', lines: ['金運 +50%'], mods: [m('coinGain', 0, 0.5)] },
  { id: 'l_barrage', rarity: 'legend', name: '弾幕', lines: ['すべての武器の弾数 +1'], mods: [m('extraPellets', 1)], max: 2 },

  // ---- 呪い ----
  { id: 'x_lure', rarity: 'curse', name: '血の誘い', lines: ['敵の数 +30%', '金運 +45%'], mods: [m('enemyCount', 0, 0.3), m('coinGain', 0, 0.45)], note: '寄ってくるのは、奴らだけじゃない。', max: 1 },
  { id: 'x_glass', rarity: 'curse', name: 'ガラスの大砲', lines: ['最大HP -40%', '攻撃 +45%'], mods: [m('maxHp', 0, -0.4), m('damage', 0, 0.45)], max: 1 },
  { id: 'x_back', rarity: 'curse', name: '背水', lines: ['篝火の最大火力 -30', '施設の攻撃 +40%'], mods: [m('fireMax', -30), m('structDmg', 0, 0.4)], max: 1 },
  { id: 'x_dark', rarity: 'curse', name: '闇夜', lines: ['視界が狭くなる', '会心率 +12%'], mods: [m('vision', 0, -0.35), m('crit', 0.12)], max: 1 },
  { id: 'x_march', rarity: 'curse', name: '強行軍', lines: ['夜が 25% 長い', '夜明けの報酬 ×2'], mods: [m('nightLength', 0, 0.25), m('dawnBonus', 0, 1)], max: 1 },
  { id: 'x_mutant', rarity: 'curse', name: '変異の夜', lines: ['変異体 ×2', '倒したときのコイン +30%'], mods: [m('eliteRate', 0, 1), m('killCoin', 0, 0.3)], max: 1, cond: (w) => w.night >= 4 },
];

export const CARD_BY_ID = new Map(CARDS.map((c) => [c.id, c]));

/** カードの透かし文字（一字で中身が思い出せるもの） */
const GLYPH: Record<string, string> = {
  c_hp: '衣',
  c_dmg: '重',
  c_move: '靴',
  c_rof: '指',
  c_reload: '込',
  c_coin: '銭',
  c_magnet: '磁',
  c_fire: '薪',
  c_struct: '補',
  c_cost: '廃',
  r_crit: '急',
  r_critdmg: '深',
  r_mag: '倉',
  r_pierce: '徹',
  r_lifesteal: '命',
  r_interest: '利',
  r_turret: '油',
  r_dash: '軽',
  r_berserk: '窮',
  r_combo: '息',
  r_regen: '癒',
  r_grenade: '爆',
  e_explode: '薬',
  e_double: '双',
  e_armor: '鎧',
  e_choice: '目',
  e_mutant: '狩',
  e_repair: '繕',
  e_structdmg: '改',
  l_phoenix: '鳳',
  l_oni: '鬼',
  l_gold: '金',
  l_barrage: '幕',
  x_lure: '誘',
  x_glass: '硝',
  x_back: '背',
  x_dark: '闇',
  x_march: '行',
  x_mutant: '変',
};

export function cardGlyph(c: CardDef): string {
  return GLYPH[c.id] ?? c.name.charAt(0);
}

function owned(w: World, id: string): number {
  let n = 0;
  for (const c of w.cards) if (c === id) n++;
  return n;
}

function available(w: World, c: CardDef): boolean {
  if (c.max !== undefined && owned(w, c.id) >= c.max) return false;
  if (c.cond && !c.cond(w)) return false;
  return true;
}

/** カードを引く。ボスの夜の後は 1枚目が極以上 */
export function drawCards(w: World, rng: Rng, afterBoss: boolean): CardDef[] {
  const n = Math.min(5, 3 + Math.floor(w.stats.cardChoices));
  const luck = w.stats.luck;
  const out: CardDef[] = [];
  const pool = CARDS.filter((c) => available(w, c));
  for (let i = 0; i < n; i++) {
    let rarity: Rarity;
    if (i === 0 && afterBoss) {
      rarity = rng.chance(0.25 + luck * 0.02) ? 'legend' : 'epic';
    } else {
      rarity = rng.weighted<Rarity>(['common', 'rare', 'epic', 'legend', 'curse'], (r) => {
        switch (r) {
          case 'common':
            return Math.max(20, 58 - luck * 2);
          case 'rare':
            return 27 + luck * 1.5;
          case 'epic':
            return 9 + luck * 0.8;
          case 'legend':
            return 2 + luck * 0.4;
          case 'curse':
            return w.night >= 3 ? 7 : 0;
        }
      });
    }
    let cands = pool.filter((c) => c.rarity === rarity && !out.includes(c));
    if (cands.length === 0) cands = pool.filter((c) => !out.includes(c));
    if (cands.length === 0) break;
    out.push(rng.pick(cands));
  }
  return out;
}

export function applyCard(w: World, c: CardDef): void {
  w.cards.push(c.id);
  if (c.mods) w.addMods(c.mods);
  if (c.apply) c.apply(w);
}

/** カードを取ったときの能力値の変化（「100% → 108%」の表示用） */
export function cardPreview(w: World, c: CardDef): { label: string; from: string; to: string }[] {
  if (!c.mods) return [];
  const before: Stats = w.stats;
  const after = computeStats([...w.mods, ...c.mods]);
  const out: { label: string; from: string; to: string }[] = [];
  const seen = new Set<StatKey>();
  for (const mod of c.mods) {
    if (seen.has(mod.stat)) continue;
    seen.add(mod.stat);
    const lab = STAT_LABEL[mod.stat];
    if (!lab) continue;
    const a = before[mod.stat] as number;
    const b = after[mod.stat] as number;
    if (Math.abs(a - b) < 1e-6) continue;
    out.push({ label: lab.name, from: lab.fmt(a), to: lab.fmt(b) });
  }
  return out;
}

export function rerollCost(night: number, times: number): number {
  return Math.round((20 + 5 * night) * (1 + times));
}

export function skipReward(night: number): number {
  return 25 + 8 * night;
}
