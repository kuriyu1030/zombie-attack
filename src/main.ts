import './styles/main.css';
import { input } from './core/input';
import { Loop } from './core/loop';
import { CX, CY } from './game/constants';
import { Game } from './game/game';
import { prewarmZombies } from './gfx/sprites/zombies';

/** 見出しや看板の文字に使うフォントを待つ（読めない環境でも3秒で先へ進む） */
async function waitFonts(): Promise<void> {
  const fonts = document.fonts;
  if (!fonts) return;
  const sample = 'カガリビ火を絶やすな第一夜0123';
  const loads = ['20px "Dela Gothic One"', '500 20px "Zen Kaku Gothic New"', '700 20px "Zen Kaku Gothic New"', '900 20px "Zen Kaku Gothic New"', '600 20px "Klee One"'].map((f) =>
    fonts.load(f, sample).catch(() => []),
  );
  await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, 3000))]);
}

const nextFrame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

async function main(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) return;
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  await waitFonts();
  await nextFrame();
  prewarmZombies();
  const game = new Game(app);
  input.attach(game.canvas);
  game.renderer.ground.pregenerateAround(CX, CY, 700);
  const loop = new Loop({
    update: (dt) => game.update(dt),
    speed: () => game.speedNow(),
    render: (alpha, frameDt) => {
      game.fps = loop.fps;
      game.render(alpha, frameDt);
    },
  });
  await game.boot();
  loop.start();
  const boot = document.getElementById('boot');
  if (boot) {
    boot.classList.add('done');
    window.setTimeout(() => boot.remove(), 1000);
  }
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as { __kgr: unknown }).__kgr = { ...game.debugApi(), loop };
  }
}

void main();
