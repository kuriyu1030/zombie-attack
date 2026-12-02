import { SpatialGrid } from '../core/spatial';
import { weatherCoin, weatherSpeed } from './weather';
import { Rng, fx } from '../core/rng';
import { clamp, dist2 } from '../core/math';
import type { Juice } from '../gfx/juice';
import { zombieSprite } from '../gfx/sprites/zombies';
import type { ZombieKind } from '../gfx/sprites/zombies';
import { PT } from '../gfx/particles';
import { CELL, CX, CY, FIRE_RADIUS, GRID, BUILD_RADIUS_BASE, cellIndex, toCell, inGrid } from './constants';
import { GameMap } from './map';
import { FlowField, type FlowSource } from './flowfield';
import { Zombie, Bullet, Grenade, Acid, Puddle, Coin, Heal, Corpse, Structure } from './entities';
import { BOSS_INFO, ZOMBIES, isBossKind, type StructId } from './defs';

/** 群体が分かれた体1つの体力（元の最大体力に対する割合） */
const COLONY_PART = 0.2;
import { computeStats, type Mod, type Stats } from './stats';
import { WEAPONS, weaponParams, type WeaponId, type WeaponState } from './weapons';
import { Player } from './player';

export type Phase = 'night' | 'dawn' | 'day' | 'idle';

export interface NightLog {
  kills: number;
  coins: number;
  maxCombo: number;
  fireDamage: number;
  /** 篝火へのダメージの内訳（調整用） */
  fireBy: Record<string, number>;
  downs: number;
  goldenKilled: number;
  bossKilled: boolean;
  killsByKind: Partial<Record<ZombieKind, number>>;
  /** 雷で倒れた数・燃えて倒れた数・変異体を倒した数・受けた傷 */
  skyKills: number;
  burnKills: number;
  eliteKills: number;
  hurt: number;
}

export interface RunLog {
  kills: number;
  coins: number;
  maxCombo: number;
  nightsCleared: number;
  bosses: number;
  golden: number;
  playTime: number;
  shots: number;
  structuresBuilt: number;
  jackpots: number;
  /** この挑戦を始める前の「最も長く生きた夜」（終わりの画面の「更新」に使う。古い保存には無い） */
  bestBefore?: number;
}

export type WorldEvent =
  | { type: 'warn'; angle: number; text: string }
  | { type: 'golden' }
  | { type: 'goldenEscaped' }
  | { type: 'bossIntro'; kind: ZombieKind; name: string; title: string }
  | { type: 'bossDown'; name: string }
  | { type: 'fireOut' }
  | { type: 'phoenix' }
  | { type: 'downed' }
  | { type: 'revived' }
  | { type: 'nightOver' }
  | { type: 'hint'; key: string };

export const emptyNightLog = (): NightLog => ({
  kills: 0,
  coins: 0,
  maxCombo: 0,
  fireDamage: 0,
  fireBy: {},
  downs: 0,
  goldenKilled: 0,
  bossKilled: false,
  killsByKind: {},
  skyKills: 0,
  burnKills: 0,
  eliteKills: 0,
  hurt: 0,
});

export class World {
  rng: Rng;
  map: GameMap;
  seed: number;
  night = 1;
  phase: Phase = 'idle';
  time = 0;
  money = 0;
  fire = { hp: 150, max: 150, hitT: 0, ember: 0, calmT: 0 };
  player: Player;
  zombies: Zombie[] = [];
  bullets: Bullet[] = [];
  grenades: Grenade[] = [];
  acids: Acid[] = [];
  puddles: Puddle[] = [];
  coins: Coin[] = [];
  heals: Heal[] = [];
  corpses: Corpse[] = [];
  structs: Structure[] = [];
  structGrid: (Structure | null)[] = new Array(GRID * GRID).fill(null);
  grid = new SpatialGrid<Zombie>(2400, 2400, 64);
  flow = new FlowField();
  pflow = new FlowField();
  /** 体の大きい敵（巨漢・ヌシ）用。地形の1マス隣も通れないものとして計算した道順 */
  bflow = new FlowField();
  /** 這う者用。柵を無視して地形だけで計算した道順（マップごとに一度だけ作る） */
  cflow = new FlowField();
  private cflowReady = false;
  /** 地形を1マス太らせた通行不可マップ（マップごとに一度だけ作る） */
  private bigBlocked = new Uint8Array(0);
  flowDirty = true;
  pflowT = 0;
  mods: Mod[] = [];
  stats: Stats;
  weapons: WeaponState[] = [{ id: 'pistol', level: 1, ammo: 12 }];
  unlocked = new Set<string>();
  cards: string[] = [];
  /** 拠点の強化など、回数で管理するもの */
  perks: Record<string, number> = {};
  combo = 0;
  comboT = 0;
  coinChain = 0;
  coinChainT = 0;
  log: NightLog = emptyNightLog();
  run: RunLog = { kills: 0, coins: 0, maxCombo: 0, nightsCleared: 0, bosses: 0, golden: 0, playTime: 0, shots: 0, structuresBuilt: 0, jackpots: 0 };
  events: WorldEvent[] = [];
  charId = 'haruto';
  difficulty = 0;
  /** 天候（夜ごと） */
  weather: string = 'clear';
  /** 前の夜の天候（同じ天候が続かないように） */
  lastWeather = '';
  /** 夜の残り（ディレクターが設定） */
  nightLen = 60;
  bossAlive = false;
  phoenixUsed = 0;
  /** 放電塔の雷・落雷（描画用。点の列と経過時間） */
  bolts: { pts: number[]; t: number; dur: number }[] = [];
  /** 雷雨: 落ちる前の印 */
  strikes: { x: number; y: number; t: number; dur: number; r: number }[] = [];
  stormT = 6;
  stormFlashT = 3;
  /** 強風: 風の吹いていく向き */
  windA = 0;
  windT = 0;
  /** 雪: 体の冷え（0..1） */
  cold = 0;
  private tmp: Zombie[] = [];

  constructor(
    seed: number,
    public juice: Juice,
  ) {
    this.seed = seed;
    this.rng = new Rng(seed);
    this.map = new GameMap(seed);
    this.buildBigBlocked();
    this.stats = computeStats([]);
    this.player = new Player();
    this.player.x = this.player.px = CX + 70;
    this.player.y = this.player.py = CY + 40;
  }

  emit(e: WorldEvent): void {
    this.events.push(e);
  }

  // ---------------- 能力値 ----------------
  recomputeStats(): void {
    const prevMax = this.stats.maxHp;
    this.stats = computeStats(this.mods);
    const p = this.player;
    // 最大HPが増えたら、その分だけ回復
    if (this.stats.maxHp > prevMax) p.hp += this.stats.maxHp - prevMax;
    p.hp = Math.min(p.hp, this.stats.maxHp);
    const fireMax = 150 + this.stats.fireMax;
    if (fireMax > this.fire.max) this.fire.hp += fireMax - this.fire.max;
    this.fire.max = Math.max(20, fireMax);
    this.fire.hp = Math.min(this.fire.hp, this.fire.max);
    // 「補強材」などで施設の耐久の倍率が変わったら、建っている施設にも効かせる（減っている割合はそのまま）
    for (const s of this.structs) {
      if (s.dead || s.type === 'mine') continue;
      const max = Math.round(s.def.levels[s.level - 1].hp * this.stats.structHp);
      if (max === s.maxHp || s.maxHp <= 0) continue;
      s.hp = Math.max(1, Math.round((s.hp / s.maxHp) * max));
      s.maxHp = max;
    }
  }

  addMods(mods: Mod[]): void {
    this.mods.push(...mods);
    this.recomputeStats();
  }

  get buildRadius(): number {
    return BUILD_RADIUS_BASE + (this.unlocked.has('ab:expand') ? 140 : 0);
  }

  // ---------------- 武器 ----------------
  get weapon(): WeaponState {
    return this.weapons[Math.min(this.player.weapon, this.weapons.length - 1)];
  }

  magSize(w: WeaponState): number {
    return Math.max(1, Math.round(weaponParams(w.id, w.level).mag * this.stats.magSize));
  }

  hasWeapon(id: WeaponId): boolean {
    return this.weapons.some((w) => w.id === id);
  }

  addWeapon(id: WeaponId): void {
    if (this.hasWeapon(id)) return;
    const w: WeaponState = { id, level: 1, ammo: 0 };
    w.ammo = this.magSize(w);
    this.weapons.push(w);
    this.weapons.sort((a, b) => order(a.id) - order(b.id));
  }

  // ---------------- 経路 ----------------
  isFireCell(i: number): boolean {
    const cx = i % GRID;
    const cy = (i / GRID) | 0;
    const gc = CX / CELL;
    return (cx === gc - 1 || cx === gc) && (cy === gc - 1 || cy === gc);
  }

  private cellCost = (i: number): number => {
    if (this.isFireCell(i)) return 1;
    if (this.map.blocked[i]) return Infinity;
    const s = this.structGrid[i];
    if (s) {
      if (s.type === 'lantern') return 1;
      return s.def.pathCost(s.hp);
    }
    return 1;
  };

  private cellHard = (i: number): boolean => {
    if (this.map.blocked[i]) return true;
    const s = this.structGrid[i];
    return !!s && s.def.blocks;
  };

  private buildBigBlocked(): void {
    const n = GRID * GRID;
    const out = new Uint8Array(n);
    const b = this.map.blocked;
    for (let cy = 0; cy < GRID; cy++) {
      for (let cx = 0; cx < GRID; cx++) {
        let hit = 0;
        for (let dy = -1; dy <= 1 && !hit; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const x = cx + dx;
            const y = cy + dy;
            if (x < 0 || y < 0 || x >= GRID || y >= GRID) continue;
            if (b[y * GRID + x]) {
              hit = 1;
              break;
            }
          }
        }
        out[cy * GRID + cx] = hit;
      }
    }
    this.bigBlocked = out;
  }

  private bigCost = (i: number): number => {
    if (this.isFireCell(i)) return 1;
    if (this.bigBlocked[i]) return this.map.blocked[i] ? Infinity : 40;
    const s = this.structGrid[i];
    if (s && s.type !== 'lantern') return 1 + s.def.pathCost(s.hp) * 0.5;
    return 1;
  };

  private bigHard = (i: number): boolean => this.map.blocked[i] === 1;

  private terrainCost = (i: number): number => (this.map.blocked[i] ? Infinity : 1);

  updateFlow(): void {
    const gc = CX / CELL;
    const sources: FlowSource[] = [];
    for (const [x, y] of [
      [gc - 1, gc - 1],
      [gc, gc - 1],
      [gc - 1, gc],
      [gc, gc],
    ]) {
      sources.push({ idx: cellIndex(x, y), d0: 0 });
    }
    for (const s of this.structs) {
      if (s.type === 'lantern' && !s.dead) {
        const lv = s.def.levels[s.level - 1];
        sources.push({ idx: cellIndex(s.cx, s.cy), d0: -(lv.attract ?? 6) });
      }
    }
    // 開始距離を正にそろえる
    let minD = 0;
    for (const s of sources) minD = Math.min(minD, s.d0);
    for (const s of sources) s.d0 -= minD;
    this.flow.compute(sources, this.cellCost, this.cellHard);
    this.bflow.compute(sources.slice(0, 4), this.bigCost, this.bigHard);
    if (!this.cflowReady) {
      this.cflow.compute(sources.slice(0, 4), this.terrainCost, this.bigHard);
      this.cflowReady = true;
    }
    this.flowDirty = false;
  }

  updatePlayerFlow(): void {
    const p = this.player;
    const cx = toCell(p.x);
    const cy = toCell(p.y);
    if (!inGrid(cx, cy)) return;
    this.pflow.compute([{ idx: cellIndex(cx, cy), d0: 0 }], this.cellCost, this.cellHard, 70);
  }

  // ---------------- ゾンビ ----------------
  spawnZombie(kind: ZombieKind, x: number, y: number, elite = 0): Zombie {
    const def = ZOMBIES[kind];
    const z = new Zombie(def);
    const n = this.night;
    const hpMul = (1 + 0.2 * (n - 1) + 0.018 * (n - 1) * (n - 1)) * (1 + this.difficulty * 0.35);
    const spdMul = Math.min(1.4, 1 + 0.01 * (n - 1)) * weatherSpeed(this, x, y);
    z.x = z.px = x;
    z.y = z.py = y;
    z.r = def.r;
    z.maxHp = z.hp = def.hp * hpMul;
    z.speed = def.speed * spdMul * fx.range(0.9, 1.1);
    z.dmg = def.dmg * (1 + 0.07 * (n - 1)) * (1 + this.difficulty * 0.25);
    z.variant = Math.floor(fx.r() * 8);
    z.angle = Math.atan2(CY - y, CX - x);
    z.anim = fx.r() * 4;
    z.elite = elite;
    if (elite === 1) {
      z.speed *= 1.35;
      z.maxHp = z.hp = z.hp * 1.6;
    } else if (elite === 2) {
      z.maxHp = z.hp = z.hp * 3;
      z.r *= 1.12;
    } else if (elite === 3) {
      z.maxHp = z.hp = z.hp * 1.8;
    }
    if (kind === 'shield') z.shieldHp = z.shieldMax = z.maxHp * 1.3;
    if (isBossKind(kind)) {
      if (kind !== 'bunshin') z.maxHp = z.hp = def.hp * (1 + 0.55 * (n / 5 - 1)) * hpMul * 0.55 * (1 + this.difficulty * 0.3);
      // 群体は半分で分かれ、分かれた体（3つ×最大体力の2割）も倒す
      z.bossMax = kind === 'guntai' ? z.maxHp * (0.5 + 3 * COLONY_PART) : z.maxHp;
      this.bossAlive = true;
    }
    this.zombies.push(z);
    return z;
  }

  /** 円の範囲にいるゾンビ */
  zombiesNear(x: number, y: number, r: number): Zombie[] {
    const out = this.grid.query(x, y, r, this.tmp);
    const res: Zombie[] = [];
    for (const z of out) {
      if (z.dead) continue;
      const rr = r + z.r;
      if (dist2(x, y, z.x, z.y) <= rr * rr) res.push(z);
    }
    return res;
  }

  nearestZombie(x: number, y: number, r: number, exclude?: number[]): Zombie | null {
    let best: Zombie | null = null;
    let bd = r * r;
    for (const z of this.zombies) {
      if (z.dead || z.spawnT < 0.5) continue;
      if (exclude && exclude.includes(z.id)) continue;
      const d = dist2(x, y, z.x, z.y);
      if (d < bd) {
        bd = d;
        best = z;
      }
    }
    return best;
  }

  damageZombie(
    z: Zombie,
    dmg: number,
    o: { crit?: boolean; angle?: number; knock?: number; burn?: number; flame?: boolean; silent?: boolean; source?: 'player' | 'turret' | 'blast' | 'chain' | 'fire' | 'other' } = {},
  ): void {
    if (z.dead) return;
    let d = dmg * (1 + z.vuln);
    const src = o.source ?? 'player';
    const ang = o.angle ?? Math.atan2(z.y - this.player.y, z.x - this.player.x);
    // 弾の進む向きが、敵の向きと逆なら正面から当たった
    const front = o.angle !== undefined && Math.cos(o.angle - z.angle) < -0.35;
    // 盾持ち: 正面からの弾は盾が受ける（炎と爆発は回り込む）
    if (z.kind === 'shield' && z.shieldHp > 0 && front && !o.flame && (src === 'player' || src === 'turret')) {
      this.hitShield(z, d, ang, o.knock ?? 0);
      return;
    }
    if (isBossKind(z.kind)) {
      if (z.state === 5) d *= 1.5;
      // 大口: 吸い込んでいる口の中は2倍
      if (z.kind === 'ooguchi' && z.state === 2 && front) {
        d *= 2;
        if (z.cueT <= 0) {
          z.cueT = 1.2;
          this.juice.text(z.x + Math.cos(z.angle) * z.r, z.y + Math.sin(z.angle) * z.r - 30, '口の中', '#ffe08a', 20);
        }
      }
      if (src === 'player') z.aggroT = 5;
    }
    z.hp -= d;
    z.flash = 0.07;
    z.hurtT = 0;
    if (o.knock) {
      const k = o.knock / z.def.mass;
      z.kx += Math.cos(ang) * k;
      z.ky += Math.sin(ang) * k;
    }
    if (o.burn) {
      z.burn = Math.max(z.burn, 3);
      z.burnDps = Math.max(z.burnDps, o.burn);
    }
    if (!o.silent) {
      this.juice.hit(z.x - Math.cos(ang) * z.r * 0.5, z.y - Math.sin(ang) * z.r * 0.5, ang, !!o.crit, d > 40);
      this.juice.number(z.x, z.y - z.r, d, !!o.crit, z.id);
      this.juice.sound(o.crit ? 'hitCrit' : 'hit', z.x, z.y, 0.7, fx.range(0.9, 1.1));
    } else if (d >= 1) {
      this.juice.number(z.x, z.y - z.r, d, false, z.id, '#ffb070');
    }
    // 金ピカは撃つたびにコインをこぼす
    if (z.kind === 'golden' && fx.chance(0.5)) this.dropCoins(z.x, z.y, Math.max(1, Math.round(2 * this.coinScale())), 1);
    // 群体は半分で分かれる
    if (z.kind === 'guntai' && z.hp <= z.maxHp * 0.5) {
      this.splitColony(z);
      return;
    }
    if (z.hp <= 0) this.killZombie(z, ang, src, d);
  }

  /** 盾持ちの盾に当たった */
  private hitShield(z: Zombie, d: number, ang: number, knock: number): void {
    z.shieldHp -= d;
    z.shieldFlash = 0.08;
    const fx0 = z.x + Math.cos(z.angle) * (z.r + 3);
    const fy0 = z.y + Math.sin(z.angle) * (z.r + 3);
    for (let k = 0; k < 3; k++) {
      const a = ang + Math.PI + fx.range(-0.9, 0.9);
      this.juice.particles.spawn(PT.DEBRIS, fx0, fy0, Math.cos(a) * fx.range(80, 200), Math.sin(a) * fx.range(80, 200), fx.range(0.25, 0.5), fx.range(1.5, 3), { drag: 3, vr: fx.range(-10, 10) });
    }
    this.juice.number(z.x, z.y - z.r, d, false, z.id, '#a9a294');
    this.juice.sound('structHit', z.x, z.y, 0.45, fx.range(1.25, 1.45));
    if (knock) {
      z.kx += Math.cos(ang) * (knock / z.def.mass) * 0.4;
      z.ky += Math.sin(ang) * (knock / z.def.mass) * 0.4;
    }
    if (z.shieldHp <= 0) {
      z.shieldHp = 0;
      z.speed *= 1.12;
      for (let k = 0; k < 12; k++) {
        const a = ang + fx.range(-1.2, 1.2);
        this.juice.particles.spawn(PT.DEBRIS, fx0, fy0, Math.cos(a) * fx.range(120, 300), Math.sin(a) * fx.range(120, 300), fx.range(0.5, 0.9), fx.range(3, 6), { drag: 2.5, vr: fx.range(-12, 12) });
      }
      this.juice.text(z.x, z.y - z.r - 14, '盾が割れた', '#e8d9b0', 18);
      this.juice.sound('structHit', z.x, z.y, 0.8, 0.75);
    }
  }

  /** 群体が三つに分かれる */
  splitColony(z: Zombie): void {
    if (z.dead) return;
    z.dead = true;
    const partHp = z.maxHp * COLONY_PART;
    for (let i = 0; i < 3; i++) {
      const a = z.angle + (i / 3) * Math.PI * 2 + 0.5;
      let x = z.x + Math.cos(a) * 30;
      let y = z.y + Math.sin(a) * 30;
      if (this.map.isBlockedAt(x, y)) {
        x = z.x;
        y = z.y;
      }
      const b = this.spawnZombie('bunshin', x, y);
      b.maxHp = b.hp = partHp;
      b.bossMax = z.bossMax;
      b.spawnT = 1;
      b.kx = Math.cos(a) * 560;
      b.ky = Math.sin(a) * 560;
      b.angle = a;
      b.aggroT = z.aggroT;
      b.age = z.age;
      b.variant = i;
      b.state = 5;
      b.windup = 1.3;
    }
    this.juice.stop(0.12);
    this.juice.shake(0.9);
    this.juice.flash('#ff6ad8', 0.25);
    this.juice.ring(z.x, z.y, 20, 260, 0.6, '#ff8ad0', 6);
    this.juice.kill(z.x, z.y, z.angle, z.r * 2, 3);
    this.juice.decals.stamp('pool', z.x, z.y, 1.6, fx.range(0, 6), 0.8);
    this.juice.sound('split', z.x, z.y, 1);
    this.juice.sound('bossRoar', z.x, z.y, 0.6, 1.3);
    this.juice.text(z.x, z.y - z.r - 30, '分かれた', '#ff8ad0', 26, 1.4);
  }

  coinScale(): number {
    return 1 + 0.065 * (this.night - 1);
  }

  comboMul(): number {
    return 1 + Math.min(this.combo, 100) * 0.01;
  }

  killZombie(z: Zombie, angle: number, source: string, overkill: number): void {
    if (z.dead) return;
    z.dead = true;
    const def = z.def;
    this.combo++;
    this.comboT = 2.0 + this.stats.comboTime;
    if (this.combo > this.log.maxCombo) this.log.maxCombo = this.combo;
    if (this.combo > this.run.maxCombo) this.run.maxCombo = this.combo;
    this.log.kills++;
    this.run.kills++;
    this.log.killsByKind[z.kind] = (this.log.killsByKind[z.kind] ?? 0) + 1;
    if (source === 'fire') this.log.burnKills++;
    if (z.elite) this.log.eliteKills++;

    // 報酬
    let coin = def.coin;
    if (z.elite) coin *= 3 * this.stats.eliteReward;
    if (z.elite === 3) coin *= 2;
    let value = coin * this.coinScale() * this.comboMul() * this.stats.coinGain * this.stats.killCoin;
    value *= weatherCoin(this);
    if (z.kind === 'golden') {
      value = 70 * this.coinScale() * this.stats.coinGain;
      this.log.goldenKilled++;
      this.run.golden++;
      this.juice.sparkle(z.x, z.y, 30);
      this.juice.sound('coinBig', z.x, z.y, 1);
      this.juice.text(z.x, z.y - 30, '大当たり', '#ffd56a', 26, 1.6);
    }
    const boss = isBossKind(z.kind);
    if (boss) {
      value = 0;
      this.bossAlive = this.zombies.some((o) => !o.dead && isBossKind(o.kind));
      if (!this.bossAlive) {
        // 最後の一体を倒した
        value = 260 * (this.night / 5) * this.stats.coinGain;
        this.log.bossKilled = true;
        this.run.bosses++;
        this.emit({ type: 'bossDown', name: BOSS_INFO[z.kind]?.name ?? z.def.name });
        this.juice.stop(0.25);
        this.juice.shake(1);
        this.juice.flash('#ffffff', 0.5);
        for (let i = 0; i < 4; i++) {
          this.juice.after(i * 0.16, () => this.juice.explosion(z.x + fx.range(-40, 40), z.y + fx.range(-40, 40), 90, 1.2));
        }
      } else {
        this.juice.stop(0.08);
        this.juice.shake(0.6);
        this.juice.explosion(z.x, z.y, 70, 1);
        this.juice.text(z.x, z.y - z.r - 20, 'あと' + this.zombies.filter((o) => !o.dead && isBossKind(o.kind)).length + 'つ', '#ff8ad0', 22);
      }
    }
    if (value > 0) this.dropCoins(z.x, z.y, Math.max(1, Math.round(value)), z.kind === 'golden' || boss ? 14 : 4);

    // 回復
    if (this.stats.lifesteal > 0 && !this.player.downed) {
      this.player.hp = Math.min(this.stats.maxHp, this.player.hp + this.stats.lifesteal);
    }
    if (fx.chance(0.012 + (z.elite ? 0.08 : 0))) {
      const h = new Heal();
      h.x = z.x;
      h.y = z.y;
      h.vz = 160;
      this.heals.push(h);
    }

    // 死体
    const spr = zombieSprite(z.kind, z.variant, 0);
    const c = new Corpse();
    c.x = z.x;
    c.y = z.y;
    c.angle = z.angle + fx.range(-0.4, 0.4);
    c.sprite = spr.corpse;
    c.size = spr.size * (z.elite === 2 ? 1.12 : 1);
    c.fallVx = Math.cos(angle) * Math.min(260, 80 + overkill * 2);
    c.fallVy = Math.sin(angle) * Math.min(260, 80 + overkill * 2);
    c.life = boss ? 30 : 10;
    this.corpses.push(c);
    if (this.corpses.length > 160) this.corpses.shift();

    const gore = z.kind === 'brute' || boss ? 3 : overkill > 60 ? 2 : 1;
    this.juice.kill(z.x, z.y, angle, z.r * 1.6, gore);
    this.juice.sound('kill', z.x, z.y, 0.8, fx.range(0.85, 1.15));
    if (z.kind === 'brute') {
      this.juice.stop(0.05);
      this.juice.shake(0.25);
    }

    // 膨れは爆発する
    if (z.kind === 'bloater') {
      this.explode(z.x, z.y, 100, 70 * (1 + 0.06 * (this.night - 1)), { color: 'acid', hurtsPlayer: true, hurtsFire: true, hurtsStructs: true, depth: 1 });
      const p = new Puddle();
      p.x = z.x;
      p.y = z.y;
      p.r = 55;
      p.life = 4;
      p.dps = 6;
      this.puddles.push(p);
    } else if (source !== 'chain' && this.stats.explodeOnKill > 0 && fx.chance(this.stats.explodeOnKill)) {
      this.explode(z.x, z.y, 85, 40 * this.stats.damage * (1 + 0.1 * (this.night - 1)), { color: 'fire', depth: 1 });
    }
  }

  dropCoins(x: number, y: number, value: number, maxPieces: number): void {
    // 大きい額はまとめる（画面がコインで埋まらないように）
    let pieces = Math.min(maxPieces, value);
    if (value > 60) pieces = Math.min(maxPieces, Math.max(5, Math.floor(value / 25)));
    let rest = value;
    for (let i = 0; i < pieces; i++) {
      const v = i === pieces - 1 ? rest : Math.max(1, Math.floor(value / pieces));
      rest -= v;
      if (v <= 0) continue;
      const c = new Coin();
      const a = fx.range(0, Math.PI * 2);
      const s = fx.range(40, 160) + Math.min(200, pieces * 6);
      c.x = c.px = x;
      c.y = c.py = y;
      c.vx = Math.cos(a) * s;
      c.vy = Math.sin(a) * s;
      c.z = 6;
      c.vz = fx.range(120, 240);
      c.value = v;
      this.coins.push(c);
    }
  }

  /** 爆発（敵・施設・プレイヤー・篝火へのダメージ） */
  explode(
    x: number,
    y: number,
    r: number,
    dmg: number,
    o: { color?: 'fire' | 'acid'; hurtsPlayer?: boolean; hurtsFire?: boolean; hurtsStructs?: boolean; depth?: number; knock?: number; small?: boolean } = {},
  ): void {
    if (o.small) this.juice.burst(x, y, r);
    else this.juice.explosion(x, y, r, Math.min(1.6, r / 90), o.color ?? 'fire');
    const zs = this.zombiesNear(x, y, r);
    for (const z of zs) {
      const d = Math.hypot(z.x - x, z.y - y);
      const fall = 1 - Math.min(1, d / (r + z.r)) * 0.5;
      const ang = Math.atan2(z.y - y, z.x - x);
      this.damageZombie(z, dmg * fall, { angle: ang, knock: o.knock ?? 320, source: (o.depth ?? 0) > 0 ? 'chain' : 'blast', burn: o.color === 'fire' ? 4 : 0 });
    }
    if (o.hurtsPlayer) {
      const p = this.player;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < r + p.r) this.hurtPlayer(dmg * 0.4 * (1 - (d / (r + p.r)) * 0.5), Math.atan2(p.y - y, p.x - x));
    }
    if (o.hurtsFire) {
      const d = Math.hypot(CX - x, CY - y);
      if (d < r + FIRE_RADIUS) this.hurtFire(dmg * 0.25, 'blast');
    }
    if (o.hurtsStructs) {
      for (const s of this.structs) {
        if (s.dead) continue;
        const d = Math.hypot(s.x - x, s.y - y);
        if (d < r + 20) this.hurtStruct(s, dmg * 1.2);
      }
    }
  }

  hurtPlayer(dmg: number, angle: number): void {
    const p = this.player;
    if (p.downed || p.inv > 0 || this.phase !== 'night') return;
    const d = dmg * (1 - this.stats.armor);
    p.hp -= d;
    this.log.hurt += d;
    p.inv = 0.55;
    p.hurtT = 0;
    p.vx += Math.cos(angle) * 260;
    p.vy += Math.sin(angle) * 260;
    this.juice.blood(p.x, p.y, angle, 6, 0.8);
    this.juice.flash('#c0141c', 0.28);
    this.juice.shake(0.32);
    this.juice.stop(0.045);
    this.juice.sound('hurt', p.x, p.y, 0.9);
    this.juice.number(p.x, p.y - 20, d, false, -1, '#ff5a5a');
    if (p.hp <= 0) {
      p.hp = 0;
      p.downed = true;
      p.downs++;
      this.log.downs++;
      p.downT = Math.min(15, 5 + (p.downs - 1) * 2);
      this.combo = 0;
      this.emit({ type: 'downed' });
      this.juice.shake(0.7);
    }
  }

  hurtFire(dmg: number, by = 'other'): void {
    if (this.phase !== 'night') return;
    const f = this.fire;
    f.hp -= dmg;
    f.hitT = 0.25;
    f.calmT = 0;
    this.log.fireDamage += dmg;
    this.log.fireBy[by] = (this.log.fireBy[by] ?? 0) + dmg;
    this.juice.sound('fireHit', CX, CY, 0.6);
    for (let i = 0; i < 4; i++) {
      const a = fx.range(0, Math.PI * 2);
      this.juice.particles.spawn(PT.EMBER, CX + Math.cos(a) * 20, CY + Math.sin(a) * 20, Math.cos(a) * 120, Math.sin(a) * 120 - 40, fx.range(0.4, 0.9), 2.4);
    }
    if (f.hp <= 0) {
      if (this.stats.phoenix > this.phoenixUsed) {
        this.phoenixUsed++;
        f.hp = f.max * 0.5;
        this.emit({ type: 'phoenix' });
        this.juice.flash('#ffb040', 0.6);
        this.explode(CX, CY, 220, 200 * (1 + 0.1 * this.night), { color: 'fire', knock: 600 });
      } else {
        f.hp = 0;
        this.emit({ type: 'fireOut' });
      }
    }
  }

  hurtStruct(s: Structure, dmg: number): void {
    if (s.dead) return;
    s.hp -= dmg;
    s.flash = 0.1;
    s.hitT = 0.15;
    if (s.hp <= 0) this.destroyStruct(s);
  }

  destroyStruct(s: Structure): void {
    if (s.dead) return;
    s.dead = true;
    this.structGrid[cellIndex(s.cx, s.cy)] = null;
    this.structs = this.structs.filter((o) => o !== s);
    this.flowDirty = true;
    this.juice.sound('structHit', s.x, s.y, 1, 0.7);
    for (let i = 0; i < 12; i++) {
      const a = fx.range(0, Math.PI * 2);
      this.juice.particles.spawn(PT.DEBRIS, s.x, s.y, Math.cos(a) * fx.range(80, 240), Math.sin(a) * fx.range(80, 240), 2, fx.range(2.5, 4.5), {
        z: 6,
        vz: fx.range(120, 260),
        vr: fx.range(-20, 20),
      });
    }
    this.juice.dust(s.x, s.y, 8, 120);
    this.juice.decals.stamp('oil', s.x, s.y, 1.4, fx.range(0, 6), 0.6);
  }

  // ---------------- 施設 ----------------
  structAt(cx: number, cy: number): Structure | null {
    if (!inGrid(cx, cy)) return null;
    return this.structGrid[cellIndex(cx, cy)];
  }

  canBuildAt(cx: number, cy: number): boolean {
    if (!inGrid(cx, cy)) return false;
    const i = cellIndex(cx, cy);
    if (this.map.blocked[i] || this.isFireCell(i) || this.structGrid[i]) return false;
    const x = (cx + 0.5) * CELL;
    const y = (cy + 0.5) * CELL;
    if (Math.hypot(x - CX, y - CY) > this.buildRadius) return false;
    // 篝火の真横（周りの1マス）はふさがない。篝火はマスの角にあるので、縦横それぞれの距離で見る
    // （円の距離で見ると、いちばん近いマスでも 63 で、しきい値 60 に届かず効いていなかった）
    if (Math.max(Math.abs(x - CX), Math.abs(y - CY)) < CELL * 1.6) return false;
    return true;
  }

  /** 保存から戻すときの置き場所の確認（建てるときの決まりが変わっても、前に建てたものは残す） */
  canRestoreAt(cx: number, cy: number): boolean {
    if (!Number.isInteger(cx) || !Number.isInteger(cy) || !inGrid(cx, cy)) return false;
    const i = cellIndex(cx, cy);
    return !this.map.blocked[i] && !this.isFireCell(i) && !this.structGrid[i];
  }

  placeStruct(type: StructId, cx: number, cy: number, def: import('./defs').StructDef, level = 1, hp?: number): Structure {
    const s = new Structure(def);
    s.cx = cx;
    s.cy = cy;
    s.x = (cx + 0.5) * CELL;
    s.y = (cy + 0.5) * CELL;
    s.level = level;
    const lv = def.levels[level - 1];
    s.maxHp = Math.round(lv.hp * (type === 'mine' ? 1 : this.stats.structHp));
    s.hp = hp ?? s.maxHp;
    s.angle = Math.atan2(s.y - CY, s.x - CX);
    this.structs.push(s);
    this.structGrid[cellIndex(cx, cy)] = s;
    this.flowDirty = true;
    return s;
  }

  // ---------------- その他 ----------------
  clearNightEntities(): void {
    this.zombies.length = 0;
    this.bullets.length = 0;
    this.grenades.length = 0;
    this.acids.length = 0;
    this.puddles.length = 0;
    this.heals.length = 0;
    this.bolts.length = 0;
    this.strikes.length = 0;
    this.stormT = 6;
    this.stormFlashT = 3;
    this.cold = 0;
    this.bossAlive = false;
  }

  fireRatio(): number {
    return clamp(this.fire.hp / this.fire.max, 0, 1);
  }

  /** 夜の開始時の準備 */
  beginNight(): void {
    const p = this.player;
    p.downed = false;
    p.downs = 0;
    p.hp = this.stats.maxHp;
    p.inv = 1;
    p.grenades = this.unlocked.has('ab:grenade') ? 3 + this.stats.grenadeMax : 0;
    for (const w of this.weapons) w.ammo = this.magSize(w);
    p.reloadT = 0;
    this.combo = 0;
    this.comboT = 0;
    this.log = emptyNightLog();
    this.flowDirty = true;
    this.phase = 'night';
    this.time = 0;
    for (const s of this.structs) s.builtToday = false;
  }

  weaponName(id: WeaponId): string {
    return WEAPONS[id].name;
  }
}

function order(id: WeaponId): number {
  return ['pistol', 'shotgun', 'smg', 'rifle', 'flamer', 'launcher', 'minigun'].indexOf(id);
}
