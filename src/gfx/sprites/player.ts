import type { WeaponId } from '../../game/weapons';
import { circlePath, domeFill, ellipsePath, shade, type Ctx } from '../canvas';

const OUT = '#141010';

export interface Look {
  jacket: string;
  hair: string;
  band: string;
  skin: string;
  pack: string;
}

export const LOOKS: Record<string, Look> = {
  haruto: { jacket: '#d8682c', hair: '#2a2019', band: '#b3202a', skin: '#e2b48c', pack: '#4d5a3a' },
  genzo: { jacket: '#5d6b7a', hair: '#6b6660', band: '#e0c060', skin: '#d6a47c', pack: '#6a4a30' },
  saki: { jacket: '#4f6b3a', hair: '#1c1614', band: '#d9d2c0', skin: '#e8bf98', pack: '#5a4632' },
  takeshi: { jacket: '#c9a227', hair: '#20180f', band: '#2b2b2b', skin: '#d9a77d', pack: '#8a2a20' },
  minami: { jacket: '#36597a', hair: '#7a3a26', band: '#e07b39', skin: '#ecc6a2', pack: '#3a3e42' },
  yuki: { jacket: '#e6e2da', hair: '#2a1e1a', band: '#c0303a', skin: '#efcaa8', pack: '#7a8a96' },
};

function limb(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, w: number, col: string): void {
  ctx.lineCap = 'round';
  ctx.strokeStyle = OUT;
  ctx.lineWidth = w + 3;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.strokeStyle = col;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function box(ctx: Ctx, x: number, y: number, w: number, h: number, col: string, lw = 1.6): void {
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.lineWidth = lw * 2;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.fillStyle = col;
  ctx.fill();
}

const METAL = '#2c2f34';
const METAL_HI = '#4a4f57';
const WOOD = '#6e4a2c';

/** 武器を描く（手元を原点、+x が銃口方向） */
export function drawWeapon(ctx: Ctx, id: WeaponId, spin: number): void {
  switch (id) {
    case 'pistol':
      box(ctx, 0, -2.2, 11, 4.4, METAL);
      ctx.fillStyle = METAL_HI;
      ctx.fillRect(1, -2.2, 9, 1.2);
      break;
    case 'shotgun':
      box(ctx, -10, -2.4, 10, 4.8, WOOD);
      box(ctx, 0, -1.8, 26, 3.6, METAL);
      box(ctx, 8, -2.6, 8, 5.2, shade(WOOD, -0.2));
      ctx.fillStyle = METAL_HI;
      ctx.fillRect(1, -1.8, 24, 1);
      break;
    case 'smg':
      box(ctx, -4, -2.6, 18, 5.2, METAL);
      box(ctx, 14, -1.4, 7, 2.8, METAL);
      box(ctx, 4, 2.6, 3.6, 6, shade(METAL, -0.2));
      ctx.fillStyle = METAL_HI;
      ctx.fillRect(-3, -2.6, 16, 1.2);
      break;
    case 'rifle':
      box(ctx, -12, -2.2, 12, 4.4, WOOD);
      box(ctx, 0, -1.6, 34, 3.2, METAL);
      box(ctx, 4, -3.4, 12, 3, '#1a1c1f');
      ctx.fillStyle = '#7fa7d9';
      ctx.fillRect(14, -3.2, 1.6, 2.6);
      break;
    case 'flamer':
      box(ctx, -6, -3, 16, 6, '#3a3d42');
      box(ctx, 10, -1.6, 14, 3.2, METAL);
      box(ctx, 22, -2.4, 4, 4.8, '#5a3a2a');
      break;
    case 'launcher':
      box(ctx, -6, -4, 12, 8, '#3d4434');
      circlePath(ctx, 2, 0, 5.4);
      ctx.lineWidth = 3;
      ctx.strokeStyle = OUT;
      ctx.stroke();
      ctx.fillStyle = '#4b5440';
      ctx.fill();
      box(ctx, 6, -3, 20, 6, '#2f3529');
      ctx.fillStyle = '#121410';
      ctx.fillRect(24, -2, 2, 4);
      break;
    case 'minigun': {
      box(ctx, -6, -5, 14, 10, '#3a3a3a');
      box(ctx, 8, -4.4, 26, 8.8, METAL);
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 0.9;
      for (let i = 0; i < 4; i++) {
        const y = Math.sin(spin + (i * Math.PI) / 2) * 3.2;
        ctx.beginPath();
        ctx.moveTo(9, y);
        ctx.lineTo(34, y);
        ctx.stroke();
      }
      box(ctx, 30, -4.8, 3, 9.6, METAL_HI, 1);
      break;
    }
  }
}

const TWO_HAND: Record<WeaponId, [number, number]> = {
  pistol: [14, 14],
  shotgun: [9, 20],
  smg: [7, 17],
  rifle: [8, 22],
  flamer: [6, 18],
  launcher: [4, 14],
  minigun: [2, 22],
};

export interface PlayerPose {
  walk: number;
  recoil: number;
  weapon: WeaponId;
  spin: number;
  moving: boolean;
  sitting: boolean;
  dash: number;
  t: number;
}

/** プレイヤー（+x を向く、原点が中心） */
export function drawPlayerBody(ctx: Ctx, look: Look, pose: PlayerPose): void {
  const ph = pose.walk * Math.PI;
  const step = pose.moving ? Math.sin(ph) * 4.5 : 0;
  const rc = -pose.recoil * 0.6;

  // 足
  if (!pose.sitting) {
    ctx.fillStyle = '#231d19';
    ellipsePath(ctx, -1 + step, -5, 4, 2.6);
    ctx.fill();
    ellipsePath(ctx, -1 - step, 5, 4, 2.6);
    ctx.fill();
  } else {
    ctx.fillStyle = '#2e3440';
    ellipsePath(ctx, 8, -4, 7, 3);
    ctx.fill();
    ellipsePath(ctx, 8, 4, 7, 3);
    ctx.fill();
  }

  // 火炎放射器のタンク（背中）
  if (pose.weapon === 'flamer') {
    for (const y of [-4.5, 4.5]) {
      ellipsePath(ctx, -11, y, 5, 4.2);
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = OUT;
      ctx.stroke();
      ctx.fillStyle = domeFill(ctx, -11, y, 5, '#a3322a');
      ctx.fill();
    }
  } else {
    // リュック
    ctx.beginPath();
    ctx.roundRect(-15, -8, 9, 16, 3);
    ctx.lineWidth = 3;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.fillStyle = domeFill(ctx, -10.5, 0, 9, look.pack, 0.2, -0.35);
    ctx.fill();
    ctx.strokeStyle = shade(look.pack, -0.4);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-14, -3);
    ctx.lineTo(-7, -3);
    ctx.stroke();
  }

  // 胴（ジャケット）
  ellipsePath(ctx, -1, 0, 8.6, 12);
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.fillStyle = domeFill(ctx, -1, 0, 12, look.jacket, 0.22, -0.38);
  ctx.fill();
  // ファスナーと襟
  ctx.strokeStyle = shade(look.jacket, -0.45);
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(5, 0);
  ctx.lineTo(7.2, 0);
  ctx.stroke();

  // 腕と武器
  const [rearX, frontX] = TWO_HAND[pose.weapon];
  if (pose.sitting) {
    limb(ctx, 1, -9.5, 8, -5, 4.4, look.jacket);
    limb(ctx, 1, 9.5, 8, 5, 4.4, look.jacket);
    ctx.fillStyle = look.skin;
    circlePath(ctx, 9.5, -4, 2.5);
    ctx.fill();
    circlePath(ctx, 9.5, 4, 2.5);
    ctx.fill();
  } else {
    ctx.save();
    ctx.translate(rc, 0);
    const gripY = pose.weapon === 'pistol' ? 0.5 : 2;
    // 奥の腕（前の手）
    limb(ctx, 1, -9.5, frontX, -1.5 + (pose.weapon === 'pistol' ? 1 : 0), 4.2, look.jacket);
    // 手前の腕（引き金の手）
    limb(ctx, 1, 9.5, rearX, gripY + 1.5, 4.2, look.jacket);
    ctx.save();
    ctx.translate(rearX - 2, 0.5);
    drawWeapon(ctx, pose.weapon, pose.spin);
    ctx.restore();
    ctx.fillStyle = look.skin;
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 1.2;
    circlePath(ctx, frontX, -1.2, 2.5);
    ctx.stroke();
    ctx.fill();
    circlePath(ctx, rearX, gripY + 1.2, 2.5);
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  // 頭（髪とバンダナ）
  const hx = 1.5;
  circlePath(ctx, hx, 0, 6.4);
  ctx.lineWidth = 2.8;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.fillStyle = domeFill(ctx, hx, 0, 6.4, look.hair, 0.3, -0.3);
  ctx.fill();
  // バンダナの帯
  ctx.strokeStyle = look.band;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(hx, 0, 5.6, -1.2, 1.2);
  ctx.stroke();
  // 結び目となびく端
  const flutter = Math.sin(pose.t * 9) * 1.6 + (pose.moving ? 1.5 : 0);
  ctx.fillStyle = look.band;
  ctx.beginPath();
  ctx.moveTo(hx - 5.5, -1.2);
  ctx.quadraticCurveTo(hx - 11, -2 + flutter, hx - 14, -3 + flutter * 1.4);
  ctx.lineTo(hx - 12.5, 0.6 + flutter);
  ctx.quadraticCurveTo(hx - 9, 1, hx - 5.5, 1.4);
  ctx.closePath();
  ctx.fill();
  // 髪のつや
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  circlePath(ctx, hx - 1.5, -1.8, 2.2);
  ctx.fill();
}
