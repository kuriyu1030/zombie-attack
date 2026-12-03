// 自動操縦で夜を早回しする（バランスと長時間動作の確認用）
// 使い方: node tools/sim.mjs [夜の数=10] [回数=1]   （CHAR=saki DIFF=1 のように生存者と難しさ、WEATHER=storm で天候も選べる）
//   LEGACY=max で、火種の継承をすべて上げきった状態で始める（きびしい・地獄を開く頃の想定）
// 描画はせず、ゲームの更新だけを 1/60 秒刻みで回す。画面の切り替えはボタンを押して進める。
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME_PATHS = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

// node tools/sim.mjs boss 20 → 第20夜（ボス）から、武器を鍛えきった状態で始める
const bossMode = process.argv[2] === 'boss';
const startNight = bossMode ? Number(process.argv[3] ?? 10) : 1;
const maxNights = bossMode ? startNight : Number(process.argv[2] ?? 10);
const runs = bossMode ? Number(process.argv[4] ?? 1) : Number(process.argv[3] ?? 1);

/** ページの中で動かす: 夜の終わり（またはゲームオーバー）まで進める */
function pageRunNight(limitSteps) {
  const k = window.__kgr;
  const g = k.game;
  const STEP = 1 / 60;
  const t0 = performance.now();
  let steps = 0;
  let peak = 0;
  let minFire = Infinity;
  let minHp = Infinity;
  const trace = [];
  while (steps < limitSteps) {
    g.update(STEP);
    steps++;
    const w = k.world();
    if (g.mode === 'night') {
      peak = Math.max(peak, w.zombies.length);
      minFire = Math.min(minFire, w.fire.hp);
      minHp = Math.min(minHp, w.player.hp);
    }
    if (g.mode !== 'night' && g.mode !== 'dawn' && g.mode !== 'fall') break;
    // 長引いたらボスの様子を記録する
    if (steps > 60 * 120 && steps % 600 === 0) {
      const bosses = w.zombies.filter((z) => ['nushi', 'ooguchi', 'guntai', 'bunshin'].includes(z.kind) && !z.dead);
      for (const b of bosses.slice(0, 3)) {
        const dP = Math.hypot(b.x - w.player.x, b.y - w.player.y);
        trace.push(`t${Math.round(steps / 60)} ${b.kind} 位置(${Math.round(b.x)},${Math.round(b.y)}) 状態${b.state} HP${Math.round(b.hp)}/${Math.round(b.maxHp)} 年${Math.round(b.age)} 追${b.aggroT.toFixed(1)} 距離${Math.round(dP)} 自分(${Math.round(w.player.x)},${Math.round(w.player.y)}) 武器${w.weapon.id}`);
      }
    }
  }
  const w = k.world();
  return {
    mode: g.mode,
    simSec: steps / 60,
    ms: performance.now() - t0,
    night: w.night,
    peak,
    minFire: Math.round(minFire),
    fireMax: Math.round(w.fire.max),
    minHp: Math.round(minHp),
    kills: w.log.kills,
    combo: w.log.maxCombo,
    money: w.money,
    downs: w.player.downs,
    weapons: w.weapons.map((x) => `${x.id}${x.level}`).join(' '),
    structs: w.structs.length,
    weather: w.weather,
    trace,
    fireBy: Object.entries(w.log.fireBy)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}${Math.round(v)}`)
      .join(' '),
  };
}

/** ページの中で動かす: 帳簿 → 籤 → カード → 昼 → 次の夜 を進める */
function pageAdvance() {
  const k = window.__kgr;
  const g = k.game;
  const STEP = 1 / 60;
  const log = [];
  // 去り際の古い画面（.leaving）はタイマーで消えるので、ここでは除外して探す
  const q = (sel) => document.querySelector('.screens > .screen:not(.leaving) ' + sel);
  let pickedCard = false;
  for (let guard = 0; guard < 4000; guard++) {
    const m = g.mode;
    if (m === 'night' || m === 'gameover') break;
    if (guard % 20 === 0) {
      if (m === 'milestone') q('.ms-menu .btn')?.click();
      else if (m === 'results') q('.next-btn')?.click();
      else if (m === 'slot') {
        const stop = q('.slot-stop');
        if (stop && !stop.classList.contains('hide') && !stop.classList.contains('disabled')) stop.click();
        else q('.next-btn')?.click();
      } else if (m === 'cards') {
        const c = q('.card.flipped:not(.gone)');
        if (c && !pickedCard) {
          pickedCard = true;
          log.push('カード:' + (c.querySelector('.card-name')?.textContent ?? '?'));
          c.click();
        }
      } else if (m === 'day') {
        if (window.__simWeather) k.weather(window.__simWeather);
        log.push(...k.botDay());
        g.startNight();
        break;
      }
    }
    g.update(STEP);
  }
  return { mode: g.mode, log, money: k.world().money };
}

async function main() {
  const chrome = CHROME_PATHS.find((p) => existsSync(p));
  if (!chrome) throw new Error('Chrome が見つかりません。CHROME_PATH を指定してください');
  const server = await createServer({ root, logLevel: 'error', server: { port: 5198, strictPort: false } });
  await server.listen();
  const url = server.resolvedUrls?.local?.[0] ?? 'http://localhost:5198/';
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--autoplay-policy=no-user-gesture-required'], defaultViewport: { width: 1280, height: 720 } });
  const errors = [];
  const summary = [];
  try {
    for (let run = 0; run < runs; run++) {
      const page = await browser.newPage();
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console: ${m.text()}`);
      });
      await page.goto(url + '?debug=1', { waitUntil: 'networkidle2', timeout: 60000 });
      await page.waitForFunction(() => !!window.__kgr, { timeout: 30000 });
      await page.evaluate((v) => (window.__simAllStructs = v), !!process.env.ALL_STRUCTS);
      await page.evaluate((v) => (window.__simWeather = v), process.env.WEATHER ?? '');
      await page.evaluate(async (startNight, charId, diff, legacyMax) => {
        const k = window.__kgr;
        k.loop.stop();
        k.game.bot = true;
        // 継承を上げきる（上限は src/game/meta.ts の LEGACY から読む）
        if (legacyMax) {
          const { LEGACY } = await import('/src/game/meta.ts');
          for (const l of LEGACY) k.game.meta.legacy[l.id] = l.max;
        }
        k.game.startNewRun(charId || 'haruto', diff);
        if (startNight > 1) {
          const w = k.world();
          k.night(startNight);
          k.weapons();
          for (const ws of w.weapons) ws.level = 5;
          // 後半らしい状態にする: 火を大きくし、余ったお金で建設と鍛錬
          w.addMods([{ stat: 'fireMax', add: 170 }]);
          w.fire.hp = w.fire.max;
          w.money = 30000;
          k.botDay();
          // 新しい施設の設計図も揃えて、もう一度建てさせる
          if (window.__simAllStructs) {
            for (const id of ['tesla', 'hibuki', 'mortar', 'bench']) w.unlocked.add('bp:' + id);
            w.money = 30000;
            k.botDay();
          }
          w.money = 0;
          if (window.__simWeather) k.weather(window.__simWeather);
          k.game.startNight();
        }
      }, startNight, process.env.CHAR ?? '', Number(process.env.DIFF ?? 0), process.env.LEGACY === 'max');
      console.log(`\n=== 試行 ${run + 1} ===`);
      let reached = 1;
      for (let n = startNight; n <= maxNights; n++) {
        const r = await page.evaluate(pageRunNight, 60 * 600);
        reached = r.night;
        console.log(
          `第${r.night}夜（${r.weather}）: ${r.mode === 'gameover' || r.mode === 'fall' ? '× 篝火が消えた' : r.mode === 'clear' ? '◎ 踏破' : r.mode === 'milestone' ? '○ 突破（節目）' : '○ 突破'}  実時間${(r.ms / 1000).toFixed(1)}s / 夜${r.simSec.toFixed(0)}s  最多${r.peak}体  篝火最低${r.minFire}/${r.fireMax}  体力最低${r.minHp}  倒${r.kills} 連${r.combo} 倒れ${r.downs}  所持${r.money}  [${r.weapons}] 施設${r.structs}`,
        );
        if (r.fireBy) console.log('   篝火を削ったもの: ' + r.fireBy);
        for (const t of r.trace.slice(0, 16)) console.log('   ' + t);
        // 帳簿か節目の短冊なら次の昼へ。踏破・倒れたら、この周回は終わり
        if (r.mode !== 'results' && r.mode !== 'milestone') break;
        const a = await page.evaluate(pageAdvance);
        if (a.log.length) console.log('   昼: ' + a.log.join(' / '));
        if (a.mode !== 'night') {
          console.log(`   （次の夜に進めなかった: ${a.mode}）`);
          break;
        }
      }
      summary.push(reached);
      await page.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  console.log(`\nたどり着いた夜: ${summary.join(', ')}`);
  if (errors.length) {
    console.log('\n--- エラー ---');
    for (const e of [...new Set(errors)].slice(0, 30)) console.log(e);
  } else console.log('エラーなし');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
