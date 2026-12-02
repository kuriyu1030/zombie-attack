import { STRUCTS, type StructId } from './defs';
import type { Forecast } from './director';
import type { Mod } from './stats';
import type { WeaponState } from './weapons';
import type { RunLog, World } from './world';

const RUN_KEY = 'kagaribi.run.v1';
const META_KEY = 'kagaribi.meta.v1';
const SETTINGS_KEY = 'kagaribi.settings.v1';

function read<T>(key: string): T | null {
  try {
    const s = localStorage.getItem(key);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* 保存できない環境（プライベートモードなど）は黙って続ける */
  }
}

// ---------------- 進行中のプレイ ----------------

export interface RunSave {
  v: 1;
  seed: number;
  night: number;
  money: number;
  fire: { hp: number; max: number };
  mods: Mod[];
  weapons: WeaponState[];
  unlocked: string[];
  cards: string[];
  perks: Record<string, number>;
  /** inv: 施設に払った額（撤去したときに戻る額の元。古い保存にはない） */
  structs: { t: StructId; cx: number; cy: number; lv: number; hp: number; armed: boolean; inv?: number }[];
  charId: string;
  difficulty: number;
  run: RunLog;
  phoenixUsed: number;
  rng: [number, number, number, number];
  forecast: Forecast;
  weapon: number;
  savedAt: number;
}

export function saveRun(w: World, forecast: Forecast): void {
  const data: RunSave = {
    v: 1,
    seed: w.seed,
    night: w.night,
    money: w.money,
    fire: { hp: w.fire.hp, max: w.fire.max },
    mods: w.mods,
    weapons: w.weapons,
    unlocked: [...w.unlocked],
    cards: w.cards,
    perks: w.perks,
    structs: w.structs.filter((s) => !s.dead).map((s) => ({ t: s.type, cx: s.cx, cy: s.cy, lv: s.level, hp: s.hp, armed: s.armed, inv: s.invested })),
    charId: w.charId,
    difficulty: w.difficulty,
    run: w.run,
    phoenixUsed: w.phoenixUsed,
    rng: w.rng.getState(),
    forecast,
    weapon: w.player.weapon,
    savedAt: Date.now(),
  };
  write(RUN_KEY, data);
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 壊れた保存（書きかけ・手で書き換えた等）は読まない。読める範囲の数は、遊べる値に収める */
export function loadRun(): RunSave | null {
  const d = read<RunSave>(RUN_KEY);
  if (!obj(d) || d.v !== 1) return null;
  const ok =
    num(d.night) &&
    d.night >= 1 &&
    num(d.money) &&
    obj(d.fire) &&
    num(d.fire.hp) &&
    num(d.fire.max) &&
    d.fire.max > 0 &&
    Array.isArray(d.mods) &&
    Array.isArray(d.weapons) &&
    d.weapons.length > 0 &&
    d.weapons.every((x) => obj(x) && typeof x.id === 'string' && num(x.level)) &&
    Array.isArray(d.unlocked) &&
    Array.isArray(d.cards) &&
    obj(d.perks) &&
    Array.isArray(d.structs) &&
    typeof d.charId === 'string' &&
    obj(d.run) &&
    Array.isArray(d.rng) &&
    d.rng.length === 4 &&
    d.rng.every(num) &&
    obj(d.forecast);
  if (!ok) return null;
  d.night = Math.max(1, Math.floor(d.night));
  d.money = Math.max(0, Math.floor(d.money));
  d.difficulty = num(d.difficulty) ? Math.max(0, Math.min(2, Math.floor(d.difficulty))) : 0;
  d.phoenixUsed = num(d.phoenixUsed) ? d.phoenixUsed : 0;
  d.weapon = num(d.weapon) ? Math.max(0, Math.floor(d.weapon)) : 0;
  d.mods = d.mods.filter((m) => obj(m) && typeof m.stat === 'string');
  d.structs = d.structs.filter((s) => obj(s) && num(s.cx) && num(s.cy) && num(s.lv) && num(s.hp));
  return d;
}

export function clearRun(): void {
  try {
    localStorage.removeItem(RUN_KEY);
  } catch {
    /* 何もしない */
  }
}

/** 保存データを World に戻す（World はシードから作り直したもの） */
export function restoreRun(w: World, d: RunSave): void {
  w.night = d.night;
  w.money = d.money;
  w.mods = d.mods;
  w.recomputeStats();
  w.fire.max = d.fire.max;
  w.fire.hp = d.fire.hp;
  w.weapons = d.weapons.map((x) => ({ ...x }));
  w.unlocked = new Set(d.unlocked);
  w.cards = [...d.cards];
  w.perks = { ...d.perks };
  w.charId = d.charId;
  w.difficulty = d.difficulty;
  w.run = { ...d.run };
  w.phoenixUsed = d.phoenixUsed;
  w.rng.setState(d.rng);
  w.player.weapon = Math.min(d.weapon, w.weapons.length - 1);
  for (const s of d.structs) {
    const def = STRUCTS[s.t];
    if (!def) continue;
    const lv = Math.max(1, Math.min(def.levels.length, Math.floor(s.lv)));
    if (!w.canRestoreAt(s.cx, s.cy)) continue;
    const st = w.placeStruct(s.t, s.cx, s.cy, def, lv);
    st.hp = Math.max(1, Math.min(st.maxHp, s.hp));
    st.armed = s.armed !== false;
    st.builtToday = false;
    if (typeof s.inv === 'number' && Number.isFinite(s.inv) && s.inv >= 0) st.invested = s.inv;
    else {
      // 古い保存: 払った額が残っていないので、割り引きなしの値段で数える
      let invested = def.cost;
      for (let i = 0; i < lv - 1; i++) invested += def.levels[i].up;
      st.invested = invested;
    }
  }
}

// ---------------- 記録・やり込み ----------------

export interface Records {
  bestNight: number;
  bestKills: number;
  bestCombo: number;
  totalKills: number;
  totalNights: number;
  runs: number;
  playTime: number;
  bosses: number;
  golden: number;
  jackpots: number;
  /** 三十夜を越えて山を下りた回数（ふつう・きびしい） */
  clearNormal: number;
  clearHard: number;
}

export interface Meta {
  v: 1;
  records: Records;
  /** 火種（メタ通貨） */
  hidane: number;
  seenHints: string[];
  achievements: string[];
  /** 継承（火種で買った永続強化）の段階 */
  legacy: Record<string, number>;
  /** 迎え入れた生存者（ハルト以外） */
  survivors: string[];
  lastChar: string;
  lastDiff: number;
  /** きびしい・地獄での最高到達夜 */
  bestHard: number;
  bestHell: number;
  /** 越えたことのある天候 */
  weathers: string[];
  /** 日誌に書いた日時（実績の id → ミリ秒） */
  featAt: Record<string, number>;
  /**
   * 越えた節目などの印。m10: ふつうで第十夜を越えた ／ m15: きびしいで第十五夜を越えた。
   * open1・open2: 前の決まり（その夜に着けば開く）で、もう開いていた難しさ（開いたままにする）
   */
  marks: string[];
}

const emptyMeta = (): Meta => ({
  v: 1,
  records: { bestNight: 0, bestKills: 0, bestCombo: 0, totalKills: 0, totalNights: 0, runs: 0, playTime: 0, bosses: 0, golden: 0, jackpots: 0, clearNormal: 0, clearHard: 0 },
  hidane: 0,
  seenHints: [],
  achievements: [],
  legacy: {},
  survivors: [],
  lastChar: 'haruto',
  lastDiff: 0,
  bestHard: 0,
  bestHell: 0,
  weathers: [],
  featAt: {},
  marks: [],
});

export function loadMeta(): Meta {
  const d = read<Meta>(META_KEY);
  if (!obj(d) || d.v !== 1) return emptyMeta();
  const e = emptyMeta();
  const m: Meta = { ...e, ...d, records: { ...e.records, ...(obj(d.records) ? d.records : {}) } };
  // 壊れた値で画面が止まらないように、型の違うものは初めの値に戻す
  for (const k of Object.keys(e) as (keyof Meta)[]) {
    const want = e[k];
    const got = m[k];
    if (Array.isArray(want) ? !Array.isArray(got) : typeof want !== typeof got || (typeof want === 'number' && !num(got)) || (obj(want) && !obj(got))) {
      (m as unknown as Record<string, unknown>)[k] = want;
    }
  }
  for (const k of Object.keys(e.records) as (keyof Records)[]) if (!num(m.records[k])) m.records[k] = e.records[k];
  // 節目の印がない古い記録: 前の決まりで開いていた難しさは、開いたままにする
  if (!Array.isArray(d.marks)) {
    if (m.records.bestNight >= 10) m.marks.push('open1');
    if (m.bestHard >= 15) m.marks.push('open2');
  }
  m.marks = m.marks.filter((x) => typeof x === 'string');
  return m;
}

export function saveMeta(m: Meta): void {
  write(META_KEY, m);
}

// ---------------- 設定 ----------------

export interface Settings {
  master: number;
  sfx: number;
  music: number;
  /** 環境音（雨・風・焚き火・夜のざわめき） */
  amb: number;
  shake: number;
  numbers: boolean;
  grain: boolean;
  quality: 'auto' | 'high' | 'low';
}

export const defaultSettings = (): Settings => ({ master: 0.8, sfx: 0.9, music: 0.6, amb: 0.8, shake: 1, numbers: true, grain: true, quality: 'auto' });

export function loadSettings(): Settings {
  const d = read<Partial<Settings>>(SETTINGS_KEY);
  const s = defaultSettings();
  if (!obj(d)) return s;
  // 音量などは 0..1 の数、切り替えは true/false、画質は 3 つのどれか。違うものは初めの値のまま
  for (const k of ['master', 'sfx', 'music', 'amb', 'shake'] as const) if (num(d[k])) s[k] = Math.max(0, Math.min(1, d[k]));
  for (const k of ['numbers', 'grain'] as const) if (typeof d[k] === 'boolean') s[k] = d[k];
  if (d.quality === 'auto' || d.quality === 'high' || d.quality === 'low') s.quality = d.quality;
  return s;
}

export function saveSettings(s: Settings): void {
  write(SETTINGS_KEY, s);
}
