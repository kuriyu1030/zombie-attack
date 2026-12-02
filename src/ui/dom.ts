type Child = Node | string | number | null | undefined | false;

interface Attrs {
  class?: string;
  text?: string;
  html?: string;
  style?: Partial<CSSStyleDeclaration> | string;
  title?: string;
  data?: Record<string, string>;
  on?: Partial<Record<keyof HTMLElementEventMap, (e: Event) => void>>;
  attrs?: Record<string, string>;
}

/** 要素を作る小さな関数 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, a: Attrs | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (a) {
    if (a.class) el.className = a.class;
    if (a.text !== undefined) el.textContent = a.text;
    if (a.html !== undefined) el.innerHTML = a.html;
    if (a.title) el.title = a.title;
    if (typeof a.style === 'string') el.setAttribute('style', a.style);
    else if (a.style) Object.assign(el.style, a.style);
    if (a.data) for (const [k, v] of Object.entries(a.data)) el.dataset[k] = v;
    if (a.attrs) for (const [k, v] of Object.entries(a.attrs)) el.setAttribute(k, v);
    if (a.on) for (const [k, fn] of Object.entries(a.on)) if (fn) el.addEventListener(k, fn as EventListener);
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'number' ? String(c) : c);
  }
  return el;
}

/** テキストが変わったときだけ書き換える（毎フレーム呼んでも重くならないように） */
export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

export function setStyle(el: HTMLElement, prop: string, value: string): void {
  const s = el.style as unknown as Record<string, string>;
  if (s[prop] !== value) s[prop] = value;
}

export function toggle(el: HTMLElement, cls: string, on: boolean): void {
  if (el.classList.contains(cls) !== on) el.classList.toggle(cls, on);
}

export const yen = (n: number): string => Math.floor(n).toLocaleString('ja-JP');

/** 漢数字（夜の表示用） */
export function kanji(n: number): string {
  const d = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  if (n < 10) return d[n];
  if (n < 20) return '十' + (n % 10 ? d[n % 10] : '');
  if (n < 100) return d[Math.floor(n / 10)] + '十' + (n % 10 ? d[n % 10] : '');
  if (n < 1000) {
    const hd = Math.floor(n / 100);
    const rest = n % 100;
    return (hd > 1 ? d[hd] : '') + '百' + (rest ? kanji(rest) : '');
  }
  return String(n);
}

/** 押しっぱなしで確定するボタンの補助 */
export function holdButton(el: HTMLElement, dur: number, onDone: () => void): { update: (dt: number, keyHeld: boolean) => void; progress: () => number } {
  let held = false;
  let t = 0;
  let done = false;
  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    held = true;
  });
  const up = (): void => {
    held = false;
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointerleave', up);
  return {
    update(dt: number, keyHeld: boolean) {
      if (done) return;
      if (held || keyHeld) t += dt;
      else t = Math.max(0, t - dt * 3);
      el.style.setProperty('--hold', String(Math.min(1, t / dur)));
      if (t >= dur) {
        done = true;
        onDone();
      }
    },
    progress: () => Math.min(1, t / dur),
  };
}
