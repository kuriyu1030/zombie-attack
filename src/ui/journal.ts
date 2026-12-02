// 山の日誌: 書き込まれたときの知らせと、日誌の画面
import { audio } from '../audio/engine';
import { input } from '../core/input';
import { FEATS, type Feat } from '../game/feats';
import type { Meta } from '../game/save';
import { hidaneMark } from './camp';
import { h } from './dom';
import { btn, scrollByInput, type Screen } from './screens';

/** 画面の左下に、紙切れで知らせる */
export class FeatToasts {
  private el: HTMLElement;

  constructor(parent: HTMLElement) {
    this.el = h('div', { class: 'feat-toasts' });
    parent.append(this.el);
  }

  show(f: Feat, delay = 0): void {
    const card = h(
      'div',
      { class: 'feat-toast', style: `animation-delay:${delay}s, ${delay + 4.4}s` },
      h('div', { class: 'ft-tag', text: '日誌に書いた' }),
      h('div', { class: 'ft-title', text: f.title }),
      h('div', { class: 'ft-cond', text: f.cond }),
      h('div', { class: 'ft-reward' }, hidaneMark(f.reward)),
    );
    // 出ていく動きが終わったら外す
    card.addEventListener('animationend', (e) => {
      if (e.animationName === 'ft-out') card.remove();
    });
    this.el.append(card);
    audio.play('jot', { vol: 0.7, delay });
  }
}

const dateText = (ms: number | undefined): string => {
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

/** 見開きの日誌 */
export class JournalScreen implements Screen {
  el: HTMLElement;

  constructor(meta: Meta, onClose: () => void) {
    const done = new Set(meta.achievements);
    const entry = (f: Feat): HTMLElement => {
      const got = done.has(f.id);
      return h(
        'div',
        { class: 'jr-entry' + (got ? ' got' : '') },
        h('div', { class: 'jr-main' }, h('span', { class: 'jr-title', text: f.title }), h('span', { class: 'jr-cond', text: f.cond })),
        got ? h('span', { class: 'jr-stamp', text: '済' }) : h('span', { class: 'jr-reward' }, hidaneMark(f.reward)),
        got ? h('span', { class: 'jr-date', text: dateText(meta.featAt?.[f.id]) }) : null,
      );
    };
    const half = Math.ceil(FEATS.length / 2);
    const count = FEATS.filter((f) => done.has(f.id)).length;
    this.el = h(
      'div',
      { class: 'screen journal-screen' },
      h(
        'div',
        { class: 'journal' },
        h('div', { class: 'jr-head' }, h('div', { class: 'jr-name', text: '山の日誌' }), h('div', { class: 'jr-count', text: `${count} ／ ${FEATS.length}` })),
        h('div', { class: 'jr-pages' }, h('div', { class: 'jr-page' }, ...FEATS.slice(0, half).map(entry)), h('div', { class: 'jr-page' }, ...FEATS.slice(half).map(entry))),
        h('div', { class: 'jr-foot' }, h('span', { class: 'jr-note', text: '書き込むたびに、火種がもらえる。' }), btn('閉じる', onClose, 'menu-item primary')),
      ),
    );
  }

  update(dt = 1 / 60): void {
    if (input.keyPressed('Escape') || input.keyPressed('Backspace') || input.keyPressed('Enter')) {
      (this.el.querySelector('.jr-foot .btn') as HTMLElement | null)?.click();
      return;
    }
    // 画面が低いと下のほうが隠れるので、キーとパッドでも送れるように
    scrollByInput(this.el.querySelector('.jr-pages') as HTMLElement | null, dt);
  }
}
