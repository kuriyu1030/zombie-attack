import { CX, CY } from '../game/constants';
import { BOSS_INFO, isBossKind } from '../game/defs';
import { WEAPONS, weaponParams } from '../game/weapons';
import type { World } from '../game/world';
import type { Camera } from './camera';
import type { Ctx } from './canvas';

interface EdgeWarn {
  angle: number;
  text: string;
  t: number;
  life: number;
}

/** 画面空間に重ねるもの（照準・画面外の矢印） */
export class Overlay {
  warns: EdgeWarn[] = [];
  private time = 0;
  /** 照準の開き具合（撃つと広がる） */
  private bloom = 0;

  addWarn(angle: number, text: string): void {
    this.warns.push({ angle, text, t: 0, life: 4.5 });
  }

  clear(): void {
    this.warns.length = 0;
  }

  update(dt: number): void {
    this.time += dt;
    this.bloom *= Math.exp(-10 * dt);
    for (let i = this.warns.length - 1; i >= 0; i--) {
      const w = this.warns[i];
      w.t += dt;
      if (w.t >= w.life) this.warns.splice(i, 1);
    }
  }

  kick(v: number): void {
    this.bloom = Math.min(1, this.bloom + v);
  }

  draw(ctx: Ctx, w: World, cam: Camera, devW: number, devH: number, mouse: { x: number; y: number } | null, night: boolean): void {
    const dpr = cam.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (night) {
      for (const wr of this.warns) {
        const a = wr.t < 0.3 ? wr.t / 0.3 : wr.t > wr.life - 0.6 ? (wr.life - wr.t) / 0.6 : 1;
        const pulse = 0.75 + 0.25 * Math.sin(this.time * 10);
        this.edgeArrow(ctx, cam, devW, devH, CX + Math.cos(wr.angle) * 900, CY + Math.sin(wr.angle) * 900, '#ff5a3a', wr.text, a * pulse, true);
      }
      // 篝火が画面外
      const fs = cam.worldToScreen(CX, CY);
      if (fs.x < 0 || fs.y < 0 || fs.x > cam.cssW || fs.y > cam.cssH) {
        const hit = w.fire.hitT > 0;
        this.edgeArrow(ctx, cam, devW, devH, CX, CY, hit ? '#ff3a2a' : '#ff9a3c', `篝火 ${Math.ceil(w.fireRatio() * 100)}%`, hit ? 1 : 0.8, false);
      }
      for (const z of w.zombies) {
        if (z.dead) continue;
        const boss = isBossKind(z.kind);
        if (z.kind === 'golden' || boss) {
          const s = cam.worldToScreen(z.x, z.y);
          if (s.x < 0 || s.y < 0 || s.x > cam.cssW || s.y > cam.cssH) {
            this.edgeArrow(ctx, cam, devW, devH, z.x, z.y, z.kind === 'golden' ? '#ffd56a' : '#ff2a1a', z.kind === 'golden' ? '金ピカ' : (BOSS_INFO[z.kind]?.name ?? ''), 0.9, false);
          }
        }
      }
    }
    if (mouse && night) this.crosshair(ctx, w, mouse.x * dpr, mouse.y * dpr, dpr);
  }

  private edgeArrow(ctx: Ctx, cam: Camera, devW: number, devH: number, wx: number, wy: number, color: string, label: string, alpha: number, big: boolean): void {
    const dpr = cam.dpr;
    const s = cam.worldToScreen(wx, wy);
    const cx = devW / 2;
    const cy = devH / 2;
    let tx = s.x * dpr;
    let ty = s.y * dpr;
    const m = 46 * dpr;
    const dx = tx - cx;
    const dy = ty - cy;
    const sx = Math.abs(dx) > 1e-3 ? (devW / 2 - m) / Math.abs(dx) : Infinity;
    const sy = Math.abs(dy) > 1e-3 ? (devH / 2 - m) / Math.abs(dy) : Infinity;
    const k = Math.min(sx, sy, 1);
    tx = cx + dx * k;
    ty = cy + dy * k;
    const ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(tx, ty);
    ctx.save();
    ctx.rotate(ang);
    const sz = (big ? 16 : 11) * dpr;
    ctx.beginPath();
    ctx.moveTo(sz, 0);
    ctx.lineTo(-sz * 0.7, -sz * 0.8);
    ctx.lineTo(-sz * 0.35, 0);
    ctx.lineTo(-sz * 0.7, sz * 0.8);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(10,8,6,0.9)';
    ctx.lineWidth = 3 * dpr;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
    if (label) {
      ctx.font = `${Math.round((big ? 17 : 13) * dpr)}px "Dela Gothic One", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const ox = -Math.cos(ang) * 34 * dpr;
      const oy = -Math.sin(ang) * 26 * dpr;
      ctx.lineWidth = 4 * dpr;
      ctx.strokeStyle = 'rgba(10,8,6,0.9)';
      ctx.lineJoin = 'round';
      ctx.strokeText(label, ox, oy);
      ctx.fillStyle = color;
      ctx.fillText(label, ox, oy);
    }
    ctx.restore();
  }

  private crosshair(ctx: Ctx, w: World, x: number, y: number, dpr: number): void {
    const p = w.player;
    const ws = w.weapon;
    const def = WEAPONS[ws.id];
    const prm = weaponParams(ws.id, ws.level);
    const spread = Math.min(1, prm.spread * 3 + this.bloom * 0.6 + (p.recoil / Math.max(1, def.recoil)) * 0.25);
    const r = (9 + spread * 14) * dpr;
    ctx.save();
    ctx.translate(x, y);
    ctx.lineCap = 'butt';
    // 外側の影
    for (const pass of [0, 1]) {
      ctx.strokeStyle = pass === 0 ? 'rgba(8,6,4,0.85)' : p.downed ? 'rgba(233,225,207,0.35)' : '#efe7d4';
      ctx.lineWidth = (pass === 0 ? 4 : 2) * dpr;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.arc(0, 0, r, a - 0.42, a + 0.42);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, (pass === 0 ? 2.4 : 1.4) * dpr, 0, Math.PI * 2);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
    }
    // 装填
    if (p.reloadT > 0) {
      const k = 1 - p.reloadT / Math.max(0.01, p.reloadDur);
      ctx.strokeStyle = 'rgba(8,6,4,0.85)';
      ctx.lineWidth = 5 * dpr;
      ctx.beginPath();
      ctx.arc(0, 0, r + 7 * dpr, -Math.PI / 2, Math.PI * 1.5);
      ctx.stroke();
      ctx.strokeStyle = '#ff9a3c';
      ctx.lineWidth = 3 * dpr;
      ctx.beginPath();
      ctx.arc(0, 0, r + 7 * dpr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k);
      ctx.stroke();
    } else {
      // 弾が少ないとき
      const mag = w.magSize(ws);
      if (ws.ammo <= mag * 0.25) {
        ctx.font = `${Math.round(11 * dpr)}px "Dela Gothic One", sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = ws.ammo === 0 ? '#ff5a4a' : '#ffcf7a';
        ctx.strokeStyle = 'rgba(8,6,4,0.85)';
        ctx.lineWidth = 3 * dpr;
        const s = ws.ammo === 0 ? 'R' : String(ws.ammo);
        ctx.strokeText(s, r + 6 * dpr, r * 0.6);
        ctx.fillText(s, r + 6 * dpr, r * 0.6);
      }
    }
    ctx.restore();
  }
}
