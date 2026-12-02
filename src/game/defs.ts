import type { ZombieKind } from '../gfx/sprites/zombies';

export interface ZombieDef {
  kind: ZombieKind;
  name: string;
  hp: number;
  speed: number;
  r: number;
  dmg: number;
  atkRate: number;
  coin: number;
  mass: number;
  aggro: number;
  structMul: number;
  firstNight: number;
  eye: string;
  /** 遠距離攻撃の射程（吐く者） */
  range?: number;
}

export const ZOMBIES: Record<ZombieKind, ZombieDef> = {
  walker: { kind: 'walker', name: '歩く者', hp: 40, speed: 46, r: 14, dmg: 9, atkRate: 0.9, coin: 3, mass: 1, aggro: 260, structMul: 1, firstNight: 1, eye: '#ff4433' },
  runner: { kind: 'runner', name: '走る者', hp: 24, speed: 142, r: 12, dmg: 6, atkRate: 1.3, coin: 3, mass: 0.8, aggro: 420, structMul: 0.8, firstNight: 2, eye: '#ffd24a' },
  bloater: { kind: 'bloater', name: '膨れ', hp: 70, speed: 36, r: 16, dmg: 0, atkRate: 0, coin: 7, mass: 2.2, aggro: 220, structMul: 1, firstNight: 3, eye: '#c8ff5a' },
  spitter: { kind: 'spitter', name: '吐く者', hp: 50, speed: 58, r: 13, dmg: 12, atkRate: 0.33, coin: 7, mass: 1, aggro: 560, structMul: 1, firstNight: 4, eye: '#a6ff3a', range: 360 },
  brute: { kind: 'brute', name: '巨漢', hp: 300, speed: 38, r: 22, dmg: 24, atkRate: 0.6, coin: 14, mass: 4.5, aggro: 200, structMul: 3, firstNight: 6, eye: '#ff3322' },
  dog: { kind: 'dog', name: '犬', hp: 20, speed: 215, r: 12, dmg: 6, atkRate: 1.6, coin: 2, mass: 0.6, aggro: 800, structMul: 0.6, firstNight: 7, eye: '#ff5533' },
  golden: { kind: 'golden', name: '金ピカ', hp: 160, speed: 122, r: 14, dmg: 0, atkRate: 0, coin: 0, mass: 1.2, aggro: 380, structMul: 0, firstNight: 3, eye: '#ffd56a' },
  screamer: { kind: 'screamer', name: '叫ぶ者', hp: 55, speed: 66, r: 13, dmg: 6, atkRate: 1, coin: 10, mass: 0.9, aggro: 200, structMul: 0.6, firstNight: 8, eye: '#e9a6ff' },
  shield: { kind: 'shield', name: '盾持ち', hp: 80, speed: 44, r: 15, dmg: 11, atkRate: 0.8, coin: 9, mass: 2.4, aggro: 300, structMul: 1.4, firstNight: 9, eye: '#ff6a3a' },
  crawler: { kind: 'crawler', name: '這う者', hp: 22, speed: 84, r: 11, dmg: 7, atkRate: 1.2, coin: 3, mass: 0.7, aggro: 240, structMul: 0.4, firstNight: 11, eye: '#ffb04a' },
  nushi: { kind: 'nushi', name: 'ヌシ', hp: 2400, speed: 68, r: 46, dmg: 30, atkRate: 0.7, coin: 0, mass: 40, aggro: 2400, structMul: 4, firstNight: 5, eye: '#ff2a1a' },
  ooguchi: { kind: 'ooguchi', name: '大口', hp: 2600, speed: 52, r: 46, dmg: 26, atkRate: 0.7, coin: 0, mass: 40, aggro: 2400, structMul: 4, firstNight: 10, eye: '#ffe14a' },
  guntai: { kind: 'guntai', name: '群体', hp: 2300, speed: 58, r: 44, dmg: 24, atkRate: 0.8, coin: 0, mass: 40, aggro: 2400, structMul: 4, firstNight: 15, eye: '#ff6ad8' },
  // 群体が分かれた体（体力は分かれるときに決める）
  bunshin: { kind: 'bunshin', name: '群体', hp: 300, speed: 96, r: 27, dmg: 16, atkRate: 1, coin: 0, mass: 12, aggro: 2400, structMul: 2.5, firstNight: 99, eye: '#ff6ad8' },
};

/** ボス（とその一部）か */
export function isBossKind(k: ZombieKind): boolean {
  return k === 'nushi' || k === 'ooguchi' || k === 'guntai' || k === 'bunshin';
}

/** 夜ごとに出てくるボスの順番 */
export const BOSS_ORDER: ZombieKind[] = ['nushi', 'ooguchi', 'guntai'];

export const BOSS_INFO: Partial<Record<ZombieKind, { name: string; title: string; hint: string }>> = {
  nushi: { name: 'ヌシ', title: '山の主だったもの', hint: 'ヌシは撃ってきた相手を追う。火から引き離して戦え。赤い矢印が出たら横へ。' },
  ooguchi: { name: '大口', title: '谷を呑んだもの', hint: '大口は息を吸って引き寄せる。口が開いているあいだは、口の中が弱い。' },
  guntai: { name: '群体', title: '寄り集まったもの', hint: '群体は赤い筋の上を叩く。筋の外へ出ろ。削ると、分かれる。' },
  bunshin: { name: '群体', title: '', hint: '' },
};

export type StructId = 'barricade' | 'turret' | 'mine' | 'wire' | 'flood' | 'lantern' | 'hibuki' | 'mortar' | 'tesla' | 'bench';

export interface StructLevel {
  hp: number;
  /** 次のレベルへの強化費（最終レベルは0） */
  up: number;
  dmg?: number;
  rof?: number;
  range?: number;
  radius?: number;
  slow?: number;
  attract?: number;
  /** 放電塔: 跳ね移る回数 */
  chain?: number;
  name?: string;
}

export interface StructDef {
  id: StructId;
  name: string;
  desc: string;
  cost: number;
  /** 設計図の値段（0なら最初から使える） */
  blueprint: number;
  /** ゾンビの進路をふさぐか */
  blocks: boolean;
  /** 経路コスト（壊すのにかかる手間の目安） */
  pathCost: (hp: number) => number;
  levels: StructLevel[];
  hotkey: string;
  /** 建設の棚が混んだときの短い名前 */
  short?: string;
}

export const STRUCTS: Record<StructId, StructDef> = {
  barricade: {
    id: 'barricade',
    name: '木の柵',
    desc: '道をふさぐ。囲まれた奴らは柵を壊しにかかる。',
    cost: 20,
    blueprint: 0,
    blocks: true,
    pathCost: (hp) => 1 + hp / 12,
    hotkey: '1',
    levels: [
      { hp: 160, up: 45, name: '木の柵' },
      { hp: 420, up: 90, name: '鉄板の柵' },
      { hp: 650, up: 0, dmg: 8, name: '棘の柵' },
    ],
  },
  turret: {
    id: 'turret',
    name: '機銃タレット',
    short: 'タレット',
    desc: '近づく奴を自動で撃つ。',
    cost: 140,
    blueprint: 0,
    blocks: true,
    pathCost: (hp) => 1 + hp / 15,
    hotkey: '2',
    levels: [
      { hp: 180, up: 160, dmg: 7, rof: 5, range: 300 },
      { hp: 260, up: 320, dmg: 9, rof: 6.5, range: 330 },
      { hp: 360, up: 0, dmg: 12, rof: 8, range: 360 },
    ],
  },
  mine: {
    id: 'mine',
    name: '地雷',
    desc: '踏んだら終わり。使い切り。',
    cost: 30,
    blueprint: 180,
    blocks: false,
    pathCost: () => 1,
    hotkey: '3',
    levels: [
      { hp: 1, up: 40, dmg: 140, radius: 90 },
      { hp: 1, up: 80, dmg: 220, radius: 105 },
      { hp: 1, up: 0, dmg: 320, radius: 120 },
    ],
  },
  wire: {
    id: 'wire',
    name: '有刺鉄線',
    desc: '通る奴の足を鈍らせ、削る。',
    cost: 40,
    blueprint: 220,
    blocks: false,
    pathCost: () => 5,
    hotkey: '4',
    levels: [
      { hp: 220, up: 60, dmg: 6, slow: 0.5 },
      { hp: 380, up: 110, dmg: 10, slow: 0.45 },
      { hp: 560, up: 0, dmg: 15, slow: 0.38 },
    ],
  },
  flood: {
    id: 'flood',
    name: '投光器',
    desc: '夜を照らす。照らされた奴は弾がよく通る。',
    cost: 70,
    blueprint: 160,
    blocks: true,
    pathCost: (hp) => 1 + hp / 15,
    hotkey: '5',
    levels: [
      { hp: 120, up: 90, radius: 300, dmg: 0.2 },
      { hp: 180, up: 160, radius: 340, dmg: 0.25 },
      { hp: 260, up: 0, radius: 380, dmg: 0.3 },
    ],
  },
  lantern: {
    id: 'lantern',
    name: '誘い提灯',
    short: '提灯',
    desc: '奴らは灯りに寄ってくる。罠の前に吊るせ。',
    cost: 90,
    blueprint: 300,
    blocks: true,
    pathCost: (hp) => 1 + hp / 15,
    hotkey: '6',
    levels: [
      { hp: 160, up: 110, attract: 6 },
      { hp: 260, up: 200, attract: 10 },
      { hp: 400, up: 0, attract: 15 },
    ],
  },
  hibuki: {
    id: 'hibuki',
    name: '火吹き台',
    desc: '近づいた群れに火を吹きかける。盾も燃やす。',
    cost: 180,
    blueprint: 260,
    blocks: true,
    pathCost: (hp) => 1 + hp / 15,
    hotkey: '7',
    levels: [
      { hp: 220, up: 200, dmg: 3.2, rof: 12, range: 150 },
      { hp: 300, up: 360, dmg: 4.4, rof: 14, range: 175 },
      { hp: 400, up: 0, dmg: 6, rof: 16, range: 200 },
    ],
  },
  mortar: {
    id: 'mortar',
    name: '迫撃砲',
    desc: '遠くの群れの真ん中に弾を落とす。近すぎる相手は撃てない。',
    cost: 260,
    blueprint: 420,
    blocks: true,
    pathCost: (hp) => 1 + hp / 15,
    hotkey: '8',
    levels: [
      { hp: 220, up: 260, dmg: 90, rof: 0.3, range: 640, radius: 85 },
      { hp: 300, up: 460, dmg: 130, rof: 0.36, range: 700, radius: 95 },
      { hp: 400, up: 0, dmg: 180, rof: 0.42, range: 760, radius: 105 },
    ],
  },
  tesla: {
    id: 'tesla',
    name: '放電塔',
    desc: '近くの奴に雷を落とす。雷は隣の奴へ跳ね移る。',
    cost: 240,
    blueprint: 380,
    blocks: true,
    pathCost: (hp) => 1 + hp / 15,
    hotkey: '9',
    levels: [
      { hp: 200, up: 240, dmg: 26, rof: 0.8, range: 230, chain: 3 },
      { hp: 280, up: 420, dmg: 36, rof: 0.95, range: 250, chain: 4 },
      { hp: 380, up: 0, dmg: 48, rof: 1.1, range: 270, chain: 6 },
    ],
  },
  bench: {
    id: 'bench',
    name: '作業台',
    desc: '夜のあいだ、まわりの施設を少しずつ直す。',
    cost: 160,
    blueprint: 240,
    blocks: true,
    pathCost: (hp) => 1 + hp / 15,
    hotkey: '0',
    levels: [
      { hp: 180, up: 180, dmg: 6, radius: 170 },
      { hp: 240, up: 320, dmg: 10, radius: 200 },
      { hp: 320, up: 0, dmg: 16, radius: 230 },
    ],
  },
};

export const STRUCT_ORDER: StructId[] = ['barricade', 'turret', 'mine', 'wire', 'flood', 'lantern', 'hibuki', 'mortar', 'tesla', 'bench'];

/** 迫撃砲が撃てない近さ */
export const MORTAR_MIN = 180;

/** 射程・効果範囲の目安（建てるときと選んだときに輪で見せる） */
export function structReach(type: StructId, lv: StructLevel): number {
  switch (type) {
    case 'turret':
    case 'hibuki':
    case 'mortar':
    case 'tesla':
      return lv.range ?? 0;
    case 'flood':
    case 'mine':
    case 'bench':
      return lv.radius ?? 0;
    default:
      return 0;
  }
}
