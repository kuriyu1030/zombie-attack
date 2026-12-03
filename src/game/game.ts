import { audio } from '../audio/engine';
import { PadNav } from '../ui/padnav';
import { PadPointer } from '../ui/padpointer';
import { checkFeats, type FeatAt } from './feats';
import { FeatToasts, JournalScreen } from '../ui/journal';
import { updateWeather } from './weather';
import { botControls, botDay } from './bot';
import { music } from '../audio/music';
import { input } from '../core/input';
import { clamp, damp, smoothstep } from '../core/math';
import { fx } from '../core/rng';
import { Camera } from '../gfx/camera';
import { Decals } from '../gfx/decals';
import { Ground } from '../gfx/ground';
import { Juice } from '../gfx/juice';
import { Lighting } from '../gfx/lighting';
import { Overlay } from '../gfx/overlay';
import { PT, Particles } from '../gfx/particles';
import { Renderer } from '../gfx/render';
import { DayUI } from '../ui/day';
import { fitHeight, h, kanji } from '../ui/dom';
import { Hud, SPEEDS, type GameSpeed } from '../ui/hud';
import {
  CardsScreen,
  ClearScreen,
  GameOverScreen,
  MilestoneScreen,
  PauseScreen,
  RecordsScreen,
  ResultsScreen,
  SettingsScreen,
  SlotScreen,
  TitleScreen,
  type Screen,
} from '../ui/screens';
import { updateZombies } from './ai';
import { applyCard, drawCards, skipReward } from './cards';
import { updateAcids, updateBullets, updateGrenades } from './combat';
import { CX, CY, toCell } from './constants';
import { BOSS_INFO, BOSS_ORDER, STRUCTS, STRUCT_ORDER } from './defs';
import { Director, WEATHER_INFO, isBossNight, makeForecast, type Forecast, type Weather } from './director';
import { burnAway, updateBurning, updatePickups } from './pickups';
import { updatePlayer, type Controls } from './player';
import { clearRun, loadMeta, loadRun, loadSettings, restoreRun, saveMeta, saveRun, saveSettings, type Meta, type Settings } from './save';
import { dawnRewards } from './shop';
import { autoRepair, build, buildCost, canUse, fadeVisuals, updateStructures } from './structures';
import { WEAPONS } from './weapons';
import { World } from './world';
import { DIFFICULTIES, MILESTONES, applyRunStart, clearBonus, difficultyLock, finalNight, hidaneEarned, type Milestone } from './meta';
import { LegacyScreen, SurvivorScreen } from '../ui/camp';

/** 早送りのあいだの画面の揺れの強さ（揺れの細かさも速さの分だけ上がるので、ぶれて見えないように弱める） */
const SHAKE_AT: Record<GameSpeed, number> = { 1: 1, 2: 0.6, 4: 0.35 };
/** 早送りのあいだの効果音の大きさ（測ると平均が ×2 で約 +2dB、×4 で約 +4dB 上がるので、その分を下げる） */
const SFX_AT: Record<GameSpeed, number> = { 1: 1, 2: 0.79, 4: 0.67 };

type Mode = 'boot' | 'title' | 'night' | 'dawn' | 'milestone' | 'results' | 'slot' | 'cards' | 'day' | 'fall' | 'gameover' | 'clear';

/** パッドを使っているときの案内（無いものは HINTS と同じ） */
const PAD_HINTS: Record<string, string> = {
  move: '左スティックで動く。右スティックで狙い、RT で撃つ。',
  dash: 'LT か A でダッシュ。踏み込む一瞬は、何にも当たらない。',
  build: 'LB・RB で柵を選び、A で地面に置く。',
  bulk: '施設を選んで LT を押すと、同じ種類をまとめて強化できる。何も選ばずに LT なら、店の「施設」が開く。',
  start: '支度ができたら、RT を長押しして夜を迎える。',
  grenade: 'Y で手榴弾を投げる。',
  speed: 'BACK を押すと、夜が2倍・4倍の速さで進む。施設に任せる夜に。',
};

const HINTS: Record<string, string> = {
  move: 'WASD で動く。マウスで狙い、左クリックで撃つ。',
  dash: 'Space でダッシュ。踏み込む一瞬は、何にも当たらない。',
  fire: '篝火が消えたら終わり。火に群がる奴から倒せ。',
  build: '下の棚から柵を選び、地面をクリックして置く。',
  shop: '右の棚で武器を買い、鍛えられる。',
  start: '支度ができたら、右下の「夜を迎える」を長押し。',
  bulk: '同じ施設は、小窓の「まとめて強化」か、店の「施設」でいっぺんに上げられる。Shift＋クリックなら小窓を開かずに強化。',
  grenade: '右クリックか G で手榴弾を投げる。',
  speed: '上の「×2」「×4」か F キーで、夜を早く進められる。施設に任せる夜に。',
  'new:runner': '走る者。脆いが、速い。',
  'new:bloater': '膨れ。倒すと酸が飛び散る。火と柵から離して仕留めろ。',
  'new:spitter': '吐く者。喉が光ったら、横へ動け。',
  'new:brute': '巨漢。柵を壊しにくる。',
  'new:dog': '犬。群れで来る。足が速い。',
  'new:screamer': '叫ぶ者。叫ばれた群れは足が速くなる。先に黙らせろ。',
  'new:shield': '盾持ち。正面からの弾は盾が受ける。横から撃つか、火と爆発で。',
  'new:crawler': '這う者。柵の下をくぐってくる。',
  ...Object.fromEntries(BOSS_ORDER.map((k) => ['boss:' + k, BOSS_INFO[k]?.hint ?? ''])),
};

export class Game {
  readonly canvas: HTMLCanvasElement;
  readonly cam = new Camera();
  readonly lighting = new Lighting();
  readonly decals = new Decals(0.75);
  readonly particles: Particles;
  readonly juice: Juice;
  readonly renderer: Renderer;
  readonly overlay = new Overlay();
  readonly hud: Hud;
  readonly day: DayUI;
  private screenLayer: HTMLElement;
  private modalLayer: HTMLElement;
  private featToasts: FeatToasts;
  private padNav: PadNav;
  private padPointer: PadPointer;
  private app: HTMLElement;

  world: World;
  director: Director | null = null;
  forecast: Forecast | null = null;
  mode: Mode = 'boot';
  modeT = 0;
  private screen: Screen | null = null;
  private modal: Screen | null = null;
  paused = false;
  settings: Settings;
  meta: Meta;
  private darkTarget = 1;
  private darkSpeed = 0.8;
  private slowmo = 1;
  private pan = { x: 0, y: 0 };
  private heartbeatT = 0;
  /** 選んでいる夜の速さ（早送り）。周回の中では夜をまたいで続き、新しく始めるか続きから戻ると等速に */
  private speedSel: GameSpeed = 1;
  private hintQueue: { key: string; at: number }[] = [];
  private titleT = 0;
  private slowFrames = 0;
  private dprCap = 2;
  /** 画質「自動」で下げた解像度の上限（「低」から「自動」に戻したときは、これと端末の値から決め直す） */
  private autoCap = 2;
  /** 画質を一段下げた直後の様子見（下げても速くならなければ戻して、それ以上は下げない） */
  private perfTrial: { fps: number; cap: number; light: boolean; frames: number; kind: 'res' | 'light' } | null = null;
  /** 解像度を下げても速くならなかった（次からは光と粒子だけを試す） */
  private perfNoRes = false;
  private perfStop = false;
  /** 自動の画質で、光と粒子を軽くしたか */
  private autoLight = false;
  private groundScale = 1.25;
  private bossMusic = false;
  private lastNightWasBoss = false;
  /** 押してすぐ離した射撃を、撃てるようになるまで少しだけ覚えておく（秒） */
  private fireBuf = 0;
  /** 昼の手ほどき（ゲームの時間で出す。一時停止中は進まない） */
  private dayHints: { key: string; at: number }[] = [];
  /** 直近のFPS（main が書き込む） */
  fps = 60;
  /** 自動操縦（?debug=1 のときだけ使う） */
  bot = false;

  constructor(app: HTMLElement) {
    this.app = app;
    this.canvas = app.querySelector('#game') as HTMLCanvasElement;
    const uiRoot = app.querySelector('#ui') as HTMLElement;
    this.settings = loadSettings();
    this.meta = loadMeta();
    this.particles = new Particles(5000, this.decals);
    this.juice = new Juice(this.particles, this.decals, this.cam);
    this.world = new World(this.newSeed(), this.juice);
    const ground = new Ground(this.world.map, this.groundScale);
    this.renderer = new Renderer(this.canvas, this.cam, this.lighting, ground, this.decals, this.particles, this.juice);
    this.hud = new Hud(uiRoot);
    this.hud.onSpeed = (v) => this.setSpeed(v);
    this.day = new DayUI(uiRoot, () => this.startNight());
    this.screenLayer = h('div', { class: 'screens' });
    this.modalLayer = h('div', { class: 'modals' });
    uiRoot.append(this.screenLayer, this.modalLayer);
    this.featToasts = new FeatToasts(uiRoot);
    this.padNav = new PadNav(uiRoot);
    this.padPointer = new PadPointer(uiRoot);
    this.applySettings();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('blur', () => {
      if ((this.mode === 'night' || this.mode === 'dawn') && !this.paused) this.pause();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && (this.mode === 'night' || this.mode === 'dawn') && !this.paused) this.pause();
    });
    // 音はユーザー操作のあとでないと鳴らせない
    const unlock = (): void => {
      audio.unlock();
      void music.init().then(() => this.syncMusic());
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    // 音の素材は先に作っておく（押した瞬間から鳴らせるように）
    audio.prepare();
    void music.prepare();
  }

  private newSeed(): number {
    return (Math.random() * 0x7fffffff) | 0;
  }

  // ---------------------------------------------------------------- 設定
  applySettings(): void {
    const s = this.settings;
    audio.volMaster = s.master;
    audio.volSfx = s.sfx;
    audio.volMusic = s.music;
    audio.volAmb = s.amb;
    audio.applyVolumes();
    this.juice.shakeMul = s.shake;
    this.juice.showNumbers = s.numbers;
    this.renderer.grainOn = s.grain;
    const dev = window.devicePixelRatio || 1;
    this.dprCap = s.quality === 'low' ? 1 : s.quality === 'high' ? Math.min(2, dev) : Math.min(this.autoCap, 2, dev);
    const light = s.quality === 'low' || (s.quality === 'auto' && this.autoLight);
    this.particles.budget = s.quality === 'low' ? 0.5 : light ? 0.6 : 1;
    this.lighting.scale = light ? 0.35 : 0.5;
    this.resize();
  }

  resize(): void {
    const w = window.innerWidth;
    const hh = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    this.renderer.resize(w, hh, dpr);
  }

  // ---------------------------------------------------------------- 画面
  private setScreen(s: Screen | null): void {
    if (this.screen) {
      this.screen.destroy?.();
      const old = this.screen.el;
      old.classList.add('leaving');
      window.setTimeout(() => old.remove(), 260);
    }
    this.screen = s;
    if (s) this.screenLayer.append(s.el);
  }

  private setModal(s: Screen | null): void {
    if (this.modal) this.modal.el.remove();
    this.modal = s;
    if (s) this.modalLayer.append(s.el);
  }

  private setMode(m: Mode): void {
    this.mode = m;
    this.modeT = 0;
    this.app.classList.toggle('aiming', m === 'night' || m === 'dawn');
    this.app.dataset.mode = m;
    this.syncMusic();
  }

  private syncMusic(): void {
    switch (this.mode) {
      case 'title':
        music.setMode('title');
        break;
      case 'night':
        music.setMode(this.bossMusic ? 'boss' : 'night');
        break;
      case 'day':
      case 'results':
      case 'slot':
      case 'cards':
        music.setMode('day');
        break;
      case 'gameover':
      case 'fall':
        music.setMode('over');
        break;
      default:
        break;
    }
    // 環境音
    const night = this.mode === 'night' || this.mode === 'title' || this.mode === 'fall' || this.mode === 'gameover';
    audio.loop('ambN', 'ambNight', night, 0.5);
    audio.loop('ambD', 'ambDay', !night, 0.35);
    const wx = this.mode === 'night' ? this.world.weather : '';
    audio.loop('rain', 'rain', wx === 'rain' || wx === 'storm', wx === 'storm' ? 0.65 : 0.5);
    audio.loop('wind', 'wind', wx === 'wind' || wx === 'snow', wx === 'wind' ? 0.8 : 0.32);
  }

  // ---------------------------------------------------------------- 起動
  async boot(): Promise<void> {
    this.toTitle();
  }

  toTitle(): void {
    this.setModal(null);
    this.paused = false;
    this.hud.show(false);
    this.hud.hideHint();
    this.day.close();
    this.director = null;
    // タイトルは前のワールドを使い回す（夜のキャンプ）
    const w = this.world;
    w.clearNightEntities();
    w.coins.length = 0;
    w.corpses.length = 0;
    w.phase = 'idle';
    w.fire.hp = w.fire.max;
    w.weather = 'clear';
    w.player.sitting = true;
    w.player.downed = false;
    w.player.x = w.player.px = CX + 58;
    w.player.y = w.player.py = CY + 34;
    w.player.angle = Math.atan2(CY - w.player.y, CX - w.player.x);
    this.spawnLurkers();
    this.renderer.showBuildRadius = false;
    this.renderer.ghost = null;
    this.renderer.selected = null;
    this.darkTarget = 1;
    this.cam.targetViewH = 700;
    this.cam.x = CX;
    this.cam.y = CY;
    this.overlay.clear();
    this.showTitleScreen();
    this.setMode('title');
  }

  private showTitleScreen(focus: 'legacy' | null = null): void {
    const save = loadRun();
    this.setScreen(
      new TitleScreen(save ? { night: save.night } : null, this.meta, {
        start: () => this.openCamp(),
        resume: () => this.resumeRun(),
        legacy: () =>
          this.setModal(
            new LegacyScreen(
              this.meta,
              () => saveMeta(this.meta),
              () => {
                this.setModal(null);
                // 火種の数を書き直すために作り直す。選んでいた「火種の継承」はそのまま
                this.showTitleScreen('legacy');
              },
            ),
          ),
        records: () => this.setModal(new RecordsScreen(this.meta, () => this.setModal(null))),
        journal: () => this.setModal(new JournalScreen(this.meta, () => this.setModal(null))),
        settings: () => this.openSettings(() => this.setModal(null)),
      }, focus),
    );
  }

  /** 日誌（実績）を確かめ、新しく書いたものを知らせる。周回の外（野営地）では World を見ない */
  private checkFeats(at: FeatAt): void {
    const got = checkFeats({ at, meta: this.meta, w: at === 'camp' ? undefined : this.world, fc: this.forecast });
    if (!got.length) return;
    saveMeta(this.meta);
    got.forEach((f, i) => this.featToasts.show(f, i * 0.6));
  }

  private spawnLurkers(): void {
    const w = this.world;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + fx.range(-0.2, 0.2);
      const r = fx.range(520, 760);
      const x = CX + Math.cos(a) * r;
      const y = CY + Math.sin(a) * r * 0.8;
      if (w.map.isBlockedAt(x, y)) continue;
      const z = w.spawnZombie(fx.chance(0.75) ? 'walker' : 'runner', x, y);
      z.spawnT = 1;
      z.angle = Math.atan2(CY - y, CX - x);
    }
  }

  private openSettings(onClose: () => void): void {
    this.setModal(
      new SettingsScreen(
        this.settings,
        (s) => {
          this.settings = s;
          this.applySettings();
          saveSettings(s);
        },
        onClose,
      ),
    );
  }

  // ---------------------------------------------------------------- 開始
  /** 新しいワールドに切り替える（同じシードなら地面の絵は使い回す） */
  private switchWorld(seed: number): void {
    this.speedSel = 1;
    this.hud.setSpeed(1);
    const keepGround = seed === this.world.seed;
    this.world = new World(seed, this.juice);
    if (!keepGround) this.renderer.ground = new Ground(this.world.map, this.groundScale);
    this.decals.clearAll();
    this.particles.clear();
    this.juice.clear();
    this.overlay.clear();
  }

  /** 生存者と難しさを選ぶ。初めての一回は選ばせずにすぐ始める */
  private openCamp(): void {
    if (this.meta.records.runs === 0) {
      this.startNewRun('haruto', 0);
      return;
    }
    const s = new SurvivorScreen(this.meta, {
      start: (charId, diff) => this.startNewRun(charId, diff),
      back: () => this.showTitleScreen(),
    });
    s.onChanged = () => {
      saveMeta(this.meta);
      this.checkFeats('camp');
    };
    this.setScreen(s);
  }

  startNewRun(charId = this.meta.lastChar ?? 'haruto', diff = this.meta.lastDiff ?? 0): void {
    clearRun();
    // タイトルからならタイトルの地図をそのまま使う（地面を作り直さないので速い）
    this.switchWorld(this.mode === 'title' ? this.world.seed : this.newSeed());
    const w = this.world;
    w.night = 1;
    w.money = 0;
    w.recomputeStats();
    w.fire.hp = w.fire.max;
    w.player.x = w.player.px = CX + 70;
    w.player.y = w.player.py = CY + 40;
    applyRunStart(w, this.meta, charId, diff);
    w.run.bestBefore = this.meta.records.bestNight;
    this.meta.lastChar = w.charId;
    this.meta.lastDiff = w.difficulty;
    this.meta.records.runs++;
    saveMeta(this.meta);
    this.forecast = makeForecast(w);
    this.setScreen(null);
    this.startNight();
  }

  resumeRun(): void {
    const d = loadRun();
    if (!d) {
      this.startNewRun();
      return;
    }
    this.switchWorld(d.seed);
    restoreRun(this.world, d);
    this.forecast = d.forecast;
    this.setScreen(null);
    this.enterDay(false);
  }

  // ---------------------------------------------------------------- 夜
  startNight(): void {
    const w = this.world;
    // 昼の買い物で満たしたものを書く（夜の始まりの前に）
    if (this.mode === 'day') this.checkFeats('day');
    // 夜に着いた時点で「最も長く生きた夜」を書く（途中でやめた挑戦も記録に残し、難しさの解放に数える）
    this.noteNightReached();
    const fc = this.forecast ?? makeForecast(w);
    this.forecast = fc;
    this.day.close();
    this.setScreen(null);
    this.renderer.ghost = null;
    this.renderer.selected = null;
    this.renderer.showBuildRadius = false;
    w.clearNightEntities();
    w.weather = fc.weather;
    w.lastWeather = fc.weather;
    w.windA = fc.wind ?? 0;
    w.nightLen = fc.duration;
    w.beginNight();
    w.player.sitting = false;
    this.director = new Director(w, fc);
    this.director.cap = this.settings.quality === 'low' ? 160 : 240;
    this.bossMusic = false;
    this.lastNightWasBoss = fc.boss;
    this.darkTarget = 1;
    this.darkSpeed = 0.7;
    this.cam.targetViewH = 820;
    this.hud.reset(w);
    this.hud.show(true);
    this.overlay.clear();
    const winfo = WEATHER_INFO[fc.weather];
    const last = finalNight(w.difficulty) === w.night;
    this.hud.banner(`第${kanji(w.night)}夜`, last ? '最後の夜' : fc.boss ? '血の月' : winfo.name !== '晴れ' ? winfo.name : '', fc.boss || last ? 'boss' : 'night', 2.8);
    this.juice.sound('nightStart', undefined, undefined, 0.8);
    this.setMode('night');
    // 手ほどき
    this.hintQueue = [];
    if (w.night === 1) {
      this.queueHint('move', 1.6);
      this.queueHint('dash', 14);
      this.queueHint('fire', 28);
    }
    if (w.unlocked.has('ab:grenade')) this.queueHint('grenade', 3);
    // 戦う施設が並んできたら、早送りを一度だけ教える
    if (w.night >= 3 && w.structs.filter((s) => !s.dead && (s.type === 'turret' || s.type === 'hibuki' || s.type === 'tesla' || s.type === 'mortar')).length >= 2) this.queueHint('speed', 6);
  }

  private noteNightReached(): void {
    const w = this.world;
    const r = this.meta.records;
    let changed = false;
    if (w.night > r.bestNight) {
      r.bestNight = w.night;
      changed = true;
    }
    if (w.difficulty === 1 && w.night > (this.meta.bestHard ?? 0)) {
      this.meta.bestHard = w.night;
      changed = true;
    }
    if (w.difficulty === 2 && w.night > (this.meta.bestHell ?? 0)) {
      this.meta.bestHell = w.night;
      changed = true;
    }
    if (changed) saveMeta(this.meta);
  }

  private queueHint(key: string, at: number): void {
    if (this.meta.seenHints.includes(key)) return;
    this.hintQueue.push({ key, at });
  }

  /** 案内の文（パッドを使っているときは、パッドの言い方で） */
  private hintText(key: string): string | undefined {
    return (input.lastDevice === 'pad' ? PAD_HINTS[key] : undefined) ?? HINTS[key];
  }

  private showHint(key: string): void {
    if (this.meta.seenHints.includes(key)) return;
    const text = this.hintText(key);
    if (!text) return;
    this.meta.seenHints.push(key);
    saveMeta(this.meta);
    this.hud.hint(text, 7);
  }

  private readControls(): Controls {
    if (this.bot) return botControls(this.world);
    const w = this.world;
    const p = w.player;
    const mv = input.moveVector();
    let aimX: number;
    let aimY: number;
    const padAim = Math.hypot(input.padAimX, input.padAimY);
    if (input.lastDevice === 'pad') {
      if (padAim > 0.25) {
        aimX = p.x + (input.padAimX / padAim) * 280;
        aimY = p.y + (input.padAimY / padAim) * 280;
      } else if (Math.hypot(mv.x, mv.y) > 0.2) {
        aimX = p.x + mv.x * 280;
        aimY = p.y + mv.y * 280;
      } else {
        aimX = p.x + Math.cos(p.angle) * 280;
        aimY = p.y + Math.sin(p.angle) * 280;
      }
    } else {
      const m = this.cam.screenToWorld(input.mouseX, input.mouseY);
      aimX = m.x;
      aimY = m.y;
    }
    let select = -1;
    const keys = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7'] as const;
    for (let i = 0; i < keys.length; i++) if (input.wasPressed(keys[i])) select = i;
    let cycle = 0;
    if (input.wasPressed('next')) cycle = 1;
    if (input.wasPressed('prev')) cycle = -1;
    const canFire = this.mode === 'night';
    // 押してすぐ離した（トラックパッドのタップなど）ときも、1発は撃つ
    if (canFire && input.wasPressed('fire')) this.fireBuf = 0.15;
    return {
      mx: mv.x,
      my: mv.y,
      aimX,
      aimY,
      fire: canFire && (input.isDown('fire') || this.fireBuf > 0 || (input.lastDevice === 'pad' && padAim > 0.85)),
      dash: input.wasPressed('dash'),
      reload: input.wasPressed('reload'),
      grenade: canFire && input.wasPressed('grenade'),
      select,
      cycle,
    };
  }

  /** 夜の1ステップ。ヒットストップで止まっていたら true（押した瞬間を次のステップへ持ち越す） */
  private updateNight(dt: number): boolean {
    const w = this.world;
    const d = this.director!;
    this.juice.lx = w.player.x;
    this.juice.ly = w.player.y;
    if (this.juice.hitstop > 0) {
      this.juice.hitstop -= dt;
      return true;
    }
    w.time += dt;
    // 遊んだ時間は実時間で数える（早送りの夜も、遊んだのは実際に過ぎた時間）
    w.run.playTime += dt / this.speedNow();
    // 早送り: F・パッドの BACK で 1 → 2 → 4 → 1（ヒットストップの間は押した瞬間を持ち越すので、ここで読む）
    if (input.keyPressed('KeyF') || input.padTap(8)) this.cycleSpeed();
    const c = this.readControls();
    const shotsBefore = w.player.shotCount;
    updatePlayer(w, c, dt);
    if (w.player.shotCount !== shotsBefore) {
      this.overlay.kick(0.25);
      this.fireBuf = 0;
    } else this.fireBuf = Math.max(0, this.fireBuf - dt);
    if (w.flowDirty) w.updateFlow();
    w.pflowT -= dt;
    if (w.pflowT <= 0) {
      w.pflowT = 0.2;
      w.updatePlayerFlow();
    }
    d.update(dt);
    updateWeather(w, dt);
    updateZombies(w, dt);
    updateStructures(w, dt);
    updateBullets(w, dt);
    updateGrenades(w, dt);
    updateAcids(w, dt);
    updatePickups(w, dt, false);
    if (w.comboT > 0) {
      w.comboT -= dt;
      if (w.comboT <= 0) {
        if (w.combo >= 20) this.juice.text(w.player.x, w.player.y - 40, `${w.combo}連 途切れた`, '#d9c9a0', 16, 1.2);
        w.combo = 0;
      }
    }
    w.fire.hitT -= dt;
    // 5秒守り切ると、火が少しずつ戻る
    w.fire.calmT += dt;
    if (w.fire.calmT > 5 && w.fire.hp > 0 && w.fire.hp < w.fire.max) w.fire.hp = Math.min(w.fire.max, w.fire.hp + w.fire.max * 0.006 * dt);
    this.handleEvents();
    // 篝火が消えて倒れる場面に移ったら、ここで抜ける
    // （続けると、止めたばかりの武器の音を鳴らし直したり、同じフレームの夜明けで終わりを上書きしたりする）
    if (this.mode !== 'night') return false;

    // 手ほどき
    for (let i = this.hintQueue.length - 1; i >= 0; i--) {
      if (this.modeT >= this.hintQueue[i].at) {
        this.showHint(this.hintQueue[i].key);
        this.hintQueue.splice(i, 1);
      }
    }

    // ループ音
    const p = w.player;
    const ws = w.weapon;
    audio.loop('flame', 'flamer', p.firing && ws.id === 'flamer' && !p.downed, 0.55, ws.level >= 5 ? 1.15 : 1);
    audio.loop('spin', 'minigunSpin', ws.id === 'minigun' && p.spin > 0.05 && !p.downed, 0.15 + p.spin * 0.35, 0.6 + p.spin * 0.6);
    const fd = Math.hypot(p.x - CX, p.y - CY);
    audio.loop('fire', 'fireLoop', w.fire.hp > 0, Math.max(0.05, 0.5 - fd / 1400) * (0.4 + 0.6 * w.fireRatio()));
    // 心音
    if (!p.downed && p.hp / w.stats.maxHp < 0.3) {
      // 心音は実時間で打つ（早送りで速くならないように）
      this.heartbeatT -= dt / this.speedNow();
      if (this.heartbeatT <= 0) {
        this.heartbeatT = 0.8;
        this.juice.sound('heartbeat', undefined, undefined, 0.7);
      }
    }
    // 音楽の緊張度
    let near = 0;
    for (const z of w.zombies) {
      if (z.dead) continue;
      const dz = Math.min(Math.hypot(z.x - CX, z.y - CY), Math.hypot(z.x - p.x, z.y - p.y));
      if (dz < 520) near++;
    }
    music.intensity = clamp(near / 35, 0, 1);

    // カメラ
    if (!p.downed) {
      const ax = clamp((p.aimX - p.x) * 0.2, -150, 150);
      const ay = clamp((p.aimY - p.y) * 0.2, -110, 110);
      this.cam.follow(p.x + ax, p.y + ay, dt, 7);
    } else {
      this.cam.follow(CX, CY, dt, 2.5);
    }

    if (d.finished) this.beginDawn();
    return false;
  }

  private handleEvents(): void {
    const w = this.world;
    for (const e of w.events) {
      switch (e.type) {
        case 'warn':
          this.overlay.addWarn(e.angle, e.text);
          this.hud.toast(e.text, 'warn');
          this.juice.sound('stamp', undefined, undefined, 0.5, 0.7);
          break;
        case 'golden':
          this.hud.toast('金ピカが出た。逃がすな。', 'gold');
          break;
        case 'goldenEscaped':
          this.hud.toast('金ピカに逃げられた。', 'info');
          break;
        case 'bossIntro':
          this.hud.bossIntro(e.name, e.title);
          this.queueHint('boss:' + e.kind, this.modeT + 4.2);
          this.juice.sound('bossRoar', undefined, undefined, 1);
          this.juice.shake(0.6);
          this.bossMusic = true;
          music.setMode('boss');
          break;
        case 'bossDown':
          this.hud.banner(`${e.name}を倒した。`, '', 'boss', 3);
          this.bossMusic = false;
          music.setMode('night');
          break;
        case 'phoenix':
          this.hud.banner('火が、蘇った。', '', 'night', 2.6);
          break;
        case 'downed':
          this.juice.sound('hurt', undefined, undefined, 1, 0.7);
          break;
        case 'revived':
          break;
        case 'fireOut':
          this.beginFall();
          break;
        case 'hint':
          this.showHint(e.key);
          break;
        case 'nightOver':
          break;
      }
    }
    w.events.length = 0;
  }

  // ---------------------------------------------------------------- 夜明け
  private beginDawn(): void {
    const w = this.world;
    this.setMode('dawn');
    w.phase = 'dawn';
    // 越えた天候を覚えて、日誌を確かめる
    if (!this.meta.weathers.includes(w.weather)) this.meta.weathers.push(w.weather);
    this.checkFeats('dawn');
    saveMeta(this.meta);
    // 夜明けで天候の名残を消す（冷え・落ちかけの雷）
    w.cold = 0;
    w.strikes.length = 0;
    burnAway(w, 1.4);
    for (const c of w.corpses) {
      c.burnt = true;
      c.life = Math.min(c.life, c.t + fx.range(1.5, 2.6));
    }
    this.decals.fade(0.3);
    this.darkTarget = 0;
    this.darkSpeed = 0.33;
    this.hud.banner('夜が明ける。', '', 'dawn', 3.2);
    this.juice.sound('dawn', undefined, undefined, 0.9);
    music.setMode('dawn');
    audio.loop('flame', 'flamer', false);
    audio.loop('spin', 'minigunSpin', false);
    audio.loop('rain', 'rain', false);
    audio.loop('wind', 'wind', false);
    this.overlay.clear();
    const p = w.player;
    if (p.downed) {
      p.downed = false;
      p.hp = Math.max(1, Math.round(w.stats.maxHp * 0.6));
    }
  }

  private updateDawn(dt: number): void {
    const w = this.world;
    w.time += dt;
    w.run.playTime += dt;
    this.juice.lx = w.player.x;
    this.juice.ly = w.player.y;
    const c = this.readControls();
    updatePlayer(w, c, dt);
    updateBurning(w, dt);
    fadeVisuals(w, dt);
    updateBullets(w, dt);
    updateGrenades(w, dt);
    updateAcids(w, dt);
    updatePickups(w, dt, this.modeT > 0.6);
    w.events.length = 0;
    this.cam.follow(w.player.x, w.player.y, dt, 4);
    this.cam.targetViewH = 900;
    if (this.modeT > 3.4 && (w.coins.length === 0 || this.modeT > 6)) this.afterDawn();
  }

  /** 夜明けのあと: 最後の夜を越えたなら踏破、初めての節目なら短冊、それ以外は帳簿へ */
  private afterDawn(): void {
    const w = this.world;
    const last = finalNight(w.difficulty);
    if (last > 0 && w.night >= last) {
      this.beginClear();
      return;
    }
    const ms = MILESTONES.find((m) => m.diff === w.difficulty && m.night === w.night && !this.meta.marks.includes(m.mark));
    if (ms) this.beginMilestone(ms);
    else this.beginResults();
  }

  /** 節目: 短冊を出して、次の難しさを開く。印は先に残す（短冊の途中で閉じても、開いたままになるように） */
  private beginMilestone(ms: Milestone): void {
    const w = this.world;
    const wasOpen = !difficultyLock(this.meta, ms.opens);
    this.meta.marks.push(ms.mark);
    saveMeta(this.meta);
    this.setMode('milestone');
    this.hud.show(false);
    this.hud.hideHint();
    this.setScreen(new MilestoneScreen(w.night, finalNight(ms.diff), DIFFICULTIES[ms.opens].name, wasOpen, () => this.beginResults()));
    // 印を押す音は、短冊が下りてきて印が落ちるところで
    this.juice.sound('cardFlip', undefined, undefined, 0.6);
    audio.play('stamp', { vol: 0.9, delay: 1.15 });
  }

  /** 踏破: 最後の夜を越えた朝。周回はここで終わる */
  private beginClear(): void {
    const w = this.world;
    this.slowmo = 1;
    this.setModal(null);
    this.hud.show(false);
    this.hud.hideHint();
    this.day.close();
    // 取り損ねたコインも入れる（稼いだコインの数に入れるため）
    for (const c of w.coins) w.run.coins += c.value;
    w.coins.length = 0;
    w.run.nightsCleared++;
    const r = this.meta.records;
    const newBest = {
      night: w.night > (w.run.bestBefore ?? r.bestNight),
      kills: w.run.kills > r.bestKills,
      combo: w.run.maxCombo > r.bestCombo,
    };
    r.bestNight = Math.max(r.bestNight, w.night);
    r.bestKills = Math.max(r.bestKills, w.run.kills);
    r.bestCombo = Math.max(r.bestCombo, w.run.maxCombo);
    r.totalKills += w.run.kills;
    r.totalNights++;
    r.playTime += w.run.playTime;
    r.bosses += w.run.bosses;
    r.golden += w.run.golden;
    if (w.difficulty === 0) r.clearNormal++;
    else r.clearHard++;
    this.checkFeats('over');
    const hidane = hidaneEarned(w, true);
    this.meta.hidane += hidane;
    if (w.difficulty === 1) this.meta.bestHard = Math.max(this.meta.bestHard ?? 0, w.night);
    saveMeta(this.meta);
    clearRun();
    this.setMode('clear');
    this.setScreen(
      new ClearScreen(
        {
          night: w.night,
          kills: w.run.kills,
          maxCombo: w.run.maxCombo,
          coins: w.run.coins,
          playTime: w.run.playTime,
          bosses: w.run.bosses,
          newBest,
          hidane,
          hidaneTotal: this.meta.hidane,
          difficulty: DIFFICULTIES[w.difficulty]?.name ?? '',
          hard: w.difficulty >= 1,
          bonus: clearBonus(w),
        },
        {
          retry: () => {
            this.setScreen(null);
            this.startNewRun();
          },
          title: () => this.toTitle(),
        },
      ),
    );
    this.juice.sound('dawn', undefined, undefined, 0.7);
    audio.play('stamp', { vol: 0.9, delay: 2.1 });
  }

  // ---------------------------------------------------------------- 夜明けの報酬
  private beginResults(): void {
    const w = this.world;
    this.setMode('results');
    this.hud.show(false);
    this.hud.hideHint();
    // 取り損ねたコインも入れる
    for (const c of w.coins) {
      w.money += c.value;
      w.log.coins += c.value;
      w.run.coins += c.value;
    }
    w.coins.length = 0;
    w.run.nightsCleared++;
    const before = w.money;
    const rewards = dawnRewards(w);
    for (const r of rewards) w.money += r.value;
    const fireAtDawn = w.fireRatio();
    w.fire.hp = Math.min(w.fire.max, w.fire.hp + w.fire.max * ((w.charId === 'yuki' ? 0.35 : 0.15) + w.stats.fireHeal));
    autoRepair(w, w.stats.autoRepair);
    this.meta.records.totalNights++;
    saveMeta(this.meta);
    this.setScreen(new ResultsScreen(w, rewards, before, () => this.beginSlot(), fireAtDawn));
    this.juice.sound('stamp', undefined, undefined, 0.9);
  }

  private beginSlot(): void {
    const w = this.world;
    this.setMode('slot');
    this.setScreen(
      new SlotScreen(
        w,
        w.rng,
        (o) => {
          w.addMods(o.mods);
          w.money += o.coins;
          if (o.kind === 'jackpot') {
            w.run.jackpots++;
            this.meta.records.jackpots++;
          }
          this.beginCards();
        },
        false,
      ),
    );
  }

  private beginCards(): void {
    const w = this.world;
    this.setMode('cards');
    const afterBoss = this.lastNightWasBoss;
    this.setScreen(
      new CardsScreen(
        w,
        () => drawCards(w, w.rng, afterBoss),
        (card) => {
          if (card) applyCard(w, card);
          else w.money += skipReward(w.night);
          this.afterCards();
        },
      ),
    );
  }

  private afterCards(): void {
    const w = this.world;
    w.night++;
    this.forecast = makeForecast(w);
    this.enterDay(true);
  }

  // ---------------------------------------------------------------- 昼
  private enterDay(save: boolean): void {
    const w = this.world;
    this.setScreen(null);
    this.setMode('day');
    w.phase = 'day';
    w.weather = 'clear';
    w.fire.hitT = 0;
    w.clearNightEntities();
    w.coins.length = 0;
    const p = w.player;
    p.sitting = true;
    p.downed = false;
    p.firing = false;
    p.x = p.px = CX + 58;
    p.y = p.py = CY + 34;
    p.vx = p.vy = 0;
    p.angle = Math.atan2(CY - p.y, CX - p.x);
    this.darkTarget = 0;
    this.darkSpeed = 1;
    this.pan.x = 0;
    this.pan.y = 0;
    this.cam.targetViewH = w.unlocked.has('ab:expand') ? 1480 : 1260;
    this.renderer.showBuildRadius = true;
    this.hud.show(false);
    if (w.flowDirty) w.updateFlow();
    if (save && this.forecast) saveRun(w, this.forecast);
    this.day.open(w, this.forecast!);
    this.checkFeats('day');
    this.dayHints =
      w.night === 2
        ? [
            { key: 'build', at: 0.6 },
            { key: 'shop', at: 9 },
            { key: 'start', at: 18 },
          ]
        : [];
    // 同じ施設が三つ以上並んだら、まとめて強化を一度だけ教える
    if (w.night > 2 && STRUCT_ORDER.some((id) => w.structs.filter((o) => !o.dead && o.type === id).length >= 3)) this.dayHints.push({ key: 'bulk', at: 1.2 });
  }

  private showDayHint(key: string): void {
    if (this.meta.seenHints.includes(key)) return;
    this.meta.seenHints.push(key);
    saveMeta(this.meta);
    const text = this.hintText(key);
    if (text) this.hud.hint(text, 8);
  }

  private updateDay(dt: number): void {
    const w = this.world;
    w.time += dt;
    for (let i = 0; i < this.dayHints.length; i++) {
      if (this.modeT >= this.dayHints[i].at) {
        this.showDayHint(this.dayHints[i].key);
        this.dayHints.splice(i, 1);
        break;
      }
    }
    this.juice.lx = CX;
    this.juice.ly = CY;
    updateStructures(w, dt);
    updatePickups(w, dt, true);
    // カメラ（WASD で少し動かせる。パッドは右スティックと、指先を画面の端で押し続けたとき）
    let mv: { x: number; y: number };
    if (input.lastDevice === 'pad') {
      const r = this.padPointer.update(dt, this.day.root);
      mv = { x: (r.scrolled ? 0 : input.padAimX) + r.px, y: (r.scrolled ? 0 : input.padAimY) + r.py };
    } else {
      this.padPointer.hide();
      mv = input.moveVector();
    }
    const lim = w.unlocked.has('ab:expand') ? 520 : 400;
    this.pan.x = clamp(this.pan.x + mv.x * 700 * dt, -lim, lim);
    this.pan.y = clamp(this.pan.y + mv.y * 700 * dt, -lim, lim);
    this.cam.follow(CX + this.pan.x, CY + this.pan.y, dt, 6);
    this.cam.targetViewH = w.unlocked.has('ab:expand') ? 1480 : 1260;
    audio.loop('fire', 'fireLoop', true, 0.4);

    // ホットキー
    for (const id of STRUCT_ORDER) {
      const k = STRUCTS[id].hotkey;
      if (input.keyPressed(`Digit${k}`) || input.keyPressed(`Numpad${k}`)) this.day.selectTool(id);
    }
    // 持ち替え（パッドの LB・RB、キーの Q・E）と、パッドの X 強化・Y 直す・START 一時停止
    if (input.padTap(5) || input.keyPressed('KeyE')) this.day.cycleTool(1);
    if (input.padTap(4) || input.keyPressed('KeyQ')) this.day.cycleTool(-1);
    if (input.padTap(2)) this.day.padUpgrade();
    if (input.padTap(3)) this.day.padRepair();
    if (input.padTap(6)) this.day.padUpgradeAll();
    if (input.padTap(9)) {
      this.pause();
      return;
    }
    const cancel = input.keyPressed('Escape') || input.mouseWasPressed(2);
    if (cancel) {
      if (this.day.tool) this.day.selectTool(null);
      else if (this.day.selected) this.day.select(null);
      else if (input.keyPressed('Escape')) this.pause();
    }

    // マウスの下のマス
    const m = this.cam.screenToWorld(input.mouseX, input.mouseY);
    const cx = toCell(m.x);
    const cy = toCell(m.y);
    const tool = this.day.tool;
    if (tool && canUse(w, tool)) {
      const ok = w.canBuildAt(cx, cy) && w.money >= buildCost(w, tool);
      this.renderer.ghost = { type: tool, cx, cy, ok };
      if (input.mouseWasPressed(0)) {
        if (!w.canBuildAt(cx, cy)) {
          audio.play('error', { vol: 0.4 });
          const s = w.structAt(cx, cy);
          if (s) {
            this.day.select(s);
          }
        } else if (w.money < buildCost(w, tool)) {
          audio.play('error', { vol: 0.4 });
          this.juice.text(m.x, m.y - 20, 'コインが足りない', '#ff8a6a', 16, 1);
        } else {
          const s = build(w, tool, cx, cy);
          if (s) {
            this.day.changed();
            if (w.money < buildCost(w, tool)) this.day.selectTool(null);
          }
        }
      }
    } else {
      this.renderer.ghost = null;
      if (input.mouseWasPressed(0)) {
        const s = w.structAt(cx, cy);
        if (s && !s.dead && input.pressShift) {
          // Shift＋クリック: 小窓を開かずに一段強化
          this.day.quickUpgrade(s);
        } else {
          this.day.select(s && !s.dead ? s : null);
          if (s) audio.play('uiMove', { vol: 0.4 });
        }
      }
    }
    this.renderer.selected = this.day.selected;
    this.day.update(dt, this.cam);
    if (w.flowDirty) w.updateFlow();
  }

  // ---------------------------------------------------------------- 終わり
  private beginFall(): void {
    if (this.mode === 'fall') return;
    this.setMode('fall');
    this.hud.hideHint();
    this.hintQueue = [];
    this.world.phase = 'idle';
    this.hud.banner('篝火が消えた。', '', 'end', 3.4);
    this.juice.flash('#000000', 0.4);
    this.juice.shake(0.8);
    this.juice.sound('slam', CX, CY, 1, 0.6);
    for (let i = 0; i < 40; i++) {
      const a = fx.range(0, Math.PI * 2);
      this.particles.spawn(PT.SMOKE, CX + fx.range(-16, 16), CY + fx.range(-10, 10), Math.cos(a) * 30, -40 + Math.sin(a) * 20, fx.range(2, 4), fx.range(14, 26), { drag: 0.8 });
    }
    audio.loop('flame', 'flamer', false);
    audio.loop('spin', 'minigunSpin', false);
    audio.loop('fire', 'fireLoop', false);
    this.overlay.clear();
  }

  private updateFall(dt: number): void {
    const w = this.world;
    this.slowmo = 0.35;
    const sdt = dt * this.slowmo;
    w.time += sdt;
    updateZombies(w, sdt);
    fadeVisuals(w, sdt);
    updateBullets(w, sdt);
    updateGrenades(w, sdt);
    updatePickups(w, sdt, false);
    w.events.length = 0;
    this.cam.follow(CX, CY, dt, 1.5);
    this.cam.targetViewH = 700;
    if (this.modeT > 3.6) this.gameOver(false);
  }

  private gameOver(gaveUp: boolean): void {
    const w = this.world;
    this.slowmo = 1;
    this.paused = false;
    this.setModal(null);
    this.hud.show(false);
    this.hud.hideHint();
    this.day.close();
    const r = this.meta.records;
    const newBest = {
      night: w.night > (w.run.bestBefore ?? r.bestNight),
      kills: w.run.kills > r.bestKills,
      combo: w.run.maxCombo > r.bestCombo,
    };
    r.bestNight = Math.max(r.bestNight, w.night);
    r.bestKills = Math.max(r.bestKills, w.run.kills);
    r.bestCombo = Math.max(r.bestCombo, w.run.maxCombo);
    r.totalKills += w.run.kills;
    r.playTime += w.run.playTime;
    r.bosses += w.run.bosses;
    r.golden += w.run.golden;
    this.checkFeats('over');
    const hidane = hidaneEarned(w);
    this.meta.hidane += hidane;
    if (w.difficulty === 1) this.meta.bestHard = Math.max(this.meta.bestHard ?? 0, w.night);
    if (w.difficulty === 2) this.meta.bestHell = Math.max(this.meta.bestHell ?? 0, w.night);
    saveMeta(this.meta);
    clearRun();
    this.setMode('gameover');
    this.setScreen(
      new GameOverScreen(
        { night: w.night, kills: w.run.kills, maxCombo: w.run.maxCombo, coins: w.run.coins, playTime: w.run.playTime, bosses: w.run.bosses, newBest, hidane, hidaneTotal: this.meta.hidane },
        {
          retry: () => {
            this.setScreen(null);
            this.startNewRun();
          },
          title: () => this.toTitle(),
        },
      ),
    );
    void gaveUp;
  }

  // ---------------------------------------------------------------- 一時停止
  pause(): void {
    if (this.paused) return;
    if (this.mode !== 'night' && this.mode !== 'dawn' && this.mode !== 'day') return;
    this.paused = true;
    input.clear();
    audio.loop('flame', 'flamer', false);
    audio.loop('spin', 'minigunSpin', false);
    this.app.classList.remove('aiming');
    const day = this.mode === 'day';
    this.setModal(
      new PauseScreen(
        {
          resume: () => this.resume(),
          settings: () =>
            this.openSettings(() => {
              this.paused = false;
              this.setModal(null);
              this.pause();
            }),
          quit: () => {
            if (day) this.toTitle();
            else this.gameOver(true);
          },
        },
        this.world.night,
        day,
      ),
    );
  }

  resume(): void {
    this.paused = false;
    this.setModal(null);
    this.app.classList.toggle('aiming', this.mode === 'night' || this.mode === 'dawn');
  }

  // ---------------------------------------------------------------- 毎ステップ
  update(dt: number): void {
    input.poll();
    // 前面の画面・モード・一時停止が途中で変わったら、このステップの残りでは「押した瞬間」を使わない。
    // （一時停止の「あきらめる」を Enter で選ぶと、同じ Enter で終わりの画面の「もう一度」まで押される、などを防ぐ）
    const s0 = this.screen;
    const m0 = this.modal;
    const mode0 = this.mode;
    const p0 = this.paused;
    const guard = (): void => {
      if (this.screen !== s0 || this.modal !== m0 || this.mode !== mode0 || this.paused !== p0) input.consume();
    };
    // パッドで画面を動かす（自分で動かす画面は除く）。昼の指先は updateDay で動かす
    document.body.classList.toggle('pad', input.lastDevice === 'pad');
    const front = this.modal ?? this.screen;
    this.padNav.update(front && !front.padSelf ? front.el : null);
    guard();
    if (this.mode !== 'day' || this.paused) this.padPointer.hide();
    this.modeT += this.paused ? 0 : dt;
    if (this.modal) this.modal.update?.(dt);
    guard();
    if (this.paused) {
      // 一時停止のメニューでは、パッドの B も「つづける」（ほかの画面の B と同じ「もどる」）
      if (input.keyPressed('Escape') || input.keyPressed('KeyP') || input.padTap(9) || input.padTap(1)) {
        if (this.modal instanceof PauseScreen) this.resume();
      }
      input.endStep();
      return;
    }
    if (this.screen && !this.modal) this.screen.update?.(dt);
    guard();

    // ヒットストップで夜の処理が止まっているあいだは、押した瞬間を捨てずに次へ持ち越す
    let keepPresses = false;
    switch (this.mode) {
      case 'title':
        this.updateTitle(dt);
        break;
      case 'night':
        if (input.wasPressed('pause')) {
          this.pause();
          break;
        }
        keepPresses = this.updateNight(dt);
        break;
      case 'dawn':
        if (input.wasPressed('pause')) {
          this.pause();
          break;
        }
        this.updateDawn(dt);
        break;
      case 'day':
        // 遊んだ時間は、昼の支度や帳簿・籤・カードの間も数える（以前は夜と夜明けだけだった）
        this.world.run.playTime += dt;
        this.updateDay(dt);
        break;
      case 'fall':
        this.world.run.playTime += dt;
        this.updateFall(dt);
        break;
      default:
        // 帳簿・籤・カード・終わりの画面の背景
        if (this.mode === 'milestone' || this.mode === 'results' || this.mode === 'slot' || this.mode === 'cards') this.world.run.playTime += dt;
        this.world.time += dt;
        {
          // ここではプレイヤーを動かさない。夜明けに走っていた最後の一歩との間を補間して、ぶれて二重に見えないようにそろえる
          const p = this.world.player;
          p.px = p.x;
          p.py = p.y;
        }
        updatePickups(this.world, dt, true);
        this.cam.follow(this.world.player.x, this.world.player.y - 40, dt, 2);
        break;
    }

    // 明るさ
    const r = this.renderer;
    r.darkness = damp(r.darkness, this.darkTarget, this.darkSpeed * 3, dt);
    if (Math.abs(r.darkness - this.darkTarget) < 0.002) r.darkness = this.darkTarget;

    const sdt = this.mode === 'fall' ? dt * this.slowmo : dt;
    this.particles.update(sdt);
    this.juice.update(sdt);
    this.overlay.update(dt);
    const spd = this.speedNow() as GameSpeed;
    this.cam.shakeScale = SHAKE_AT[spd] ?? 1;
    audio.setSfxDuck(SFX_AT[spd] ?? 1);
    this.cam.update(dt);
    music.update(dt);
    this.checkPerf();
    if (!keepPresses || this.mode !== 'night' || this.paused) input.endStep();
  }

  private updateTitle(dt: number): void {
    const w = this.world;
    this.titleT += dt;
    w.time += dt;
    for (const z of w.zombies) {
      z.px = z.x;
      z.py = z.y;
      z.anim += dt * 0.6;
      z.spawnT = 1;
      // ほんの少しだけ火に寄って、また下がる
      const a = Math.atan2(CY - z.y, CX - z.x);
      const s = Math.sin(this.titleT * 0.4 + z.id) * 6;
      z.x += Math.cos(a) * s * dt;
      z.y += Math.sin(a) * s * dt;
      z.angle = a + Math.sin(this.titleT * 0.7 + z.id) * 0.25;
    }
    const t = this.titleT * 0.05;
    this.cam.follow(CX + Math.cos(t) * 90 - 120, CY + Math.sin(t * 1.3) * 50 + 10, dt, 1.2);
    this.cam.targetViewH = 700;
    this.juice.lx = CX;
    this.juice.ly = CY;
    audio.loop('fire', 'fireLoop', true, 0.45);
  }

  /**
   * 画質「自動」: 重い状態が続いたら、一段ずつ軽くする（上げ直しはしない）。
   * 下げても速くならないとき（画面の書き換えが 30 回に抑えられている端末など）は、その段を戻して、それ以上は下げない
   */
  private checkPerf(): void {
    if (this.settings.quality !== 'auto' || this.perfStop) return;
    const fps = this.fps;
    // 早送りの夜は、重いのが更新の回数のせいで、画質を下げても速くならない。見ないでおく
    const watching = (this.mode === 'night' && this.speedNow() === 1) || this.mode === 'title';
    const trial = this.perfTrial;
    if (trial) {
      if (!watching || this.paused) return;
      if (++trial.frames < 180) return;
      this.perfTrial = null;
      if (fps < trial.fps * 1.05 + 1) {
        // 効かなかった段を戻す。解像度が効かなければ光と粒子を試し、それも効かなければ、もう下げない
        this.autoCap = trial.cap;
        this.autoLight = trial.light;
        if (trial.kind === 'res') this.perfNoRes = true;
        else this.perfStop = true;
        this.applySettings();
      }
      return;
    }
    if (fps < 45 && watching && !this.paused) this.slowFrames++;
    else this.slowFrames = Math.max(0, this.slowFrames - 2);
    if (this.slowFrames > 240) {
      this.slowFrames = 0;
      const before = { fps, cap: this.autoCap, light: this.autoLight, frames: 0 };
      const kind = this.lowerQuality();
      if (kind) this.perfTrial = { ...before, kind };
      else this.perfStop = true;
    }
  }

  /** 画質「自動」を一段下げる。下げたものの種類（解像度か、光と粒子か）を返す。もう下げられなければ null */
  lowerQuality(): 'res' | 'light' | null {
    const dev = window.devicePixelRatio || 1;
    const cur = Math.min(dev, 2, this.autoCap);
    let kind: 'res' | 'light';
    if (cur > 1 && !this.perfNoRes) {
      // 1. 解像度を 1 倍まで、少しずつ下げる
      this.autoCap = Math.max(1, cur - 0.25);
      kind = 'res';
    } else if (!this.autoLight) {
      // 2. 光と粒子を軽くする
      this.autoLight = true;
      kind = 'light';
    } else if (!this.perfNoRes && window.innerWidth * window.innerHeight * cur * cur > 2.2e6 && cur > 0.75) {
      // 3. 大きな画面では、1 倍より下げる（少しぼやけるが、塗る量が減る）
      this.autoCap = cur > 0.86 ? 0.85 : 0.75;
      kind = 'res';
    } else return null;
    this.applySettings();
    return kind;
  }

  // ---------------------------------------------------------------- 描画
  render(alpha: number, frameDt: number): void {
    // 低い画面では、前面の画面の中身を縮めて収める（帳簿の「次へ」が画面の外に出ないように）
    if (this.screen) fitHeight(this.screen.el);
    if (this.modal) fitHeight(this.modal.el);
    const w = this.world;
    const a = this.paused ? 1 : alpha;
    this.renderer.render(w, a, this.paused ? 0 : frameDt * (this.mode === 'fall' ? this.slowmo : 1));
    const mouse = input.lastDevice === 'kbm' && input.mouseInside ? { x: input.mouseX, y: input.mouseY } : null;
    this.overlay.draw(this.renderer.ctx, w, this.cam, this.renderer.devW, this.renderer.devH, mouse, (this.mode === 'night' || this.mode === 'dawn') && !this.paused);
    if (this.mode === 'night' || this.mode === 'dawn' || this.mode === 'fall') this.hud.update(w, this.director, frameDt);
    else this.hud.tickHint(frameDt);
  }

  /** デバッグ用（?debug=1 のときだけ外から触れる） */
  /** いま実際に使う速さ。早送りは夜の間だけ（夜明け・昼・一時停止は等速） */
  speedNow(): number {
    return this.mode === 'night' && !this.paused ? this.speedSel : 1;
  }

  /** 夜の速さを選ぶ（札・キー・パッドから） */
  private setSpeed(v: GameSpeed): void {
    if (this.mode !== 'night' || this.paused) return;
    if (v === this.speedSel) return;
    this.speedSel = v;
    this.hud.setSpeed(v);
    audio.play('uiMove', { vol: 0.45, rate: v === 1 ? 0.9 : v === 2 ? 1.05 : 1.2 });
  }

  private cycleSpeed(): void {
    this.setSpeed(SPEEDS[(SPEEDS.indexOf(this.speedSel) + 1) % SPEEDS.length]);
  }

  debugApi(): Record<string, unknown> {
    return {
      game: this,
      world: () => this.world,
      skipNight: () => {
        if (this.director) this.director.t = this.director.duration + 1;
        for (const z of this.world.zombies) z.dead = true;
        this.world.bossAlive = false;
      },
      money: (n: number) => {
        this.world.money += n;
        this.day.changed();
      },
      night: (n: number) => {
        this.world.night = n;
        this.forecast = makeForecast(this.world);
      },
      boss: () => isBossNight(this.world.night),
      weather: (name: string) => {
        this.forecast = makeForecast(this.world, name as Weather);
        if (this.mode === 'day') this.day.open(this.world, this.forecast);
        return this.forecast;
      },
      weapons: () => {
        for (const id of Object.keys(WEAPONS)) this.world.addWeapon(id as keyof typeof WEAPONS);
      },
      structs: STRUCTS,
      smooth: smoothstep,
      botDay: () => botDay(this.world),
    };
  }
}
