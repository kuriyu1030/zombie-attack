// 画面の自動撮影（見た目の確認用）
// 使い方: node tools/shot.mjs [場面...]   例) node tools/shot.mjs title night day
// 場面: title / night / fight / day / results / slot / cards / over / boss / camp / legacy / zoo / towers / weather / journal / feat
// 画像は screenshots/ に保存される（リポジトリには入れない）
import { mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'screenshots');
const CHROME_PATHS = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

const W = Number(process.env.SHOT_W ?? 1600);
const H = Number(process.env.SHOT_H ?? 900);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const scenes = {
  async title(page) {
    await sleep(2500);
  },
  // 山の日誌（いくつか書き込んだ状態）
  async journal(page) {
    await sleep(1500);
    await page.evaluate(() => {
      const g = window.__kgr.game;
      const m = g.meta;
      m.records.runs = Math.max(3, m.records.runs);
      const now = Date.now();
      for (const id of ['n1', 'n5', 'n10', 'b_nushi', 'c50', 'g1', 'elite', 'firesafe', 'awaken', 'jackpot', 'rich', 'sky10']) {
        if (!m.achievements.includes(id)) m.achievements.push(id);
        m.featAt[id] = now - Math.floor(Math.random() * 9) * 86400000;
      }
      g.showTitleScreen();
    });
    await sleep(400);
    await page.evaluate(() => {
      const item = [...document.querySelectorAll('.menu-item')].find((e) => e.textContent.includes('山の日誌'));
      item?.click();
    });
    await sleep(900);
  },
  // 日誌に書いた知らせ（夜の最中）
  async feat(page) {
    await page.evaluate(() => window.__kgr.game.startNewRun());
    await sleep(3200);
    await page.evaluate(() => {
      const g = window.__kgr.game;
      document.querySelectorAll('.banner, .hud-hint').forEach((e) => e.classList.remove('on'));
      g.meta.achievements = g.meta.achievements.filter((id) => id !== 'n1' && id !== 'c50');
      const w = g.world;
      w.run.maxCombo = 60;
      g.checkFeats('dawn');
    });
    await sleep(1300);
  },
  async night(page) {
    await page.evaluate(() => window.__kgr.game.startNewRun());
    await page.mouse.move(W * 0.62, H * 0.4);
    await sleep(6000);
  },
  async fight(page) {
    await page.evaluate(() => {
      const k = window.__kgr;
      k.game.startNewRun();
      k.night(6);
      const w = k.world();
      w.night = 6;
      k.weapons();
      w.player.weapon = 2;
    });
    await sleep(800);
    await page.evaluate(() => {
      const k = window.__kgr;
      const w = k.world();
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2;
        const z = w.spawnZombie(i % 5 === 0 ? 'runner' : i % 7 === 0 ? 'brute' : 'walker', 1200 + Math.cos(a) * 330, 1200 + Math.sin(a) * 260, i % 9 === 0 ? 1 : 0);
        z.spawnT = 1;
      }
    });
    await page.mouse.move(W * 0.72, H * 0.42);
    await page.mouse.down();
    await sleep(1600);
    await page.mouse.move(W * 0.3, H * 0.6);
    await sleep(900);
    await page.mouse.up();
    await sleep(150);
  },
  // BOSS=ooguchi / guntai で他のボス、BOSS_WAIT でミリ秒を変えられる
  async boss(page) {
    await page.evaluate((kind) => {
      const k = window.__kgr;
      k.game.startNewRun();
      const w = k.world();
      w.night = kind === 'guntai' ? 15 : kind === 'ooguchi' ? 10 : 5;
      const z = w.spawnZombie(kind, 1200 + 380, 1200 - 120);
      z.spawnT = 1;
      z.aggroT = 30;
      w.player.hp = w.stats.maxHp = 9999;
    }, process.env.BOSS ?? 'nushi');
    await page.mouse.move(W * 0.7, H * 0.4);
    await sleep(Number(process.env.BOSS_WAIT ?? 3500));
  },
  async results(page) {
    await page.evaluate(() => {
      const k = window.__kgr;
      k.game.startNewRun();
    });
    await sleep(1500);
    await page.evaluate(() => {
      const k = window.__kgr;
      const w = k.world();
      w.log.kills = 84;
      w.log.maxCombo = 31;
      w.log.coins = 412;
      k.skipNight();
    });
    await sleep(8500);
  },
  async slot(page) {
    await scenes.results(page);
    await page.keyboard.press('Enter');
    await sleep(1100);
    await page.keyboard.press('Space');
    await sleep(500);
    await page.keyboard.press('Space');
    await sleep(500);
    await page.keyboard.press('Space');
    await sleep(2200);
  },
  async cards(page) {
    await scenes.slot(page);
    await page.keyboard.press('Enter');
    await sleep(2200);
  },
  async day(page) {
    await scenes.cards(page);
    await page.keyboard.press('Digit1');
    await sleep(1200);
    // ALL_BP=1 で設計図を全部持たせる。TAB=blueprint などで店の棚を選ぶ
    await page.evaluate(
      (allBp, tab, weather) => {
        const k = window.__kgr;
        k.money(900);
        if (allBp) for (const id of Object.keys(k.structs)) k.world().unlocked.add('bp:' + id);
        if (tab) k.game.day.tab = tab;
        if (weather) k.weather(weather);
        k.game.day.refresh();
      },
      !!process.env.ALL_BP,
      process.env.TAB ?? '',
      process.env.WEATHER ?? '',
    );
    await page.keyboard.press('Digit1');
    await page.mouse.move(W * 0.56, H * 0.36);
    await sleep(2500);
  },
  // 敵の見本（全種類を篝火のまわりに並べ、時間を止めて撮る）
  async zoo(page) {
    await page.evaluate(
      (v, x, y) => {
        window.__zooView = v;
        window.__zooX = x;
        window.__zooY = y;
      },
      process.env.ZOO_VIEW ?? '820',
      process.env.ZOO_X ?? '0',
      process.env.ZOO_Y ?? '0',
    );
    await page.evaluate(() => window.__kgr.game.startNewRun());
    await sleep(1500);
    await page.evaluate(() => {
      const k = window.__kgr;
      const g = k.game;
      const w = k.world();
      k.loop.stop();
      w.zombies.length = 0;
      const cx = w.player.x;
      const cy = w.player.y;
      const small = ['walker', 'runner', 'bloater', 'spitter', 'brute', 'dog', 'golden', 'screamer', 'shield', 'crawler'];
      small.forEach((kind, i) => {
        const x = cx - 470 + i * 104;
        const y = cy - 230;
        const z = w.spawnZombie(kind, x, y);
        z.spawnT = 1;
        z.angle = Math.PI / 2;
        if (kind === 'screamer') z.windup = 0.6;
      });
      const big = [
        ['nushi', cx - 420, cy + 40],
        ['ooguchi', cx - 110, cy + 60],
        ['guntai', cx + 250, cy + 40],
        ['bunshin', cx + 470, cy - 60],
      ];
      for (const [kind, x, y] of big) {
        const z = w.spawnZombie(kind, x, y);
        z.spawnT = 1;
        z.angle = Math.PI / 2;
        if (kind === 'ooguchi') {
          z.state = 2;
          z.stateT = 1;
        }
        if (kind === 'guntai') {
          z.state = 1;
          z.stateT = 0.7;
          z.aims = [Math.PI / 2, Math.PI / 2 - 0.8, Math.PI / 2 + 0.8];
        }
      }
      g.renderer.darkness = 0.3;
      // 近くで見る（ZOO_VIEW で表示する高さ、ZOO_X/ZOO_Y で中心をずらす）
      const view = Number(window.__zooView || 820);
      g.cam.viewH = g.cam.targetViewH = view;
      g.cam.zoom = g.cam.cssH / view;
      g.cam.x = cx + Number(window.__zooX || 0);
      g.cam.y = cy + Number(window.__zooY || 0);
      g.hud.show(false);
      document.querySelectorAll('.banner').forEach((e) => e.remove());
      for (let i = 0; i < 3; i++) g.render(1, 1 / 60);
    });
    await sleep(300);
  },
  // 天候の夜（WEATHER=storm / wind / snow / fireflies / rain / fog ...）
  async weather(page) {
    const name = process.env.WEATHER ?? 'storm';
    await page.evaluate((name) => {
      const k = window.__kgr;
      k.game.startNewRun();
      const w = k.world();
      w.night = 9;
      k.weather(name);
      k.game.startNight();
      w.player.hp = w.stats.maxHp = 9999;
      k.weapons();
      w.player.weapon = 4;
    }, name);
    await sleep(1500);
    await page.evaluate((name) => {
      const k = window.__kgr;
      const w = k.world();
      document.querySelectorAll('.banner').forEach((e) => e.remove());
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        const r = 260 + (i % 4) * 60;
        const z = w.spawnZombie(i % 6 === 0 ? 'runner' : 'walker', 1200 + Math.cos(a) * r, 1200 + Math.sin(a) * r * 0.8);
        z.spawnT = 1;
        if (name === 'wind' && i % 5 === 0) {
          z.burn = 4;
          z.burnDps = 3;
        }
      }
      if (name === 'storm') w.stormT = 0.2;
      if (name === 'snow') {
        w.player.x = 1200 + 640;
        w.player.y = 1200 + 60;
      }
    }, name);
    await sleep(Number(process.env.WEATHER_WAIT ?? 2600));
  },
  // 新しい施設が働いているところ
  async towers(page) {
    await page.evaluate(() => {
      const k = window.__kgr;
      k.game.startNewRun();
      const w = k.world();
      w.night = 8;
      w.player.hp = w.stats.maxHp = 9999;
      const fc = Math.floor(1200 / 40);
      const plan = [
        ['hibuki', fc + 3, fc - 1],
        ['tesla', fc - 3, fc - 1],
        ['mortar', fc, fc + 3],
        ['bench', fc - 2, fc + 2],
        ['barricade', fc + 5, fc - 2],
        ['barricade', fc + 5, fc - 1],
        ['barricade', fc + 5, fc],
      ];
      for (const [id, cx, cy] of plan) {
        w.unlocked.add('bp:' + id);
        const s = w.placeStruct(id, cx, cy, k.structs[id]);
        if (id === 'barricade') s.hp = s.maxHp * 0.4;
      }
      w.flowDirty = true;
    });
    await sleep(600);
    await page.evaluate(() => {
      const k = window.__kgr;
      const w = k.world();
      const kinds = ['walker', 'walker', 'runner', 'shield', 'walker', 'crawler'];
      for (let i = 0; i < 30; i++) {
        const a = (i / 30) * Math.PI * 2;
        const r = i % 3 === 0 ? 520 : 300;
        const z = w.spawnZombie(kinds[i % kinds.length], 1200 + Math.cos(a) * r, 1200 + Math.sin(a) * r * 0.8);
        z.spawnT = 1;
      }
    });
    await sleep(Number(process.env.TOWER_WAIT ?? 1400));
    // TOWER_VIEW を渡すと、止めて近くから見る
    await page.evaluate((view) => {
      const k = window.__kgr;
      const g = k.game;
      document.querySelectorAll('.banner, .hud-hint').forEach((e) => e.classList.remove('on'));
      document.querySelectorAll('.banner').forEach((e) => e.remove());
      if (!view) return;
      k.loop.stop();
      g.cam.viewH = g.cam.targetViewH = view;
      g.cam.zoom = g.cam.cssH / view;
      g.cam.x = 1200;
      g.cam.y = 1200;
      for (let i = 0; i < 3; i++) g.render(1, 1 / 60);
    }, Number(process.env.TOWER_VIEW ?? 0));
    await sleep(200);
  },
  async camp(page) {
    await page.evaluate(() => {
      const g = window.__kgr.game;
      g.meta.records.runs = 3;
      g.meta.records.bestNight = 7;
      g.meta.hidane = 52;
      g.meta.survivors = ['genzo'];
      g.openCamp();
    });
    await sleep(1200);
    await page.keyboard.press('ArrowRight');
    await sleep(600);
  },
  async legacy(page) {
    await page.evaluate(() => {
      const g = window.__kgr.game;
      g.meta.records.runs = 3;
      g.meta.hidane = 52;
      g.meta.legacy = { funds: 2, wood: 1 };
      g.showTitleScreen();
    });
    await sleep(700);
    await page.evaluate(() => {
      const items = [...document.querySelectorAll('.screens > .screen:not(.leaving) .menu-item')];
      items.find((e) => e.textContent.includes('火種の継承'))?.click();
    });
    await sleep(900);
  },
  async over(page) {
    await page.evaluate(() => window.__kgr.game.startNewRun());
    await sleep(1200);
    await page.evaluate(() => {
      const w = window.__kgr.world();
      w.fire.hp = 1;
      w.hurtFire(5);
    });
    await sleep(7500);
  },
};

async function main() {
  const want = process.argv.slice(2);
  const names = want.length ? want : ['title', 'night', 'fight', 'day'];
  const chrome = CHROME_PATHS.find((p) => existsSync(p));
  if (!chrome) throw new Error('Chrome が見つかりません。CHROME_PATH を指定してください');
  await mkdir(outDir, { recursive: true });
  const server = await createServer({ root, logLevel: 'error', server: { port: 5199, strictPort: false } });
  await server.listen();
  const url = server.resolvedUrls?.local?.[0] ?? 'http://localhost:5199/';
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
    defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
  });
  const errors = [];
  try {
    for (const name of names) {
      const fn = scenes[name];
      if (!fn) {
        console.log(`不明な場面: ${name}`);
        continue;
      }
      const page = await browser.newPage();
      page.on('console', (m) => {
        if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${name}] ${m.type()}: ${m.text()}`);
      });
      page.on('pageerror', (e) => errors.push(`[${name}] pageerror: ${e.message}`));
      await page.goto(url + '?debug=1', { waitUntil: 'networkidle2', timeout: 60000 });
      await page.waitForFunction(() => !!window.__kgr, { timeout: 30000 });
      const t0 = Date.now();
      await fn(page);
      const fps = await page.evaluate(() => window.__kgr.game.fps);
      const file = path.join(outDir, `${name}.png`);
      await page.screenshot({ path: file });
      console.log(`撮影: ${file}（${((Date.now() - t0) / 1000).toFixed(1)}秒, fps ${Math.round(fps)}）`);
      await page.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  if (errors.length) {
    console.log('\n--- コンソールのエラー・警告 ---');
    for (const e of errors) console.log(e);
  } else console.log('コンソールのエラーなし');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
