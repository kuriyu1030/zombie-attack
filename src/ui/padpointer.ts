// 昼の指先（ゲームパッド）: 左スティックで動かし、A で押す。地面の上なら左クリック、B は右クリックと同じ
import { audio } from '../audio/engine';
import { input } from '../core/input';
import { h } from './dom';

/** 押せるもの */
const HIT = '.btn, .start-night, [data-pad]';
/** 地面ではないところ（ここで A を押しても、地面のクリックにしない） */
const PANEL = '.forecast, .shop, .build-bar, .struct-pop, .day-money, .tool-hint, .start-night';

export interface PointerResult {
  /** 画面の端で押し続けたぶん（見回しに使う。-1..1） */
  px: number;
  py: number;
  /** 右スティックを店の一覧のスクロールに使った */
  scrolled: boolean;
}

export class PadPointer {
  x = -1;
  y = -1;
  private el: HTMLElement;
  private hover: HTMLElement | null = null;
  private held: HTMLElement | null = null;

  constructor(parent: HTMLElement) {
    this.el = h('div', { class: 'pad-pointer' });
    parent.append(this.el);
  }

  hide(): void {
    if (!this.el.classList.contains('on') && !this.hover && !this.held) return;
    this.el.classList.remove('on');
    this.setHover(null);
    this.release();
  }

  /** 昼、パッドを使っているときに毎ステップ呼ぶ */
  update(dt: number, root: HTMLElement): PointerResult {
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (this.x < 0) {
      this.x = W * 0.5;
      this.y = H * 0.56;
    }
    const vx = input.padMoveX;
    const vy = input.padMoveY;
    const mag = Math.min(1, Math.hypot(vx, vy));
    // 小さく倒すとゆっくり（細かく置ける）。ボタンの上では少し重くする
    const speed = 1150 * Math.pow(mag, 1.7) * (this.hover ? 0.6 : 1);
    if (mag > 0) {
      this.x += (vx / mag) * speed * dt;
      this.y += (vy / mag) * speed * dt;
    }
    // 十字キーは一歩ずつ
    const step = Math.max(14, Math.min(W, H) * 0.035);
    if (input.padTap(12)) this.y -= step;
    if (input.padTap(13)) this.y += step;
    if (input.padTap(14)) this.x -= step;
    if (input.padTap(15)) this.x += step;
    // 端で押し続けたら、その向きに見回す
    const res: PointerResult = { px: 0, py: 0, scrolled: false };
    const edge = 2;
    if (this.x <= edge && vx < 0) res.px = vx;
    if (this.x >= W - 1 - edge && vx > 0) res.px = vx;
    if (this.y <= edge && vy < 0) res.py = vy;
    if (this.y >= H - 1 - edge && vy > 0) res.py = vy;
    this.x = Math.max(0, Math.min(W - 1, this.x));
    this.y = Math.max(0, Math.min(H - 1, this.y));

    // マウスの位置として渡す（置く場所の影・施設を選ぶ処理はそのまま使う）
    const cr = input.element?.getBoundingClientRect();
    input.mouseX = this.x - (cr?.left ?? 0);
    input.mouseY = this.y - (cr?.top ?? 0);

    // 指先の下にあるもの
    const at = document.elementFromPoint(this.x, this.y) as HTMLElement | null;
    const inRoot = !!at && root.contains(at);
    const hit = inRoot ? (at!.closest(HIT) as HTMLElement | null) : null;
    const overPanel = inRoot && !!at!.closest(PANEL);
    this.setHover(hit);

    // 店の一覧の上では、右スティックで一覧を送る
    const list = inRoot ? (at!.closest('.shop-body') as HTMLElement | null) : null;
    if (list && Math.abs(input.padAimY) > 0.2) {
      list.scrollTop += input.padAimY * 900 * dt;
      res.scrolled = true;
    }

    if (input.padTap(0)) {
      if (hit && hit.classList.contains('start-night')) {
        hit.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        this.held = hit;
      } else if (hit) hit.click();
      else if (!overPanel) input.pressMouse(0);
    }
    if (this.held && (input.padUp(0) || !input.padHeld(0) || hit !== this.held)) this.release();
    if (input.padTap(1)) input.pressMouse(2);

    this.el.style.transform = `translate(${Math.round(this.x)}px, ${Math.round(this.y)}px)`;
    this.el.classList.add('on');
    this.el.classList.toggle('over', !!hit);
    return res;
  }

  private setHover(el: HTMLElement | null): void {
    if (el === this.hover) return;
    if (this.hover) this.hover.classList.remove('focus', 'pad-hover');
    this.hover = el;
    if (el) {
      el.classList.add('focus', 'pad-hover');
      if (!el.classList.contains('disabled')) audio.play('uiMove', { vol: 0.2 });
    }
  }

  private release(): void {
    if (!this.held) return;
    this.held.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    this.held = null;
  }
}
