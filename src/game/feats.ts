// 山の日誌（実績）: 条件を満たすと日誌に書き込まれ、火種がもらえる
import { CARD_BY_ID } from './cards';
import type { Forecast, Weather } from './director';
import { SURVIVORS, hasSurvivor } from './meta';
import type { Meta } from './save';
import { STRUCT_ORDER } from './defs';
import type { World } from './world';

/** いつ確かめるか: 夜明け・昼の始まり・周回の終わり・野営地（周回の外） */
export type FeatAt = 'dawn' | 'day' | 'over' | 'camp';

export interface FeatCtx {
  at: FeatAt;
  meta: Meta;
  w?: World;
  fc?: Forecast | null;
}

export interface Feat {
  id: string;
  /** 日誌の見出し */
  title: string;
  /** 条件 */
  cond: string;
  /** もらえる火種 */
  reward: number;
  check: (c: FeatCtx) => boolean;
}

/** 越えた夜の数（夜明けでは今の夜まで、昼では前の夜まで） */
const cleared = (c: FeatCtx): number => {
  if (!c.w) return 0;
  return c.at === 'dawn' ? c.w.night : c.w.night - 1;
};
const dawn = (c: FeatCtx): boolean => c.at === 'dawn' && !!c.w;

/** 天候の一覧（血の月を含む） */
export const ALL_WEATHERS: Weather[] = ['clear', 'fog', 'rain', 'fullmoon', 'quiet', 'horde', 'bloodmoon', 'storm', 'wind', 'snow', 'fireflies'];

export const FEATS: Feat[] = [
  // 生き延びる
  { id: 'n1', title: '最初の朝', cond: '第一夜を越える', reward: 3, check: (c) => cleared(c) >= 1 },
  { id: 'n5', title: '五つ目の朝', cond: '第五夜を越える', reward: 5, check: (c) => cleared(c) >= 5 },
  { id: 'n10', title: '十日目', cond: '第十夜を越える', reward: 10, check: (c) => cleared(c) >= 10 },
  { id: 'n15', title: '半月', cond: '第十五夜を越える', reward: 15, check: (c) => cleared(c) >= 15 },
  { id: 'n20', title: '二十日目', cond: '第二十夜を越える', reward: 20, check: (c) => cleared(c) >= 20 },
  { id: 'n30', title: 'ひと月', cond: '第三十夜を越える', reward: 40, check: (c) => cleared(c) >= 30 },
  // 山の主
  { id: 'b_nushi', title: '山の主', cond: 'ヌシを倒す', reward: 10, check: (c) => dawn(c) && !!c.w!.log.bossKilled && c.fc?.bossKind === 'nushi' },
  { id: 'b_ooguchi', title: '谷の口', cond: '大口を倒す', reward: 15, check: (c) => dawn(c) && !!c.w!.log.bossKilled && c.fc?.bossKind === 'ooguchi' },
  { id: 'b_guntai', title: '寄せ集め', cond: '群体を倒す', reward: 20, check: (c) => dawn(c) && !!c.w!.log.bossKilled && c.fc?.bossKind === 'guntai' },
  // 戦い
  { id: 'c50', title: '止まらない', cond: '50連を決める', reward: 5, check: (c) => (c.w?.run.maxCombo ?? 0) >= 50 },
  { id: 'c150', title: '途切れない', cond: '150連を決める', reward: 15, check: (c) => (c.w?.run.maxCombo ?? 0) >= 150 },
  { id: 'k200', title: '長い夜', cond: 'ひと晩で200体を倒す', reward: 10, check: (c) => dawn(c) && c.w!.log.kills >= 200 },
  { id: 'g1', title: '金色', cond: '金ピカを仕留める', reward: 3, check: (c) => (c.w?.run.golden ?? 0) >= 1 },
  { id: 'g10', title: '金色の山', cond: '金ピカを合わせて10体仕留める', reward: 10, check: (c) => c.meta.records.golden + (c.at === 'over' ? 0 : (c.w?.run.golden ?? 0)) >= 10 },
  { id: 'elite', title: '変わり種', cond: '変異体を倒す', reward: 3, check: (c) => dawn(c) && c.w!.log.eliteKills > 0 },
  { id: 'sky10', title: '天の味方', cond: 'ひと晩に、雷が10体を倒す', reward: 8, check: (c) => dawn(c) && c.w!.log.skyKills >= 10 },
  { id: 'burn30', title: '野火', cond: '強風の夜に、燃えた奴を30体倒す', reward: 8, check: (c) => dawn(c) && c.w!.weather === 'wind' && c.w!.log.burnKills >= 30 },
  // 守り
  { id: 'nohurt', title: '無傷', cond: '第五夜からあとに、傷を負わずに夜を越える', reward: 10, check: (c) => dawn(c) && c.w!.night >= 5 && c.w!.log.hurt <= 0 && c.w!.log.downs === 0 },
  { id: 'firesafe', title: '火を守りきる', cond: '第五夜からあとに、篝火を削られずに夜を越える', reward: 10, check: (c) => dawn(c) && c.w!.night >= 5 && c.w!.log.fireDamage <= 0 },
  { id: 'build30', title: '普請', cond: '一度の挑戦で施設を30基建てる', reward: 8, check: (c) => (c.w?.run.structuresBuilt ?? 0) >= 30 },
  {
    id: 'allstruct',
    title: 'なんでも屋',
    cond: '十種の施設を同時に並べる',
    reward: 15,
    check: (c) => !!c.w && new Set(c.w.structs.filter((s) => !s.dead).map((s) => s.type)).size >= STRUCT_ORDER.length,
  },
  // 蓄え
  { id: 'rich', title: '蓄え', cond: '所持金が5,000に届く', reward: 8, check: (c) => (c.w?.money ?? 0) >= 5000 },
  { id: 'awaken', title: '覚醒', cond: '武器を一つ覚醒させる', reward: 5, check: (c) => !!c.w && c.w.weapons.some((x) => x.level >= 5) },
  { id: 'arsenal', title: '武器庫', cond: '七つの武器をすべて持つ', reward: 10, check: (c) => (c.w?.weapons.length ?? 0) >= 7 },
  { id: 'jackpot', title: '大当たり', cond: '籤で大当たりを引く', reward: 5, check: (c) => (c.w?.run.jackpots ?? 0) > 0 },
  { id: 'legend', title: '伝説', cond: '伝説のカードを持つ', reward: 8, check: (c) => !!c.w && c.w.cards.some((id) => CARD_BY_ID.get(id)?.rarity === 'legend') },
  // 山
  { id: 'weathers', title: '山の天気', cond: 'すべての天候の夜を越える', reward: 15, check: (c) => ALL_WEATHERS.every((x) => (c.meta.weathers ?? []).includes(x)) },
  { id: 'crew', title: '顔ぶれ', cond: '生存者を全員迎える', reward: 20, check: (c) => SURVIVORS.every((s) => hasSurvivor(c.meta, s.id)) },
  { id: 'hard10', title: 'きびしい山', cond: 'きびしいか地獄で第十夜を越える', reward: 20, check: (c) => !!c.w && c.w.difficulty >= 1 && cleared(c) >= 10 },
  { id: 'hell10', title: '地獄の十日', cond: '地獄で第十夜を越える', reward: 40, check: (c) => !!c.w && c.w.difficulty >= 2 && cleared(c) >= 10 },
];

export const FEAT_BY_ID = new Map(FEATS.map((f) => [f.id, f]));

/** 新しく満たした条件を日誌に書き、火種を足す。書いたものを返す */
export function checkFeats(c: FeatCtx): Feat[] {
  const got: Feat[] = [];
  const done = c.meta.achievements;
  for (const f of FEATS) {
    if (done.includes(f.id)) continue;
    let ok = false;
    try {
      ok = f.check(c);
    } catch {
      ok = false;
    }
    if (!ok) continue;
    done.push(f.id);
    c.meta.featAt = { ...(c.meta.featAt ?? {}), [f.id]: Date.now() };
    c.meta.hidane += f.reward;
    got.push(f);
  }
  return got;
}
