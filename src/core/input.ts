export type Action =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'fire'
  | 'dash'
  | 'reload'
  | 'grenade'
  | 'pause'
  | 'next'
  | 'prev'
  | 'w1'
  | 'w2'
  | 'w3'
  | 'w4'
  | 'w5'
  | 'w6'
  | 'w7'
  | 'confirm'
  | 'cancel';

export type NavDir = 'up' | 'down' | 'left' | 'right';

const KEY_BINDS: Record<Action, string[]> = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  fire: [],
  dash: ['Space', 'ShiftLeft', 'ShiftRight'],
  reload: ['KeyR'],
  grenade: ['KeyG'],
  pause: ['Escape', 'KeyP'],
  next: ['KeyE'],
  prev: ['KeyQ'],
  w1: ['Digit1', 'Numpad1'],
  w2: ['Digit2', 'Numpad2'],
  w3: ['Digit3', 'Numpad3'],
  w4: ['Digit4', 'Numpad4'],
  w5: ['Digit5', 'Numpad5'],
  w6: ['Digit6', 'Numpad6'],
  w7: ['Digit7', 'Numpad7'],
  confirm: ['Enter', 'NumpadEnter', 'Space'],
  cancel: ['Escape', 'Backspace'],
};

/** ゲームパッド（標準マッピング）のボタン割り当て
 *  RT 撃つ／LT・A ダッシュ／LB・RB 持ち替え／X 装填／Y 手榴弾／START 一時停止 */
const PAD_BINDS: Partial<Record<Action, number[]>> = {
  fire: [7],
  dash: [6, 0],
  reload: [2],
  grenade: [3],
  pause: [9],
  next: [5],
  prev: [4],
  confirm: [0],
  cancel: [1],
  up: [12],
  down: [13],
  left: [14],
  right: [15],
};

const PREVENT = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Tab',
  'Backspace',
]);

export class Input {
  readonly keys = new Set<string>();
  private pressedKeys = new Set<string>();
  private releasedKeys = new Set<string>();
  mouseX = 0;
  mouseY = 0;
  mouseInside = false;
  readonly mouseDown = [false, false, false];
  private mousePressed = [false, false, false];
  /** 左ボタンを押した瞬間に Shift を押していたか（押してから次の更新までに Shift を離しても、押した瞬間の状態で数える） */
  pressShift = false;
  private mouseReleased = [false, false, false];
  wheel = 0;
  lastDevice: 'kbm' | 'pad' = 'kbm';

  // ゲームパッド
  padMoveX = 0;
  padMoveY = 0;
  padAimX = 0;
  padAimY = 0;
  private padButtons: boolean[] = [];
  private padPressed: boolean[] = [];
  private padReleased: boolean[] = [];
  /** メニュー用の方向（十字キーと左スティック。押し続けるとくり返す） */
  nav = { up: false, down: false, left: false, right: false };
  private navDir: NavDir | null = null;
  private navNext = 0;
  /** 画面が切り替わったあと、スティックと十字キーを一度離すまでメニューを動かさない */
  private navHold = false;
  /** ホイールのひと続き（トラックパッドの慣性を含む）。ひと続きで一回だけ持ち替える */
  private wheelBurstEnd = 0;
  private wheelUsed = false;
  private wheelAcc = 0;
  private pad: Gamepad | null = null;
  private rumbleUntil = 0;
  private rumbleStrong = 0;

  /** DOM の画面が前面にあるときは false（ゲーム操作を止める） */
  gameFocus = true;

  private el: HTMLElement | null = null;

  attach(el: HTMLElement): void {
    this.el = el;
    window.addEventListener('keydown', (e) => {
      // Tab はつまみの上でも止める（フォーカスがブラウザの枠へ抜けて、Esc が届かなくなるため）
      if ((PREVENT.has(e.code) && !(e.target instanceof HTMLInputElement)) || e.code === 'Tab') e.preventDefault();
      // 押しっぱなしのくり返しは、押した瞬間に数えない（一時停止の直後に Esc が効き直さないように）
      if (!e.repeat && !this.keys.has(e.code)) this.pressedKeys.add(e.code);
      this.keys.add(e.code);
      this.lastDevice = 'kbm';
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      this.releasedKeys.add(e.code);
    });
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clear();
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // マウスのボタンは、イベントごとに「今押されているボタン（buttons）」から読み直す。
    // 別のボタンを押したまま押した・離したボタンは pointerdown / pointerup ではなく pointermove で届くため
    window.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      this.mouseX = e.clientX - r.left;
      this.mouseY = e.clientY - r.top;
      this.mouseInside = true;
      if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) this.lastDevice = 'kbm';
      // 新しく押したことにするのは、キャンバスの上で別のボタンを押している最中だけ
      // （画面のボタンの上で押してから地面へ引きずってきたものは、地面のクリックにしない）
      this.syncButtons(e.buttons, e.target === el && (this.mouseDown[0] || this.mouseDown[1] || this.mouseDown[2]), e.shiftKey);
    });
    el.addEventListener('pointerdown', (e) => {
      this.syncButtons(e.buttons, true, e.shiftKey);
      // buttons を持たない環境の念のため
      if (e.button >= 0 && e.button <= 2 && !this.mouseDown[e.button]) {
        this.setButton(e.button, true);
        if (e.button === 0) this.pressShift = e.shiftKey;
      }
      this.lastDevice = 'kbm';
    });
    window.addEventListener('pointerup', (e) => {
      this.syncButtons(e.buttons, false);
      if (e.button >= 0 && e.button <= 2 && this.mouseDown[e.button]) this.setButton(e.button, false);
    });
    window.addEventListener('pointercancel', () => {
      for (let b = 0; b < 3; b++) if (this.mouseDown[b]) this.setButton(b, false);
    });
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.onWheel(e);
      },
      { passive: false },
    );
  }

  /** buttons のビット（1:左 2:右 4:中）を、0:左 1:中 2:右 の並びに直して反映する。押した瞬間はキャンバスの上だけで数える */
  private syncButtons(buttons: number, allowPress: boolean, shift = false): void {
    const masks = [1, 4, 2];
    for (let b = 0; b < 3; b++) {
      const down = (buttons & masks[b]) !== 0;
      if (down && !this.mouseDown[b] && allowPress) {
        this.setButton(b, true);
        if (b === 0) this.pressShift = shift;
      } else if (!down && this.mouseDown[b]) this.setButton(b, false);
    }
  }

  private setButton(b: number, down: boolean): void {
    this.mouseDown[b] = down;
    if (down) this.mousePressed[b] = true;
    else this.mouseReleased[b] = true;
  }

  /**
   * ホイール。トラックパッドのひと払いは、慣性の分まで含めて細かいイベントが何十も届くので、
   * 間が 0.15 秒あくまでをひと続きとみなし、ひと続きで一回だけ持ち替える（マウスのホイールは一目盛りごと）
   */
  private onWheel(e: WheelEvent): void {
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 600 : 1;
    const dy = e.deltaY * unit;
    if (Math.abs(dy) < 0.5) return;
    const now = performance.now();
    if (now > this.wheelBurstEnd) {
      this.wheelUsed = false;
      this.wheelAcc = 0;
    }
    this.wheelBurstEnd = now + 150;
    this.wheelAcc += dy;
    if (!this.wheelUsed && Math.abs(this.wheelAcc) >= 4) {
      this.wheelUsed = true;
      this.wheel += Math.sign(this.wheelAcc);
    }
  }

  /** ウィンドウを離れたときや一時停止のとき: 押している状態と、押した瞬間の記録をすべて消す */
  clear(): void {
    this.keys.clear();
    this.mouseDown[0] = this.mouseDown[1] = this.mouseDown[2] = false;
    // パッドのボタンは押したままの状態を残す（消すと、押しっぱなしのボタンが「押した瞬間」に化ける）
    this.consume();
    this.padReleased = [];
  }

  /**
   * このステップで「押した瞬間」をもう使わせない。画面が切り替わったときに呼ぶ
   * （同じ押下が次の画面にも届いて、二度押したことにならないように）
   */
  consume(): void {
    this.pressedKeys.clear();
    this.mousePressed[0] = this.mousePressed[1] = this.mousePressed[2] = false;
    this.padPressed = [];
    this.nav.up = this.nav.down = this.nav.left = this.nav.right = false;
    this.wheel = 0;
    this.navHold = true;
  }

  /** 毎フレームの最初に呼ぶ（ゲームパッドの読み取り） */
  poll(): void {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (const p of pads) {
      if (p && p.connected) {
        pad = p;
        break;
      }
    }
    this.pad = pad;
    if (!pad) {
      this.padMoveX = this.padMoveY = this.padAimX = this.padAimY = 0;
      this.navDir = null;
      // 押したまま接続が切れたボタンは、離したことにする（撃ちっぱなし・長押しの残りを防ぐ）
      for (let i = 0; i < this.padButtons.length; i++) if (this.padButtons[i]) this.padReleased[i] = true;
      this.padButtons = [];
      return;
    }
    const dz = (v: number): number => (Math.abs(v) < 0.18 ? 0 : v);
    this.padMoveX = dz(pad.axes[0] ?? 0);
    this.padMoveY = dz(pad.axes[1] ?? 0);
    this.padAimX = dz(pad.axes[2] ?? 0);
    this.padAimY = dz(pad.axes[3] ?? 0);
    for (let i = 0; i < pad.buttons.length; i++) {
      const b = pad.buttons[i];
      const down = b.pressed || b.value > 0.5;
      if (down && !this.padButtons[i]) {
        this.padPressed[i] = true;
        this.lastDevice = 'pad';
      }
      if (!down && this.padButtons[i]) this.padReleased[i] = true;
      this.padButtons[i] = down;
    }
    if (Math.abs(this.padMoveX) + Math.abs(this.padMoveY) + Math.abs(this.padAimX) + Math.abs(this.padAimY) > 0.4) {
      this.lastDevice = 'pad';
    }
    // メニュー用の方向。倒した瞬間に一度、押し続けると少し待ってからくり返す
    let dir: NavDir | null = null;
    const sx = pad.axes[0] ?? 0;
    const sy = pad.axes[1] ?? 0;
    if (this.padButtons[12]) dir = 'up';
    else if (this.padButtons[13]) dir = 'down';
    else if (this.padButtons[14]) dir = 'left';
    else if (this.padButtons[15]) dir = 'right';
    else if (Math.hypot(sx, sy) > 0.6) dir = Math.abs(sx) > Math.abs(sy) ? (sx > 0 ? 'right' : 'left') : sy > 0 ? 'down' : 'up';
    const now = performance.now();
    // 画面が切り替わる前から倒していた分は、一度戻すまで使わない（歩きながら一時停止すると、選択が勝手に動くため）
    if (this.navHold) {
      if (dir === null) this.navHold = false;
      this.navDir = dir;
      return;
    }
    if (dir !== this.navDir) {
      this.navDir = dir;
      if (dir) {
        this.nav[dir] = true;
        this.navNext = now + 380;
      }
    } else if (dir && now >= this.navNext) {
      this.nav[dir] = true;
      this.navNext = now + 110;
    }
  }

  /** パッドのボタンを押した瞬間か（0:A 1:B 2:X 3:Y 4:LB 5:RB 6:LT 7:RT 8:BACK 9:START 12-15:十字） */
  padTap(i: number): boolean {
    return !!this.padPressed[i];
  }

  padHeld(i: number): boolean {
    return !!this.padButtons[i];
  }

  padUp(i: number): boolean {
    return !!this.padReleased[i];
  }

  /** パッドから押したことにする（昼の指先でのクリックと、B の「もどる」） */
  pressMouse(btn: number): void {
    this.mousePressed[btn] = true;
    if (btn === 0) this.pressShift = false;
  }

  pressKey(code: string): void {
    this.pressedKeys.add(code);
  }

  /** 振動（対応しているパッドだけ）。強いものが鳴っているあいだは、弱いもので上書きしない */
  rumble(strong: number, weak: number, ms: number): void {
    const act = (this.pad as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null)?.vibrationActuator;
    if (!act?.playEffect || this.lastDevice !== 'pad') return;
    const now = performance.now();
    if (now < this.rumbleUntil && strong < this.rumbleStrong) return;
    this.rumbleUntil = now + ms;
    this.rumbleStrong = strong;
    act.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) }).catch(() => undefined);
  }

  isDown(a: Action): boolean {
    for (const k of KEY_BINDS[a]) if (this.keys.has(k)) return true;
    if (a === 'fire' && this.mouseDown[0]) return true;
    if (a === 'grenade' && this.mouseDown[2]) return true;
    const pb = PAD_BINDS[a];
    if (pb) for (const b of pb) if (this.padButtons[b]) return true;
    return false;
  }

  wasPressed(a: Action): boolean {
    for (const k of KEY_BINDS[a]) if (this.pressedKeys.has(k)) return true;
    if (a === 'fire' && this.mousePressed[0]) return true;
    if (a === 'grenade' && this.mousePressed[2]) return true;
    if (a === 'next' && this.wheel > 0) return true;
    if (a === 'prev' && this.wheel < 0) return true;
    const pb = PAD_BINDS[a];
    if (pb) for (const b of pb) if (this.padPressed[b]) return true;
    return false;
  }

  keyPressed(code: string): boolean {
    return this.pressedKeys.has(code);
  }

  mouseWasPressed(btn = 0): boolean {
    return this.mousePressed[btn];
  }

  mouseWasReleased(btn = 0): boolean {
    return this.mouseReleased[btn];
  }

  /** 移動入力（-1..1）。キーとスティックを合成 */
  moveVector(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.isDown('left')) x -= 1;
    if (this.isDown('right')) x += 1;
    if (this.isDown('up')) y -= 1;
    if (this.isDown('down')) y += 1;
    x += this.padMoveX;
    y += this.padMoveY;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }

  /** 1回の論理更新が終わったら呼ぶ（押した瞬間の情報を消す） */
  endStep(): void {
    this.pressedKeys.clear();
    this.releasedKeys.clear();
    this.mousePressed[0] = this.mousePressed[1] = this.mousePressed[2] = false;
    this.mouseReleased[0] = this.mouseReleased[1] = this.mouseReleased[2] = false;
    this.padPressed = [];
    this.padReleased = [];
    this.nav.up = this.nav.down = this.nav.left = this.nav.right = false;
    this.wheel = 0;
  }

  get element(): HTMLElement | null {
    return this.el;
  }
}

export const input = new Input();
