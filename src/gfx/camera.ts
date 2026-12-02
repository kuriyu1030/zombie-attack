import { damp, clamp } from '../core/math';

/** 見える範囲（世界単位の高さ）を固定し、ウィンドウに合わせて拡大縮小するカメラ */
export class Camera {
  x = 0;
  y = 0;
  /** CSSピクセル / 世界単位 */
  zoom = 1;
  viewH = 820;
  targetViewH = 820;
  cssW = 1280;
  cssH = 720;
  dpr = 1;

  // 揺れ（trauma 方式）
  trauma = 0;
  /** 少し前に足された揺れの量（すぐ減る） */
  private recent = 0;
  shakeScale = 1;
  private shakeT = 0;
  offX = 0;
  offY = 0;
  rot = 0;
  // 反動（撃った方向と逆に少しずれる）
  kickX = 0;
  kickY = 0;

  setScreen(cssW: number, cssH: number, dpr: number): void {
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
    this.zoom = cssH / this.viewH;
  }

  /** 揺れを足す。実際に足した量を返す */
  addTrauma(t: number): number {
    // 連射の爆発などで小さな揺れが続くときは、だんだん弱める（揺れっぱなしにしない）。
    // ボスの叩きつけのような大きな一撃は、そのまま揺らす
    const k = t >= 0.5 ? 1 : 1 / (1 + this.recent * 3);
    this.trauma = clamp(this.trauma + t * k, 0, 1);
    this.recent = Math.min(2, this.recent + t);
    return t * k;
  }

  kick(dx: number, dy: number): void {
    this.kickX += dx;
    this.kickY += dy;
  }

  follow(tx: number, ty: number, dt: number, lambda = 8): void {
    this.x = damp(this.x, tx, lambda, dt);
    this.y = damp(this.y, ty, lambda, dt);
  }

  update(dt: number): void {
    this.viewH = damp(this.viewH, this.targetViewH, 3.2, dt);
    this.zoom = this.cssH / this.viewH;
    this.shakeT += dt;
    const s = this.trauma * this.trauma * this.shakeScale;
    const t = this.shakeT * 40;
    this.offX = s * 16 * (Math.sin(t * 1.1) + Math.sin(t * 2.3 + 1.7) * 0.5);
    this.offY = s * 16 * (Math.sin(t * 1.3 + 0.5) + Math.sin(t * 2.9 + 2.3) * 0.5);
    this.rot = s * 0.025 * Math.sin(t * 0.9 + 4.1);
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    this.recent = Math.max(0, this.recent - dt * 1.5);
    this.kickX = damp(this.kickX, 0, 18, dt);
    this.kickY = damp(this.kickY, 0, 18, dt);
  }

  /** ワールド座標で描くための変換を設定 */
  apply(ctx: CanvasRenderingContext2D, k = 1): void {
    const z = this.zoom * this.dpr * k;
    const cx = this.cssW * 0.5 * this.dpr * k;
    const cy = this.cssH * 0.5 * this.dpr * k;
    const ox = this.x + this.offX / this.zoom + this.kickX;
    const oy = this.y + this.offY / this.zoom + this.kickY;
    if (this.rot !== 0) {
      const c = Math.cos(this.rot) * z;
      const s = Math.sin(this.rot) * z;
      ctx.setTransform(c, s, -s, c, cx - (c * ox - s * oy), cy - (s * ox + c * oy));
    } else {
      ctx.setTransform(z, 0, 0, z, cx - ox * z, cy - oy * z);
    }
  }

  /** 揺れを含まない純粋な中心（照準計算用） */
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: this.x + this.kickX + (sx - this.cssW * 0.5) / this.zoom,
      y: this.y + this.kickY + (sy - this.cssH * 0.5) / this.zoom,
    };
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: (wx - this.x - this.kickX) * this.zoom + this.cssW * 0.5 + this.offX,
      y: (wy - this.y - this.kickY) * this.zoom + this.cssH * 0.5 + this.offY,
    };
  }

  /** 画面に見えている世界の範囲（余白つき） */
  bounds(margin = 0): { x0: number; y0: number; x1: number; y1: number } {
    const hw = (this.cssW * 0.5) / this.zoom + margin + 40;
    const hh = (this.cssH * 0.5) / this.zoom + margin + 40;
    return { x0: this.x - hw, y0: this.y - hh, x1: this.x + hw, y1: this.y + hh };
  }
}
