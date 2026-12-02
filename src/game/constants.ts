/** 世界の大きさ（正方形） */
export const WORLD = 2400;
/** 経路探索・建設のグリッド1マス */
export const CELL = 40;
export const GRID = WORLD / CELL;
/** 篝火の位置（世界の中心） */
export const CX = WORLD / 2;
export const CY = WORLD / 2;
/** 遊べる範囲（円）の半径 */
export const PLAY_RADIUS = 1120;
/** ゾンビの出現リング */
export const SPAWN_R_MIN = 960;
export const SPAWN_R_MAX = 1060;
/** 建設できる範囲 */
export const BUILD_RADIUS_BASE = 520;
/** 篝火の当たり半径 */
export const FIRE_RADIUS = 34;

export const cellIndex = (cx: number, cy: number): number => cy * GRID + cx;
export const toCell = (v: number): number => Math.floor(v / CELL);
export const cellCenter = (c: number): number => c * CELL + CELL / 2;
export const inGrid = (cx: number, cy: number): boolean => cx >= 0 && cy >= 0 && cx < GRID && cy < GRID;
