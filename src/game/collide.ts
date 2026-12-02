import { CELL, CX, CY, FIRE_RADIUS, GRID } from './constants';

export interface Body {
  x: number;
  y: number;
  r: number;
}

/**
 * 円とふさがったセル（正方形）の押し出し。
 * blocked(i) が true のセルから押し出す。押し出したセル番号のうち最初のものを返す（なければ -1）
 */
export function collideCells(b: Body, blocked: (i: number) => boolean): number {
  let hit = -1;
  const x0 = Math.floor((b.x - b.r) / CELL);
  const y0 = Math.floor((b.y - b.r) / CELL);
  const x1 = Math.floor((b.x + b.r) / CELL);
  const y1 = Math.floor((b.y + b.r) / CELL);
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      if (cx < 0 || cy < 0 || cx >= GRID || cy >= GRID) {
        continue;
      }
      const i = cy * GRID + cx;
      if (!blocked(i)) continue;
      const rx0 = cx * CELL;
      const ry0 = cy * CELL;
      const nx = Math.max(rx0, Math.min(b.x, rx0 + CELL));
      const ny = Math.max(ry0, Math.min(b.y, ry0 + CELL));
      let dx = b.x - nx;
      let dy = b.y - ny;
      const d2 = dx * dx + dy * dy;
      if (d2 >= b.r * b.r) continue;
      if (d2 < 1e-6) {
        // 中心がセルの中: 一番近い辺へ
        const left = b.x - rx0;
        const right = rx0 + CELL - b.x;
        const top = b.y - ry0;
        const bottom = ry0 + CELL - b.y;
        const m = Math.min(left, right, top, bottom);
        if (m === left) b.x = rx0 - b.r;
        else if (m === right) b.x = rx0 + CELL + b.r;
        else if (m === top) b.y = ry0 - b.r;
        else b.y = ry0 + CELL + b.r;
      } else {
        const d = Math.sqrt(d2);
        dx /= d;
        dy /= d;
        const push = b.r - d;
        b.x += dx * push;
        b.y += dy * push;
      }
      if (hit < 0) hit = i;
    }
  }
  return hit;
}

/** 篝火（円）からの押し出し。押し出したら true */
export function collideFire(b: Body): boolean {
  const dx = b.x - CX;
  const dy = b.y - CY;
  const d = Math.hypot(dx, dy);
  const min = FIRE_RADIUS + b.r;
  if (d >= min) return false;
  if (d < 1e-4) {
    b.x += min;
    return true;
  }
  b.x = CX + (dx / d) * min;
  b.y = CY + (dy / d) * min;
  return true;
}
