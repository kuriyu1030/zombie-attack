import { clamp } from '../core/math';
import { CX, CY, PLAY_RADIUS } from '../game/constants';
import { BOSS_INFO, isBossKind } from '../game/defs';
import { WEATHER_INFO, type Director, type Weather } from '../game/director';
import { WEAPONS } from '../game/weapons';
import type { World } from '../game/world';
import { h, kanji, setStyle, setText, toggle, yen } from './dom';

const SHORT: Record<string, string> = {
  pistol: '拳銃',
  shotgun: '散弾',
  smg: '短機',
  rifle: '狙撃',
  flamer: '火炎',
  launcher: '擲弾',
  minigun: '機関',
};

function comboTier(c: number): number {
  if (c >= 100) return 4;
  if (c >= 50) return 3;
  if (c >= 25) return 2;
  if (c >= 10) return 1;
  return 0;
}

/** 夜の早送りの速さ */
export type GameSpeed = 1 | 2 | 4;
export const SPEEDS: GameSpeed[] = [1, 2, 4];

export class Hud {
  /** 速さの札を押したとき（Game が受け取る） */
  onSpeed: (v: GameSpeed) => void = () => {};
  private speedEls = new Map<GameSpeed, HTMLElement>();
  readonly root: HTMLElement;
  private fireFill: HTMLElement;
  private fireNum: HTMLElement;
  private fireBox: HTMLElement;
  private hpFill: HTMLElement;
  private hpNum: HTMLElement;
  private dashFill: HTMLElement;
  private nightLabel: HTMLElement;
  private weatherTag: HTMLElement;
  private moon: SVGCircleElement;
  private moonTrail: SVGPathElement;
  private coins: HTMLElement;
  private coinBox: HTMLElement;
  private combo: HTMLElement;
  private comboNum: HTMLElement;
  private comboMul: HTMLElement;
  private comboBar: HTMLElement;
  private wName: HTMLElement;
  private wPips: HTMLElement;
  private wAmmo: HTMLElement;
  private wMag: HTMLElement;
  private wReload: HTMLElement;
  private wList: HTMLElement;
  private grenade: HTMLElement;
  private boss: HTMLElement;
  private bossFill: HTMLElement;
  private bossLag: HTMLElement;
  private bossName: HTMLElement;
  private downed: HTMLElement;
  private downedNum: HTMLElement;
  private toasts: HTMLElement;
  private hintEl: HTMLElement;
  private center: HTMLElement;
  private mini: HTMLCanvasElement;
  private miniCtx: CanvasRenderingContext2D;
  private miniT = 0;
  private shownCoins = 0;
  private lastWeaponKey = '';
  private bossLagV = 1;
  private hintT = 0;
  private coinPulse = 0;
  private lastMoney = 0;

  constructor(parent: HTMLElement) {
    this.fireFill = h('div', { class: 'bar-fill' });
    this.fireNum = h('span', { class: 'gauge-num' });
    this.fireBox = h(
      'div',
      { class: 'gauge gauge-fire' },
      h('div', { class: 'gauge-head' }, h('span', { class: 'gauge-label', text: '篝火' }), this.fireNum),
      h('div', { class: 'bar' }, this.fireFill),
    );
    this.hpFill = h('div', { class: 'bar-fill' });
    this.hpNum = h('span', { class: 'gauge-num' });
    this.dashFill = h('div', { class: 'dash-fill' });
    const hpBox = h(
      'div',
      { class: 'gauge gauge-hp' },
      h('div', { class: 'gauge-head' }, h('span', { class: 'gauge-label', text: '体力' }), this.hpNum),
      h('div', { class: 'bar' }, this.hpFill),
      h('div', { class: 'dash' }, this.dashFill),
    );

    // 月の弧
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 220 44');
    svg.setAttribute('class', 'moon-arc');
    const arc = document.createElementNS(svgNS, 'path');
    arc.setAttribute('d', 'M10 40 Q110 -10 210 40');
    arc.setAttribute('class', 'arc');
    this.moonTrail = document.createElementNS(svgNS, 'path');
    this.moonTrail.setAttribute('class', 'arc-trail');
    this.moon = document.createElementNS(svgNS, 'circle');
    this.moon.setAttribute('r', '6.5');
    this.moon.setAttribute('class', 'moon');
    const sun = document.createElementNS(svgNS, 'circle');
    sun.setAttribute('cx', '210');
    sun.setAttribute('cy', '40');
    sun.setAttribute('r', '3');
    sun.setAttribute('class', 'dawn-dot');
    svg.append(arc, this.moonTrail, sun, this.moon);
    this.nightLabel = h('div', { class: 'night-label' });
    this.weatherTag = h('div', { class: 'night-weather' });
    // 夜の進み（月の弧）の右に、早送りの札。押し間違えて撃たないよう、札の上ではキャンバスに届かない
    const speedBox = h('div', { class: 'hud-speed' });
    for (const v of SPEEDS) {
      const el = h('div', { class: 'spd' + (v === 1 ? ' on' : ''), data: { v: String(v) } }, h('small', { text: '×' }), String(v));
      // 押した瞬間に切り替える（撃っている最中に指を伸ばしても、すぐ効くように）
      el.addEventListener('pointerdown', (e) => {
        if (e.button === 0) this.onSpeed(v);
      });
      this.speedEls.set(v, el);
      speedBox.append(el);
    }
    speedBox.append(h('kbd', { class: 'spd-key kb-only', text: 'F' }), h('kbd', { class: 'spd-key pad-only', text: 'BACK' }));
    const nightBox = h('div', { class: 'hud-night' }, this.nightLabel, svg as unknown as Node, this.weatherTag, speedBox);

    this.coins = h('span', { class: 'coin-num' });
    this.coinBox = h('div', { class: 'hud-coins' }, h('i', { class: 'coin-ico' }), this.coins);
    this.comboNum = h('span', { class: 'combo-num' });
    this.comboMul = h('span', { class: 'combo-mul' });
    this.comboBar = h('div', { class: 'combo-bar' });
    this.combo = h('div', { class: 'hud-combo' }, h('div', { class: 'combo-row' }, this.comboNum, h('span', { class: 'combo-ren', text: '連' })), this.comboMul, h('div', { class: 'combo-track' }, this.comboBar));

    this.wName = h('div', { class: 'w-name' });
    this.wPips = h('div', { class: 'w-pips' });
    this.wAmmo = h('span', { class: 'w-ammo' });
    this.wMag = h('span', { class: 'w-mag' });
    this.wReload = h('div', { class: 'w-reload' });
    this.wList = h('div', { class: 'w-list' });
    this.grenade = h('div', { class: 'w-grenade' });
    const weaponBox = h(
      'div',
      { class: 'hud-weapon' },
      this.wList,
      h('div', { class: 'w-main' }, h('div', { class: 'w-title' }, this.wName, this.wPips), h('div', { class: 'w-count' }, this.wAmmo, this.wMag), h('div', { class: 'w-reload-track' }, this.wReload)),
      this.grenade,
    );

    this.bossName = h('div', { class: 'boss-name' });
    this.bossFill = h('div', { class: 'boss-fill' });
    this.bossLag = h('div', { class: 'boss-lag' });
    this.boss = h('div', { class: 'hud-boss' }, this.bossName, h('div', { class: 'boss-bar' }, this.bossLag, this.bossFill));

    this.downedNum = h('div', { class: 'downed-num' });
    this.downed = h('div', { class: 'hud-downed' }, h('div', { class: 'downed-title', text: '気絶' }), h('div', { class: 'downed-sub', text: '篝火のそばで目を覚ます' }), this.downedNum);

    this.toasts = h('div', { class: 'hud-toasts' });
    this.hintEl = h('div', { class: 'hud-hint' });
    this.center = h('div', { class: 'hud-center' });

    this.mini = h('canvas', { class: 'hud-mini' });
    this.mini.width = 150;
    this.mini.height = 150;
    this.miniCtx = this.mini.getContext('2d')!;

    this.root = h(
      'div',
      { class: 'hud' },
      h('div', { class: 'hud-tl' }, this.fireBox, hpBox),
      nightBox,
      h('div', { class: 'hud-tr' }, this.coinBox, this.combo),
      weaponBox,
      h('div', { class: 'hud-bl' }, this.mini),
      this.boss,
      this.downed,
      this.toasts,
      this.hintEl,
      this.center,
    );
    parent.append(this.root);
  }

  show(on: boolean): void {
    toggle(this.root, 'on', on);
  }

  /** 早送りの札の印を合わせる */
  setSpeed(v: GameSpeed): void {
    for (const [k, el] of this.speedEls) toggle(el, 'on', k === v);
    toggle(this.root, 'fast', v > 1);
  }

  reset(w: World): void {
    this.shownCoins = w.money;
    this.lastMoney = w.money;
    this.lastWeaponKey = '';
    this.bossLagV = 1;
    this.center.innerHTML = '';
    this.toasts.innerHTML = '';
    this.hintEl.classList.remove('on');
  }

  update(w: World, d: Director | null, dt: number): void {
    const st = w.stats;
    const p = w.player;
    // 篝火
    const fr = w.fireRatio();
    setStyle(this.fireFill, 'width', `${(fr * 100).toFixed(1)}%`);
    setText(this.fireNum, String(Math.ceil(w.fire.hp)));
    toggle(this.fireBox, 'hit', w.fire.hitT > 0);
    toggle(this.fireBox, 'low', fr < 0.3);
    // 体力
    const hr = Math.max(0, p.hp / st.maxHp);
    setStyle(this.hpFill, 'width', `${(hr * 100).toFixed(1)}%`);
    setText(this.hpNum, String(Math.ceil(p.hp)));
    toggle(this.hpFill, 'low', hr < 0.3);
    const dashMax = 1.1 * st.dashCd * (w.charId === 'haruto' ? 0.85 : 1);
    setStyle(this.dashFill, 'width', `${((1 - Math.min(1, p.dashCd / dashMax)) * 100).toFixed(0)}%`);
    toggle(this.dashFill, 'ready', p.dashCd <= 0);

    // 夜
    setText(this.nightLabel, `第${kanji(w.night)}夜`);
    setText(this.weatherTag, w.weather !== 'clear' ? (WEATHER_INFO[w.weather as Weather]?.name ?? '') : '');
    const t = d ? d.progress : 0;
    const bx = (1 - t) * (1 - t) * 10 + 2 * (1 - t) * t * 110 + t * t * 210;
    const by = (1 - t) * (1 - t) * 40 + 2 * (1 - t) * t * -10 + t * t * 40;
    this.moon.setAttribute('cx', bx.toFixed(1));
    this.moon.setAttribute('cy', by.toFixed(1));
    // 進んだ分の弧
    const mx = (1 - t) * 10 + t * 110;
    const my = (1 - t) * 40 + t * -10;
    this.moonTrail.setAttribute('d', `M10 40 Q${mx.toFixed(1)} ${my.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`);
    toggle(this.root, 'blood', w.weather === 'bloodmoon');

    // コイン（数字は追いかけて増える）
    if (w.money > this.lastMoney) this.coinPulse = 1;
    this.lastMoney = w.money;
    const diff = w.money - this.shownCoins;
    this.shownCoins += diff * Math.min(1, dt * 14) + Math.sign(diff) * Math.min(Math.abs(diff), dt * 30);
    if (Math.abs(w.money - this.shownCoins) < 1) this.shownCoins = w.money;
    setText(this.coins, yen(this.shownCoins));
    this.coinPulse = Math.max(0, this.coinPulse - dt * 5);
    setStyle(this.coinBox, 'transform', `scale(${(1 + this.coinPulse * 0.08).toFixed(3)})`);

    // コンボ
    const c = w.combo;
    toggle(this.combo, 'on', c >= 3);
    if (c >= 3) {
      setText(this.comboNum, String(c));
      setText(this.comboMul, `×${w.comboMul().toFixed(2)}`);
      const tier = comboTier(c);
      this.combo.dataset.tier = String(tier);
      const maxT = 2 + st.comboTime;
      setStyle(this.comboBar, 'width', `${Math.max(0, (w.comboT / maxT) * 100).toFixed(0)}%`);
    }

    // 武器
    const ws = w.weapon;
    const def = WEAPONS[ws.id];
    const mag = w.magSize(ws);
    const key = `${ws.id}:${ws.level}:${w.weapons.length}:${p.weapon}`;
    if (key !== this.lastWeaponKey) {
      this.lastWeaponKey = key;
      setText(this.wName, def.name);
      this.wPips.innerHTML = '';
      for (let i = 1; i <= 5; i++) this.wPips.append(h('i', { class: i <= ws.level ? (i === 5 ? 'on awake' : 'on') : '' }));
      this.wList.innerHTML = '';
      w.weapons.forEach((x, i) => {
        this.wList.append(h('div', { class: 'w-slot' + (i === p.weapon ? ' cur' : '') }, h('b', { text: String(i + 1) }), SHORT[x.id] ?? x.id));
      });
    }
    setText(this.wAmmo, String(ws.ammo));
    setText(this.wMag, `/ ${mag}`);
    toggle(this.wAmmo, 'empty', ws.ammo === 0);
    toggle(this.wAmmo, 'low', ws.ammo > 0 && ws.ammo <= mag * 0.25);
    const rl = p.reloadT > 0 ? 1 - p.reloadT / Math.max(0.01, p.reloadDur) : 0;
    setStyle(this.wReload, 'width', `${(rl * 100).toFixed(0)}%`);
    toggle(this.wReload, 'on', p.reloadT > 0);
    if (w.unlocked.has('ab:grenade')) {
      setText(this.grenade, `手榴弾 ${p.grenades}`);
      toggle(this.grenade, 'none', p.grenades <= 0);
      toggle(this.grenade, 'hide', false);
    } else toggle(this.grenade, 'hide', true);

    // ボス
    let boss = null;
    let cur = 0;
    let max = 0;
    for (const z of w.zombies) {
      if (z.dead || !isBossKind(z.kind)) continue;
      boss = boss ?? z;
      max = Math.max(max, z.bossMax || z.maxHp);
      // 群体は「分かれるまでの残り＋分かれた後の分」を一本のバーで見せる
      cur += z.kind === 'guntai' ? z.hp - z.maxHp * 0.5 + (z.bossMax - z.maxHp * 0.5) : z.hp;
    }
    toggle(this.boss, 'on', !!boss);
    if (boss) {
      setText(this.bossName, BOSS_INFO[boss.kind]?.name ?? boss.def.name);
      const r = clamp(cur / (max || 1), 0, 1);
      setStyle(this.bossFill, 'width', `${(r * 100).toFixed(2)}%`);
      this.bossLagV = Math.max(r, this.bossLagV - dt * 0.25);
      setStyle(this.bossLag, 'width', `${(this.bossLagV * 100).toFixed(2)}%`);
      toggle(this.boss, 'enraged', r < 0.45);
    } else this.bossLagV = 1;

    // 気絶
    toggle(this.downed, 'on', p.downed);
    if (p.downed) setText(this.downedNum, Math.ceil(p.downT).toString());

    this.tickHint(dt);

    // ミニマップ
    this.miniT -= dt;
    if (this.miniT <= 0) {
      this.miniT = 1 / 12;
      this.drawMini(w);
    }
  }

  private drawMini(w: World): void {
    const c = this.miniCtx;
    const S = 150;
    const R = 70;
    const k = R / (PLAY_RADIUS + 40);
    c.clearRect(0, 0, S, S);
    c.save();
    c.translate(S / 2, S / 2);
    c.beginPath();
    c.arc(0, 0, R, 0, Math.PI * 2);
    c.fillStyle = 'rgba(10,12,16,0.72)';
    c.fill();
    c.clip();
    // 建設範囲
    c.strokeStyle = 'rgba(233,225,207,0.12)';
    c.lineWidth = 1;
    c.beginPath();
    c.arc(0, 0, w.buildRadius * k, 0, Math.PI * 2);
    c.stroke();
    // 施設
    c.fillStyle = 'rgba(233,225,207,0.55)';
    for (const s of w.structs) c.fillRect((s.x - CX) * k - 1.5, (s.y - CY) * k - 1.5, 3, 3);
    // 敵
    for (const z of w.zombies) {
      if (z.dead) continue;
      const x = (z.x - CX) * k;
      const y = (z.y - CY) * k;
      if (isBossKind(z.kind)) {
        c.fillStyle = '#ff3a2a';
        c.beginPath();
        c.arc(x, y, z.kind === 'bunshin' ? 3.5 : 5, 0, Math.PI * 2);
        c.fill();
      } else if (z.kind === 'golden') {
        c.fillStyle = '#ffd56a';
        c.fillRect(x - 2, y - 2, 4, 4);
      } else {
        c.fillStyle = z.elite ? '#ff9a5a' : '#c8413a';
        c.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    // 篝火
    c.fillStyle = '#ff9a3c';
    c.beginPath();
    c.arc(0, 0, 4, 0, Math.PI * 2);
    c.fill();
    // プレイヤー
    const p = w.player;
    c.save();
    c.translate((p.x - CX) * k, (p.y - CY) * k);
    c.rotate(p.angle);
    c.fillStyle = '#e9e1cf';
    c.beginPath();
    c.moveTo(5, 0);
    c.lineTo(-3.5, -3.2);
    c.lineTo(-3.5, 3.2);
    c.closePath();
    c.fill();
    c.restore();
    c.restore();
    c.strokeStyle = 'rgba(233,225,207,0.25)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(S / 2, S / 2, R, 0, Math.PI * 2);
    c.stroke();
  }

  /** 画面中央の大きな文字 */
  banner(big: string, small = '', kind: 'night' | 'dawn' | 'warn' | 'boss' | 'end' | 'info' = 'info', dur = 2.4): void {
    const el = h('div', { class: `banner banner-${kind}`, style: `--dur:${dur}s` }, h('div', { class: 'banner-big', text: big }), small ? h('div', { class: 'banner-small', text: small }) : null);
    this.center.append(el);
    window.setTimeout(() => el.remove(), dur * 1000 + 100);
  }

  bossIntro(name: string, title: string): void {
    const el = h(
      'div',
      { class: 'boss-intro' },
      h('div', { class: 'boss-intro-title', text: title }),
      h('div', { class: 'boss-intro-name', text: name }),
      h('div', { class: 'boss-intro-rule' }),
    );
    this.center.append(el);
    window.setTimeout(() => el.remove(), 3600);
  }

  toast(text: string, kind: 'gold' | 'warn' | 'info' = 'info'): void {
    const el = h('div', { class: `toast toast-${kind}`, text });
    this.toasts.append(el);
    while (this.toasts.children.length > 4) this.toasts.firstElementChild?.remove();
    window.setTimeout(() => el.remove(), 3200);
  }

  hint(text: string, dur = 7): void {
    this.hintEl.textContent = text;
    this.hintEl.classList.remove('on');
    void this.hintEl.offsetWidth;
    this.hintEl.classList.add('on');
    this.hintT = dur;
  }

  tickHint(dt: number): void {
    if (this.hintT > 0) {
      this.hintT -= dt;
      if (this.hintT <= 0) this.hintEl.classList.remove('on');
    }
  }

  hideHint(): void {
    this.hintT = 0;
    this.hintEl.classList.remove('on');
  }
}
