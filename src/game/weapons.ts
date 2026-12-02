export type WeaponId = 'pistol' | 'shotgun' | 'smg' | 'rifle' | 'flamer' | 'launcher' | 'minigun';

export interface WeaponParams {
  dmg: number;
  rof: number; // 1秒あたりの発射数
  mag: number;
  reload: number; // 秒
  spread: number; // ラジアン（片側）
  pellets: number;
  speed: number; // 弾速
  range: number; // 射程（距離）
  pierce: number;
  knock: number; // ノックバック速度
}

export interface WeaponDef extends WeaponParams {
  id: WeaponId;
  name: string;
  /** 1行の説明 */
  desc: string;
  kind: 'gun' | 'flame' | 'launcher';
  recoil: number;
  shake: number;
  muzzle: number; // マズルフラッシュの光の大きさ
  casing: 'casing' | 'shell' | null;
  moveMul: number; // 撃っている間の移動速度
  spinUp: number; // 回転が上がるまでの秒数（ミニガン）
  price: number; // 解放の値段（0は初期装備）
  upgrades: { cost: number; mods: Partial<WeaponParams>; note: string }[];
  awaken: { name: string; desc: string };
  /** 爆発半径（グレネード） */
  blast?: number;
  /** 燃焼（火炎） */
  burn?: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  pistol: {
    id: 'pistol',
    name: 'ハンドガン',
    desc: '素直で頼れる。最後まで裏切らない。',
    kind: 'gun',
    dmg: 14,
    rof: 4.2,
    mag: 12,
    reload: 0.95,
    spread: 0.035,
    pellets: 1,
    speed: 1350,
    range: 720,
    pierce: 0,
    knock: 90,
    recoil: 3,
    shake: 0.08,
    muzzle: 150,
    casing: 'casing',
    moveMul: 1,
    spinUp: 0,
    price: 0,
    upgrades: [
      { cost: 80, mods: { dmg: 18 }, note: '威力' },
      { cost: 160, mods: { mag: 16, reload: 0.8 }, note: '装弾数・装填' },
      { cost: 300, mods: { dmg: 23, rof: 5 }, note: '威力・連射' },
      { cost: 520, mods: { dmg: 28, mag: 20 }, note: '覚醒' },
    ],
    awaken: { name: '跳弾', desc: '当たった弾が近くの敵へ跳ねる' },
  },
  shotgun: {
    id: 'shotgun',
    name: 'ショットガン',
    desc: '近づかれたら、これ。まとめて押し返す。',
    kind: 'gun',
    dmg: 9,
    rof: 1.25,
    mag: 6,
    reload: 1.6,
    spread: 0.22,
    pellets: 8,
    speed: 1150,
    range: 340,
    pierce: 0,
    knock: 260,
    recoil: 9,
    shake: 0.22,
    muzzle: 230,
    casing: 'shell',
    moveMul: 1,
    spinUp: 0,
    price: 350,
    upgrades: [
      { cost: 130, mods: { dmg: 11 }, note: '威力' },
      { cost: 240, mods: { pellets: 10, mag: 7 }, note: '粒数・装弾数' },
      { cost: 420, mods: { dmg: 13, rof: 1.5 }, note: '威力・連射' },
      { cost: 720, mods: { dmg: 15, reload: 1.25 }, note: '覚醒' },
    ],
    awaken: { name: '焼夷弾', desc: '当たった敵が燃える' },
  },
  smg: {
    id: 'smg',
    name: 'サブマシンガン',
    desc: '撃ち続けろ。弾はばらけるが、手は止まらない。',
    kind: 'gun',
    dmg: 9,
    rof: 12,
    mag: 36,
    reload: 1.4,
    spread: 0.09,
    pellets: 1,
    speed: 1250,
    range: 600,
    pierce: 0,
    knock: 45,
    recoil: 1.6,
    shake: 0.045,
    muzzle: 130,
    casing: 'casing',
    moveMul: 1,
    spinUp: 0,
    price: 650,
    upgrades: [
      { cost: 190, mods: { dmg: 11 }, note: '威力' },
      { cost: 340, mods: { mag: 48, spread: 0.07 }, note: '装弾数・集弾' },
      { cost: 580, mods: { dmg: 13, rof: 14 }, note: '威力・連射' },
      { cost: 980, mods: { dmg: 15, mag: 60 }, note: '覚醒' },
    ],
    awaken: { name: '貫通', desc: '弾が敵を1体貫く' },
  },
  rifle: {
    id: 'rifle',
    name: 'ライフル',
    desc: '一列に並べて、一発で抜く。',
    kind: 'gun',
    dmg: 72,
    rof: 1.3,
    mag: 6,
    reload: 1.8,
    spread: 0.008,
    pellets: 1,
    speed: 2600,
    range: 1300,
    pierce: 3,
    knock: 150,
    recoil: 8,
    shake: 0.16,
    muzzle: 200,
    casing: 'casing',
    moveMul: 0.92,
    spinUp: 0,
    price: 950,
    upgrades: [
      { cost: 260, mods: { dmg: 90 }, note: '威力' },
      { cost: 460, mods: { pierce: 5, mag: 8 }, note: '貫通・装弾数' },
      { cost: 820, mods: { dmg: 115, rof: 1.6 }, note: '威力・連射' },
      { cost: 1350, mods: { dmg: 140, reload: 1.4 }, note: '覚醒' },
    ],
    awaken: { name: '無限貫通', desc: '弾が止まらない' },
  },
  flamer: {
    id: 'flamer',
    name: '火炎放射器',
    desc: '群れごと焼き払う。燃えた奴はしばらく燃え続ける。',
    kind: 'flame',
    dmg: 5,
    rof: 18,
    mag: 100,
    reload: 2.2,
    spread: 0.2,
    pellets: 1,
    speed: 520,
    range: 270,
    pierce: 99,
    knock: 10,
    recoil: 0.5,
    shake: 0.02,
    muzzle: 170,
    casing: null,
    moveMul: 0.9,
    spinUp: 0,
    price: 1400,
    burn: 9,
    upgrades: [
      { cost: 360, mods: { dmg: 6 }, note: '威力' },
      { cost: 620, mods: { mag: 140, range: 310 }, note: '燃料・射程' },
      { cost: 1050, mods: { dmg: 8 }, note: '威力' },
      { cost: 1700, mods: { dmg: 10, range: 360 }, note: '覚醒' },
    ],
    awaken: { name: '青い炎', desc: '炎が青くなり、威力が倍になる' },
  },
  launcher: {
    id: 'launcher',
    name: 'グレネードランチャー',
    desc: '狙った場所で弾ける。群れの真ん中に。',
    kind: 'launcher',
    dmg: 95,
    rof: 1.1,
    mag: 5,
    reload: 2.2,
    spread: 0.02,
    pellets: 1,
    speed: 900,
    range: 820,
    pierce: 0,
    knock: 320,
    recoil: 10,
    shake: 0.12,
    muzzle: 190,
    casing: null,
    moveMul: 0.95,
    spinUp: 0,
    price: 1900,
    blast: 105,
    upgrades: [
      { cost: 460, mods: { dmg: 120 }, note: '威力' },
      { cost: 820, mods: { mag: 7, reload: 1.9 }, note: '装弾数・装填' },
      { cost: 1350, mods: { dmg: 150, rof: 1.35 }, note: '威力・連射' },
      { cost: 2100, mods: { dmg: 180 }, note: '覚醒' },
    ],
    awaken: { name: 'クラスター', desc: '爆発のあと子爆弾が3つ散る' },
  },
  minigun: {
    id: 'minigun',
    name: 'ミニガン',
    desc: '回るまでが長い。回り出したら止まらない。',
    kind: 'gun',
    dmg: 10,
    rof: 24,
    mag: 240,
    reload: 3.2,
    spread: 0.1,
    pellets: 1,
    speed: 1400,
    range: 680,
    pierce: 0,
    knock: 40,
    recoil: 1.2,
    shake: 0.035,
    muzzle: 160,
    casing: 'casing',
    moveMul: 0.62,
    spinUp: 0.9,
    price: 2900,
    upgrades: [
      { cost: 620, mods: { dmg: 12 }, note: '威力' },
      { cost: 1050, mods: { mag: 320, spread: 0.08 }, note: '装弾数・集弾' },
      { cost: 1650, mods: { dmg: 15, rof: 28 }, note: '威力・連射' },
      { cost: 2600, mods: { dmg: 18 }, note: '覚醒' },
    ],
    awaken: { name: '炸裂弾', desc: '5発に1発が小さく爆ぜる' },
  },
};

export const WEAPON_ORDER: WeaponId[] = ['pistol', 'shotgun', 'smg', 'rifle', 'flamer', 'launcher', 'minigun'];
export const MAX_LEVEL = 5;

/** レベルを反映した値 */
export function weaponParams(id: WeaponId, level: number): WeaponParams {
  const d = WEAPONS[id];
  const p: WeaponParams = {
    dmg: d.dmg,
    rof: d.rof,
    mag: d.mag,
    reload: d.reload,
    spread: d.spread,
    pellets: d.pellets,
    speed: d.speed,
    range: d.range,
    pierce: d.pierce,
    knock: d.knock,
  };
  for (let i = 0; i < Math.min(level - 1, d.upgrades.length); i++) Object.assign(p, d.upgrades[i].mods);
  return p;
}

export interface WeaponState {
  id: WeaponId;
  level: number;
  ammo: number;
}
