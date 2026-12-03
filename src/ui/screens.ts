import { audio } from '../audio/engine';
import { FEATS, FEAT_BY_ID } from '../game/feats';
import type { SoundName } from '../audio/sfx';
import { easeOutBack, easeOutCubic } from '../core/math';
import type { Rng } from '../core/rng';
import { input } from '../core/input';
import { CARD_BY_ID, RARITY, cardPreview, rerollCost, skipReward, type CardDef, cardGlyph } from '../game/cards';
import type { Meta, Settings } from '../game/save';
import { SYMBOLS, STRIP, TIER_NAME, chooseStop, evaluate, rollTier, type SlotOutcome, type SymId } from '../game/slot';
import type { Reward } from '../game/shop';
import type { World } from '../game/world';
import { h, kanji, setText, yen } from './dom';

export interface Screen {
  el: HTMLElement;
  /** パッドの操作を画面が自分で受ける（PadNav を使わない） */
  padSelf?: boolean;
  update?(dt: number): void;
  destroy?(): void;
}

const ui = (name: SoundName, vol = 0.6, rate = 1): void => audio.play(name, { vol, rate });

/** ボタン（フォーカスを持たない div。キー操作と二重に反応しないため） */
export function btn(label: string | Node, onClick: () => void, cls = ''): HTMLElement {
  const el = h('div', { class: 'btn ' + cls }, typeof label === 'string' ? h('span', { text: label }) : label);
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (el.classList.contains('disabled')) {
      ui('error', 0.5);
      return;
    }
    onClick();
  });
  el.addEventListener('pointerenter', () => {
    if (!el.classList.contains('disabled')) ui('uiMove', 0.25);
  });
  return el;
}

/** 上下キー（横並びなら左右も）で選べるメニュー */
class MenuNav {
  idx = 0;
  private born = performance.now();
  /**
   * @param armMs 開いてから決定を受け付けるまでの時間。前の画面で押したキーや連打が、
   *              見えていない項目を押してしまわないように
   */
  constructor(
    private items: () => HTMLElement[],
    private opts: { armMs?: number; horizontal?: boolean } = {},
  ) {
    // マウスを乗せた項目を、キーで選んでいる項目にもする（二か所が光って、Enter で別のほうが押されないように）
    for (const el of items()) {
      el.addEventListener('pointerenter', () => {
        const list = this.visible();
        const i = list.indexOf(el);
        if (i < 0) return;
        this.idx = i;
        list.forEach((e, k) => e.classList.toggle('focus', k === i));
      });
    }
  }

  private visible(): HTMLElement[] {
    return this.items().filter((e) => !e.classList.contains('disabled') && !e.classList.contains('hide'));
  }

  /** 同じ画面の中で選ぶものが入れ替わったとき: 選ぶ位置を戻し、決定を受け付けるまでの間を取り直す */
  reset(idx = 0): void {
    this.idx = idx;
    this.born = performance.now();
  }

  update(): void {
    const list = this.visible();
    if (list.length === 0) return;
    const hz = !!this.opts.horizontal;
    let moved = false;
    if (input.keyPressed('ArrowDown') || input.keyPressed('KeyS') || input.nav.down || (hz && (input.keyPressed('ArrowRight') || input.keyPressed('KeyD') || input.nav.right))) {
      this.idx = (this.idx + 1) % list.length;
      moved = true;
    }
    if (input.keyPressed('ArrowUp') || input.keyPressed('KeyW') || input.nav.up || (hz && (input.keyPressed('ArrowLeft') || input.keyPressed('KeyA') || input.nav.left))) {
      this.idx = (this.idx - 1 + list.length) % list.length;
      moved = true;
    }
    if (this.idx >= list.length) this.idx = 0;
    if (moved) ui('uiMove', 0.3);
    list.forEach((e, i) => e.classList.toggle('focus', i === this.idx));
    if (performance.now() - this.born < (this.opts.armMs ?? 200)) return;
    if (input.keyPressed('Enter') || input.keyPressed('NumpadEnter') || input.keyPressed('Space') || input.padTap(0)) list[this.idx].click();
  }
}

// =====================================================================
// タイトル
// =====================================================================

export class TitleScreen implements Screen {
  el: HTMLElement;
  padSelf = true;
  private nav: MenuNav;
  private menu: HTMLElement;
  /** 続きがあるときの「はじめから」の確かめ */
  private ask: HTMLElement | null = null;
  private askNav: MenuNav | null = null;
  /** 確かめを開いた時刻（「はじめから」のダブルクリックで、そのまま決まってしまわないように） */
  private askAt = 0;
  /** 音が鳴るまで出しておく一言 */
  private cue: HTMLElement;

  constructor(
    hasSave: { night: number } | null,
    meta: Meta,
    cb: { start: () => void; resume: () => void; legacy: () => void; records: () => void; journal: () => void; settings: () => void },
    /** 作り直したときに選んでおく項目（継ぐ画面から戻ったとき、選ぶ位置が「はじめから」へ飛ばないように） */
    focus: 'legacy' | null = null,
  ) {
    const items: HTMLElement[] = [];
    const add = (label: string, sub: string, fn: () => void, cls = ''): void => {
      const el = btn(h('span', { class: 'menu-label' }, label, sub ? h('small', { text: sub }) : null), () => {
        ui('uiSelect', 0.7);
        fn();
      }, 'menu-item ' + cls);
      items.push(el);
    };
    if (hasSave) add('つづきから', `第${kanji(hasSave.night)}夜の前から`, cb.resume, 'primary');
    // 続きがあるときは、すぐには始めず「続きが消える」ことを確かめる（消えるのは、野営地から夜へ出たとき）
    add('はじめから', '', hasSave ? () => this.openAsk() : cb.start, hasSave ? '' : 'primary');
    if (hasSave) {
      const no = btn('やめる', () => this.closeAsk(), 'menu-item primary');
      const yes = btn('はじめから', () => {
        if (performance.now() - this.askAt < 450) return;
        ui('uiSelect', 0.7);
        cb.start();
      }, 'menu-item');
      this.ask = h(
        'div',
        { class: 'title-ask hide' },
        h('div', { class: 'ask-text' }, '続きの', h('b', { text: `第${kanji(hasSave.night)}夜` }), 'は、夜へ出ると消える。'),
        h('div', { class: 'ask-sub', text: '新しく火をおこす？' }),
        h('div', { class: 'ask-menu' }, no, yes),
      );
      this.askNav = new MenuNav(() => [no, yes], { horizontal: true });
    }
    if (meta.records.runs > 0) add('火種の継承', `火種 ${yen(meta.hidane)}`, cb.legacy);
    const legacyAt = meta.records.runs > 0 ? items.length - 1 : -1;
    add('記録', '', cb.records);
    if (meta.records.runs > 0 || meta.achievements.length > 0) add('山の日誌', `${meta.achievements.filter((id) => FEAT_BY_ID.has(id)).length} ／ ${FEATS.length}`, cb.journal);
    add('設定', '', cb.settings);
    this.menu = h('div', { class: 'title-menu' }, ...items);
    this.nav = new MenuNav(() => items);
    if (focus === 'legacy' && legacyAt >= 0) this.nav.idx = legacyAt;
    const best = meta.records.bestNight;
    // パッドのボタンでは、ブラウザが音を鳴らし始めさせない
    this.cue = h('div', { class: 'sound-cue' }, h('span', { class: 'kb-only', text: 'どこかを押すと、音が鳴る。' }), h('span', { class: 'pad-only', text: '音は、一度クリックかキーを押すと鳴る。' }));
    this.el = h(
      'div',
      { class: 'screen title-screen' },
      h(
        'div',
        { class: 'title-logo' },
        h('h1', { class: 'title-main', text: 'カガリビ' }),
        h('div', { class: 'title-sub', text: '火を絶やすな。' }),
      ),
      h('div', { class: 'title-left' }, this.menu, this.ask, best > 0 ? h('div', { class: 'title-best' }, '最高 ', h('b', { text: `第${kanji(best)}夜` })) : null),
      this.cue,
      h(
        'div',
        { class: 'title-keys pad-only' },
        h('span', null, h('kbd', { text: '左スティック' }), '移動'),
        h('span', null, h('kbd', { text: '右スティック' }), '狙う'),
        h('span', null, h('kbd', { text: 'RT' }), '撃つ'),
        h('span', null, h('kbd', { text: 'LT・A' }), 'ダッシュ'),
        h('span', null, h('kbd', { text: 'X' }), '装填'),
        h('span', null, h('kbd', { text: 'Y' }), '手榴弾'),
        h('span', null, h('kbd', { text: 'LB・RB' }), '武器'),
        h('span', null, h('kbd', { text: 'START' }), '一時停止'),
      ),
      h(
        'div',
        { class: 'title-keys kb-only' },
        h('span', null, h('kbd', { text: 'WASD' }), '移動'),
        h('span', null, h('kbd', { text: 'マウス' }), '狙う・撃つ'),
        h('span', null, h('kbd', { text: 'Space' }), 'ダッシュ'),
        h('span', null, h('kbd', { text: 'R' }), '装填'),
        h('span', null, h('kbd', { text: '1〜7' }), '武器'),
        h('span', null, h('kbd', { text: 'Esc' }), '一時停止'),
      ),
    );
  }

  private openAsk(): void {
    if (!this.ask || !this.askNav) return;
    this.menu.classList.add('hide');
    this.ask.classList.remove('hide');
    this.askNav.reset(0);
    this.askAt = performance.now();
    input.consume();
  }

  private closeAsk(): void {
    if (!this.ask) return;
    ui('uiBack', 0.5);
    this.ask.classList.add('hide');
    this.menu.classList.remove('hide');
    this.nav.reset(this.nav.idx);
    input.consume();
  }

  update(): void {
    if (this.ask && !this.ask.classList.contains('hide')) {
      if (input.keyPressed('Escape') || input.keyPressed('Backspace') || input.padTap(1)) this.closeAsk();
      else this.askNav?.update();
    } else this.nav.update();
    this.cue.classList.toggle('on', !audio.running);
  }
}

// =====================================================================
// 夜明けの帳簿
// =====================================================================

export class ResultsScreen implements Screen {
  el: HTMLElement;
  padSelf = true;
  private rows: { el: HTMLElement; num: HTMLElement; target: number; fmt: (v: number) => string; sound: boolean }[] = [];
  private t = 0;
  private idx = 0;
  private rowT = 0;
  private done = false;
  private moneyEl: HTMLElement;
  private moneyFrom: number;
  private moneyTo: number;
  private moneyT = 0;
  private next: HTMLElement;
  /** 数え終わった時刻（this.t）。そのあと少しの間は、空いたところを押しても進めない（連打で読み飛ばさないように） */
  private doneAt = -1;

  constructor(
    w: World,
    rewards: Reward[],
    moneyBefore: number,
    private onNext: () => void,
    /** 夜が明けた時点の篝火の残り（0..1。夜明けの回復を足す前） */
    fireRatio = w.fireRatio(),
  ) {
    const log = w.log;
    const stat = (label: string, v: number, fmt: (v: number) => string = (x) => yen(x), plus = false): HTMLElement => {
      const num = h('span', { class: 'ledger-num' + (plus ? ' plus' : '') });
      const el = h('div', { class: 'ledger-row' + (plus ? ' reward' : '') }, h('span', { class: 'ledger-label', text: label }), h('span', { class: 'ledger-dots' }), num);
      this.rows.push({ el, num, target: v, fmt, sound: true });
      return el;
    };
    this.moneyFrom = moneyBefore;
    this.moneyTo = w.money;
    this.moneyEl = h('span', { class: 'ledger-total-num', text: yen(moneyBefore) });
    this.next = btn('次へ', () => this.finish(), 'next-btn hide');
    const fireLeft = Math.round(fireRatio * 100);
    this.el = h(
      'div',
      { class: 'screen results-screen' },
      h(
        'div',
        { class: 'ledger' },
        h('div', { class: 'ledger-head' }, h('div', { class: 'ledger-night', text: `第${kanji(w.night)}夜` }), h('div', { class: 'stamp stamp-pass' }, h('span', { text: '突破' }))),
        h('div', { class: 'ledger-rule' }),
        stat('倒した数', log.kills),
        stat('最大コンボ', log.maxCombo),
        stat('拾ったコイン', log.coins),
        stat('篝火の残り', fireLeft, (x) => `${Math.round(x)}%`),
        h('div', { class: 'ledger-rule' }),
        ...rewards.map((r) => stat(r.label, r.value, (x) => `+${yen(x)}`, true)),
        h('div', { class: 'ledger-rule double' }),
        h('div', { class: 'ledger-total' }, h('span', { text: '所持金' }), this.moneyEl),
        h('div', { class: 'ledger-note', text: w.night % 5 === 4 ? '次は血の月。何かが来る。' : rewards.length > 2 ? 'いい夜だった。' : '夜を越えた。' }),
      ),
      this.next,
    );
    for (const r of this.rows) {
      r.el.classList.add('pending');
      r.num.textContent = r.fmt(0);
    }
    // 押すと早送り。数え終わったあとは、画面のどこを押しても次へ（「次へ」が画面の外にあっても進めるように）
    this.el.addEventListener('pointerdown', () => {
      if (!this.done) this.skip();
      else if (this.t - this.doneAt > 0.5) this.finish();
    });
  }

  private skip(): void {
    if (this.done) return;
    for (const r of this.rows) {
      r.el.classList.remove('pending');
      r.num.textContent = r.fmt(r.target);
    }
    this.idx = this.rows.length;
    this.moneyT = 1;
    setText(this.moneyEl, yen(this.moneyTo));
    this.done = true;
    this.doneAt = this.t;
    this.next.classList.remove('hide');
  }

  private finished = false;

  private finish(): void {
    if (!this.done) {
      this.skip();
      return;
    }
    // 「次へ」の押下と、画面のどこかを押した扱いが重なっても、一度だけ進む
    if (this.finished) return;
    this.finished = true;
    ui('uiSelect', 0.7);
    this.onNext();
  }

  update(dt: number): void {
    this.t += dt;
    if (input.wasPressed('confirm') || input.keyPressed('Enter')) {
      if (!this.done) this.skip();
      else this.finish();
      return;
    }
    if (this.done) return;
    if (this.t < 0.7) return; // 判子が押されるのを待つ
    if (this.idx < this.rows.length) {
      const r = this.rows[this.idx];
      if (this.rowT === 0) {
        r.el.classList.remove('pending');
      }
      this.rowT += dt;
      const k = Math.min(1, this.rowT / 0.32);
      r.num.textContent = r.fmt(Math.round(r.target * easeOutCubic(k)));
      if (Math.floor(this.rowT * 30) !== Math.floor((this.rowT - dt) * 30) && k < 1 && r.target > 0) ui('tick', 0.18, 1 + k * 0.6);
      if (k >= 1) {
        this.idx++;
        this.rowT = 0;
        ui(r.el.classList.contains('reward') ? 'coin' : 'stamp', 0.4, r.el.classList.contains('reward') ? 1.2 : 1.4);
      }
      return;
    }
    this.moneyT = Math.min(1, this.moneyT + dt / 0.8);
    setText(this.moneyEl, yen(Math.round(this.moneyFrom + (this.moneyTo - this.moneyFrom) * easeOutCubic(this.moneyT))));
    if (this.moneyT >= 1) {
      this.done = true;
      this.doneAt = this.t;
      this.next.classList.remove('hide');
      ui('coinBig', 0.5);
    }
  }
}

// =====================================================================
// スロット
// =====================================================================

const CELL_H = 96;

class Reel {
  el: HTMLElement;
  strip: HTMLElement;
  pos: number;
  speed = 0;
  state: 'spin' | 'stopping' | 'stopped' = 'spin';
  from = 0;
  to = 0;
  t = 0;
  dur = 0.45;
  sym: SymId = 'atk';
  tier = 0;
  label: HTMLElement;

  constructor(i: number) {
    const L = STRIP.length;
    this.strip = h('div', { class: 'reel-strip' });
    for (let k = 3 * L - 1; k >= 0; k--) {
      const s = SYMBOLS[STRIP[k % L]];
      this.strip.append(h('div', { class: 'reel-cell' + (s.id === 'kagari' ? ' kagari' : ''), style: `--c:${s.color}` }, h('span', { text: s.glyph })));
    }
    this.label = h('div', { class: 'reel-label' });
    this.el = h('div', { class: 'reel' }, h('div', { class: 'reel-window' }, this.strip, h('div', { class: 'reel-line' })), this.label);
    this.pos = L + i * 7 + Math.random() * L * 0.5;
    this.speed = 15 + i * 1.5;
  }

  apply(): void {
    const L = STRIP.length;
    const y = -(3 * L - 2 - this.pos) * CELL_H;
    this.strip.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
  }

  update(dt: number): boolean {
    const L = STRIP.length;
    let landed = false;
    if (this.state === 'spin') {
      const before = Math.floor(this.pos);
      this.pos += this.speed * dt;
      if (Math.floor(this.pos) !== before && Math.random() < 0.5) ui('slotTick', 0.12, 1 + Math.random() * 0.1);
    } else if (this.state === 'stopping') {
      this.t += dt;
      const k = Math.min(1, this.t / this.dur);
      this.pos = this.from + (this.to - this.from) * easeOutBack(k);
      if (k >= 1) {
        this.pos = this.to;
        this.state = 'stopped';
        landed = true;
      }
    }
    while (this.pos >= 2 * L) {
      this.pos -= L;
      this.from -= L;
      this.to -= L;
    }
    this.apply();
    return landed;
  }

  stop(target: number, dur: number): void {
    const L = STRIP.length;
    this.from = this.pos;
    let to = Math.ceil(this.pos) + 1;
    while (((to % L) + L) % L !== target) to++;
    this.to = to;
    this.t = 0;
    this.dur = dur;
    this.state = 'stopping';
  }

  centerIndex(): number {
    const L = STRIP.length;
    return ((Math.ceil(this.pos) + 1) % L + L) % L;
  }
}

export class SlotScreen implements Screen {
  el: HTMLElement;
  padSelf = true;
  private reels: Reel[] = [];
  private next = 0;
  private auto = false;
  private autoT = 0;
  private outcome: SlotOutcome | null = null;
  private resultEl: HTMLElement;
  private kindEl: HTMLElement;
  private btnStop: HTMLElement;
  private btnAuto: HTMLElement;
  private btnNext: HTMLElement;
  private picks: { sym: SymId; tier: number }[] = [];
  private finished = false;
  private reach = false;
  private nextIn = -1;
  private machine: HTMLElement;

  constructor(
    private w: World,
    private rng: Rng,
    private onDone: (o: SlotOutcome) => void,
    autoDefault: boolean,
  ) {
    for (let i = 0; i < 3; i++) this.reels.push(new Reel(i));
    this.resultEl = h('div', { class: 'slot-result' });
    this.kindEl = h('div', { class: 'slot-kind' });
    this.btnStop = btn(h('span', null, '止める', h('kbd', { class: 'kb-only', text: 'Space' }), h('kbd', { class: 'pad-only', text: 'A' })), () => this.stopNext(), 'slot-stop');
    this.btnAuto = btn(h('span', null, 'おまかせ', h('kbd', { class: 'kb-only', text: 'A' }), h('kbd', { class: 'pad-only', text: 'X' })), () => this.setAuto(), 'slot-auto');
    this.btnNext = btn('次へ', () => this.finish(), 'next-btn hide');
    this.machine = h('div', { class: 'slot-machine' }, h('div', { class: 'slot-reels' }, ...this.reels.map((r) => r.el)), this.kindEl);
    this.el = h(
      'div',
      { class: 'screen slot-screen' },
      h('div', { class: 'slot-head' }, h('div', { class: 'slot-title', text: '夜明けの籤' }), h('div', { class: 'slot-hint', text: '揃えば倍。三つ揃えば三倍。' })),
      this.machine,
      this.resultEl,
      h('div', { class: 'slot-actions' }, this.btnStop, this.btnAuto, this.btnNext),
    );
    this.el.addEventListener('pointerdown', () => {
      if (this.outcome) return;
      this.stopNext();
    });
    if (autoDefault) {
      this.auto = true;
      this.btnAuto.classList.add('disabled');
    }
    for (const r of this.reels) r.apply();
  }

  private setAuto(): void {
    if (this.auto || this.outcome) return;
    this.auto = true;
    this.btnAuto.classList.add('disabled');
    ui('uiSelect', 0.5);
  }

  private stopNext(): void {
    if (this.next >= 3) return;
    const r = this.reels[this.next];
    if (r.state !== 'spin') return;
    // 前のリールが止まりきる前でも受け付ける
    const prev = this.picks.map((p) => p.sym);
    const target = chooseStop(this.rng, r.centerIndex(), prev, this.w.stats.luck);
    const dur = this.next === 2 && this.reach ? 1.1 : 0.42;
    r.stop(target, dur);
    r.sym = STRIP[target];
    r.tier = rollTier(this.rng, this.w.stats.luck);
    this.picks.push({ sym: r.sym, tier: r.tier });
    this.next++;
    ui('slotStop', 0.6, 1 + this.next * 0.05);
    if (this.next === 3) this.btnStop.classList.add('disabled');
  }

  private finish(): void {
    if (!this.outcome || this.finished) return;
    this.finished = true;
    ui('uiSelect', 0.7);
    this.onDone(this.outcome);
  }

  update(dt: number): void {
    if (this.outcome) {
      if (this.nextIn > 0) {
        this.nextIn -= dt;
        if (this.nextIn <= 0) this.btnNext.classList.remove('hide');
      }
      // 「次へ」が出るまでは決定で終わらない（止めるための連打で、結果を見ずに進まないように）
      if (this.nextIn <= 0 && (input.wasPressed('confirm') || input.keyPressed('Enter'))) this.finish();
      for (const r of this.reels) r.update(dt);
      return;
    }
    if (input.wasPressed('confirm') || input.keyPressed('Enter')) this.stopNext();
    if (input.keyPressed('KeyA') || input.padTap(2)) this.setAuto();
    if (this.auto) {
      this.autoT += dt;
      if (this.autoT > 0.5) {
        this.autoT = 0;
        this.stopNext();
      }
    }
    for (let i = 0; i < 3; i++) {
      const r = this.reels[i];
      if (r.update(dt)) {
        // 止まった
        const s = SYMBOLS[r.sym];
        r.el.classList.add('stopped');
        r.label.innerHTML = '';
        if (r.sym === 'kagari') r.label.append(h('b', { text: '篝' }));
        else r.label.append(h('span', { class: 'tier t' + r.tier, text: TIER_NAME[r.tier] }), h('b', { text: s.name }), h('em', { text: s.fmt(s.vals[r.tier]) }));
        // リーチ
        if (i === 1 && this.reels[0].sym === this.reels[1].sym && this.reels[0].state === 'stopped') {
          this.reach = true;
          this.machine.classList.add('reach');
          this.reels[2].el.classList.add('reach');
          this.reels[2].speed = 9;
          ui('reach', 0.7);
        }
        if (i === 0 && this.reels[1].state === 'stopped' && this.reels[0].sym === this.reels[1].sym) {
          // 2本目が先に止まった場合
          this.reach = true;
          this.machine.classList.add('reach');
          this.reels[2].el.classList.add('reach');
          this.reels[2].speed = 9;
          ui('reach', 0.7);
        }
      }
    }
    if (this.reels.every((r) => r.state === 'stopped')) this.reveal();
  }

  private reveal(): void {
    const o = evaluate(this.w, this.picks);
    this.outcome = o;
    this.machine.classList.remove('reach');
    const kindText = o.kind === 'jackpot' ? '大当たり' : o.kind === 'triple' ? '三つ揃い' : o.kind === 'double' ? '二つ揃い' : '';
    if (kindText) {
      this.kindEl.textContent = kindText;
      this.kindEl.className = 'slot-kind on ' + o.kind;
      this.machine.classList.add('win-' + o.kind);
      if (o.kind === 'jackpot' || o.kind === 'triple') ui('jackpot', 0.8);
      else ui('double', 0.7);
      o.reels.forEach((r, i) => {
        if (r.mult > 1) this.reels[i].el.classList.add('match');
      });
    }
    this.resultEl.innerHTML = '';
    o.lines.forEach((l, i) => {
      const row = h('div', { class: 'slot-line', style: `--c:${l.color};animation-delay:${0.08 * i + 0.15}s` }, h('span', { class: 'g', text: l.glyph }), h('span', { class: 'n', text: l.name }), h('span', { class: 'v', text: l.text }));
      this.resultEl.append(row);
    });
    this.btnStop.classList.add('hide');
    this.btnAuto.classList.add('hide');
    this.nextIn = 0.5;
  }
}

// =====================================================================
// カード
// =====================================================================

export class CardsScreen implements Screen {
  el: HTMLElement;
  private row: HTMLElement;
  private cards: CardDef[] = [];
  private els: HTMLElement[] = [];
  private t = 0;
  private flipped = 0;
  private chosen = false;
  private rerolls = 0;
  private reroll: HTMLElement;
  private skip: HTMLElement;
  private flipAt: number[] = [];
  /** 選んでから画面を閉じるまでの待ち（ゲーム内の時間で数える） */
  private pending: { card: CardDef | null; t: number } | null = null;

  constructor(
    private w: World,
    private draw: () => CardDef[],
    private onPick: (c: CardDef | null, cost: number) => void,
  ) {
    this.row = h('div', { class: 'cards-row' });
    this.reroll = btn('', () => this.doReroll(), 'card-btn');
    this.skip = btn('', () => this.doSkip(), 'card-btn');
    this.el = h(
      'div',
      { class: 'screen cards-screen' },
      h('div', { class: 'cards-title', text: '一枚、持っていけ。' }),
      this.row,
      h('div', { class: 'cards-actions' }, this.reroll, this.skip),
    );
    this.deal(this.draw());
  }

  private updateButtons(): void {
    const cost = this.rerollPrice();
    this.reroll.innerHTML = '';
    this.reroll.append(h('span', { text: '引き直す' }), h('small', { class: 'cost', text: yen(cost) }));
    this.reroll.classList.toggle('disabled', this.w.money < cost || this.chosen);
    this.skip.innerHTML = '';
    this.skip.append(h('span', { text: '見送る' }), h('small', { class: 'gain', text: `+${yen(skipReward(this.w.night))}` }));
    this.skip.classList.toggle('disabled', this.chosen);
  }

  private deal(cards: CardDef[]): void {
    this.cards = cards;
    this.row.innerHTML = '';
    this.els = [];
    this.flipped = 0;
    this.t = 0;
    this.flipAt = [];
    let at = 0.35;
    cards.forEach((c, i) => {
      const r = RARITY[c.rarity];
      const prev = cardPreview(this.w, c);
      const face = h(
        'div',
        { class: 'card-face' },
        h('div', { class: 'card-glyph', text: cardGlyph(c) }),
        h('div', { class: 'card-stamp', text: r.label }),
        h('div', { class: 'card-name', text: c.name }),
        h('div', { class: 'card-lines' }, ...c.lines.map((l) => h('div', { text: l }))),
        prev.length ? h('div', { class: 'card-prev' }, ...prev.map((p) => h('div', null, h('span', { class: 'pl', text: p.label }), h('span', { class: 'pf', text: p.from }), h('i', { text: '→' }), h('span', { class: 'pt', text: p.to })))) : null,
        c.note ? h('div', { class: 'card-note', text: c.note }) : null,
        h('div', { class: 'card-key', text: String(i + 1) }),
      );
      const back = h('div', { class: 'card-back' }, h('div', { class: 'card-back-mark' }));
      const el = h('div', { class: `card r-${c.rarity}`, style: `--rc:${r.color};--ink:${r.ink};--i:${i}` }, h('div', { class: 'card-inner' }, back, face));
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', () => this.pick(i));
      el.addEventListener('pointerenter', () => {
        if (el.classList.contains('flipped') && !this.chosen) ui('uiMove', 0.25, 1.2);
      });
      this.row.append(el);
      this.els.push(el);
      if (c.rarity === 'legend') {
        el.classList.add('legend-wait');
        at += 0.5;
      }
      this.flipAt.push(at);
      at += 0.16;
    });
    this.updateButtons();
    ui('cardFlip', 0.4, 0.8);
  }

  private doReroll(): void {
    const cost = this.rerollPrice();
    if (this.chosen || this.w.money < cost || this.flipped < this.cards.length) return;
    this.w.money -= cost;
    if (cost === 0) this.w.perks.freeUsed = this.w.night;
    this.rerolls++;
    ui('buy', 0.6);
    this.deal(this.draw());
  }

  private doSkip(): void {
    if (this.chosen) return;
    this.chosen = true;
    ui('coin', 0.6);
    this.el.classList.add('done');
    this.pending = { card: null, t: 0.35 };
  }

  private pick(i: number): void {
    if (this.chosen || i >= this.cards.length) return;
    if (!this.els[i].classList.contains('flipped')) return;
    this.chosen = true;
    const c = this.cards[i];
    this.els.forEach((e, k) => e.classList.add(k === i ? 'chosen' : 'gone'));
    ui(c.rarity === 'legend' ? 'cardLegend' : c.rarity === 'epic' ? 'cardRare' : 'uiSelect', 0.8);
    this.updateButtons();
    this.pending = { card: c, t: 0.7 };
  }

  /** 今の引き直しの値段（継承「目利きの勘」があれば毎晩一度ただ） */
  private rerollPrice(): number {
    if ((this.w.perks.freeReroll ?? 0) > 0 && this.w.perks.freeUsed !== this.w.night) return 0;
    return rerollCost(this.w.night, this.rerolls);
  }

  update(dt: number): void {
    this.t += dt;
    if (this.pending) {
      this.pending.t -= dt;
      if (this.pending.t <= 0) {
        const c = this.pending.card;
        this.pending = null;
        this.onPick(c, 0);
      }
      return;
    }
    while (this.flipped < this.cards.length && this.t >= this.flipAt[this.flipped]) {
      const el = this.els[this.flipped];
      const c = this.cards[this.flipped];
      el.classList.remove('legend-wait');
      el.classList.add('flipped');
      ui(c.rarity === 'legend' ? 'cardLegend' : c.rarity === 'epic' ? 'cardRare' : 'cardFlip', c.rarity === 'common' ? 0.45 : 0.7);
      this.flipped++;
    }
    if (this.chosen) return;
    for (let i = 0; i < this.cards.length; i++) {
      if (input.keyPressed(`Digit${i + 1}`) || input.keyPressed(`Numpad${i + 1}`)) this.pick(i);
    }
  }
}

// =====================================================================
// 一時停止・設定
// =====================================================================

export class PauseScreen implements Screen {
  el: HTMLElement;
  padSelf = true;
  private nav: MenuNav;

  constructor(cb: { resume: () => void; settings: () => void; quit: () => void }, night: number, day: boolean) {
    const items = [
      btn('つづける', cb.resume, 'menu-item primary'),
      btn('設定', cb.settings, 'menu-item'),
      day ? btn(h('span', { class: 'menu-label' }, 'タイトルへ', h('small', { text: '昼のはじめに保存済み' })), cb.quit, 'menu-item') : btn('あきらめる', cb.quit, 'menu-item danger'),
    ];
    this.nav = new MenuNav(() => items);
    this.el = h(
      'div',
      { class: 'screen pause-screen' },
      h('div', { class: 'pause-box' }, h('div', { class: 'pause-title', text: '一時停止' }), h('div', { class: 'pause-night', text: `第${kanji(night)}夜` }), h('div', { class: 'pause-menu' }, ...items)),
    );
  }

  update(): void {
    this.nav.update();
  }
}

export class SettingsScreen implements Screen {
  el: HTMLElement;

  constructor(s: Settings, onChange: (s: Settings) => void, onClose: () => void) {
    const slider = (label: string, key: 'master' | 'sfx' | 'music' | 'amb' | 'shake'): HTMLElement => {
      const val = h('span', { class: 'set-val', text: `${Math.round(s[key] * 100)}` });
      const inp = h('input', { attrs: { type: 'range', min: '0', max: '100', step: '5' } }) as HTMLInputElement;
      inp.value = String(Math.round(s[key] * 100));
      inp.addEventListener('input', () => {
        s[key] = Number(inp.value) / 100;
        val.textContent = inp.value;
        onChange(s);
      });
      inp.addEventListener('change', () => ui('uiMove', 0.5));
      inp.addEventListener('pointerdown', (e) => e.stopPropagation());
      return h('label', { class: 'set-row' }, h('span', { class: 'set-label', text: label }), inp, val);
    };
    const toggleRow = (label: string, key: 'numbers' | 'grain'): HTMLElement => {
      const el = btn(s[key] ? '入' : '切', () => {
        s[key] = !s[key];
        el.querySelector('span')!.textContent = s[key] ? '入' : '切';
        el.classList.toggle('off', !s[key]);
        ui('uiSelect', 0.5);
        onChange(s);
      }, 'set-toggle' + (s[key] ? '' : ' off'));
      return h('div', { class: 'set-row' }, h('span', { class: 'set-label', text: label }), el);
    };
    const qual = h('div', { class: 'set-choices' });
    const opts: [Settings['quality'], string][] = [
      ['auto', '自動'],
      ['high', '高'],
      ['low', '軽い'],
    ];
    const drawQ = (): void => {
      qual.innerHTML = '';
      for (const [k, label] of opts) {
        qual.append(
          btn(label, () => {
            s.quality = k;
            ui('uiSelect', 0.5);
            onChange(s);
            drawQ();
          }, 'set-choice' + (s.quality === k ? ' on' : '')),
        );
      }
    };
    drawQ();
    this.el = h(
      'div',
      { class: 'screen settings-screen' },
      h(
        'div',
        { class: 'settings-box' },
        h('div', { class: 'settings-title', text: '設定' }),
        slider('全体の音量', 'master'),
        slider('効果音', 'sfx'),
        slider('音楽', 'music'),
        slider('環境音', 'amb'),
        slider('画面の揺れ', 'shake'),
        toggleRow('ダメージの数字', 'numbers'),
        toggleRow('フィルムの粒', 'grain'),
        h('div', { class: 'set-row' }, h('span', { class: 'set-label', text: '画質' }), qual),
        h('div', { class: 'settings-foot' }, btn('もどる', onClose, 'menu-item primary')),
      ),
    );
  }

  update(): void {
    if (input.keyPressed('Escape') || input.keyPressed('Backspace')) {
      const b = this.el.querySelector('.settings-foot .btn') as HTMLElement | null;
      b?.click();
    }
  }
}

// =====================================================================
// 終わり・記録
// =====================================================================

export interface GameOverInfo {
  night: number;
  kills: number;
  maxCombo: number;
  coins: number;
  playTime: number;
  bosses: number;
  newBest: { night: boolean; kills: boolean; combo: boolean };
  hidane: number;
  /** 手元の火種（加えた後） */
  hidaneTotal: number;
}

export class GameOverScreen implements Screen {
  el: HTMLElement;
  padSelf = true;
  private nav: MenuNav;

  constructor(info: GameOverInfo, cb: { retry: () => void; title: () => void }) {
    const row = (label: string, value: string, best: boolean): HTMLElement =>
      h('div', { class: 'over-row' + (best ? ' best' : '') }, h('span', { class: 'over-label', text: label }), h('span', { class: 'over-val', text: value }), best ? h('span', { class: 'over-best', text: '更新' }) : null);
    const items = [btn('もう一度', cb.retry, 'menu-item primary'), btn('タイトルへ', cb.title, 'menu-item')];
    // ボタンが見えてくる（1.4秒後から）までは決定を受けない。横並びなので左右でも動かせる
    this.nav = new MenuNav(() => items, { armMs: 1700, horizontal: true });
    this.el = h(
      'div',
      { class: 'screen over-screen' },
      h('div', { class: 'over-title', text: '篝火が消えた。' }),
      h('div', { class: 'over-sub' }, h('b', { text: `第${kanji(info.night)}夜` }), 'で、灯りが途絶えた。'),
      h(
        'div',
        { class: 'over-list' },
        row('たどり着いた夜', `第${kanji(info.night)}夜`, info.newBest.night && info.night >= 2),
        row('倒した数', yen(info.kills), info.newBest.kills && info.kills > 0),
        row('最大コンボ', yen(info.maxCombo), info.newBest.combo && info.maxCombo >= 5),
        row('稼いだコイン', yen(info.coins), false),
        row('倒したヌシ', `${info.bosses}`, false),
        row('遊んだ時間', playTimeText(info.playTime), false),
      ),
      info.hidane > 0
        ? h('div', { class: 'over-hidane' }, h('span', { class: 'hidane' }, h('i', { class: 'hidane-ico' }), h('b', { text: `+${yen(info.hidane)}` })), h('small', { text: `火種が残った（手元 ${yen(info.hidaneTotal)}）` }))
        : null,
      h('div', { class: 'over-menu' }, ...items),
    );
  }

  update(): void {
    this.nav.update();
  }
}

/** 遊んだ時間の書き方（一時間を超えたら時間で） */
const playTimeText = (t: number): string => {
  const hrs = Math.floor(t / 3600);
  const min = Math.floor((t % 3600) / 60);
  const sec = Math.floor(t % 60);
  return hrs > 0 ? `${hrs}時間${min}分` : `${min}分${String(sec).padStart(2, '0')}秒`;
};

// =====================================================================
// 節目（ふつうの第十夜・きびしいの第十五夜を初めて越えた朝）
// =====================================================================

export class MilestoneScreen implements Screen {
  el: HTMLElement;
  padSelf = true;
  private nav: MenuNav;

  /**
   * @param opens 開いた難しさの名前
   * @param wasOpen その難しさは前から選べた（前の決まりで開いていた）
   */
  constructor(night: number, lastNight: number, opens: string, wasOpen: boolean, onNext: () => void) {
    const next = btn('つづける', onNext, 'menu-item primary');
    this.nav = new MenuNav(() => [next], { armMs: 1900 });
    const half = night * 2 === lastNight;
    this.el = h(
      'div',
      { class: 'screen ms-screen' },
      // 夜明けの風に揺れる短冊。右に夜の名、左に一行、下に朱の印
      h(
        'div',
        { class: 'ms-strip' },
        h(
          'div',
          { class: 'ms-cols' },
          h('div', { class: 'ms-night', text: `第${kanji(night)}夜` }),
          h('div', { class: 'ms-line', text: half ? `${kanji(lastNight)}夜のうち、半ばを越えた。` : `${kanji(lastNight)}夜のうち、${kanji(night)}を越えた。` }),
        ),
        h('div', { class: 'ms-seal', text: '越' }),
      ),
      h(
        'div',
        { class: 'ms-open' },
        wasOpen ? h('span', null, '次は「', h('b', { text: opens }), '」で。') : h('span', null, '難しさ「', h('b', { text: opens }), '」を選べるようになった。'),
      ),
      h('div', { class: 'ms-menu' }, next),
    );
  }

  update(): void {
    this.nav.update();
  }
}

// =====================================================================
// 踏破（ふつう・きびしいで、最後の夜を越えた朝）
// =====================================================================

export interface ClearInfo extends GameOverInfo {
  difficulty: string;
  hard: boolean;
  /** 火種のうち、踏破の分 */
  bonus: number;
}

export class ClearScreen implements Screen {
  el: HTMLElement;
  padSelf = true;
  private nav: MenuNav;

  constructor(info: ClearInfo, cb: { retry: () => void; title: () => void }) {
    const row = (label: string, value: string, best: boolean): HTMLElement =>
      h('div', { class: 'over-row' + (best ? ' best' : '') }, h('span', { class: 'over-label', text: label }), h('span', { class: 'over-val', text: value }), best ? h('span', { class: 'over-best', text: '更新' }) : null);
    const items = [btn('もう一度', cb.retry, 'menu-item primary'), btn('タイトルへ', cb.title, 'menu-item')];
    // 朝の光と文が出そろう（3秒ほど）までは、決定を受けない
    this.nav = new MenuNav(() => items, { armMs: 3200, horizontal: true });
    this.el = h(
      'div',
      { class: 'screen clear-screen' },
      h('div', { class: 'clear-sun' }),
      h('div', { class: 'clear-tag', text: info.difficulty }),
      h('div', { class: 'clear-title', text: info.hard ? '荒れた三十夜を越えた。' : '三十夜を越えた。' }),
      h('div', { class: 'clear-sub', text: '麓にも、煙が一筋上がっている。' }),
      h(
        'div',
        { class: 'clear-paper' },
        h('div', { class: 'clear-head', text: `${kanji(info.night)}夜の記` }),
        h('div', { class: 'clear-stamp', text: '踏破' }),
        row('越えた夜', `${kanji(info.night)}夜`, false),
        row('倒した数', yen(info.kills), info.newBest.kills && info.kills > 0),
        row('最大コンボ', yen(info.maxCombo), info.newBest.combo && info.maxCombo >= 5),
        row('稼いだコイン', yen(info.coins), false),
        row('倒したヌシ', `${info.bosses}`, false),
        row('遊んだ時間', playTimeText(info.playTime), false),
      ),
      h(
        'div',
        { class: 'over-hidane clear-hidane' },
        h('span', { class: 'hidane' }, h('i', { class: 'hidane-ico' }), h('b', { text: `+${yen(info.hidane)}` })),
        h('small', { text: `踏破の分 ${yen(info.bonus)} を含む（手元 ${yen(info.hidaneTotal)}）` }),
      ),
      h('div', { class: 'over-menu clear-menu' }, ...items),
    );
  }

  update(): void {
    this.nav.update();
  }
}

export class RecordsScreen implements Screen {
  el: HTMLElement;

  constructor(meta: Meta, onClose: () => void) {
    const r = meta.records;
    const row = (label: string, value: string): HTMLElement => h('div', { class: 'over-row' }, h('span', { class: 'over-label', text: label }), h('span', { class: 'over-val', text: value }));
    const hours = Math.floor(r.playTime / 3600);
    const mins = Math.floor((r.playTime % 3600) / 60);
    this.el = h(
      'div',
      { class: 'screen records-screen' },
      h(
        'div',
        { class: 'settings-box' },
        h('div', { class: 'settings-title', text: '記録' }),
        row('最も長く生きた夜', r.bestNight ? `第${kanji(r.bestNight)}夜` : '—'),
        row('一度の挑戦で倒した最多', yen(r.bestKills)),
        row('最大コンボ', yen(r.bestCombo)),
        row('倒した数の合計', yen(r.totalKills)),
        row('越えた夜の合計', yen(r.totalNights)),
        row('倒したヌシ', yen(r.bosses)),
        row('仕留めた金ピカ', yen(r.golden)),
        row('籤の大当たり', yen(r.jackpots)),
        row('挑んだ回数', yen(r.runs)),
        row('三十夜を越えた', r.clearNormal + r.clearHard > 0 ? `ふつう ${r.clearNormal} ／ きびしい ${r.clearHard}` : '—'),
        row('遊んだ時間', `${hours}時間${mins}分`),
        h('div', { class: 'settings-foot' }, btn('もどる', onClose, 'menu-item primary')),
      ),
    );
  }

  update(dt = 1 / 60): void {
    if (input.keyPressed('Escape') || input.keyPressed('Backspace') || input.keyPressed('Enter')) {
      (this.el.querySelector('.settings-foot .btn') as HTMLElement | null)?.click();
      return;
    }
    scrollByInput(this.el.querySelector('.settings-box') as HTMLElement | null, dt);
  }
}

/** 縦に長い一覧を、キー（上下・PageUp/Down）とパッド（スティック・十字キー）で送る。マウスのホイールはブラウザに任せる */
export function scrollByInput(el: HTMLElement | null, dt: number): void {
  if (!el || el.scrollHeight <= el.clientHeight + 1) return;
  let v = 0;
  if (input.keys.has('ArrowDown') || input.keys.has('KeyS')) v += 1;
  if (input.keys.has('ArrowUp') || input.keys.has('KeyW')) v -= 1;
  if (input.padHeld(13)) v += 1;
  if (input.padHeld(12)) v -= 1;
  v += input.padMoveY + input.padAimY;
  if (Math.abs(v) > 0.05) el.scrollTop += Math.max(-1.5, Math.min(1.5, v)) * 620 * dt;
  if (input.keyPressed('PageDown')) el.scrollTop += el.clientHeight * 0.85;
  if (input.keyPressed('PageUp')) el.scrollTop -= el.clientHeight * 0.85;
}

export { CARD_BY_ID };
