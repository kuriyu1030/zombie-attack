import type { ZombieKind } from '../gfx/sprites/zombies';
import type { StructDef, StructId, ZombieDef } from './defs';
import type { WeaponId } from './weapons';

let nextId = 1;
export const newId = (): number => nextId++;

export class Zombie {
  id = newId();
  kind: ZombieKind;
  def: ZombieDef;
  variant = 0;
  x = 0;
  y = 0;
  px = 0;
  py = 0;
  /** ノックバック速度 */
  kx = 0;
  ky = 0;
  angle = 0;
  r = 14;
  hp = 1;
  maxHp = 1;
  speed = 40;
  dmg = 5;
  anim = 0;
  atkCd = 0;
  flash = 0;
  burn = 0;
  burnDps = 0;
  slowT = 0;
  slowMul = 1;
  /** 0: なし / 1: 赤（速い） / 2: 紫（硬い） / 3: 金（実入り） */
  elite = 0;
  vuln = 0;
  dead = false;
  spawnT = 0;
  attacking = false;
  lunge = 0;
  windup = 0;
  /** ボス・特殊行動の状態 */
  state = 0;
  stateT = 0;
  tx = 0;
  ty = 0;
  fleeT = 0;
  /** 叫ぶ者などの強化 */
  buff = 0;
  /** 強化の残り時間（0 なら時間切れのない強化） */
  buffT = 0;
  /** 盾持ちの盾の耐久（0 で壊れている） */
  shieldHp = 0;
  shieldMax = 0;
  /** 盾に当たった光 */
  shieldFlash = 0;
  /** 演出・行動の間隔をとるタイマー */
  cueT = 0;
  /** 群体の触手の向き（予告と攻撃に使う） */
  aims: number[] = [];
  /** ボスの体力バーの全体量（群体は分かれた後も含めた量） */
  bossMax = 0;
  /** 最後にダメージを受けてからの時間（体力バー表示用） */
  hurtT = 99;
  /** 挟まり検知（体の大きい敵だけ使う） */
  stuckT = 0;
  sx = 0;
  sy = 0;
  /** >0 のあいだ地形をすり抜ける */
  ghostT = 0;
  /** ヌシ: 撃たれてからプレイヤーを追い続ける残り時間 */
  aggroT = 0;
  /** 出てからの秒数 */
  age = 0;
  /** 今どこを狙っているか（デバッグ・描画用） */
  aim: 'fire' | 'player' | 'struct' = 'fire';

  constructor(def: ZombieDef) {
    this.def = def;
    this.kind = def.kind;
  }
}

export class Bullet {
  x = 0;
  y = 0;
  px = 0;
  py = 0;
  vx = 0;
  vy = 0;
  dmg = 0;
  /** 残りの飛距離 */
  travel = 0;
  pierce = 0;
  knock = 0;
  crit = false;
  /** 0: 通常 1: 炎 2: タレット 3: 跳弾 */
  kind = 0;
  weapon: WeaponId | null = null;
  hits: number[] = [];
  burn = 0;
  ricochet = 0;
  explosive = 0;
  blue = false;
  /** 施設が撃った弾（ボスの怒りを買わない） */
  fromStruct = false;
  dead = false;
  age = 0;
}

export class Grenade {
  x = 0;
  y = 0;
  px = 0;
  py = 0;
  sx = 0;
  sy = 0;
  tx = 0;
  ty = 0;
  t = 0;
  dur = 0.5;
  dmg = 0;
  radius = 100;
  knock = 300;
  cluster = 0;
  /** 手榴弾（投げる）か弾か */
  thrown = false;
  /** 迫撃砲の砲弾（高く上がり、落ちる所に印が出る） */
  shell = false;
  dead = false;
  spin = 0;
}

export class Acid {
  x = 0;
  y = 0;
  px = 0;
  py = 0;
  sx = 0;
  sy = 0;
  tx = 0;
  ty = 0;
  t = 0;
  dur = 0.8;
  dmg = 10;
  dead = false;
  /** ボスの岩など */
  rock = false;
  /** ボスの吐く大きな塊 */
  big = false;
}

export class Puddle {
  x = 0;
  y = 0;
  r = 40;
  t = 0;
  life = 4;
  dps = 8;
  dead = false;
}

export class Coin {
  x = 0;
  y = 0;
  px = 0;
  py = 0;
  vx = 0;
  vy = 0;
  z = 0;
  vz = 0;
  value = 1;
  age = 0;
  dead = false;
  /** 吸い込み中 */
  homing = false;
  /** 吸い込み始めてからの時間（速さと曲がる強さはこれで上げる） */
  homeT = 0;
  spin = Math.random() * 6;
}

export class Heal {
  x = 0;
  y = 0;
  value = 20;
  age = 0;
  dead = false;
  z = 0;
  vz = 0;
}

export class Corpse {
  x = 0;
  y = 0;
  angle = 0;
  sprite: HTMLCanvasElement | null = null;
  size = 64;
  t = 0;
  life = 9;
  scale = 1;
  /** 倒れ込みの演出 */
  fall = 0;
  fallVx = 0;
  fallVy = 0;
  burnt = false;
  dead = false;
}

export class Structure {
  id = newId();
  def: StructDef;
  type: StructId;
  cx = 0;
  cy = 0;
  x = 0;
  y = 0;
  level = 1;
  hp = 1;
  maxHp = 1;
  builtToday = true;
  invested = 0;
  angle = 0;
  cd = 0;
  target: Zombie | null = null;
  retarget = 0;
  flash = 0;
  armed = true;
  hitT = 0;
  muzzle = 0;
  dead = false;
  barrel = 0;
  /** 放電塔のたまり具合・迫撃砲の反動 */
  charge = 0;
  recoil = 0;
  soundT = 0;

  constructor(def: StructDef) {
    this.def = def;
    this.type = def.id;
  }
}
