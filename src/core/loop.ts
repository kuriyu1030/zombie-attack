export const STEP = 1 / 60;

/** 早送りのとき、1フレームの更新に使ってよい時間（ミリ秒）。重い場面では速さを少し落としてでも、コマの間隔を保つ */
const FAST_BUDGET_MS = 10;

export interface LoopHandlers {
  /** 固定刻みの論理更新 */
  update(dt: number): void;
  /** 描画。alpha は前回の更新からの補間係数、frameDt は実時間の経過 */
  render(alpha: number, frameDt: number): void;
  /** いまの速さ（1 が等速。夜の早送りで 2・4） */
  speed?(): number;
}

/** 固定刻み（60Hz）の更新＋可変フレームの描画 */
export class Loop {
  private acc = 0;
  private last = 0;
  private raf = 0;
  private running = false;
  /** 直近のFPS（表示・品質の自動調整用） */
  fps = 60;
  /** 直近の、実時間1秒あたりに進んだゲームの時間（早送りが実際に何倍で動いているか） */
  rate = 1;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private simSteps = 0;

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
      // 早送りは、刻みの長さを変えずに、1フレームで進める刻みの数を増やす（当たり判定などは等速と同じ）
      const speed = Math.max(1, this.h.speed?.() ?? 1);
      this.acc += frameDt * speed;
      const maxSteps = 8 * speed;
      const t0 = speed > 1 ? performance.now() : 0;
      let steps = 0;
      while (this.acc >= STEP && steps < maxSteps) {
        this.h.update(STEP);
        this.acc -= STEP;
        steps++;
        if (speed > 1 && performance.now() - t0 > FAST_BUDGET_MS) {
          // 間に合わなかったぶんは持ち越さない（持ち越すと、次のフレームがさらに重くなる）
          this.acc = Math.min(this.acc, STEP * 0.999);
          break;
        }
      }
      if (steps >= maxSteps) this.acc = 0;
      this.simSteps += steps;
      this.h.render(this.acc / STEP, frameDt);

      this.fpsAcc += frameDt;
      this.fpsFrames++;
      if (this.fpsAcc >= 0.5) {
        this.fps = this.fpsFrames / this.fpsAcc;
        this.rate = (this.simSteps * STEP) / this.fpsAcc;
        this.fpsAcc = 0;
        this.fpsFrames = 0;
        this.simSteps = 0;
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
