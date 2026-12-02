export const STEP = 1 / 60;

export interface LoopHandlers {
  /** 固定刻みの論理更新 */
  update(dt: number): void;
  /** 描画。alpha は前回の更新からの補間係数、frameDt は実時間の経過 */
  render(alpha: number, frameDt: number): void;
}

/** 固定刻み（60Hz）の更新＋可変フレームの描画 */
export class Loop {
  private acc = 0;
  private last = 0;
  private raf = 0;
  private running = false;
  /** 直近のFPS（表示・品質の自動調整用） */
  fps = 60;
  private fpsAcc = 0;
  private fpsFrames = 0;

  constructor(private h: LoopHandlers) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number): void => {
      if (!this.running) return;
      let frameDt = (now - this.last) / 1000;
      this.last = now;
      if (frameDt > 0.25) frameDt = 0.25; // タブ復帰などの大きな飛びを抑える
      if (frameDt < 0) frameDt = 0;
      this.acc += frameDt;
      let steps = 0;
      while (this.acc >= STEP && steps < 8) {
        this.h.update(STEP);
        this.acc -= STEP;
        steps++;
      }
      if (steps >= 8) this.acc = 0;
      this.h.render(this.acc / STEP, frameDt);

      this.fpsAcc += frameDt;
      this.fpsFrames++;
      if (this.fpsAcc >= 0.5) {
        this.fps = this.fpsFrames / this.fpsAcc;
        this.fpsAcc = 0;
        this.fpsFrames = 0;
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}
