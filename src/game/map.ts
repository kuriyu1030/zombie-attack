import { Rng } from '../core/rng';
import { CELL, CX, CY, GRID, PLAY_RADIUS, cellIndex, inGrid, toCell } from './constants';

export type PropKind =
  | 'tree'
  | 'pine'
  | 'rock'
  | 'tent'
  | 'car'
  | 'cabin'
  | 'table'
  | 'sign'
  | 'log'
  | 'stump'
  | 'bush'
  | 'crate'
  | 'lamppost';

export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  /** 見た目の大きさ（半径相当） */
  size: number;
  rot: number;
  variant: number;
  /** 占有するセル（グリッド座標の矩形） */
  cx0: number;
  cy0: number;
  cx1: number;
  cy1: number;
  /** 移動を止めるか */
  solid: boolean;
  /** 弾を止めるか */
  stopsBullets: boolean;
  /** 上に覆いかぶさる（プレイヤーより手前に描く）か */
  tall: boolean;
  /** 覆いの透明度（描画用・プレイヤーが下にいると薄くなる） */
  fade: number;
}

export class GameMap {
  readonly props: Prop[] = [];
  /** 地形による通行不可（1） */
  readonly blocked = new Uint8Array(GRID * GRID);
  /** 弾を止めるセル */
  readonly bulletBlock = new Uint8Array(GRID * GRID);
  /** 道（描画・配置の参考） */
  readonly road: { x: number; y: number }[] = [];
  readonly seed: number;

  constructor(seed: number) {
    this.seed = seed;
    const rng = new Rng(seed);
    this.buildRoad(rng);
    this.placeCamp(rng);
    this.placeForest(rng);
    this.markOutside();
  }

  private buildRoad(rng: Rng): void {
    // 南の端からキャンプ場へゆるく曲がって入る林道
    let x = CX + rng.range(-60, 60);
    let y = 2400 + 40;
    const bend = rng.range(-180, 180);
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      y = 2440 - t * (2440 - (CY + 330));
      x = CX + Math.sin(t * Math.PI) * bend * 0.8 + (1 - t) * rng.range(-4, 4);
      this.road.push({ x, y });
    }
  }

  distToRoad(x: number, y: number): number {
    let best = 1e9;
    for (const p of this.road) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < best) best = d;
    }
    return best;
  }

  private canPlace(cx0: number, cy0: number, cx1: number, cy1: number): boolean {
    for (let cy = cy0; cy <= cy1; cy++)
      for (let cx = cx0; cx <= cx1; cx++) {
        if (!inGrid(cx, cy)) return false;
        if (this.blocked[cellIndex(cx, cy)]) return false;
      }
    return true;
  }

  private addProp(p: Omit<Prop, 'fade'>): boolean {
    if (p.solid && !this.canPlace(p.cx0, p.cy0, p.cx1, p.cy1)) return false;
    // 篝火の周りは空ける
    const prop: Prop = { ...p, fade: 1 };
    this.props.push(prop);
    if (p.solid) {
      for (let cy = p.cy0; cy <= p.cy1; cy++)
        for (let cx = p.cx0; cx <= p.cx1; cx++) {
          this.blocked[cellIndex(cx, cy)] = 1;
          if (p.stopsBullets) this.bulletBlock[cellIndex(cx, cy)] = 1;
        }
    }
    return true;
  }

  /** グリッドに合わせた矩形の小道具 */
  private rectProp(
    kind: PropKind,
    cx0: number,
    cy0: number,
    w: number,
    h: number,
    rot: number,
    variant: number,
    opts: { solid?: boolean; bullets?: boolean; tall?: boolean } = {},
  ): boolean {
    const x = (cx0 + w / 2) * CELL;
    const y = (cy0 + h / 2) * CELL;
    return this.addProp({
      kind,
      x,
      y,
      size: (Math.max(w, h) * CELL) / 2,
      rot,
      variant,
      cx0,
      cy0,
      cx1: cx0 + w - 1,
      cy1: cy0 + h - 1,
      solid: opts.solid ?? true,
      stopsBullets: opts.bullets ?? true,
      tall: opts.tall ?? false,
    });
  }

  private placeCamp(rng: Rng): void {
    const gc = Math.floor(CX / CELL); // 30
    // 小屋（北西）
    this.rectProp('cabin', gc - 12, gc - 11, 5, 4, 0, rng.int(0, 2), { tall: true });
    // テント
    const tents: [number, number][] = [
      [gc + 7, gc - 9],
      [gc - 11, gc + 5],
      [gc + 9, gc + 4],
    ];
    tents.forEach(([x, y], i) => {
      this.rectProp('tent', x, y, 2, 2, rng.range(-0.15, 0.15), i % 3, { tall: true });
    });
    // 放置された車（道の脇）
    this.rectProp('car', gc + 4, gc + 10, 2, 4, rng.range(-0.08, 0.08), rng.int(0, 2), { tall: true });
    // ピクニックテーブル
    this.rectProp('table', gc - 6, gc - 8, 2, 1, 0, 0, { tall: false });
    // 木箱
    this.rectProp('crate', gc + 12, gc - 3, 1, 1, rng.range(-0.3, 0.3), 0);
    this.rectProp('crate', gc - 14, gc - 2, 1, 1, rng.range(-0.3, 0.3), 1);
    // 看板（入口）
    const last = this.road[this.road.length - 8];
    this.addProp({
      kind: 'sign',
      x: last.x + 110,
      y: last.y + 20,
      size: 40,
      rot: 0,
      variant: 0,
      cx0: toCell(last.x + 110),
      cy0: toCell(last.y + 20),
      cx1: toCell(last.x + 110),
      cy1: toCell(last.y + 20),
      solid: false,
      stopsBullets: false,
      tall: true,
    });
    // 篝火の周りの丸太ベンチ（通れる）
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (i / 3) * Math.PI * 2 + rng.range(-0.2, 0.2);
      const r = 96;
      this.addProp({
        kind: 'log',
        x: CX + Math.cos(a) * r,
        y: CY + Math.sin(a) * r,
        size: 30,
        rot: a + Math.PI / 2,
        variant: i,
        cx0: 0,
        cy0: 0,
        cx1: 0,
        cy1: 0,
        solid: false,
        stopsBullets: false,
        tall: false,
      });
    }
    // 外灯（消えている）
    for (const [dx, dy] of [
      [-420, 160],
      [380, -260],
    ]) {
      this.addProp({
        kind: 'lamppost',
        x: CX + dx,
        y: CY + dy,
        size: 14,
        rot: 0,
        variant: 0,
        cx0: toCell(CX + dx),
        cy0: toCell(CY + dy),
        cx1: toCell(CX + dx),
        cy1: toCell(CY + dy),
        solid: true,
        stopsBullets: true,
        tall: true,
      });
    }
  }

  private placeForest(rng: Rng): void {
    for (let cy = 0; cy < GRID; cy++) {
      for (let cx = 0; cx < GRID; cx++) {
        const x = (cx + 0.5) * CELL;
        const y = (cy + 0.5) * CELL;
        const d = Math.hypot(x - CX, y - CY);
        if (d < 640) continue;
        if (this.distToRoad(x, y) < 70) continue;
        // 外へ行くほど密になる
        let density = 0.05 + Math.max(0, (d - 640) / 600) * 0.12;
        if (d > PLAY_RADIUS - 40) density = 0.55;
        // 中間リングは少しまばら（ゾンビが通り抜ける）
        if (d > 760 && d < 1000) density *= 0.75;
        if (!rng.chance(density)) continue;
        if (this.blocked[cellIndex(cx, cy)]) continue;
        const roll = rng.next();
        if (roll < 0.12) {
          this.addProp({
            kind: 'rock',
            x: x + rng.range(-6, 6),
            y: y + rng.range(-6, 6),
            size: rng.range(16, 24),
            rot: rng.range(0, Math.PI * 2),
            variant: rng.int(0, 4),
            cx0: cx,
            cy0: cy,
            cx1: cx,
            cy1: cy,
            solid: true,
            stopsBullets: true,
            tall: false,
          });
        } else if (roll < 0.2) {
          this.addProp({
            kind: 'bush',
            x: x + rng.range(-10, 10),
            y: y + rng.range(-10, 10),
            size: rng.range(20, 30),
            rot: rng.range(0, Math.PI * 2),
            variant: rng.int(0, 3),
            cx0: cx,
            cy0: cy,
            cx1: cx,
            cy1: cy,
            solid: false,
            stopsBullets: false,
            tall: false,
          });
        } else if (roll < 0.25) {
          this.addProp({
            kind: 'stump',
            x: x + rng.range(-6, 6),
            y: y + rng.range(-6, 6),
            size: rng.range(10, 14),
            rot: rng.range(0, Math.PI * 2),
            variant: rng.int(0, 2),
            cx0: cx,
            cy0: cy,
            cx1: cx,
            cy1: cy,
            solid: true,
            stopsBullets: true,
            tall: false,
          });
        } else {
          const pine = rng.chance(0.6);
          this.addProp({
            kind: pine ? 'pine' : 'tree',
            x: x + rng.range(-8, 8),
            y: y + rng.range(-8, 8),
            size: pine ? rng.range(52, 78) : rng.range(58, 86),
            rot: rng.range(0, Math.PI * 2),
            variant: rng.int(0, 5),
            cx0: cx,
            cy0: cy,
            cx1: cx,
            cy1: cy,
            solid: true,
            stopsBullets: true,
            tall: true,
          });
        }
      }
    }
    // キャンプ場の縁に少しだけ木を
    for (let i = 0; i < 10; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(560, 640);
      const x = CX + Math.cos(a) * r;
      const y = CY + Math.sin(a) * r;
      if (this.distToRoad(x, y) < 90) continue;
      const cx = toCell(x);
      const cy = toCell(y);
      if (!inGrid(cx, cy) || this.blocked[cellIndex(cx, cy)]) continue;
      this.addProp({
        kind: rng.chance(0.5) ? 'tree' : 'pine',
        x,
        y,
        size: rng.range(54, 74),
        rot: rng.range(0, Math.PI * 2),
        variant: rng.int(0, 5),
        cx0: cx,
        cy0: cy,
        cx1: cx,
        cy1: cy,
        solid: true,
        stopsBullets: true,
        tall: true,
      });
    }
  }

  /** 遊べる円の外は通行不可 */
  private markOutside(): void {
    for (let cy = 0; cy < GRID; cy++)
      for (let cx = 0; cx < GRID; cx++) {
        const x = (cx + 0.5) * CELL;
        const y = (cy + 0.5) * CELL;
        if (Math.hypot(x - CX, y - CY) > PLAY_RADIUS + 20) {
          this.blocked[cellIndex(cx, cy)] = 1;
        }
      }
  }

  isBlockedAt(x: number, y: number): boolean {
    const cx = toCell(x);
    const cy = toCell(y);
    if (!inGrid(cx, cy)) return true;
    return this.blocked[cellIndex(cx, cy)] === 1;
  }

  stopsBulletAt(x: number, y: number): boolean {
    const cx = toCell(x);
    const cy = toCell(y);
    if (!inGrid(cx, cy)) return true;
    return this.bulletBlock[cellIndex(cx, cy)] === 1;
  }
}
