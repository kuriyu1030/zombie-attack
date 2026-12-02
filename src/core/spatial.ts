export interface SpatialItem {
  x: number;
  y: number;
  r: number;
}

/** 一様グリッドの空間ハッシュ。毎ステップ作り直す前提 */
export class SpatialGrid<T extends SpatialItem> {
  private cells: T[][];
  readonly cols: number;
  readonly rows: number;

  constructor(
    readonly width: number,
    readonly height: number,
    readonly cellSize: number,
  ) {
    this.cols = Math.ceil(width / cellSize);
    this.rows = Math.ceil(height / cellSize);
    this.cells = new Array(this.cols * this.rows);
    for (let i = 0; i < this.cells.length; i++) this.cells[i] = [];
  }

  clear(): void {
    for (let i = 0; i < this.cells.length; i++) this.cells[i].length = 0;
  }

  insert(item: T): void {
    const cx = Math.floor(item.x / this.cellSize);
    const cy = Math.floor(item.y / this.cellSize);
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return;
    this.cells[cy * this.cols + cx].push(item);
  }

  /** 円の範囲に入りうる要素を out に集める（厳密判定は呼び出し側） */
  query(x: number, y: number, r: number, out: T[]): T[] {
    out.length = 0;
    const pad = 40; // 要素自身の半径ぶんの余裕
    const x0 = Math.max(0, Math.floor((x - r - pad) / this.cellSize));
    const y0 = Math.max(0, Math.floor((y - r - pad) / this.cellSize));
    const x1 = Math.min(this.cols - 1, Math.floor((x + r + pad) / this.cellSize));
    const y1 = Math.min(this.rows - 1, Math.floor((y + r + pad) / this.cellSize));
    for (let cy = y0; cy <= y1; cy++) {
      const row = cy * this.cols;
      for (let cx = x0; cx <= x1; cx++) {
        const cell = this.cells[row + cx];
        for (let i = 0; i < cell.length; i++) out.push(cell[i]);
      }
    }
    return out;
  }

  /** 線分の周囲（AABB）にある要素 */
  querySegment(x1: number, y1: number, x2: number, y2: number, pad: number, out: T[]): T[] {
    out.length = 0;
    const minX = Math.min(x1, x2) - pad - 40;
    const maxX = Math.max(x1, x2) + pad + 40;
    const minY = Math.min(y1, y2) - pad - 40;
    const maxY = Math.max(y1, y2) + pad + 40;
    const cx0 = Math.max(0, Math.floor(minX / this.cellSize));
    const cy0 = Math.max(0, Math.floor(minY / this.cellSize));
    const cx1 = Math.min(this.cols - 1, Math.floor(maxX / this.cellSize));
    const cy1 = Math.min(this.rows - 1, Math.floor(maxY / this.cellSize));
    for (let cy = cy0; cy <= cy1; cy++) {
      const row = cy * this.cols;
      for (let cx = cx0; cx <= cx1; cx++) {
        const cell = this.cells[row + cx];
        for (let i = 0; i < cell.length; i++) out.push(cell[i]);
      }
    }
    return out;
  }
}
