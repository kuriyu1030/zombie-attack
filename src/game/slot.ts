import type { Rng } from '../core/rng';
import type { Mod, StatKey } from './stats';
import type { World } from './world';

export type SymId = 'atk' | 'rof' | 'hp' | 'spd' | 'crit' | 'rel' | 'fire' | 'luck' | 'gold' | 'kagari';

export interface SymDef {
  id: SymId;
  glyph: string;
  name: string;
  stat?: StatKey;
  kind: 'add' | 'mul';
  /** 小・中・大 */
  vals: [number, number, number];
  color: string;
  fmt: (v: number) => string;
}

const pct = (v: number): string => `+${Math.round(v * 100)}%`;
const num = (v: number): string => `+${Math.round(v)}`;

export const SYMBOLS: Record<SymId, SymDef> = {
  atk: { id: 'atk', glyph: '攻', name: '攻撃', stat: 'damage', kind: 'mul', vals: [0.04, 0.07, 0.12], color: '#e0574a', fmt: pct },
  rof: { id: 'rof', glyph: '速', name: '連射', stat: 'fireRate', kind: 'mul', vals: [0.04, 0.07, 0.12], color: '#ff9a3c', fmt: pct },
  hp: { id: 'hp', glyph: '体', name: '体力', stat: 'maxHp', kind: 'add', vals: [8, 14, 24], color: '#d9534f', fmt: num },
  spd: { id: 'spd', glyph: '脚', name: '俊足', stat: 'moveSpeed', kind: 'mul', vals: [0.03, 0.05, 0.08], color: '#8fc97a', fmt: pct },
  crit: { id: 'crit', glyph: '会', name: '会心', stat: 'crit', kind: 'add', vals: [0.02, 0.035, 0.06], color: '#f0d060', fmt: pct },
  rel: { id: 'rel', glyph: '装', name: '装填', stat: 'reload', kind: 'mul', vals: [0.06, 0.1, 0.16], color: '#7fa7d9', fmt: pct },
  fire: { id: 'fire', glyph: '火', name: '火力', stat: 'fireMax', kind: 'add', vals: [8, 14, 24], color: '#ff7a2a', fmt: num },
  luck: { id: 'luck', glyph: '運', name: '幸運', stat: 'luck', kind: 'add', vals: [1, 2, 3], color: '#b98ae0', fmt: num },
  gold: { id: 'gold', glyph: '金', name: '金運', stat: 'coinGain', kind: 'mul', vals: [0.05, 0.09, 0.15], color: '#f2c14e', fmt: pct },
  kagari: { id: 'kagari', glyph: '篝', name: '篝', kind: 'add', vals: [1, 1, 1], color: '#fff1c8', fmt: () => '' },
};

/** リールの並び（篝は1つだけ） */
export const STRIP: SymId[] = ['atk', 'gold', 'hp', 'rof', 'luck', 'spd', 'fire', 'crit', 'rel', 'atk', 'kagari', 'hp', 'gold', 'rof', 'crit', 'fire', 'spd', 'rel', 'luck', 'hp'];

export const TIER_NAME = ['小', '中', '大'];

export interface ReelResult {
  sym: SymId;
  tier: number;
  /** 揃いの倍率 */
  mult: number;
}

export interface SlotOutcome {
  reels: ReelResult[];
  kind: 'none' | 'double' | 'triple' | 'jackpot';
  mods: Mod[];
  coins: number;
  /** 表示用の行 */
  lines: { glyph: string; name: string; text: string; color: string }[];
}

export function rollTier(rng: Rng, luck: number): number {
  const big = Math.min(0.42, 0.12 + luck * 0.025);
  const mid = 0.34;
  const r = rng.next();
  if (r < big) return 2;
  if (r < big + mid) return 1;
  return 0;
}

/**
 * リールを止める位置を決める。今見えている位置から最大4コマ滑らせて、
 * 揃いやすくする（手で止めた感覚を残しつつ、たまに揃う）
 */
export function chooseStop(rng: Rng, current: number, prev: SymId[], luck: number): number {
  const L = STRIP.length;
  let want: SymId | null = null;
  if (prev.length === 1 && rng.chance(0.16 + luck * 0.01)) want = prev[0];
  if (prev.length === 2 && prev[0] === prev[1] && rng.chance(0.24 + luck * 0.012)) want = prev[0];
  if (prev.length === 2 && prev[0] !== prev[1] && rng.chance(0.14)) want = rng.pick(prev);
  if (want) {
    for (let k = 0; k <= 4; k++) {
      const i = (current + k) % L;
      if (STRIP[i] === want) return i;
    }
  }
  return current % L;
}

export function evaluate(w: World, picks: { sym: SymId; tier: number }[]): SlotOutcome {
  const n = w.night;
  const count = new Map<SymId, number>();
  for (const p of picks) count.set(p.sym, (count.get(p.sym) ?? 0) + 1);
  const reels: ReelResult[] = picks.map((p) => {
    const c = count.get(p.sym) ?? 1;
    return { sym: p.sym, tier: p.tier, mult: c === 3 ? 3 : c === 2 ? 1.5 : 1 };
  });
  let kind: SlotOutcome['kind'] = 'none';
  const maxCount = Math.max(...count.values());
  if (maxCount === 2) kind = 'double';
  if (maxCount === 3) kind = picks[0].sym === 'kagari' ? 'jackpot' : 'triple';

  const mods: Mod[] = [];
  let coins = 0;
  const lines: SlotOutcome['lines'] = [];
  if (kind === 'jackpot') {
    for (const id of ['atk', 'rof', 'hp', 'spd', 'crit', 'rel', 'fire', 'luck', 'gold'] as SymId[]) {
      const d = SYMBOLS[id];
      const v = d.vals[0];
      mods.push(d.kind === 'add' ? { stat: d.stat!, add: v } : { stat: d.stat!, mul: v });
      lines.push({ glyph: d.glyph, name: d.name, text: d.fmt(v), color: d.color });
    }
    coins = 300 + 60 * n;
    lines.push({ glyph: '篝', name: '大当たり', text: `+${coins}`, color: '#f2c14e' });
    return { reels, kind, mods, coins, lines };
  }
  // 同じ絵柄はまとめて表示する
  const merged = new Map<SymId, number>();
  for (const r of reels) {
    const d = SYMBOLS[r.sym];
    if (r.sym === 'kagari') {
      coins += Math.round((30 + 6 * n) * r.mult);
      continue;
    }
    merged.set(r.sym, (merged.get(r.sym) ?? 0) + d.vals[r.tier] * r.mult);
  }
  for (const [id, v] of merged) {
    const d = SYMBOLS[id];
    const val = d.kind === 'add' && (id === 'hp' || id === 'fire' || id === 'luck') ? Math.round(v) : v;
    mods.push(d.kind === 'add' ? { stat: d.stat!, add: val } : { stat: d.stat!, mul: val });
    lines.push({ glyph: d.glyph, name: d.name, text: d.fmt(val), color: d.color });
  }
  if (kind === 'triple') coins += 100 + 20 * n;
  if (coins > 0) lines.push({ glyph: '銭', name: 'コイン', text: `+${coins}`, color: '#f2c14e' });
  return { reels, kind, mods, coins, lines };
}
