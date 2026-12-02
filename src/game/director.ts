import { fx } from '../core/rng';
import type { ZombieKind } from '../gfx/sprites/zombies';
import { CX, CY, SPAWN_R_MAX, SPAWN_R_MIN } from './constants';
import { BOSS_INFO, BOSS_ORDER, ZOMBIES, isBossKind } from './defs';
import type { World } from './world';

export type Weather = 'clear' | 'fog' | 'rain' | 'fullmoon' | 'quiet' | 'horde' | 'bloodmoon';

export const WEATHER_INFO: Record<Weather, { name: string; line: string }> = {
  clear: { name: '晴れ', line: '' },
  fog: { name: '霧', line: '霧が出てきた。見えにくいぶん、拾い物は多い。' },
  rain: { name: '雨', line: '雨。炎の勢いが落ちる。' },
  fullmoon: { name: '満月', line: '満月。奴らの足が速い。だが実入りもいい。' },
  quiet: { name: '静かな夜', line: '静かすぎる。おかしなのが混じっている。' },
  horde: { name: '大群', line: '大群が来る。稼ぎ時でもある。' },
  bloodmoon: { name: '血の月', line: '月が赤い。山が、静かすぎる。' },
};

const DIR_NAMES = ['東', '南東', '南', '南西', '西', '北西', '北', '北東'];
/** 画面の上が北 */
export const dirAngle = (i: number): number => (i / 8) * Math.PI * 2;
export const dirName = (i: number): string => DIR_NAMES[((i % 8) + 8) % 8];

const KIND_LINES: Partial<Record<ZombieKind, string>> = {
  runner: '走る足音が混じる。',
  bloater: '腐った甘い臭いがする。',
  spitter: '酸の臭いがする。',
  brute: '地面が揺れるほどの足音がする。',
  dog: '遠吠えが聞こえる。',
  screamer: '甲高い声が、ときどき聞こえる。',
  shield: '板を引きずる音がする。',
  crawler: '地面を、何かが這っている。',
};

export interface Forecast {
  night: number;
  weather: Weather;
  dirs: number[];
  kinds: ZombieKind[];
  newKinds: ZombieKind[];
  boss: boolean;
  /** ボスの種類（古いセーブには無い） */
  bossKind?: ZombieKind;
  count: number;
  duration: number;
  lines: string[];
}

export function isBossNight(n: number): boolean {
  return n % 5 === 0;
}

/** その夜に出るボス（ヌシ → 大口 → 群体 の順にめぐる） */
export function bossKindFor(n: number): ZombieKind {
  return BOSS_ORDER[(Math.max(1, Math.floor(n / 5)) - 1) % BOSS_ORDER.length];
}

export function makeForecast(w: World): Forecast {
  const n = w.night;
  const rng = w.rng;
  const boss = isBossNight(n);
  let weather: Weather = 'clear';
  if (boss) weather = 'bloodmoon';
  else if (n >= 3) {
    weather = rng.weighted<Weather>(['clear', 'fog', 'rain', 'fullmoon', 'quiet', 'horde'], (k) =>
      k === 'clear' ? 45 : k === 'fog' ? 14 : k === 'rain' ? 14 : k === 'fullmoon' ? 10 : k === 'quiet' ? 8 : n >= 6 ? 9 : 0,
    );
  }
  const nDirs = Math.min(4, 1 + Math.floor((n + 1) / 3));
  const all = [0, 1, 2, 3, 4, 5, 6, 7];
  rng.shuffle(all);
  const dirs = all.slice(0, nDirs).sort((a, b) => a - b);
  const kinds = (Object.keys(ZOMBIES) as ZombieKind[]).filter((k) => k !== 'golden' && !isBossKind(k) && ZOMBIES[k].firstNight <= n);
  const newKinds = kinds.filter((k) => ZOMBIES[k].firstNight === n);
  let count = (20 + 6.5 * n + 0.4 * n * n) * w.stats.enemyCount * (1 + w.difficulty * 0.3);
  if (weather === 'horde') count *= 2;
  if (weather === 'quiet') count *= 0.6;
  if (boss) count *= 0.6;
  const duration = Math.min(120, 52 + 3 * n) * w.stats.nightLength;

  const lines: string[] = [];
  const dirText = dirs.map(dirName).join('と');
  lines.push(`${dirText}から来る。`);
  if (WEATHER_INFO[weather].line) lines.push(WEATHER_INFO[weather].line);
  for (const k of newKinds) {
    const l = KIND_LINES[k];
    if (l) lines.push(l);
  }
  if (lines.length < 3 && !newKinds.length) {
    const known = kinds.filter((k) => KIND_LINES[k]);
    if (known.length) lines.push(KIND_LINES[rng.pick(known)] ?? '');
  }
  return { night: n, weather, dirs, kinds, newKinds, boss, bossKind: boss ? bossKindFor(n) : undefined, count: Math.round(count), duration, lines: lines.filter(Boolean) };
}

interface Wave {
  at: number;
  size: number;
  dir: number;
  big: boolean;
  warned: boolean;
  spawned: number;
  /** 何秒かけて出し切るか */
  spread: number;
}

export class Director {
  t = 0;
  waves: Wave[] = [];
  queue: { kind: ZombieKind; x: number; y: number; elite: number }[] = [];
  bossAt = -1;
  bossSpawned = false;
  bossWait = 0;
  goldenAt = -1;
  pauseT = 0;
  seenKinds = new Set<ZombieKind>();
  cap = 220;

  constructor(
    private w: World,
    readonly fc: Forecast,
  ) {
    const n = fc.night;
    const D = fc.duration;
    // 波は少なめ・大きめ。3つ目ごとに大波、夜明け前の最後は一番大きい
    const nWaves = Math.max(4, Math.min(10, 4 + Math.floor(n / 3)));
    const weights: number[] = [];
    for (let i = 0; i < nWaves; i++) {
      const last = i === nWaves - 1;
      weights.push((1 + i * 0.15) * (last ? 2.4 : i % 3 === 2 ? 1.7 : 1));
    }
    const sum = weights.reduce((a, b) => a + b, 0);
    const span = D - 12;
    for (let i = 0; i < nWaves; i++) {
      const at = 2.5 + (span * i) / nWaves + w.rng.range(-1, 1);
      this.waves.push({
        at,
        size: Math.max(1, Math.round((fc.count * weights[i]) / sum)),
        dir: fc.dirs[i % fc.dirs.length],
        big: i % 3 === 2 || i === nWaves - 1,
        warned: false,
        spawned: 0,
        spread: 3 + Math.min(4, n * 0.2),
      });
    }
    if (fc.boss) this.bossAt = D * 0.28;
    if (n >= 3 && w.rng.chance(Math.min(0.85, 0.45 + w.stats.luck * 0.04))) this.goldenAt = D * w.rng.range(0.25, 0.7);
    for (const k of Object.keys(w.run as object)) void k;
  }

  get duration(): number {
    return this.fc.duration;
  }

  /** 夜が終わる条件 */
  get finished(): boolean {
    return this.t >= this.fc.duration && !this.w.bossAlive && (!this.fc.boss || this.bossSpawned);
  }

  private pickKind(): ZombieKind {
    const n = this.fc.night;
    const kinds = this.fc.kinds;
    return this.w.rng.weighted(kinds, (k) => {
      switch (k) {
        case 'walker':
          return Math.max(0.35, 1 - 0.03 * (n - 1));
        case 'runner':
          return 0.3 + 0.02 * n;
        case 'bloater':
          return 0.1 + 0.004 * n;
        case 'spitter':
          return 0.08 + 0.004 * n;
        case 'brute':
          return 0.05 + 0.004 * n;
        case 'dog':
          return 0.05;
        case 'screamer':
          return 0.03 + 0.002 * n;
        case 'shield':
          return 0.06 + 0.003 * n;
        case 'crawler':
          return 0.06 + 0.003 * n;
        default:
          return 0;
      }
    });
  }

  private spawnPoint(dirIdx: number): { x: number; y: number } {
    const base = (dirIdx / 8) * Math.PI * 2;
    for (let i = 0; i < 12; i++) {
      const a = base + this.w.rng.range(-0.38, 0.38);
      const r = this.w.rng.range(SPAWN_R_MIN, SPAWN_R_MAX);
      const x = CX + Math.cos(a) * r;
      const y = CY + Math.sin(a) * r;
      if (!this.w.map.isBlockedAt(x, y)) return { x, y };
    }
    const a = base;
    return { x: CX + Math.cos(a) * 900, y: CY + Math.sin(a) * 900 };
  }

  private eliteRoll(): number {
    const n = this.fc.night;
    if (n < 4) return 0;
    let p = Math.min(0.25, 0.03 + 0.01 * (n - 4)) * this.w.stats.eliteRate;
    if (this.fc.weather === 'quiet') p *= 2.5;
    if (!this.w.rng.chance(p)) return 0;
    return this.w.rng.int(1, 3);
  }

  update(dt: number): void {
    const w = this.w;
    let alive = 0;
    for (const z of w.zombies) if (!z.dead) alive++;
    // ヌシの番: 時が来たら夜を止め、群れが減るのを待ってから現れる（最大20秒）
    const bossPending = this.bossAt > 0 && !this.bossSpawned && this.t >= this.bossAt;
    if (bossPending) {
      if (this.bossWait === 0) {
        w.emit({ type: 'warn', angle: dirAngle(this.fc.dirs[0]), text: '地鳴りがする' });
        w.juice.shake(0.35);
        w.juice.sound('bossRoar', undefined, undefined, 0.35, 0.7);
      }
      this.bossWait += dt;
    }
    // ヌシが生きているあいだ・待っているあいだは夜が進まない（新しい群れも来ない）
    if (!w.bossAlive && !bossPending) this.t += dt;
    if (this.pauseT > 0) {
      this.pauseT -= dt;
    }
    const D = this.fc.duration;
    const spawning = this.t < D - 4;

    // 大群の予告
    for (const wave of this.waves) {
      if (!wave.warned && wave.big && this.t >= wave.at - 3) {
        wave.warned = true;
        w.emit({ type: 'warn', angle: dirAngle(wave.dir), text: `${dirName(wave.dir)}から群れ` });
      }
    }

    if (spawning && this.pauseT <= 0) {
      for (const wave of this.waves) {
        if (this.t < wave.at || wave.spawned >= wave.size) continue;
        const want = Math.min(wave.size, Math.ceil(((this.t - wave.at) / wave.spread) * wave.size));
        while (wave.spawned < want) {
          const kind = this.pickKind();
          if (kind === 'dog' || kind === 'crawler') {
            const pack = w.rng.int(3, 5);
            const pt = this.spawnPoint(wave.dir);
            for (let i = 0; i < pack; i++) this.queue.push({ kind, x: pt.x + fx.range(-30, 30), y: pt.y + fx.range(-30, 30), elite: 0 });
            wave.spawned += pack;
          } else {
            const pt = this.spawnPoint(wave.dir);
            this.queue.push({ kind, x: pt.x, y: pt.y, elite: this.eliteRoll() });
            wave.spawned++;
          }
        }
      }
    }

    // 金ピカ
    if (this.goldenAt > 0 && this.t >= this.goldenAt) {
      this.goldenAt = -1;
      const pt = this.spawnPoint(w.rng.int(0, 7));
      w.spawnZombie('golden', pt.x, pt.y);
      w.emit({ type: 'golden' });
      w.juice.sound('golden', undefined, undefined, 0.8);
    }

    // ボス
    if (bossPending && (alive <= 3 || this.bossWait > 20)) {
      this.bossSpawned = true;
      const pt = this.spawnPoint(this.fc.dirs[0]);
      const kind = this.fc.bossKind ?? bossKindFor(this.fc.night);
      const z = w.spawnZombie(kind, pt.x, pt.y);
      z.spawnT = 0;
      this.pauseT = 9;
      const info = BOSS_INFO[kind];
      w.emit({ type: 'bossIntro', kind, name: info?.name ?? ZOMBIES[kind].name, title: info?.title ?? '' });
    }

    // 同時出現の上限
    let budget = Math.max(0, this.cap - alive);
    while (budget > 0 && this.queue.length > 0) {
      const q = this.queue.shift()!;
      if (!spawning) break;
      w.spawnZombie(q.kind, q.x, q.y, q.elite);
      if (!this.seenKinds.has(q.kind)) {
        this.seenKinds.add(q.kind);
        if (this.fc.newKinds.includes(q.kind)) w.emit({ type: 'hint', key: 'new:' + q.kind });
      }
      budget--;
    }
    if (!spawning) this.queue.length = 0;
  }

  /** 残り時間の割合（0..1） */
  get progress(): number {
    return Math.min(1, this.t / this.fc.duration);
  }
}
