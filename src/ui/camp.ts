// 野営地の画面: 生存者を選ぶ・火種で継承を買う
import { audio } from '../audio/engine';
import type { SoundName } from '../audio/sfx';
import { input } from '../core/input';
import { DIFFICULTIES, LEGACY, LEGACY_GROUPS, SURVIVORS, buyLegacy, buySurvivor, difficultyLock, hasSurvivor, legacyLevel, type Survivor } from '../game/meta';
import type { Meta } from '../game/save';
import { makeCanvas } from '../gfx/canvas';
import { LOOKS, drawPlayerBody } from '../gfx/sprites/player';
import { btn, type Screen } from './screens';
import { h, yen } from './dom';

const ui = (name: SoundName, vol = 0.6, rate = 1): void => audio.play(name, { vol, rate });

/** 火種の小さな印 */
export function hidaneMark(n?: number): HTMLElement {
  return h('span', { class: 'hidane' }, h('i', { class: 'hidane-ico' }), n === undefined ? null : h('b', { text: yen(n) }));
}

/** 生存者の姿（真上から） */
function portrait(s: Survivor, locked: boolean): HTMLCanvasElement {
  const size = 120;
  const [c, ctx] = makeCanvas(size, size);
  ctx.translate(size / 2, size / 2 + 4);
  ctx.scale(2.6, 2.6);
  ctx.rotate(-Math.PI / 2);
  const look = LOOKS[s.id] ?? LOOKS.haruto;
  drawPlayerBody(ctx, look, { walk: 0, recoil: 0, weapon: s.weapon ?? 'pistol', spin: 0, moving: false, sitting: false, dash: 0, t: 0 });
  if (locked) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = '#16130f';
    ctx.fillRect(0, 0, size, size);
  }
  c.className = 'surv-face';
  return c;
}

export class SurvivorScreen implements Screen {
  el: HTMLElement;
  private idx: number;
  private diff: number;
  private cards: HTMLElement[] = [];
  private detail: HTMLElement;
  private diffBox: HTMLElement;
  private startBtn: HTMLElement;
  private purse: HTMLElement;

  constructor(
    private meta: Meta,
    private cb: { start: (charId: string, diff: number) => void; back: () => void },
  ) {
    this.idx = Math.max(0, SURVIVORS.findIndex((s) => s.id === meta.lastChar));
    if (!hasSurvivor(meta, SURVIVORS[this.idx].id)) this.idx = 0;
    this.diff = difficultyLock(meta, meta.lastDiff ?? 0) ? 0 : (meta.lastDiff ?? 0);
    this.detail = h('div', { class: 'surv-detail' });
    this.diffBox = h('div', { class: 'diff-row' });
    this.purse = h('div', { class: 'camp-purse' });
    this.startBtn = btn(h('span', null, '夜へ'), () => this.start(), 'next-btn surv-start');
    // パッドでは「夜へ」を最初に選んでおく
    this.startBtn.dataset.padFirst = '';
    const row = h('div', { class: 'surv-row' });
    SURVIVORS.forEach((s, i) => {
      const el = h('div', { class: 'surv', style: `--i:${i}`, attrs: { 'data-pad': '' } });
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', () => {
        if (this.idx === i) {
          // 選んだ直後の押し直し（ダブルクリック）では迎え入れない。火種を使うのは、選んでから改めて押したときだけ
          if (!hasSurvivor(this.meta, s.id) && performance.now() - this.pickAt > 450) this.tryBuy(s);
          return;
        }
        this.idx = i;
        this.pickAt = performance.now();
        ui('uiMove', 0.4);
        this.refresh();
      });
      this.cards.push(el);
      row.append(el);
    });
    this.el = h(
      'div',
      { class: 'screen camp-screen' },
      h('div', { class: 'camp-head' }, h('div', { class: 'camp-title', text: '誰が火を守る' }), this.purse),
      row,
      this.detail,
      this.diffBox,
      h('div', { class: 'camp-actions' }, btn('もどる', () => cb.back(), 'menu-item'), this.startBtn),
    );
    this.refresh();
  }

  /** 札を選んだ時刻・迎え入れた時刻（続けて押したときに、意図しない買い物や出発をしないように） */
  private pickAt = 0;
  private buyAt = 0;

  private tryBuy(s: Survivor): void {
    if (buySurvivor(this.meta, s.id)) {
      this.buyAt = performance.now();
      ui('cardRare', 0.7);
      this.onChanged();
      this.refresh();
      this.cards[this.idx].classList.add('welcome');
    } else ui('error', 0.5);
  }

  /** 保存は呼び出し側（Game）が持っているので、変更を知らせる */
  onChanged: () => void = () => {};

  private start(): void {
    const s = SURVIVORS[this.idx];
    // 「迎え入れる」の押し直しで、そのまま夜へ出ないように
    if (performance.now() - this.buyAt < 600) return;
    if (!hasSurvivor(this.meta, s.id)) {
      if (performance.now() - this.pickAt > 300) this.tryBuy(s);
      return;
    }
    ui('uiSelect', 0.8);
    this.cb.start(s.id, this.diff);
  }

  private refresh(): void {
    const m = this.meta;
    this.purse.innerHTML = '';
    this.purse.append('手元の火種 ', hidaneMark(m.hidane));
    SURVIVORS.forEach((s, i) => {
      const el = this.cards[i];
      const owned = hasSurvivor(m, s.id);
      el.innerHTML = '';
      el.className = 'surv' + (i === this.idx ? ' on' : '') + (owned ? '' : ' locked');
      el.append(
        h('div', { class: 'surv-photo' }, portrait(s, !owned)),
        h('div', { class: 'surv-name', text: s.name }),
        h('div', { class: 'surv-role', text: s.role }),
      );
      if (!owned) el.append(h('div', { class: 'surv-cost' }, hidaneMark(s.cost)));
    });
    const s = SURVIVORS[this.idx];
    const owned = hasSurvivor(m, s.id);
    this.detail.innerHTML = '';
    this.detail.append(
      h('div', { class: 'sd-head' }, h('b', { text: s.name }), h('span', { text: s.role })),
      h('ul', { class: 'sd-lines' }, ...s.lines.map((l) => h('li', { text: l }))),
      h('div', { class: 'sd-note', text: s.note }),
    );
    // 難しさ
    this.diffBox.innerHTML = '';
    for (const d of DIFFICULTIES) {
      const lock = difficultyLock(m, d.id);
      const b = btn(h('span', null, d.name, lock ? h('small', { text: lock }) : d.desc ? h('small', { text: d.desc }) : null), () => {
        if (lock) {
          ui('error', 0.4);
          return;
        }
        this.diff = d.id;
        ui('uiMove', 0.5);
        this.refresh();
      }, 'diff' + (this.diff === d.id ? ' on' : '') + (lock ? ' disabled' : ''));
      this.diffBox.append(b);
    }
    this.startBtn.innerHTML = '';
    if (owned) this.startBtn.append(h('span', { text: '夜へ' }));
    else this.startBtn.append(h('span', null, '迎え入れる', hidaneMark(s.cost)));
    this.startBtn.classList.toggle('disabled', !owned && m.hidane < s.cost);
  }

  update(): void {
    let d = 0;
    if (input.keyPressed('ArrowRight') || input.keyPressed('KeyD')) d = 1;
    if (input.keyPressed('ArrowLeft') || input.keyPressed('KeyA')) d = -1;
    if (d) {
      this.idx = (this.idx + d + SURVIVORS.length) % SURVIVORS.length;
      this.pickAt = performance.now();
      ui('uiMove', 0.35);
      this.refresh();
    }
    if (input.keyPressed('ArrowUp') || input.keyPressed('ArrowDown') || input.keyPressed('KeyW') || input.keyPressed('KeyS')) {
      const dir = input.keyPressed('ArrowUp') || input.keyPressed('KeyW') ? -1 : 1;
      let n = this.diff;
      for (let k = 0; k < DIFFICULTIES.length; k++) {
        n = (n + dir + DIFFICULTIES.length) % DIFFICULTIES.length;
        if (!difficultyLock(this.meta, n)) break;
      }
      if (n !== this.diff) {
        this.diff = n;
        ui('uiMove', 0.35);
        this.refresh();
      }
    }
    if (input.keyPressed('Enter')) this.start();
    if (input.keyPressed('Escape') || input.keyPressed('Backspace')) this.cb.back();
  }
}

export class LegacyScreen implements Screen {
  el: HTMLElement;
  private list: HTMLElement;
  private purse: HTMLElement;

  constructor(
    private meta: Meta,
    private onChanged: () => void,
    private onClose: () => void,
  ) {
    this.list = h('div', { class: 'legacy-list' });
    this.purse = h('div', { class: 'camp-purse' });
    this.el = h(
      'div',
      { class: 'screen records-screen legacy-screen' },
      h(
        'div',
        { class: 'settings-box legacy-box' },
        h('div', { class: 'legacy-head' }, h('div', { class: 'settings-title', text: '火種の継承' }), this.purse),
        h('div', { class: 'legacy-intro', text: '消えた火の残り。次の誰かに渡せる。' }),
        this.list,
        h('div', { class: 'settings-foot' }, btn('もどる', onClose, 'menu-item primary')),
      ),
    );
    this.refresh();
  }

  private refresh(): void {
    const m = this.meta;
    this.purse.innerHTML = '';
    this.purse.append('手元の火種 ', hidaneMark(m.hidane));
    // 作り直しても、見ていた所から動かないように（以前は継ぐたびに一番上へ戻っていた）
    const top = this.list.scrollTop;
    this.list.innerHTML = '';
    for (const g of LEGACY_GROUPS) {
      const items = LEGACY.filter((l) => l.group === g.id);
      const done = items.filter((l) => legacyLevel(m, l.id) >= l.max).length;
      this.list.append(h('div', { class: 'legacy-group' }, h('span', { text: g.name }), h('small', { text: `${done} / ${items.length}` })));
      for (const l of items) this.row(l);
    }
    this.list.scrollTop = top;
  }

  /** 継いだ直後（0.3秒）は次の押しを受けない（ダブルクリックで、同じ所に出る次の段まで継いでしまわないように） */
  private buyAt = 0;

  private row(l: (typeof LEGACY)[number]): void {
    const m = this.meta;
    const lv = legacyLevel(m, l.id);
    const maxed = lv >= l.max;
    const cost = maxed ? 0 : l.cost(lv);
    const pips = h('span', { class: 'pips' }, ...Array.from({ length: l.max }, (_, i) => h('i', { class: i < lv ? 'on' : '' })));
    const action = maxed
      ? h('div', { class: 'shop-max', text: '継いだ' })
      : btn(h('span', null, '継ぐ', hidaneMark(cost)), () => {
          const now = performance.now();
          if (now - this.buyAt < 300) return;
          if (buyLegacy(m, l.id)) {
            this.buyAt = now;
            ui('buy', 0.8);
            this.onChanged();
            this.refresh();
          } else ui('error', 0.4);
        }, 'shop-buy' + (m.hidane < cost ? ' disabled' : ''));
    this.list.append(h('div', { class: 'shop-row' }, h('div', { class: 'shop-info' }, h('div', { class: 'shop-name' }, l.name, l.max > 1 ? pips : null), h('div', { class: 'shop-desc', text: l.desc })), action));
  }

  update(): void {
    // 上下に続きがあるときは、一覧の端をぼかして知らせる（スクロールバーは、Mac ではふだん見えない）
    const l = this.list;
    l.classList.toggle('more-above', l.scrollTop > 2);
    l.classList.toggle('more-below', l.scrollTop + l.clientHeight < l.scrollHeight - 2);
    if (input.keyPressed('Escape') || input.keyPressed('Backspace')) this.onClose();
  }
}
