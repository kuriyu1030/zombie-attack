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
  structs: { t: StructId; cx: number; cy: number; lv: number; hp: number; armed: boolean }[];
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
    structs: w.structs.filter((s) => !s.dead).map((s) => ({ t: s.type, cx: s.cx, cy: s.cy, lv: s.level, hp: s.hp, armed: s.armed })),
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

export function loadRun(): RunSave | null {
  const d = read<RunSave>(RUN_KEY);
  if (!d || d.v !== 1 || typeof d.night !== 'number') return null;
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
    const st = w.placeStruct(s.t, s.cx, s.cy, def, s.lv, s.hp);
    st.armed = s.armed;
    st.builtToday = false;
    let invested = def.cost;
    for (let i = 0; i < s.lv - 1; i++) invested += def.levels[i].up;
    st.invested = invested;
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
}

const emptyMeta = (): Meta => ({
  v: 1,
  records: { bestNight: 0, bestKills: 0, bestCombo: 0, totalKills: 0, totalNights: 0, runs: 0, playTime: 0, bosses: 0, golden: 0, jackpots: 0 },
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
});

export function loadMeta(): Meta {
  const d = read<Meta>(META_KEY);
  if (!d || d.v !== 1) return emptyMeta();
  const e = emptyMeta();
  return { ...e, ...d, records: { ...e.records, ...d.records } };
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
  return { ...defaultSettings(), ...(d ?? {}) };
}

export function saveSettings(s: Settings): void {
  write(SETTINGS_KEY, s);
}
