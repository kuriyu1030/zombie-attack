import { audio } from '../audio/engine';
import type { SoundName } from '../audio/sfx';
import { input } from '../core/input';
import { CELL } from '../game/constants';
import { STRUCTS, STRUCT_ORDER, ZOMBIES, isBossKind, type StructId } from '../game/defs';
import { WEATHER_INFO, bossKindFor, dirName, type Forecast } from '../game/director';
import type { Structure } from '../game/entities';
import { ALL_WEAPONS, BLUEPRINTS, baseItems, blueprintCost, buyBaseItem, buyBlueprint, buyOrUpgradeWeapon, hasBlueprint, weaponOffer } from '../game/shop';
import { buildCost, refund, repair, repairAll, repairAllCost, repairCost, sell, upgrade, upgradeAll, upgradeCost, upgradePlan, type UpgradePlan } from '../game/structures';
import { WEAPONS } from '../game/weapons';
import type { World } from '../game/world';
import type { Camera } from '../gfx/camera';
import { zombieSprite } from '../gfx/sprites/zombies';
import { h, holdButton, kanji, setStyle, setText, toggle, yen } from './dom';
import { btn } from './screens';

const ui = (name: SoundName, vol = 0.6, rate = 1): void => audio.play(name, { vol, rate });

/** まとめて強化の値段: 全部上がるなら「7基 315」、足りなければ「7基のうち4基 180」 */
const planText = (p: UpgradePlan): string =>
  p.n === p.all ? `${p.all}基 ${yen(p.cost)}` : p.n > 0 ? `${p.all}基のうち${p.n}基 ${yen(p.cost)}` : `${p.all}基 ${yen(p.allCost)}`;

type Tab = 'weapon' | 'blueprint' | 'base' | 'structs';

/** パッドのボタン記号（パッドを使っているときだけ見える） */
export const padKey = (label: string, cls = ''): HTMLElement => h('kbd', { class: 'pad-key pad-only' + (cls ? ' ' + cls : ''), text: label });

export class DayUI {
  readonly root: HTMLElement;
  tool: StructId | null = null;
  selected: Structure | null = null;
  private w: World | null = null;
  private fc: Forecast | null = null;
  private forecastEl: HTMLElement;
  private moneyEl: HTMLElement;
  private buildBar: HTMLElement;
  private buildTiles = new Map<StructId, HTMLElement>();
  private repairBtn: HTMLElement;
  private shopBody: HTMLElement;
  private tabs = new Map<Tab, HTMLElement>();
  private tab: Tab = 'weapon';
  private popup: HTMLElement;
  private bpTile!: HTMLElement;
  private startBtn: HTMLElement;
  private hold: ReturnType<typeof holdButton>;
  private shownMoney = 0;
  private toolHint: HTMLElement;
  /** 選んだ施設の操作ボタン（パッドの X・Y・LT から押す） */
  private popUp: HTMLElement | null = null;
  private popRepair: HTMLElement | null = null;
  private popAll: HTMLElement | null = null;

  constructor(
    parent: HTMLElement,
    private onStartNight: () => void,
  ) {
    this.forecastEl = h('div', { class: 'forecast' });
    this.moneyEl = h('span', { class: 'coin-num' });
    this.buildBar = h('div', { class: 'build-items' });
    this.repairBtn = btn('', () => this.doRepairAll(), 'build-util');
    this.shopBody = h('div', { class: 'shop-body' });
    const tabBar = h('div', { class: 'shop-tabs' });
    for (const [k, label] of [
      ['weapon', '武器'],
      ['blueprint', '設計図'],
      ['base', '拠点'],
      ['structs', '施設'],
    ] as [Tab, string][]) {
      const t = btn(label, () => {
        this.tab = k;
        ui('uiMove', 0.4);
        this.refresh();
      }, 'shop-tab');
      this.tabs.set(k, t);
      tabBar.append(t);
    }
    this.popup = h('div', { class: 'struct-pop' });
    this.popup.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.startBtn = h('div', { class: 'start-night' }, h('div', { class: 'start-fill' }), h('span', { class: 'start-label', text: '夜を迎える' }), h('small', null, padKey('RT'), '長押し'));
    this.hold = holdButton(this.startBtn, 0.45, () => {
      ui('uiSelect', 0.8, 0.8);
      this.onStartNight();
    });
    this.toolHint = h('div', { class: 'tool-hint' });
    for (const id of STRUCT_ORDER) {
      const tile = btn(h('span'), () => this.selectTool(id), 'build-tile');
      this.buildTiles.set(id, tile);
      this.buildBar.append(tile);
    }
    this.bpTile = btn(h('span'), () => {
      this.tab = 'blueprint';
      ui('uiMove', 0.5);
      this.refresh();
    }, 'build-tile bp-tile');
    this.buildBar.append(this.bpTile);
    this.root = h(
      'div',
      { class: 'day' },
      this.forecastEl,
      h('div', { class: 'day-money' }, h('i', { class: 'coin-ico' }), this.moneyEl),
      h('div', { class: 'shop' }, tabBar, this.shopBody),
      h('div', { class: 'build-bar' }, padKey('LB', 'bb-lb'), this.buildBar, padKey('RB', 'bb-rb'), this.repairBtn),
      this.toolHint,
      this.popup,
      this.startBtn,
    );
    parent.append(this.root);
  }

  open(w: World, fc: Forecast): void {
    this.w = w;
    this.fc = fc;
    this.tool = null;
    this.selected = null;
    this.shownMoney = w.money;
    // 長押しボタンを作り直す（前の夜の状態を残さない）
    const fresh = h('div', { class: 'start-night' }, h('div', { class: 'start-fill' }), h('span', { class: 'start-label', text: '夜を迎える' }), h('small', null, padKey('RT'), '長押し'));
    this.startBtn.replaceWith(fresh);
    this.startBtn = fresh;
    this.hold = holdButton(fresh, 0.45, () => {
      ui('uiSelect', 0.8, 0.8);
      this.onStartNight();
    });
    this.buildForecast();
    this.refresh();
    toggle(this.root, 'on', true);
  }

  close(): void {
    toggle(this.root, 'on', false);
    this.tool = null;
    this.selected = null;
    this.popup.classList.remove('on');
  }

  private buildForecast(): void {
    const w = this.w!;
    const fc = this.fc!;
    const el = this.forecastEl;
    el.innerHTML = '';
    const kinds = fc.kinds.filter((k) => k !== 'golden' && !isBossKind(k));
    const kindRow = h('div', { class: 'fc-kinds' });
    for (const k of kinds) {
      const spr = zombieSprite(k, 0, 0);
      const c = h('canvas', { class: 'fc-kind-img' });
      c.width = 56;
      c.height = 56;
      const ctx = c.getContext('2d')!;
      ctx.translate(28, 28);
      ctx.rotate(-Math.PI / 2);
      const s = Math.min(54, spr.size * 0.85);
      ctx.drawImage(spr.c, -s / 2, -s / 2, s, s);
      kindRow.append(h('div', { class: 'fc-kind' + (fc.newKinds.includes(k) ? ' new' : '') }, c, h('span', { text: ZOMBIES[k].name })));
    }
    if (fc.boss) {
      // 何が来るかは影だけ見せる
      const spr = zombieSprite(fc.bossKind ?? bossKindFor(fc.night), 0, 0);
      const c = h('canvas', { class: 'fc-kind-img' });
      c.width = 56;
      c.height = 56;
      const ctx = c.getContext('2d')!;
      ctx.translate(28, 28);
      ctx.rotate(-Math.PI / 2);
      ctx.drawImage(spr.corpse, -27, -27, 54, 54);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = '#120d0c';
      ctx.fillRect(-28, -28, 56, 56);
      kindRow.append(h('div', { class: 'fc-kind boss' }, c, h('span', { text: '？？？' })));
    }
    // 方角
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '-60 -60 120 120');
    svg.setAttribute('class', 'fc-compass');
    const ring = document.createElementNS(svgNS, 'circle');
    ring.setAttribute('r', '40');
    ring.setAttribute('class', 'ring');
    svg.append(ring);
    for (const [label, x, y] of [
      ['北', 0, -52],
      ['東', 52, 0],
      ['南', 0, 52],
      ['西', -52, 0],
    ] as [string, number, number][]) {
      const t = document.createElementNS(svgNS, 'text');
      t.setAttribute('x', String(x));
      t.setAttribute('y', String(y + 4));
      t.textContent = label;
      svg.append(t);
    }
    const fire = document.createElementNS(svgNS, 'circle');
    fire.setAttribute('r', '5');
    fire.setAttribute('class', 'fire');
    svg.append(fire);
    // 風の向き（点線の矢印。吹いていく側に矢じり）
    if (fc.wind !== undefined) {
      const ca = Math.cos(fc.wind);
      const sa = Math.sin(fc.wind);
      const line = document.createElementNS(svgNS, 'line');
      line.setAttribute('x1', (-ca * 30).toFixed(1));
      line.setAttribute('y1', (-sa * 30).toFixed(1));
      line.setAttribute('x2', (ca * 24).toFixed(1));
      line.setAttribute('y2', (sa * 24).toFixed(1));
      line.setAttribute('class', 'wind');
      const head = document.createElementNS(svgNS, 'path');
      const tx = ca * 33;
      const ty = sa * 33;
      const pts = [
        [tx, ty],
        [tx - ca * 10 - sa * 6, ty - sa * 10 + ca * 6],
        [tx - ca * 10 + sa * 6, ty - sa * 10 - ca * 6],
      ];
      head.setAttribute('d', 'M' + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' L') + ' Z');
      head.setAttribute('class', 'wind-head');
      svg.append(line, head);
    }
    for (const d of fc.dirs) {
      const a = (d / 8) * Math.PI * 2;
      const g = document.createElementNS(svgNS, 'path');
      const ox = Math.cos(a);
      const oy = Math.sin(a);
      const px = -oy;
      const py = ox;
      const tip = 14;
      const base = 40;
      const pts = [
        [ox * tip, oy * tip],
        [ox * base + px * 9, oy * base + py * 9],
        [ox * (base - 6), oy * (base - 6)],
        [ox * base - px * 9, oy * base - py * 9],
      ];
      g.setAttribute('d', 'M' + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' L') + ' Z');
      g.setAttribute('class', 'arrow');
      svg.append(g);
    }
    // 天候の得なこと・損なこと
    const info = WEATHER_INFO[fc.weather];
    const effects = h(
      'div',
      { class: 'fc-effects' },
      ...info.good.map((t) => h('div', { class: 'fc-eff good' }, h('i', { text: '＋' }), t)),
      ...info.bad.map((t) => h('div', { class: 'fc-eff bad' }, h('i', { text: '－' }), t)),
    );
    // 次の血の月まで
    const left = 5 - (fc.night % 5);
    const next = fc.boss ? null : h('span', { class: 'fc-next', text: left === 1 ? '次の夜は血の月' : `血の月まで あと${kanji(left)}夜` });
    el.append(
      h('div', { class: 'fc-head' }, h('span', { class: 'fc-tag', text: '今夜の予報' }), h('span', { class: 'fc-night', text: `第${kanji(fc.night)}夜` })),
      h('div', { class: 'fc-wrow' }, h('div', { class: 'fc-weather' + (fc.boss ? ' blood' : '') }, info.name), effects),
      h('div', { class: 'fc-body' }, svg as unknown as Node, h('div', { class: 'fc-lines' }, ...fc.lines.map((l) => h('div', { text: l })))),
      kindRow,
      h('div', { class: 'fc-foot' }, h('span', { text: `${[...fc.dirs].sort((a, b) => a - b).map(dirName).join('・')} ／ 約 ${fc.count} 体` }), next),
    );
    void w;
  }

  selectTool(id: StructId | null): void {
    const w = this.w;
    if (!w) return;
    if (id && !hasBlueprint(w, id)) {
      this.tab = 'blueprint';
      ui('error', 0.4);
      this.refresh();
      return;
    }
    this.tool = this.tool === id ? null : id;
    this.selected = null;
    ui(this.tool ? 'uiSelect' : 'uiBack', 0.5);
    this.refresh();
  }

  /** 施設を順に持ち替える（パッドの LB・RB、キーの Q・E） */
  cycleTool(dir: 1 | -1): void {
    const w = this.w;
    if (!w) return;
    const owned = STRUCT_ORDER.filter((id) => hasBlueprint(w, id));
    if (owned.length === 0) return;
    const i = this.tool ? owned.indexOf(this.tool) : -1;
    const next = owned[i < 0 ? (dir > 0 ? 0 : owned.length - 1) : (i + dir + owned.length) % owned.length];
    if (next !== this.tool) this.selectTool(next);
  }

  /** パッドの X: 選んだ施設を強化する */
  padUpgrade(): void {
    if (this.selected && this.popUp) this.popUp.click();
  }

  /** パッドの Y: 選んだ施設を直す。何も選んでいなければ、まとめて直す */
  padRepair(): void {
    if (this.selected) this.popRepair?.click();
    else this.repairBtn.click();
  }

  /** パッドの LT: 選んだ施設と同じ種類をまとめて強化する。何も選んでいなければ、店の「施設」を開く */
  padUpgradeAll(): void {
    if (this.selected) {
      if (this.popAll) this.popAll.click();
      else ui('error', 0.4);
    } else if (this.tab !== 'structs') {
      this.tab = 'structs';
      ui('uiMove', 0.5);
      this.refresh();
    }
  }

  private quickAt = 0;
  private quickOf: Structure | null = null;

  /** Shift＋クリック: 小窓を開かずに一段強化する（同じ施設の二度押しは 0.25 秒あける） */
  quickUpgrade(s: Structure): void {
    const w = this.w;
    if (!w || s.dead) return;
    const now = performance.now();
    if (s === this.quickOf && now - this.quickAt < 250) return;
    this.quickOf = s;
    this.quickAt = now;
    const cost = upgradeCost(w, s);
    if (cost > 0 && upgrade(w, s)) {
      this.selected = s;
      this.tool = null;
      this.refresh();
      return;
    }
    ui('error', 0.4);
    w.juice.text(s.x, s.y - 26, cost <= 0 ? 'これ以上は上がらない' : 'コインが足りない', '#ff8a6a', 15, 0.9);
  }

  private doUpgradeAll(type: StructId | null): void {
    const w = this.w;
    if (!w) return;
    const n = upgradeAll(w, type);
    if (n > 0) this.refresh();
    else ui('error', 0.4);
  }

  select(s: Structure | null): void {
    this.selected = s;
    if (s) this.tool = null;
    this.refresh();
  }

  private doRepairAll(): void {
    const w = this.w;
    if (!w) return;
    const n = repairAll(w);
    if (n > 0) ui('build', 0.7);
    else ui('error', 0.4);
    this.refresh();
  }

  /** 値段・ボタンの状態を描き直す */
  refresh(): void {
    const w = this.w;
    if (!w) return;
    // 建設バー（設計図のある施設だけ並べる。無いものは「設計図」の札にまとめる）
    let locked = 0;
    let cheapest = Infinity;
    const many = STRUCT_ORDER.filter((id) => hasBlueprint(w, id)).length > 6;
    toggle(this.buildBar, 'many', many);
    toggle(this.root, 'many-structs', many);
    for (const id of STRUCT_ORDER) {
      const tile = this.buildTiles.get(id)!;
      const def = STRUCTS[id];
      const has = hasBlueprint(w, id);
      toggle(tile, 'hide', !has);
      if (!has) {
        locked++;
        cheapest = Math.min(cheapest, blueprintCost(id));
        continue;
      }
      const cost = buildCost(w, id);
      tile.innerHTML = '';
      tile.append(h('b', { class: 'bt-key', text: def.hotkey }), h('span', { class: 'bt-name', text: many ? (def.short ?? def.name) : def.name }), h('span', { class: 'bt-cost', text: yen(cost) }));
      toggle(tile, 'poor', w.money < cost);
      toggle(tile, 'on', this.tool === id);
    }
    this.bpTile.innerHTML = '';
    this.bpTile.append(h('span', { class: 'bt-name', text: '設計図' }), h('span', { class: 'bt-lock', text: `あと${locked}つ` }));
    toggle(this.bpTile, 'hide', locked === 0);
    toggle(this.bpTile, 'on', this.tab === 'blueprint');
    toggle(this.bpTile, 'ready', w.money >= cheapest);
    const rc = repairAllCost(w);
    this.repairBtn.innerHTML = '';
    this.repairBtn.append(h('span', null, padKey('Y'), 'まとめて直す'), h('small', { text: rc > 0 ? yen(rc) : '直すものはない' }));
    toggle(this.repairBtn, 'disabled', rc <= 0);

    // 店
    for (const [k, t] of this.tabs) toggle(t, 'on', k === this.tab);
    this.shopBody.innerHTML = '';
    if (this.tab === 'weapon') {
      for (const id of ALL_WEAPONS) {
        const o = weaponOffer(w, id);
        const def = WEAPONS[id];
        const pips = h('div', { class: 'pips' });
        for (let i = 1; i <= 5; i++) pips.append(h('i', { class: i <= o.level ? (i === 5 ? 'on awake' : 'on') : '' }));
        let action: HTMLElement;
        if (!o.owned) {
          action = btn(h('span', null, '買う', h('small', { text: yen(o.cost) })), this.once(() => this.buyWeapon(id)), 'shop-buy' + (w.money < o.cost ? ' disabled' : ''));
        } else if (o.cost <= 0) {
          action = h('div', { class: 'shop-max', text: '覚醒済み' });
        } else {
          action = btn(h('span', null, o.awakenNext ? '覚醒' : '強化', h('small', { text: yen(o.cost) })), this.once(() => this.buyWeapon(id)), 'shop-buy' + (o.awakenNext ? ' awaken' : '') + (w.money < o.cost ? ' disabled' : ''));
        }
        const sub = o.awakenNext ? `覚醒：${def.awaken.name}（${def.awaken.desc}）` : o.owned ? (o.cost > 0 ? `次：${o.note}` : `${def.awaken.name}：${def.awaken.desc}`) : def.desc;
        this.shopBody.append(
          h('div', { class: 'shop-row' + (o.owned ? ' owned' : '') }, h('div', { class: 'shop-info' }, h('div', { class: 'shop-name' }, def.name, o.owned ? pips : null), h('div', { class: 'shop-desc', text: sub })), action),
        );
      }
    } else if (this.tab === 'blueprint') {
      for (const id of BLUEPRINTS) {
        const def = STRUCTS[id];
        const has = hasBlueprint(w, id);
        const cost = blueprintCost(id);
        const action = has
          ? h('div', { class: 'shop-max', text: '持っている' })
          : btn(h('span', null, '買う', h('small', { text: yen(cost) })), this.once(() => {
              if (buyBlueprint(w, id)) {
                ui('buy', 0.8);
                this.refresh();
              } else ui('error', 0.4);
            }), 'shop-buy' + (w.money < cost ? ' disabled' : ''));
        this.shopBody.append(h('div', { class: 'shop-row' + (has ? ' owned' : '') }, h('div', { class: 'shop-info' }, h('div', { class: 'shop-name', text: def.name }), h('div', { class: 'shop-desc', text: def.desc })), action));
      }
    } else if (this.tab === 'structs') {
      const types = STRUCT_ORDER.filter((id) => w.structs.some((o) => !o.dead && o.type === id));
      if (types.length === 0) {
        this.shopBody.append(h('div', { class: 'shop-empty', text: 'まだ何も建てていない。下の棚から選んで置く。' }));
      } else {
        const all = upgradePlan(w, null);
        this.shopBody.append(this.bulkRow('すべてを一段', `低い段から一段ずつ（${all.all}基）`, all, null, ' bulk-all'));
        for (const id of types) {
          const list = w.structs.filter((o) => !o.dead && o.type === id);
          const counts = new Map<number, number>();
          for (const o of list) counts.set(o.level, (counts.get(o.level) ?? 0) + 1);
          const lvText = [...counts.entries()]
            .sort((a, b) => a[0] - b[0])
            .map(([lv, n]) => `Lv${lv}×${n}`)
            .join('　');
          this.shopBody.append(this.bulkRow(`${STRUCTS[id].name}　${list.length}基`, lvText, upgradePlan(w, id), id, ''));
        }
        this.shopBody.append(h('div', { class: 'shop-note kb-only', text: 'Shift＋クリックなら、地面の施設を小窓なしで一段強化できる。' }));
      }
    } else {
      for (const it of baseItems(w)) {
        const action = it.blocked
          ? h('div', { class: 'shop-max', text: it.blocked })
          : btn(h('span', null, '払う', h('small', { text: yen(it.cost) })), this.once(() => {
              if (buyBaseItem(w, it.id)) {
                ui(it.id === 'firewood' ? 'burn' : 'buy', 0.8);
                this.refresh();
              } else ui('error', 0.4);
            }), 'shop-buy' + (w.money < it.cost ? ' disabled' : ''));
        this.shopBody.append(
          h('div', { class: 'shop-row' }, h('div', { class: 'shop-info' }, h('div', { class: 'shop-name' }, it.name, it.stage ? h('small', { class: 'stage', text: it.stage }) : null), h('div', { class: 'shop-desc', text: it.desc })), action),
        );
      }
    }

    // 施設の操作
    this.buildPopup();
    // 道具の案内
    if (this.tool) {
      this.toolHint.innerHTML = '';
      this.toolHint.append(
        h('b', { text: STRUCTS[this.tool].name }),
        h('span', { text: STRUCTS[this.tool].desc }),
        h('small', { class: 'kb-only', text: 'クリックで置く ／ 右クリック・Esc でやめる ／ Q・E で持ち替え' }),
        h('small', { class: 'pad-only' }, padKey('A'), 'で置く ／ ', padKey('B'), 'でやめる ／ ', padKey('LB'), padKey('RB'), 'で持ち替え'),
      );
      this.toolHint.classList.add('on');
    } else this.toolHint.classList.remove('on');
  }

  /** 店の「施設」の一行: 名前・段の内訳・まとめて強化のボタン */
  private bulkRow(name: string, desc: string, plan: UpgradePlan, type: StructId | null, cls: string): HTMLElement {
    const action =
      plan.all === 0
        ? h('div', { class: 'shop-max', text: '最大' })
        : btn(h('span', null, '強化', h('small', { text: yen(plan.n > 0 ? plan.cost : plan.allCost) })), this.once(() => this.doUpgradeAll(type)), 'shop-buy' + (plan.n === 0 ? ' disabled' : ''));
    const tail = plan.all === 0 ? 'すべて最大' : plan.n === 0 ? 'コインが足りない' : plan.n < plan.all ? `いまのコインで ${plan.all}基のうち${plan.n}基まで` : '';
    return h(
      'div',
      { class: 'shop-row' + cls },
      h('div', { class: 'shop-info' }, h('div', { class: 'shop-name', text: name }), h('div', { class: 'shop-desc', text: tail ? `${desc}　${tail}` : desc })),
      action,
    );
  }

  private actAt = 0;

  /**
   * 買う・強化・直す・撤去の押し直しよけ。押して表が書き換わった直後（0.3秒）は、次の押しを受けない
   * （ダブルクリックで「買う」のあと同じ所に出る「強化」まで押してしまわないように）
   */
  private once(fn: () => void): () => void {
    return () => {
      const now = performance.now();
      if (now - this.actAt < 300) return;
      this.actAt = now;
      fn();
    };
  }

  private buyWeapon(id: (typeof ALL_WEAPONS)[number]): void {
    const w = this.w!;
    const r = buyOrUpgradeWeapon(w, id);
    if (r) {
      ui(r === 'bought' ? 'buy' : 'upgrade', 0.8);
      if (r === 'bought') w.player.weapon = w.weapons.findIndex((x) => x.id === id);
      this.refresh();
    } else ui('error', 0.4);
  }

  private buildPopup(): void {
    const w = this.w!;
    const s = this.selected;
    this.popUp = null;
    this.popRepair = null;
    this.popAll = null;
    if (!s || s.dead) {
      this.popup.classList.remove('on');
      return;
    }
    const lv = s.def.levels[s.level - 1];
    const name = lv.name ?? s.def.name;
    const up = upgradeCost(w, s);
    const rep = repairCost(w, s);
    const ref = refund(s);
    this.popup.innerHTML = '';
    this.popUp =
      up > 0
        ? btn(h('span', null, h('span', null, padKey('X'), '強化'), h('small', { text: yen(up) })), this.once(() => {
            if (upgrade(w, s)) this.refresh();
            else ui('error', 0.4);
          }), 'pop-btn' + (w.money < up ? ' disabled' : ''))
        : null;
    this.popRepair =
      rep > 0
        ? btn(h('span', null, h('span', null, padKey('Y'), s.type === 'mine' ? '仕掛け直す' : '直す'), h('small', { text: yen(rep) })), this.once(() => {
            if (repair(w, s)) this.refresh();
            else ui('error', 0.4);
          }), 'pop-btn' + (w.money < rep ? ' disabled' : ''))
        : null;
    // 同じ種類が二つ以上あれば、まとめて強化（低い段から一段ずつ、払える分だけ）
    const same = w.structs.filter((o) => !o.dead && o.type === s.type).length;
    const plan = upgradePlan(w, s.type);
    this.popAll =
      same >= 2 && plan.all > 0
        ? btn(h('span', { class: 'pop-all-in' }, h('span', null, padKey('LT'), 'まとめて強化'), h('small', { text: planText(plan) })), this.once(() => this.doUpgradeAll(s.type)), 'pop-btn pop-all' + (plan.n === 0 ? ' disabled' : ''))
        : null;
    const hpRatio = s.type === 'mine' ? (s.armed ? 1 : 0) : s.hp / s.maxHp;
    this.popup.append(
      h('div', { class: 'pop-head' }, h('b', { text: name }), h('span', { class: 'pop-lv', text: `Lv${s.level}` })),
      h('div', { class: 'pop-hp' }, h('div', { class: 'pop-hp-fill', style: `width:${(hpRatio * 100).toFixed(0)}%` })),
      h(
        'div',
        { class: 'pop-actions' },
        this.popUp ?? h('div', { class: 'pop-btn dim', text: '最大' }),
        this.popRepair,
        btn(h('span', null, '撤去', h('small', { text: `+${yen(ref)}` })), this.once(() => {
          if (s.dead) return;
          sell(w, s);
          this.selected = null;
          this.refresh();
        }), 'pop-btn sell'),
      ),
    );
    if (this.popAll) this.popup.append(h('div', { class: 'pop-all-row' }, this.popAll));
    if (s.builtToday) this.popup.append(h('div', { class: 'pop-note', text: '今日建てたものは全額もどる' }));
    this.popup.classList.add('on');
  }

  update(dt: number, cam: Camera): void {
    const w = this.w;
    if (!w) return;
    const diff = w.money - this.shownMoney;
    this.shownMoney += diff * Math.min(1, dt * 12);
    if (Math.abs(w.money - this.shownMoney) < 1) this.shownMoney = w.money;
    setText(this.moneyEl, yen(this.shownMoney));
    // Enter か、パッドの RT の長押しでも夜を迎える（A は指先のクリックに使う）
    this.hold.update(dt, input.keys.has('Enter') || input.keys.has('NumpadEnter') || input.padHeld(7));
    // 施設の操作パネルを施設の上に置く
    const s = this.selected;
    if (s && !s.dead) {
      const p = cam.worldToScreen(s.x, s.y - CELL * 0.7);
      setStyle(this.popup, 'transform', `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`);
    }
  }

  /** お金が変わったなど、外から状態が変わったとき */
  changed(): void {
    this.refresh();
  }
}
