import { GRID } from './constants';

const SQ2 = Math.SQRT2;
const NB: [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQ2],
  [1, -1, SQ2],
  [-1, 1, SQ2],
  [-1, -1, SQ2],
];

/** 最小ヒープ（index と優先度） */
class Heap {
  private idx: Int32Array;
  private pri: Float32Array;
  size = 0;
  constructor(cap: number) {
    this.idx = new Int32Array(cap);
    this.pri = new Float32Array(cap);
  }
  clear(): void {
    this.size = 0;
  }
  push(i: number, p: number): void {
    if (this.size >= this.idx.length) return;
    let k = this.size++;
    while (k > 0) {
      const parent = (k - 1) >> 1;
      if (this.pri[parent] <= p) break;
      this.idx[k] = this.idx[parent];
      this.pri[k] = this.pri[parent];
      k = parent;
    }
    this.idx[k] = i;
    this.pri[k] = p;
  }
  pop(): number {
    const top = this.idx[0];
    const li = this.idx[--this.size];
    const lp = this.pri[this.size];
    let k = 0;
    for (;;) {
      let c = 2 * k + 1;
      if (c >= this.size) break;
      if (c + 1 < this.size && this.pri[c + 1] < this.pri[c]) c++;
      if (this.pri[c] >= lp) break;
      this.idx[k] = this.idx[c];
      this.pri[k] = this.pri[c];
      k = c;
    }
    this.idx[k] = li;
    this.pri[k] = lp;
    return top;
  }
  topPri(): number {
    return this.pri[0];
  }
}

export interface FlowSource {
  idx: number;
  d0: number;
}

/**
 * 目的地からの距離場。next[i] は i から1歩進むべきセル（-1 は目的地か到達不能）
 * cost(i): セルに入るコスト（Infinity で通行不可）
 * hard(i): 角を斜めにすり抜けられない（地形・柵）
 */
export class FlowField {
  readonly dist = new Float32Array(GRID * GRID);
  readonly next = new Int32Array(GRID * GRID);
  private heap = new Heap(GRID * GRID * 8);
  private done = new Uint8Array(GRID * GRID);

  compute(sources: readonly FlowSource[], cost: (i: number) => number, hard: (i: number) => boolean, maxDist = Infinity): void {
    const n = GRID * GRID;
    this.dist.fill(Infinity);
    this.next.fill(-1);
    this.done.fill(0);
    const heap = this.heap;
    heap.clear();
    for (const s of sources) {
      if (s.d0 < this.dist[s.idx]) {
        this.dist[s.idx] = s.d0;
        heap.push(s.idx, s.d0);
      }
    }
    while (heap.size > 0) {
      const u = heap.pop();
      if (this.done[u]) continue;
      this.done[u] = 1;
      const du = this.dist[u];
      if (du > maxDist) break;
      const ux = u % GRID;
      const uy = (u / GRID) | 0;
      // v から u へ進むコスト = u に入るコスト
      const cu = cost(u);
      const enter = cu === Infinity ? Infinity : Math.max(0, cu);
      if (enter === Infinity) continue;
      for (let k = 0; k < 8; k++) {
        const [dx, dy, len] = NB[k];
        const vx = ux + dx;
        const vy = uy + dy;
        if (vx < 0 || vy < 0 || vx >= GRID || vy >= GRID) continue;
        const v = vy * GRID + vx;
        if (this.done[v]) continue;
        if (cost(v) === Infinity) continue;
        if (dx !== 0 && dy !== 0) {
          // 斜め移動は両脇が空いているときだけ
          if (hard(uy * GRID + vx) || hard(vy * GRID + ux)) continue;
        }
        const nd = du + enter * len;
        if (nd < this.dist[v]) {
          this.dist[v] = nd;
          this.next[v] = u;
          heap.push(v, nd);
        }
      }
    }
    void n;
  }
}
