/** プレイヤーと拠点に関わる能力値。スロット・カード・キャラ・火種の補正を合成して求める */
export interface Stats {
  maxHp: number;
  moveSpeed: number; // 倍率
  damage: number; // 倍率
  fireRate: number; // 倍率
  reload: number; // 倍率（大きいほど速い）
  crit: number; // 確率
  critDmg: number; // 倍率
  magnet: number; // コインを吸い寄せる半径
  coinGain: number; // 倍率
  luck: number; // 加算
  fireMax: number; // 篝火の最大火力（加算）
  structHp: number; // 倍率
  structDmg: number; // 倍率
  buildCost: number; // 倍率
  dashCd: number; // 倍率（小さいほど速い）
  pierce: number; // 加算
  magSize: number; // 倍率
  armor: number; // 被ダメージ軽減（0..0.7）
  lifesteal: number; // 撃破ごとのHP回復
  doubleShot: number; // もう1発出る確率
  extraPellets: number; // 弾数の加算
  explodeOnKill: number; // 撃破時に爆発する確率
  comboTime: number; // コンボ猶予の加算（秒）
  interest: number; // 夜明けの利子率
  enemyCount: number; // 敵の数の倍率
  nightLength: number; // 夜の長さの倍率
  dawnBonus: number; // 夜明け報酬の倍率
  eliteRate: number; // 変異体の出現率の倍率
  eliteReward: number; // 変異体の報酬の倍率
  vision: number; // 視界（懐中電灯の長さ）の倍率
  berserk: number; // HP30%以下の攻撃倍率の加算
  regen: number; // 毎秒のHP回復
  cardChoices: number; // カードの枚数（加算）
  autoRepair: number; // 夜明けの自動修理割合
  phoenix: number; // 篝火の復活回数
  killCoin: number; // 撃破コインの倍率（金運とは別枠）
  grenadeMax: number; // 手榴弾の所持数
  turretRate: number; // タレット連射の倍率
  fireHeal: number; // 夜明けに戻る篝火の火力の加算（割合）
}

export type StatKey = keyof Stats;

export function baseStats(): Stats {
  return {
    maxHp: 100,
    moveSpeed: 1,
    damage: 1,
    fireRate: 1,
    reload: 1,
    crit: 0.05,
    critDmg: 1.8,
    magnet: 90,
    coinGain: 1,
    luck: 0,
    fireMax: 0,
    structHp: 1,
    structDmg: 1,
    buildCost: 1,
    dashCd: 1,
    pierce: 0,
    magSize: 1,
    armor: 0,
    lifesteal: 0,
    doubleShot: 0,
    extraPellets: 0,
    explodeOnKill: 0,
    comboTime: 0,
    interest: 0,
    enemyCount: 1,
    nightLength: 1,
    dawnBonus: 1,
    eliteRate: 1,
    eliteReward: 1,
    vision: 1,
    berserk: 0,
    regen: 0,
    cardChoices: 0,
    autoRepair: 0,
    phoenix: 0,
    killCoin: 1,
    grenadeMax: 0,
    turretRate: 1,
    fireHeal: 0,
  };
}

/** 補正: add は加算、mul は倍率（1 + mul を掛ける） */
export interface Mod {
  stat: StatKey;
  add?: number;
  mul?: number;
}

export function computeStats(mods: readonly Mod[]): Stats {
  const s = baseStats();
  const muls: Partial<Record<StatKey, number>> = {};
  for (const m of mods) {
    if (m.add) (s[m.stat] as number) += m.add;
    if (m.mul) muls[m.stat] = (muls[m.stat] ?? 0) + m.mul;
  }
  for (const k of Object.keys(muls) as StatKey[]) {
    (s[k] as number) *= 1 + (muls[k] ?? 0);
  }
  s.armor = Math.min(0.7, s.armor);
  s.crit = Math.min(0.9, s.crit);
  s.maxHp = Math.max(10, Math.round(s.maxHp));
  s.moveSpeed = Math.max(0.4, s.moveSpeed);
  s.buildCost = Math.max(0.3, s.buildCost);
  s.dashCd = Math.max(0.3, s.dashCd);
  return s;
}

/** 能力値の表示名と書式（スロット・カード・画面で共通） */
export const STAT_LABEL: Partial<Record<StatKey, { name: string; fmt: (v: number) => string }>> = {
  maxHp: { name: '最大HP', fmt: (v) => `${Math.round(v)}` },
  moveSpeed: { name: '移動速度', fmt: (v) => `${Math.round(v * 100)}%` },
  damage: { name: '攻撃力', fmt: (v) => `${Math.round(v * 100)}%` },
  fireRate: { name: '連射', fmt: (v) => `${Math.round(v * 100)}%` },
  reload: { name: '装填速度', fmt: (v) => `${Math.round(v * 100)}%` },
  crit: { name: '会心率', fmt: (v) => `${(v * 100).toFixed(0)}%` },
  critDmg: { name: '会心ダメージ', fmt: (v) => `×${v.toFixed(2)}` },
  magnet: { name: '吸引範囲', fmt: (v) => `${Math.round(v)}` },
  coinGain: { name: '金運', fmt: (v) => `${Math.round(v * 100)}%` },
  luck: { name: '幸運', fmt: (v) => `${Math.round(v)}` },
  fireMax: { name: '篝火の火力', fmt: (v) => `+${Math.round(v)}` },
  armor: { name: '被ダメ軽減', fmt: (v) => `${Math.round(v * 100)}%` },
  regen: { name: '自然回復', fmt: (v) => `${v.toFixed(1)}/秒` },
  structHp: { name: '施設の耐久', fmt: (v) => `${Math.round(v * 100)}%` },
  structDmg: { name: '施設の攻撃', fmt: (v) => `${Math.round(v * 100)}%` },
  buildCost: { name: '建設費', fmt: (v) => `${Math.round(v * 100)}%` },
  dashCd: { name: 'ダッシュの間隔', fmt: (v) => `${Math.round(v * 100)}%` },
  pierce: { name: '貫通', fmt: (v) => `${Math.round(v)}体` },
  magSize: { name: '装弾数', fmt: (v) => `${Math.round(v * 100)}%` },
  lifesteal: { name: '撃破で回復', fmt: (v) => `${Math.round(v)}` },
  doubleShot: { name: 'もう1発', fmt: (v) => `${Math.round(v * 100)}%` },
  extraPellets: { name: '弾数', fmt: (v) => `+${Math.round(v)}` },
  explodeOnKill: { name: '撃破で爆発', fmt: (v) => `${Math.round(v * 100)}%` },
  comboTime: { name: 'コンボ猶予', fmt: (v) => `${(2 + v).toFixed(1)}秒` },
  interest: { name: '利子', fmt: (v) => `${Math.round(v * 100)}%` },
  enemyCount: { name: '敵の数', fmt: (v) => `${Math.round(v * 100)}%` },
  nightLength: { name: '夜の長さ', fmt: (v) => `${Math.round(v * 100)}%` },
  dawnBonus: { name: '夜明けの報酬', fmt: (v) => `×${v.toFixed(1)}` },
  eliteRate: { name: '変異体の出現', fmt: (v) => `${Math.round(v * 100)}%` },
  eliteReward: { name: '変異体の報酬', fmt: (v) => `${Math.round(v * 100)}%` },
  vision: { name: '視界', fmt: (v) => `${Math.round(v * 100)}%` },
  berserk: { name: '火事場', fmt: (v) => `+${Math.round(v * 100)}%` },
  cardChoices: { name: 'カードの枚数', fmt: (v) => `${3 + Math.round(v)}枚` },
  autoRepair: { name: '夜明けの修理', fmt: (v) => `${Math.round(v * 100)}%` },
  phoenix: { name: '篝火の復活', fmt: (v) => `${Math.round(v)}回` },
  killCoin: { name: '撃破のコイン', fmt: (v) => `${Math.round(v * 100)}%` },
  grenadeMax: { name: '手榴弾', fmt: (v) => `${3 + Math.round(v)}個` },
  turretRate: { name: 'タレットの連射', fmt: (v) => `${Math.round(v * 100)}%` },
};
