// ゲームパッドでメニューを動かす: 十字キー・左スティックで、その向きにいちばん近いボタンへ。A で押し、B でもどる
import { audio } from '../audio/engine';
import { input, type NavDir } from '../core/input';
import { h } from './dom';

/** 選べるもの（ボタン・カード・つまみ。ほかに data-pad を付けたもの） */
const SEL = '.btn, .card, input[type=range], [data-pad]';

const visible = (el: HTMLElement): boolean => {
  if (el.getClientRects().length === 0) return false;
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
};

const center = (r: DOMRect): { x: number; y: number } => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/** 描かれているか（画面の外でも、スクロールで隠れていてもよい） */
const rendered = (el: HTMLElement): boolean => {
  if (el.getClientRects().length === 0) return false;
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.height > 2;
};

/** いちばん近い、縦にスクロールできる箱（なければ null） */
const scrollBox = (el: HTMLElement, root: HTMLElement): HTMLElement | null => {
  for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
};

export class PadNav {
  private ring: HTMLElement;
  private cur: HTMLElement | null = null;
  private root: HTMLElement | null = null;
  /** 直前に選んでいた場所（選んでいたものが作り直されたとき、近いものを選び直す） */
  private last: { x: number; y: number } | null = null;

  constructor(parent: HTMLElement) {
    this.ring = h('div', { class: 'pad-ring' }, h('i'), h('i'), h('i'), h('i'));
    parent.append(this.ring);
  }

  /** 毎ステップ（入力を読んだ直後）。root はいま動かせる画面。パッドを使っていないときや、画面が自分で動かすときは null */
  update(root: HTMLElement | null): void {
    if (root !== this.root) {
      this.root = root;
      this.setCur(null);
      this.last = null;
    }
    if (!root || input.lastDevice !== 'pad') {
      this.setCur(null);
      this.ring.classList.remove('on');
      return;
    }
    const items = [...root.querySelectorAll<HTMLElement>(SEL)].filter(visible);
    if (items.length === 0) {
      this.setCur(null);
      this.ring.classList.remove('on');
      return;
    }
    if (!this.cur || !this.cur.isConnected || !items.includes(this.cur)) this.setCur(this.startOf(items));

    for (const d of ['up', 'down', 'left', 'right'] as NavDir[]) {
      if (!input.nav[d] || !this.cur) continue;
      // つまみは左右で値を変える
      if (this.cur instanceof HTMLInputElement && this.cur.type === 'range' && (d === 'left' || d === 'right')) {
        this.nudge(this.cur, d === 'right' ? 1 : -1);
        continue;
      }
      // スクロールする一覧の中にいるときは、まず同じ一覧の中で探す（隠れている行も、選べば見える所までスクロールする）。
      // 以前は画面に見えているものだけで探したので、一覧の下の方へ行く前に、下の「もどる」へ飛んでいた
      const box = scrollBox(this.cur, root);
      let n: HTMLElement | null = null;
      if (box) n = this.toward([...box.querySelectorAll<HTMLElement>(SEL)].filter(rendered), this.cur, d);
      if (!n) n = this.toward(items, this.cur, d);
      if (n) {
        this.setCur(n);
        audio.play('uiMove', { vol: 0.25 });
      }
    }
    if (input.padTap(0) && this.cur && !(this.cur instanceof HTMLInputElement)) this.cur.click();
    // B は Esc と同じ（各画面の「もどる」）
    if (input.padTap(1)) input.pressKey('Escape');

    if (this.cur) {
      const r = this.cur.getBoundingClientRect();
      this.last = center(r);
      const pad = 5;
      this.ring.style.transform = `translate(${Math.round(r.left - pad)}px, ${Math.round(r.top - pad)}px)`;
      this.ring.style.width = `${Math.round(r.width + pad * 2)}px`;
      this.ring.style.height = `${Math.round(r.height + pad * 2)}px`;
      this.ring.classList.add('on');
    }
  }

  private setCur(el: HTMLElement | null): void {
    if (el === this.cur) return;
    if (this.cur) this.cur.classList.remove('focus', 'pad-focus');
    this.cur = el;
    if (el) {
      el.classList.add('focus', 'pad-focus');
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  /** 最初に選ぶもの: 直前の場所にいちばん近いもの、なければ主ボタン、なければ左上 */
  private startOf(items: HTMLElement[]): HTMLElement {
    if (this.last) {
      const l = this.last;
      let best = items[0];
      let bd = Infinity;
      for (const el of items) {
        const c = center(el.getBoundingClientRect());
        const d = Math.hypot(c.x - l.x, c.y - l.y);
        if (d < bd) {
          bd = d;
          best = el;
        }
      }
      return best;
    }
    const first = items.find((el) => el.dataset.padFirst !== undefined);
    if (first) return first;
    const primary = items.find((el) => el.classList.contains('primary') && !el.classList.contains('disabled'));
    if (primary) return primary;
    return [...items].sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return Math.abs(ra.top - rb.top) > 8 ? ra.top - rb.top : ra.left - rb.left;
    })[0];
  }

  /** その向きにある、いちばん近いもの（向きに沿った距離＋横ずれを重く見る） */
  private toward(items: HTMLElement[], cur: HTMLElement, d: NavDir): HTMLElement | null {
    const a = cur.getBoundingClientRect();
    const ac = center(a);
    let best: HTMLElement | null = null;
    let bs = Infinity;
    for (const el of items) {
      if (el === cur) continue;
      const b = el.getBoundingClientRect();
      const bc = center(b);
      let main: number;
      let side: number;
      if (d === 'left' || d === 'right') {
        main = d === 'right' ? bc.x - ac.x : ac.x - bc.x;
        const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        side = overlap > 4 ? 0 : Math.abs(bc.y - ac.y);
      } else {
        main = d === 'down' ? bc.y - ac.y : ac.y - bc.y;
        const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        side = overlap > 4 ? 0 : Math.abs(bc.x - ac.x);
      }
      if (main <= 3) continue;
      const s = main + side * 2.5;
      if (s < bs) {
        bs = s;
        best = el;
      }
    }
    return best;
  }

  private nudge(inp: HTMLInputElement, dir: number): void {
    const step = Number(inp.step) || 1;
    const v = Math.min(Number(inp.max), Math.max(Number(inp.min), Number(inp.value) + step * dir));
    if (String(v) === inp.value) return;
    inp.value = String(v);
    inp.dispatchEvent(new Event('input'));
    inp.dispatchEvent(new Event('change'));
  }
}
