import { angDiff } from '../core/math';
import type { Game } from '../game/game';
import { currentWeapon } from '../game/player';
import type { GEvent } from '../game/types';
import { VEH } from '../game/vehicles';
import { WEAPONS } from '../game/weapons';
import type { World } from '../world/gen';
import { M } from '../world/terrain';
import { MAP, T, TILE, TP } from '../world/tiles';
import type { Renderer3D } from './scene3d';

interface Msg {
  text: string;
  tone: 'info' | 'radio' | 'warn' | 'good';
  t: number;
}

const FONT = '"Barlow Condensed", "Bahnschrift", "Arial Narrow", sans-serif';
const TONE: Record<Msg['tone'], string> = { info: '#e8e4d4', radio: '#a9e38a', warn: '#ff8a6a', good: '#ffd56a' };
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SV', 'V', 'NV'];

function rr(x: CanvasRenderingContext2D, X: number, Y: number, W: number, H: number, r: number) {
  x.beginPath();
  x.moveTo(X + r, Y);
  x.arcTo(X + W, Y, X + W, Y + H, r);
  x.arcTo(X + W, Y + H, X, Y + H, r);
  x.arcTo(X, Y + H, X, Y, r);
  x.arcTo(X, Y, X + W, Y, r);
  x.closePath();
}

function wrap(x: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (x.measureText(test).width > maxW && cur) {
      lines.push(cur);
      cur = w;
    } else cur = test;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Harta în culorile dalelor (o dală = un pixel). */
export function mapImage(w: World): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = MAP;
  const x = c.getContext('2d')!;
  const img = x.createImageData(MAP, MAP);
  for (let i = 0; i < MAP * MAP; i++) {
    const t = w.tiles[i];
    let [r, g, b] = TP[t].color;
    if (t === T.WALL) [r, g, b] = [180, 170, 150];
    if (t === T.ROAD || t === T.BRIDGE) [r, g, b] = [196, 168, 120];
    const h = w.hf.tileH[i] / M;
    const k = t === T.DEEP || t === T.SHALLOW ? 1 : 0.85 + Math.min(0.35, h * 0.025);
    img.data[i * 4] = r * k;
    img.data[i * 4 + 1] = g * k;
    img.data[i * 4 + 2] = b * k;
    img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return c;
}

export class Hud {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  msgs: Msg[] = [];
  toasts: Msg[] = [];
  banner: { title: string; text: string; t: number } | null = null;
  mapOpen = false;
  showFps = false;
  private fog: HTMLCanvasElement;
  private fogT = 0;
  private map: HTMLCanvasElement;
  private hitT = 0;
  private hitKill = false;
  private hitHead = false;
  private dmg: { a: number; t: number }[] = [];
  dpr = 1;

  constructor(canvas: HTMLCanvasElement, w: World) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.fog = document.createElement('canvas');
    this.fog.width = this.fog.height = MAP / 2;
    this.map = mapImage(w);
    this.resize();
  }

  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(window.innerWidth * this.dpr);
    this.canvas.height = Math.round(window.innerHeight * this.dpr);
  }

  reset() {
    this.msgs = [];
    this.toasts = [];
    this.banner = null;
    this.fogT = 0;
    this.dmg = [];
    this.hitT = 0;
  }

  clear() {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  onEvent(e: GEvent, g: Game) {
    const time = g.time;
    if (e.type === 'msg') {
      this.msgs.push({ text: e.text, tone: e.tone, t: time });
      if (this.msgs.length > 4) this.msgs.shift();
    } else if (e.type === 'pickup') {
      this.toasts.push({ text: e.label, tone: 'good', t: time });
      if (this.toasts.length > 4) this.toasts.shift();
    } else if (e.type === 'objective') {
      this.banner = { title: e.done ? 'OBIECTIV ÎNDEPLINIT' : 'OBIECTIV', text: e.text, t: time };
    } else if (e.type === 'hit') {
      if (e.fromPlayer) {
        this.hitT = 0.25;
        this.hitKill = !!e.kill;
        this.hitHead = !!e.head;
      } else if (e.player) {
        // direcția din care ai fost lovit
        this.dmg.push({ a: e.angle + Math.PI, t: 1.2 });
        if (this.dmg.length > 6) this.dmg.shift();
      }
    }
  }

  private updateFog(g: Game) {
    const x = this.fog.getContext('2d')!;
    const n = MAP / 2;
    const img = x.createImageData(n, n);
    for (let i = 0; i < n * n; i++) {
      img.data[i * 4 + 3] = g.explored[i] ? 0 : 215;
      img.data[i * 4] = 8;
      img.data[i * 4 + 1] = 12;
      img.data[i * 4 + 2] = 10;
    }
    x.putImageData(img, 0, 0);
  }

  draw(g: Game, r: Renderer3D, yaw: number, t: number, dt: number) {
    const x = this.ctx;
    const W = window.innerWidth, H = window.innerHeight;
    x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    x.clearRect(0, 0, W, H);
    x.textBaseline = 'alphabetic';
    if (g.time - this.fogT > 0.5) {
      this.fogT = g.time;
      this.updateFog(g);
    }
    const p = g.player;
    const ui = Math.max(0.8, Math.min(1.25, W / 1400));
    this.hitT -= dt;
    for (const d of this.dmg) d.t -= dt;
    this.dmg = this.dmg.filter((d) => d.t > 0);

    const wid = currentWeapon(p);
    const scoped = !p.vehicle && wid === 'sniper' && p.ads > 0.85 && !p.dead;
    if (scoped) this.scope(x, W, H);

    // vignetă roșie când ești rănit
    const hurt = Math.max(p.hurtT > 0 ? p.hurtT * 1.4 : 0, p.hp < 35 ? (1 - p.hp / 35) * (0.5 + 0.2 * Math.sin(t * 5)) : 0);
    if (hurt > 0.02) {
      const gr = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.72);
      gr.addColorStop(0, 'rgba(120,0,0,0)');
      gr.addColorStop(1, `rgba(140,8,4,${Math.min(0.75, hurt)})`);
      x.fillStyle = gr;
      x.fillRect(0, 0, W, H);
    }

    // marcaje peste inamici: „?” și „!”, cu cercul de atenție
    if (!p.dead) this.alerts(x, g, r, W, H);

    // ---- obiective (stânga sus)
    x.save();
    x.scale(ui, ui);
    const pw = 340;
    let y = 18;
    const objLines = g.objectives.map((o, i) => ({ text: o.text, done: g.objDone[i], cur: i === g.objIdx }));
    const visible = objLines.filter((_o, i) => i <= g.objIdx);
    const ph = 44 + visible.length * 22;
    x.fillStyle = 'rgba(10,14,10,0.55)';
    rr(x, 14, y, pw, ph, 8);
    x.fill();
    x.fillStyle = '#c9b77a';
    x.font = `700 12px ${FONT}`;
    x.fillText(`MISIUNEA ${g.missionIndex + 1}  ·  ${g.mission.name.toUpperCase()}  ·  ${g.diff.name.toUpperCase()}`, 28, y + 22);
    const mm = Math.floor(g.time / 60), ss = Math.floor(g.time % 60);
    x.textAlign = 'right';
    x.fillStyle = '#8a8a7a';
    x.fillText(`${mm}:${ss.toString().padStart(2, '0')}`, 14 + pw - 14, y + 22);
    x.textAlign = 'left';
    y += 40;
    for (const o of visible) {
      x.font = `${o.cur ? 700 : 500} 15px ${FONT}`;
      x.fillStyle = o.done ? '#7b8a6a' : o.cur ? '#f3eed8' : '#b0ab96';
      x.fillText((o.done ? '✓ ' : o.cur ? '▸ ' : '· ') + o.text, 28, y);
      y += 22;
    }
    x.restore();

    // ---- busola (sus, la mijloc)
    this.compass(x, g, yaw, W, ui, t);

    // ---- minimapa (dreapta sus)
    const S = 180 * ui;
    this.minimap(x, g, yaw, W - 14 - S, 14, S, t);

    // ---- nivelul de alertă
    const hy = 14 + S + 10;
    const hx = W - 14 - S / 2;
    for (let i = 0; i < 3; i++) {
      const on = g.heat >= i + 1 - 0.01;
      const cx = hx + (i - 1) * 26 * ui;
      x.save();
      x.translate(cx, hy + 10 * ui);
      x.scale(ui, ui);
      x.fillStyle = on ? (g.alarm ? (Math.sin(t * 10) > 0 ? '#ff3b2a' : '#a01a10') : '#ffb43a') : 'rgba(255,255,255,0.15)';
      x.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        const r2 = k % 2 ? 4.5 : 10;
        if (k === 0) x.moveTo(Math.cos(a) * r2, Math.sin(a) * r2);
        else x.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
      }
      x.closePath();
      x.fill();
      x.restore();
    }
    if (g.alarm) {
      x.textAlign = 'center';
      x.font = `800 ${15 * ui}px ${FONT}`;
      x.fillStyle = Math.sin(t * 8) > 0 ? '#ff4a3a' : '#ffb0a0';
      x.fillText('ALARMĂ', hx, hy + 40 * ui);
      x.textAlign = 'left';
    }

    // ---- viață și ascundere (stânga jos)
    x.save();
    x.translate(18, H - 18);
    x.scale(ui, ui);
    x.fillStyle = 'rgba(10,14,10,0.55)';
    rr(x, 0, -92, 270, 92, 8);
    x.fill();
    const bar = (yy: number, v: number, max: number, col: string, label: string) => {
      x.fillStyle = 'rgba(255,255,255,0.08)';
      rr(x, 46, yy, 206, 12, 4);
      x.fill();
      x.fillStyle = col;
      rr(x, 46, yy, Math.max(0, (206 * v) / max), 12, 4);
      x.fill();
      x.fillStyle = '#d8d4c0';
      x.font = `700 12px ${FONT}`;
      x.fillText(label, 12, yy + 10);
    };
    bar(-80, p.hp, p.maxHp, p.hp < 30 ? (Math.sin(t * 8) > 0 ? '#e0402a' : '#90200f') : '#c9412e', `${Math.ceil(p.hp)}`);
    bar(-60, p.armor, 100, '#4f7fb0', `${Math.ceil(p.armor)}`);
    const hidden = p.cover;
    const label = p.vehicle ? 'ÎN VEHICUL' : hidden > 0.75 ? 'ASCUNS' : hidden > 0.45 ? 'PE JUMĂTATE ASCUNS' : 'VIZIBIL';
    const col = p.vehicle ? '#c9b77a' : hidden > 0.75 ? '#8fe07a' : hidden > 0.45 ? '#e0d27a' : '#e08a6a';
    x.font = `700 13px ${FONT}`;
    x.fillStyle = col;
    x.fillText((p.crouch ? '◣ GHEMUIT  ·  ' : p.sprinting ? '» SPRINT  ·  ' : '') + label, 12, -18);
    x.save();
    x.translate(238, -22);
    x.strokeStyle = col;
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(-12, 0);
    x.quadraticCurveTo(0, -10, 12, 0);
    x.quadraticCurveTo(0, 10, -12, 0);
    x.stroke();
    x.fillStyle = col;
    x.globalAlpha = 1 - hidden;
    x.beginPath();
    x.arc(0, 0, 4, 0, Math.PI * 2);
    x.fill();
    x.restore();
    x.restore();

    // ---- armă și muniție (dreapta jos)
    x.save();
    x.translate(W - 18, H - 18);
    x.scale(ui, ui);
    x.fillStyle = 'rgba(10,14,10,0.55)';
    rr(x, -300, -122, 300, 122, 8);
    x.fill();
    x.textAlign = 'right';
    if (p.vehicle) {
      x.fillStyle = '#f3eed8';
      x.font = `700 22px ${FONT}`;
      x.fillText(VEH[p.vehicle.kind].name.toUpperCase(), -16, -78);
      x.font = `600 14px ${FONT}`;
      x.fillStyle = '#b0ab96';
      x.fillText(`Viteză ${Math.round((Math.abs(p.vehicle.speed) / M) * 3.6)} km/h`, -16, -54);
      const hp = p.vehicle.hp / p.vehicle.maxHp;
      x.fillStyle = 'rgba(255,255,255,0.1)';
      x.fillRect(-196, -42, 180, 8);
      x.fillStyle = hp > 0.5 ? '#8fbf5a' : hp > 0.25 ? '#d8b040' : '#d0402a';
      x.fillRect(-196, -42, 180 * Math.max(0, hp), 8);
      x.fillStyle = '#8a8a7a';
      x.font = `500 12px ${FONT}`;
      x.fillText(p.vehicle.kind === 'jeep' ? 'Clic: mitraliera · Spațiu: frână · V: camera · E: cobori' : 'Spațiu: frână · V: camera · E: cobori', -16, -16);
    } else {
      const def = WEAPONS[wid];
      x.fillStyle = '#f3eed8';
      x.font = `700 20px ${FONT}`;
      x.fillText(def.name.toUpperCase(), -16, -78);
      if (def.ammo) {
        const mag = p.mags[wid] ?? 0;
        const reserve = `/ ${p.ammo[def.ammo]}`;
        x.font = `600 18px ${FONT}`;
        const rw = x.measureText(reserve).width;
        x.fillStyle = '#b0ab96';
        x.fillText(reserve, -16, -40);
        x.font = `800 34px ${FONT}`;
        x.fillStyle = mag === 0 ? '#e0604a' : '#f3eed8';
        x.fillText(`${mag}`, -22 - rw, -40);
      } else {
        x.font = `600 16px ${FONT}`;
        x.fillStyle = '#b0ab96';
        x.fillText('Atac din spate = eliminare tăcută', -16, -44);
      }
      if (p.reloadT > 0) {
        x.font = `700 13px ${FONT}`;
        x.fillStyle = '#ffd56a';
        x.textAlign = 'left';
        x.fillText('REÎNCARC...', -284, -44);
        x.textAlign = 'right';
      }
      x.textAlign = 'left';
      const slots: [string, string | null, boolean][] = [
        ['1', 'Cuțit', p.slot === 'melee'],
        ['2', p.side ? WEAPONS[p.side].name : null, p.slot === 'side'],
        ['3', p.main ? WEAPONS[p.main].name : null, p.slot === 'main'],
      ];
      let sx = -284;
      x.font = `600 12px ${FONT}`;
      for (const [k, n, on] of slots) {
        if (!n) continue;
        const txt = `${k} ${n.split(' ')[0]}`;
        const tw = x.measureText(txt).width + 12;
        x.fillStyle = on ? 'rgba(201,183,122,0.9)' : 'rgba(255,255,255,0.1)';
        rr(x, sx, -26, tw, 18, 4);
        x.fill();
        x.fillStyle = on ? '#14160f' : '#c9c4ae';
        x.fillText(txt, sx + 6, -13);
        sx += tw + 5;
      }
      x.textAlign = 'right';
      x.fillStyle = '#c9c4ae';
      x.font = `600 13px ${FONT}`;
      x.fillText(`G grenade ${p.grenades}   H truse ${p.medkits}${p.charges ? `   explozivi ${p.charges}` : ''}`, -16, -104);
    }
    x.restore();
    x.textAlign = 'left';

    // ---- prompt de interacțiune
    if (g.prompt && !p.dead) {
      x.font = `700 ${17 * ui}px ${FONT}`;
      const txt = g.prompt;
      const tw = x.measureText(txt).width;
      const bx = W / 2 - (tw + 54 * ui) / 2, by = H * 0.62;
      x.fillStyle = 'rgba(10,14,10,0.72)';
      rr(x, bx, by, tw + 54 * ui, 34 * ui, 6);
      x.fill();
      x.fillStyle = '#c9b77a';
      rr(x, bx + 6 * ui, by + 6 * ui, 22 * ui, 22 * ui, 4);
      x.fill();
      x.fillStyle = '#14160f';
      x.textAlign = 'center';
      x.fillText('E', bx + 17 * ui, by + 23 * ui);
      x.textAlign = 'left';
      x.fillStyle = '#f3eed8';
      x.fillText(txt, bx + 38 * ui, by + 23 * ui);
    }

    // ---- mesaje
    x.font = `600 ${16 * ui}px ${FONT}`;
    let my = 92 * ui;
    for (const m of this.msgs) {
      const age = g.time - m.t;
      const life = m.tone === 'radio' ? 11 : 6;
      if (age > life) continue;
      const a = Math.min(1, (life - age) / 1, age * 4);
      const lines = wrap(x, m.text, Math.min(620, W * 0.5));
      const bw = Math.max(...lines.map((l) => x.measureText(l).width)) + 30;
      const bh = lines.length * 21 * ui + 14;
      x.globalAlpha = a;
      x.fillStyle = 'rgba(10,14,10,0.7)';
      rr(x, W / 2 - bw / 2, my, bw, bh, 6);
      x.fill();
      x.fillStyle = TONE[m.tone];
      x.fillRect(W / 2 - bw / 2, my + 6, 3, bh - 12);
      x.textAlign = 'center';
      lines.forEach((l, i) => x.fillText(l, W / 2, my + 21 * ui + i * 21 * ui));
      x.textAlign = 'left';
      x.globalAlpha = 1;
      my += bh + 6;
    }
    let ty = H - 150 * ui;
    x.textAlign = 'right';
    x.font = `700 ${15 * ui}px ${FONT}`;
    for (let i = this.toasts.length - 1; i >= 0; i--) {
      const m = this.toasts[i];
      const age = g.time - m.t;
      if (age > 3) continue;
      x.globalAlpha = Math.min(1, 3 - age);
      x.fillStyle = '#ffd56a';
      x.fillText('+ ' + m.text, W - 24, ty);
      ty -= 22 * ui;
    }
    x.globalAlpha = 1;
    x.textAlign = 'left';
    if (this.banner) {
      const age = g.time - this.banner.t;
      if (age < 4) {
        const a = Math.min(1, age * 3, (4 - age) * 1.5);
        x.globalAlpha = a;
        x.textAlign = 'center';
        x.font = `800 ${14 * ui}px ${FONT}`;
        x.fillStyle = this.banner.title.includes('ÎNDEPLINIT') ? '#8fe07a' : '#c9b77a';
        x.fillText(this.banner.title, W / 2, H * 0.3);
        x.font = `700 ${28 * ui}px ${FONT}`;
        x.fillStyle = '#f3eed8';
        x.fillText(this.banner.text, W / 2, H * 0.3 + 34 * ui);
        x.textAlign = 'left';
        x.globalAlpha = 1;
      }
    }

    // ---- ținta, lovituri, daune
    if (!p.dead && !this.mapOpen && !scoped) this.crosshair(x, g, W, H);
    if (this.hitT > 0 && !this.mapOpen) {
      const k = this.hitT / 0.25;
      x.strokeStyle = this.hitKill ? `rgba(255,70,50,${k})` : this.hitHead ? `rgba(255,210,80,${k})` : `rgba(255,255,255,${k})`;
      x.lineWidth = this.hitKill ? 3 : 2;
      const s = 7 + (1 - k) * 4, o = 5;
      x.beginPath();
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        x.moveTo(W / 2 + dx * o, H / 2 + dy * o);
        x.lineTo(W / 2 + dx * (o + s), H / 2 + dy * (o + s));
      }
      x.stroke();
    }
    for (const d of this.dmg) {
      const rel = angDiff(yaw, d.a);
      x.save();
      x.translate(W / 2, H / 2);
      x.rotate(rel);
      x.strokeStyle = `rgba(220,40,30,${Math.min(0.85, d.t)})`;
      x.lineWidth = 7;
      x.beginPath();
      x.arc(0, 0, Math.min(W, H) * 0.18, -0.35, 0.35);
      x.stroke();
      x.restore();
    }
    if (this.mapOpen) this.bigMap(x, g, W, H, t);
    if (this.showFps) {
      x.font = `700 13px ${FONT}`;
      x.fillStyle = '#9fe08a';
      x.textAlign = 'left';
      x.fillText(`${r.fps.toFixed(0)} FPS · ${r.drawCalls} apeluri · ${(r.tris / 1000).toFixed(0)}k triunghiuri`, 18, H - 130 * ui);
    }
  }

  private scope(x: CanvasRenderingContext2D, W: number, H: number) {
    const R = Math.min(W, H) * 0.42;
    x.fillStyle = '#000';
    x.beginPath();
    x.rect(0, 0, W, H);
    x.arc(W / 2, H / 2, R, 0, Math.PI * 2, true);
    x.fill('evenodd');
    const gr = x.createRadialGradient(W / 2, H / 2, R * 0.8, W / 2, H / 2, R);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(1, 'rgba(0,0,0,0.85)');
    x.fillStyle = gr;
    x.beginPath();
    x.arc(W / 2, H / 2, R, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = 'rgba(10,10,10,0.9)';
    x.lineWidth = 1.5;
    x.beginPath();
    x.moveTo(W / 2 - R, H / 2);
    x.lineTo(W / 2 + R, H / 2);
    x.moveTo(W / 2, H / 2 - R);
    x.lineTo(W / 2, H / 2 + R);
    x.stroke();
    x.lineWidth = 4;
    x.beginPath();
    x.moveTo(W / 2 - R, H / 2);
    x.lineTo(W / 2 - R * 0.25, H / 2);
    x.moveTo(W / 2 + R * 0.25, H / 2);
    x.lineTo(W / 2 + R, H / 2);
    x.moveTo(W / 2, H / 2 + R * 0.25);
    x.lineTo(W / 2, H / 2 + R);
    x.stroke();
    for (let i = 1; i <= 4; i++) {
      x.fillStyle = 'rgba(10,10,10,0.9)';
      x.fillRect(W / 2 - 4, H / 2 + i * R * 0.05 - 1, 8, 2);
    }
    x.fillStyle = 'rgba(220,40,30,0.9)';
    x.beginPath();
    x.arc(W / 2, H / 2, 1.6, 0, Math.PI * 2);
    x.fill();
  }

  private crosshair(x: CanvasRenderingContext2D, g: Game, W: number, H: number) {
    const p = g.player;
    const w = currentWeapon(p);
    const def = WEAPONS[p.vehicle ? 'mounted' : w];
    const cx = W / 2, cy = H / 2;
    if (p.ads > 0.6 && !p.vehicle) {
      x.fillStyle = 'rgba(255,90,64,0.9)';
      x.beginPath();
      x.arc(cx, cy, 1.8, 0, Math.PI * 2);
      x.fill();
      return;
    }
    const moveF = p.sprinting ? 2.2 : p.moving > 0.2 ? 1.4 : 1;
    const spread = def.spread * (p.crouch ? 0.65 : 1) * moveF + p.recoil;
    const gap = 6 + (spread * H) / 1.6;
    const a = 1 - p.ads;
    const tick = () => {
      x.beginPath();
      x.moveTo(cx - gap - 8, cy);
      x.lineTo(cx - gap, cy);
      x.moveTo(cx + gap, cy);
      x.lineTo(cx + gap + 8, cy);
      x.moveTo(cx, cy + gap);
      x.lineTo(cx, cy + gap + 8);
      if (w !== 'shotgun') {
        x.moveTo(cx, cy - gap - 8);
        x.lineTo(cx, cy - gap);
      }
      x.stroke();
    };
    x.globalAlpha = a;
    x.strokeStyle = 'rgba(0,0,0,0.55)';
    x.lineWidth = 4;
    tick();
    x.strokeStyle = w === 'knife' && !p.vehicle ? '#c9b77a' : '#f3eed8';
    x.lineWidth = 2;
    tick();
    x.fillStyle = '#ff5a40';
    x.fillRect(cx - 1, cy - 1, 2, 2);
    x.globalAlpha = 1;
    if (p.reloadT > 0 && !p.vehicle) {
      x.strokeStyle = '#ffd56a';
      x.lineWidth = 3;
      x.beginPath();
      x.arc(cx, cy, gap + 16, -Math.PI / 2, -Math.PI / 2 + (1 - p.reloadT / def.reload) * Math.PI * 2);
      x.stroke();
    }
  }

  private alerts(x: CanvasRenderingContext2D, g: Game, r: Renderer3D, W: number, H: number) {
    const p = g.player;
    for (const e of g.enemies) {
      if (e.dead || (e.kind === 'dog' && e.aware < 0.3)) continue;
      const alert = e.state === 'combat' || e.state === 'alarm';
      if (e.aware < 0.05 && !alert && e.state !== 'search') continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d > 1400) continue;
      const head = r.project(e.x, e.y, e.z + 2.35 * M);
      const k = Math.min(1, e.aware);
      const col = alert ? '#ff3b2a' : e.state === 'search' || k > 0.4 ? '#ffc63a' : '#f3eed8';
      if (head && head.x > 0 && head.x < W && head.y > 0 && head.y < H) {
        const s = Math.max(0.6, Math.min(1.4, 500 / Math.max(80, d)));
        x.save();
        x.translate(head.x, head.y);
        x.scale(s, s);
        if (!alert) {
          x.strokeStyle = 'rgba(0,0,0,0.5)';
          x.lineWidth = 5;
          x.beginPath();
          x.arc(0, 0, 11, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
          x.stroke();
          x.strokeStyle = col;
          x.lineWidth = 3;
          x.beginPath();
          x.arc(0, 0, 11, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
          x.stroke();
        }
        x.font = `800 18px ${FONT}`;
        x.textAlign = 'center';
        x.fillStyle = col;
        x.fillText(alert ? '!' : '?', 0, 6);
        x.restore();
      }
      // săgeata din jurul țintei: din ce parte te observă
      if (!alert && k > 0.05 && d < 900) {
        const rel = angDiff(p.angle, Math.atan2(e.y - p.y, e.x - p.x));
        x.save();
        x.translate(W / 2, H / 2);
        x.rotate(rel);
        x.fillStyle = col;
        x.globalAlpha = 0.35 + k * 0.6;
        const R = Math.min(W, H) * 0.12;
        x.beginPath();
        x.moveTo(0, -R - 14 - k * 6);
        x.lineTo(-9, -R);
        x.lineTo(9, -R);
        x.closePath();
        x.fill();
        x.restore();
      }
    }
    x.textAlign = 'left';
    x.globalAlpha = 1;
  }

  private compass(x: CanvasRenderingContext2D, g: Game, yaw: number, W: number, ui: number, t: number) {
    const cw = Math.min(560, W * 0.4) * ui, ch = 30 * ui;
    const X = W / 2 - cw / 2, Y = 14;
    x.save();
    x.fillStyle = 'rgba(10,14,10,0.5)';
    rr(x, X, Y, cw, ch, 6);
    x.fill();
    x.beginPath();
    x.rect(X, Y, cw, ch + 20);
    x.clip();
    const fovA = Math.PI * 0.75;
    const bearing = yaw + Math.PI / 2;
    const toX = (b: number) => X + cw / 2 + (angDiff(bearing, b) / fovA) * cw;
    x.textAlign = 'center';
    for (let i = 0; i < 72; i++) {
      const b = (i / 72) * Math.PI * 2;
      const sx = toX(b);
      if (sx < X || sx > X + cw) continue;
      if (i % 9 === 0) {
        x.font = `800 ${14 * ui}px ${FONT}`;
        x.fillStyle = i === 0 ? '#ffd56a' : '#f3eed8';
        x.fillText(DIRS[i / 9], sx, Y + 20 * ui);
      } else {
        x.fillStyle = 'rgba(240,236,216,0.45)';
        x.fillRect(sx - 0.5, Y + ch - (i % 3 === 0 ? 9 : 5), 1, i % 3 === 0 ? 7 : 3);
      }
    }
    // obiectivele pe busolă
    const p = g.player;
    const px = p.vehicle ? p.vehicle.x : p.x, py = p.vehicle ? p.vehicle.y : p.y;
    let best: { x: number; y: number } | null = null, bd = Infinity;
    for (const o of g.objectiveTargets()) {
      const d = Math.hypot(o.x - px, o.y - py);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    x.restore();
    if (best) {
      const b = Math.atan2(best.y - py, best.x - px) + Math.PI / 2;
      let sx = toX(b);
      const off = sx < X + 8 || sx > X + cw - 8;
      sx = Math.max(X + 8, Math.min(X + cw - 8, sx));
      x.fillStyle = Math.sin(t * 6) > -0.4 ? '#ffd23a' : '#a07a10';
      x.beginPath();
      x.moveTo(sx, Y + ch + 2);
      x.lineTo(sx - 7, Y + ch + 12);
      x.lineTo(sx + 7, Y + ch + 12);
      x.closePath();
      x.fill();
      x.font = `700 ${13 * ui}px ${FONT}`;
      x.textAlign = 'center';
      x.fillStyle = '#ffd56a';
      x.fillText(`${off ? (angDiff(bearing, b) < 0 ? '◂ ' : '') : ''}${Math.round(bd / M)} m${off && angDiff(bearing, b) > 0 ? ' ▸' : ''}`, sx, Y + ch + 26 * ui);
    }
    x.textAlign = 'left';
  }

  private minimap(x: CanvasRenderingContext2D, g: Game, yaw: number, X: number, Y: number, S: number, t: number) {
    const p = g.player;
    const px = p.vehicle ? p.vehicle.x : p.x, py = p.vehicle ? p.vehicle.y : p.y;
    const span = 2000;
    const k = S / span;
    const rot = -yaw - Math.PI / 2;
    x.save();
    x.beginPath();
    x.arc(X + S / 2, Y + S / 2, S / 2, 0, Math.PI * 2);
    x.fillStyle = '#0d2b33';
    x.fill();
    x.clip();
    x.translate(X + S / 2, Y + S / 2);
    x.rotate(rot);
    x.imageSmoothingEnabled = false;
    x.globalAlpha = 0.95;
    const mk = k * TILE;
    x.drawImage(this.map, -px / TILE * mk, -py / TILE * mk, MAP * mk, MAP * mk);
    x.drawImage(this.fog, -px / TILE * mk, -py / TILE * mk, MAP * mk, MAP * mk);
    x.globalAlpha = 1;
    x.imageSmoothingEnabled = true;
    const toM = (wx: number, wy: number) => ({ x: (wx - px) * k, y: (wy - py) * k });
    for (const v of g.vehicles) {
      if (v.dead) continue;
      const m = toM(v.x, v.y);
      x.fillStyle = v.enemyOwned ? '#e08a6a' : '#e8e4d4';
      x.fillRect(m.x - 2.5, m.y - 2.5, 5, 5);
    }
    for (const e of g.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - px, e.y - py);
      const alert = e.state === 'combat' || e.state === 'alarm' || e.state === 'search';
      if (d > 700 && !alert) continue;
      const m = toM(e.x, e.y);
      x.fillStyle = e.state === 'combat' || e.state === 'alarm' ? '#ff3b2a' : alert ? '#ffc63a' : 'rgba(240,240,230,0.85)';
      x.beginPath();
      x.arc(m.x, m.y, 2.6, 0, Math.PI * 2);
      x.fill();
    }
    for (const a of g.allies) {
      if (a.state === 'dead' || a.state === 'safe') continue;
      const m = toM(a.x, a.y);
      x.fillStyle = '#7dff8a';
      x.beginPath();
      x.arc(m.x, m.y, 2.6, 0, Math.PI * 2);
      x.fill();
    }
    for (const o of g.objectiveTargets()) {
      let m = toM(o.x, o.y);
      const d = Math.hypot(m.x, m.y);
      if (d > S / 2 - 6) m = { x: (m.x / d) * (S / 2 - 6), y: (m.y / d) * (S / 2 - 6) };
      x.fillStyle = Math.sin(t * 6) > -0.3 ? '#ffd23a' : '#8a6a10';
      x.beginPath();
      x.moveTo(m.x, m.y - 6);
      x.lineTo(m.x + 5, m.y);
      x.lineTo(m.x, m.y + 6);
      x.lineTo(m.x - 5, m.y);
      x.closePath();
      x.fill();
    }
    x.restore();
    // eroul, mereu cu fața în sus
    x.save();
    x.translate(X + S / 2, Y + S / 2);
    x.fillStyle = '#ffffff';
    x.beginPath();
    x.moveTo(0, -7);
    x.lineTo(-5, 5);
    x.lineTo(0, 2);
    x.lineTo(5, 5);
    x.closePath();
    x.fill();
    x.restore();
    x.strokeStyle = 'rgba(201,183,122,0.7)';
    x.lineWidth = 2;
    x.beginPath();
    x.arc(X + S / 2, Y + S / 2, S / 2, 0, Math.PI * 2);
    x.stroke();
    // nordul pe margine
    const na = rot - Math.PI / 2;
    x.fillStyle = '#c9b77a';
    x.font = `800 12px ${FONT}`;
    x.textAlign = 'center';
    x.fillText('N', X + S / 2 + Math.cos(na) * (S / 2 - 9), Y + S / 2 + Math.sin(na) * (S / 2 - 9) + 4);
    x.textAlign = 'left';
  }

  private bigMap(x: CanvasRenderingContext2D, g: Game, W: number, H: number, t: number) {
    x.fillStyle = 'rgba(5,8,6,0.85)';
    x.fillRect(0, 0, W, H);
    const S = Math.min(W, H) * 0.86;
    const X = (W - S) / 2, Y = (H - S) / 2 + 10;
    x.imageSmoothingEnabled = false;
    x.drawImage(this.map, X, Y, S, S);
    x.drawImage(this.fog, X, Y, S, S);
    x.imageSmoothingEnabled = true;
    x.strokeStyle = '#c9b77a';
    x.lineWidth = 2;
    x.strokeRect(X, Y, S, S);
    const k = S / (MAP * TILE);
    x.textAlign = 'center';
    x.font = `700 13px ${FONT}`;
    for (const poi of Object.values(g.world.pois)) {
      if (poi.id.startsWith('cp')) continue;
      const i = Math.floor(poi.y / TILE / 2) * (MAP / 2) + Math.floor(poi.x / TILE / 2);
      x.fillStyle = g.explored[i] ? '#f3eed8' : 'rgba(200,190,150,0.45)';
      x.fillText(poi.name, X + poi.x * k, Y + poi.y * k - 10);
    }
    for (const o of g.objectiveTargets()) {
      x.fillStyle = Math.sin(t * 6) > -0.3 ? '#ffd23a' : '#8a6a10';
      x.beginPath();
      x.arc(X + o.x * k, Y + o.y * k, 6, 0, Math.PI * 2);
      x.fill();
    }
    const p = g.player;
    const px = p.vehicle ? p.vehicle.x : p.x, py = p.vehicle ? p.vehicle.y : p.y;
    x.save();
    x.translate(X + px * k, Y + py * k);
    x.rotate(p.angle);
    x.fillStyle = '#fff';
    x.beginPath();
    x.moveTo(9, 0);
    x.lineTo(-6, -6);
    x.lineTo(-2, 0);
    x.lineTo(-6, 6);
    x.closePath();
    x.fill();
    x.restore();
    x.font = `700 16px ${FONT}`;
    x.fillStyle = '#c9b77a';
    x.fillText('HARTA INSULEI VALEA TĂCERII  ·  M sau Esc pentru a închide', W / 2, Y - 14);
    x.textAlign = 'left';
  }
}
