import { fbm2, smoothstep, clamp01, lerp } from '../core/math';
import { CX, CY, PLAY_RADIUS, WORLD } from '../game/constants';
import type { GameMap } from '../game/map';
import { hexToRgb, makeCanvas, type Ctx, type RGB } from './canvas';

const CHUNK = 400;
const N = WORLD / CHUNK;

/** 位置からの決定的な乱数（0..1） */
function hash2(ix: number, iy: number, salt: number): number {
  let n = ix * 374761393 + iy * 668265263 + salt * 982451653;
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967295;
}

const C = (h: string): RGB => hexToRgb(h);
const GRASS_A = C('#26301d');
const GRASS_B = C('#34401f');
const GRASS_C = C('#423f22');
const DIRT_A = C('#3f3226');
const DIRT_B = C('#4d3d2b');
const ROAD = C('#56452f');
const FOREST = C('#22251a');
const ASH = C('#262220');

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return { r: lerp(a.r, b.r, t), g: lerp(a.g, b.g, t), b: lerp(a.b, b.b, t) };
}

export class Ground {
  private chunks: (HTMLCanvasElement | null)[] = new Array(N * N).fill(null);
  private roadDist: Float32Array;
  private readonly RD_STEP = 20;
  private readonly rdN = WORLD / 20;

  constructor(
    private map: GameMap,
    private scale: number,
  ) {
    // 道までの距離を粗いグリッドで前計算
    this.roadDist = new Float32Array(this.rdN * this.rdN);
    for (let j = 0; j < this.rdN; j++)
      for (let i = 0; i < this.rdN; i++) {
        this.roadDist[j * this.rdN + i] = map.distToRoad((i + 0.5) * this.RD_STEP, (j + 0.5) * this.RD_STEP);
      }
  }

  private roadDistAt(x: number, y: number): number {
    const i = Math.max(0, Math.min(this.rdN - 1, Math.floor(x / this.RD_STEP)));
    const j = Math.max(0, Math.min(this.rdN - 1, Math.floor(y / this.RD_STEP)));
    return this.roadDist[j * this.rdN + i];
  }

  /** その地点の地面の種類の重み */
  private biome(x: number, y: number): { camp: number; road: number; forest: number; ash: number; n: number } {
    const d = Math.hypot(x - CX, y - CY);
    const n = fbm2(x / 260, y / 260, 4, this.map.seed);
    const camp = smoothstep(590, 470, d + (n - 0.5) * 140);
    const road = smoothstep(52, 30, this.roadDistAt(x, y) + (n - 0.5) * 16);
    const forest = smoothstep(720, 980, d + (n - 0.5) * 200);
    const ash = smoothstep(86, 40, d + (n - 0.5) * 20);
    return { camp, road, forest, ash, n };
  }

  private baseColor(x: number, y: number): RGB {
    const b = this.biome(x, y);
    const n2 = fbm2(x / 70, y / 70, 3, this.map.seed + 7);
    let col = mixRgb(GRASS_A, GRASS_B, clamp01(b.n * 1.6 - 0.3));
    col = mixRgb(col, GRASS_C, clamp01((n2 - 0.55) * 3));
    col = mixRgb(col, FOREST, b.forest * 0.85);
    const dirt = mixRgb(DIRT_A, DIRT_B, n2);
    col = mixRgb(col, dirt, b.camp);
    col = mixRgb(col, ROAD, b.road * 0.9);
    col = mixRgb(col, ASH, b.ash);
    // 外周はさらに暗く
    const d = Math.hypot(x - CX, y - CY);
    const edge = smoothstep(PLAY_RADIUS - 120, PLAY_RADIUS + 120, d);
    col = mixRgb(col, { r: 14, g: 16, b: 12 }, edge * 0.7);
    return col;
  }

  private generate(ci: number, cj: number): HTMLCanvasElement {
    const s = this.scale;
    const [c, ctx] = makeCanvas(CHUNK * s, CHUNK * s);
    const x0 = ci * CHUNK;
    const y0 = cj * CHUNK;

    // 1) 色むら（低解像度で計算して拡大）
    const STEP = 8;
    const n = CHUNK / STEP + 1;
    const [lc, lctx] = makeCanvas(n, n);
    const img = lctx.createImageData(n, n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const col = this.baseColor(x0 + i * STEP, y0 + j * STEP);
        const k = (j * n + i) * 4;
        img.data[k] = col.r;
        img.data[k + 1] = col.g;
        img.data[k + 2] = col.b;
        img.data[k + 3] = 255;
      }
    lctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // 半セルずらして継ぎ目を合わせる
    ctx.drawImage(lc, 0, 0, n, n, -STEP * s * 0.5, -STEP * s * 0.5, n * STEP * s, n * STEP * s);

    ctx.setTransform(s, 0, 0, s, -x0 * s, -y0 * s);

    // 2) わだち（道）
    this.drawRoadRuts(ctx);

    // 3) 細部（グローバルな格子点に置くので継ぎ目が出ない）
    this.drawDetails(ctx, x0, y0);

    return c;
  }

  private drawRoadRuts(ctx: Ctx): void {
    const road = this.map.road;
    for (const off of [-15, 15]) {
      ctx.beginPath();
      for (let i = 0; i < road.length; i++) {
        const p = road[i];
        const q = road[Math.min(road.length - 1, i + 1)];
        const pr = road[Math.max(0, i - 1)];
        const dx = q.x - pr.x;
        const dy = q.y - pr.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const x = p.x + nx * off;
        const y = p.y + ny * off;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(30,22,14,0.35)';
      ctx.lineWidth = 9;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.strokeStyle = 'rgba(110,90,62,0.18)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  private drawDetails(ctx: Ctx, x0: number, y0: number): void {
    const G = 11; // 格子の間隔
    const margin = 14;
    const gi0 = Math.floor((x0 - margin) / G);
    const gj0 = Math.floor((y0 - margin) / G);
    const gi1 = Math.ceil((x0 + CHUNK + margin) / G);
    const gj1 = Math.ceil((y0 + CHUNK + margin) / G);

    // 色ごとにまとめて描く
    const grassDark = new Path2D();
    const grassMid = new Path2D();
    const grassLight = new Path2D();
    const grassDry = new Path2D();
    const pebbles: [number, number, number, number][] = [];
    const leaves: [number, number, number, number, number][] = [];
    const needles = new Path2D();
    const flowers: [number, number, number][] = [];
    const twigs = new Path2D();

    for (let gj = gj0; gj <= gj1; gj++) {
      for (let gi = gi0; gi <= gi1; gi++) {
        const h = hash2(gi, gj, 11);
        const x = (gi + hash2(gi, gj, 12)) * G;
        const y = (gj + hash2(gi, gj, 13)) * G;
        const b = this.biome(x, y);
        const grassW = (1 - b.camp) * (1 - b.road) * (1 - b.ash) * (1 - b.forest * 0.6);
        const r2 = hash2(gi, gj, 14);
        if (h < grassW * 0.85) {
          // 草むら（放射状の短い線）
          const blades = 3 + Math.floor(r2 * 4);
          const sel = hash2(gi, gj, 15);
          const p = sel < 0.35 ? grassDark : sel < 0.7 ? grassMid : sel < 0.9 ? grassLight : grassDry;
          const len = 3 + r2 * 5;
          for (let k = 0; k < blades; k++) {
            const a = -Math.PI / 2 + (hash2(gi * 7 + k, gj, 16) - 0.5) * 2.4;
            const l = len * (0.6 + hash2(gi, gj * 5 + k, 17) * 0.6);
            p.moveTo(x, y);
            p.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 1, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
          }
        } else if (h < grassW * 0.85 + (b.camp + b.road) * 0.12) {
          pebbles.push([x, y, 1 + r2 * 2.4, hash2(gi, gj, 18)]);
        } else if (h > 0.9 && b.forest > 0.2) {
          if (hash2(gi, gj, 19) < 0.5) {
            const a = r2 * Math.PI * 2;
            needles.moveTo(x, y);
            needles.lineTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
          } else {
            leaves.push([x, y, r2 * Math.PI * 2, 2 + hash2(gi, gj, 20) * 2.5, hash2(gi, gj, 21)]);
          }
        } else if (h > 0.985 && grassW > 0.6) {
          flowers.push([x, y, hash2(gi, gj, 22)]);
        } else if (h > 0.975 && b.camp > 0.5) {
          const a = r2 * Math.PI * 2;
          twigs.moveTo(x, y);
          twigs.lineTo(x + Math.cos(a) * 9, y + Math.sin(a) * 9);
          twigs.lineTo(x + Math.cos(a) * 9 + Math.cos(a + 0.7) * 4, y + Math.sin(a) * 9 + Math.sin(a + 0.7) * 4);
        }
      }
    }

    ctx.lineCap = 'round';
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = '#1b2414';
    ctx.stroke(grassDark);
    ctx.strokeStyle = '#3d4d26';
    ctx.stroke(grassMid);
    ctx.strokeStyle = '#56663a';
    ctx.stroke(grassLight);
    ctx.strokeStyle = '#6b6236';
    ctx.stroke(grassDry);

    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(92,70,42,0.8)';
    ctx.stroke(needles);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(70,52,34,0.9)';
    ctx.stroke(twigs);

    for (const [x, y, r, t] of pebbles) {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.ellipse(x + 0.6, y + 0.8, r, r * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = t < 0.5 ? '#6a6156' : t < 0.8 ? '#7d7466' : '#58504a';
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.8, t * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,240,220,0.18)';
      ctx.beginPath();
      ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const [x, y, a, r, t] of leaves) {
      ctx.fillStyle = t < 0.4 ? '#6b3f1f' : t < 0.75 ? '#7d5a26' : '#4f3a22';
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.45, a, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const [x, y, t] of flowers) {
      const col = t < 0.4 ? '#d9d2b8' : t < 0.7 ? '#d8c25a' : '#9b86c4';
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(x + (k - 1) * 3 + t * 2, y + ((k * 7) % 3) - 1, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** 見えているチャンクを描く。未生成は1フレームに最大 genBudget 個まで作る */
  draw(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, genBudget = 2): void {
    const ci0 = Math.max(0, Math.floor(x0 / CHUNK));
    const cj0 = Math.max(0, Math.floor(y0 / CHUNK));
    const ci1 = Math.min(N - 1, Math.floor(x1 / CHUNK));
    const cj1 = Math.min(N - 1, Math.floor(y1 / CHUNK));
    let budget = genBudget;
    for (let cj = cj0; cj <= cj1; cj++)
      for (let ci = ci0; ci <= ci1; ci++) {
        const k = cj * N + ci;
        let ch = this.chunks[k];
        if (!ch) {
          if (budget <= 0) {
            ctx.fillStyle = '#20281a';
            ctx.fillRect(ci * CHUNK, cj * CHUNK, CHUNK, CHUNK);
            continue;
          }
          budget--;
          ch = this.chunks[k] = this.generate(ci, cj);
        }
        // わずかに重ねて隙間を防ぐ
        ctx.drawImage(ch, ci * CHUNK - 0.25, cj * CHUNK - 0.25, CHUNK + 0.5, CHUNK + 0.5);
      }
  }

  /** 全チャンクを事前に作る（ロード時） */
  pregenerateAround(x: number, y: number, radius: number): void {
    for (let cj = 0; cj < N; cj++)
      for (let ci = 0; ci < N; ci++) {
        const cx = (ci + 0.5) * CHUNK;
        const cy = (cj + 0.5) * CHUNK;
        if (Math.hypot(cx - x, cy - y) <= radius + CHUNK) {
          const k = cj * N + ci;
          if (!this.chunks[k]) this.chunks[k] = this.generate(ci, cj);
        }
      }
  }
}

export const GROUND_CHUNK = CHUNK;
