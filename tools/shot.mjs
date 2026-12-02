// 画面の自動撮影（見た目の確認用）
// 使い方: node tools/shot.mjs [場面...]   例) node tools/shot.mjs title night day
// 場面: title / night / fight / day / results / slot / cards / over / boss / camp / legacy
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
  async boss(page) {
    await page.evaluate(() => {
      const k = window.__kgr;
      k.game.startNewRun();
      const w = k.world();
      w.night = 5;
      const z = w.spawnZombie('nushi', 1200 + 380, 1200 - 120);
      z.spawnT = 1;
    });
    await page.mouse.move(W * 0.7, H * 0.4);
    await sleep(3500);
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
    await page.evaluate(() => {
      const k = window.__kgr;
      k.money(900);
    });
    await page.keyboard.press('Digit1');
    await page.mouse.move(W * 0.56, H * 0.36);
    await sleep(2500);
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
