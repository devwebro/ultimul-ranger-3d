import * as THREE from 'three';
import { hash2, valueNoise } from '../core/rng';
import type { World } from '../world/gen';
import { MAP, T, TILE, TP } from '../world/tiles';

/** Texturi generate din cod pe canvas: nicio imagine descărcată. */

function canvas(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function toTex(c: HTMLCanvasElement, repeat = true, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Zgomot periodic (se repetă fără cusătură la `per`). */
function tileNoise(x: number, y: number, per: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const h = (a: number, b: number) => hash2(((a % per) + per) % per, ((b % per) + per) % per, seed);
  const s = (t: number) => t * t * (3 - 2 * t);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  const u = s(xf), v = s(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbmTile(x: number, y: number, per: number, seed: number, oct = 4): number {
  let s = 0, amp = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) {
    s += tileNoise(x * f, y * f, per * f, seed + i * 13) * amp;
    n += amp;
    amp *= 0.5;
    f *= 2;
  }
  return s / n;
}

type RGB = [number, number, number];

function paint(size: number, fn: (x: number, y: number) => RGB | [number, number, number, number]): HTMLCanvasElement {
  const [c, x] = canvas(size);
  const img = x.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let i = 0; i < size; i++) {
    const v = fn(i, y);
    const o = (y * size + i) * 4;
    img.data[o] = v[0];
    img.data[o + 1] = v[1];
    img.data[o + 2] = v[2];
    img.data[o + 3] = v.length > 3 ? (v as number[])[3] : 255;
  }
  x.putImageData(img, 0, 0);
  return c;
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Detaliu gri pentru teren (se înmulțește cu culoarea hărții). */
export function detailTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = paint(S, (x, y) => {
    const n = fbmTile(x / 16, y / 16, 16, 5, 4) * 0.7 + tileNoise(x / 3, y / 3, 256 / 3, 9) * 0.3;
    const v = clamp255(110 + (n - 0.5) * 150);
    return [v, v, v];
  });
  return toTex(c, true, false);
}

/** Harta colorată a insulei, folosită ca textură pe teren (8 px pe dală). */
export function mapTexture(w: World): THREE.CanvasTexture {
  const P = 8;
  const S = MAP * P;
  const [c, x] = canvas(S);
  const img = x.createImageData(S, S);
  const base: RGB[] = TP.map((t) => t.color as RGB);
  const over: Partial<Record<number, RGB>> = {
    [T.GRASS]: [78, 112, 44],
    [T.TALLGRASS]: [96, 116, 46],
    [T.JUNGLE]: [44, 66, 30],
    [T.BUSH]: [58, 84, 36],
    [T.WALL]: [92, 84, 72],
    [T.ROCK]: [104, 100, 92],
    [T.FENCE]: [120, 112, 90],
    [T.DEEP]: [40, 70, 66],
    [T.SHALLOW]: [120, 116, 84],
    [T.BRIDGE]: [70, 80, 60],
    [T.RUIN]: [110, 104, 86],
  };
  const col = (t: number): RGB => over[t] ?? base[t];
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const fx = px / P - 0.5, fy = py / P - 0.5;
      const tx = Math.floor(fx), ty = Math.floor(fy);
      const ux = fx - tx, uy = fy - ty;
      // amestec biliniar între dale, cu zgomot pe granițe
      const n = valueNoise(px * 0.21, py * 0.21, 3) - 0.5;
      const wx = Math.min(1, Math.max(0, ux + n * 0.5)), wy = Math.min(1, Math.max(0, uy + n * 0.5));
      const g = (ax: number, ay: number) => {
        const cx = Math.min(MAP - 1, Math.max(0, ax)), cy = Math.min(MAP - 1, Math.max(0, ay));
        return col(w.tiles[cy * MAP + cx]);
      };
      const a = g(tx, ty), b = g(tx + 1, ty), cc = g(tx, ty + 1), d = g(tx + 1, ty + 1);
      const sharp = (t: number) => {
        const k = 0.5 + (t - 0.5) * 2.2;
        return k < 0 ? 0 : k > 1 ? 1 : k;
      };
      const sx = sharp(wx), sy = sharp(wy);
      const o = (py * S + px) * 4;
      const grain = (hash2(px, py, 11) - 0.5) * 18 + (valueNoise(px * 0.05, py * 0.05, 7) - 0.5) * 30;
      for (let k = 0; k < 3; k++) {
        const top = a[k] + (b[k] - a[k]) * sx;
        const bot = cc[k] + (d[k] - cc[k]) * sx;
        img.data[o + k] = clamp255(top + (bot - top) * sy + grain);
      }
      img.data[o + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  // marcaje: pistă, heliport, rânduri de plantație
  for (const d of w.decor) {
    const X = (d.x / TILE) * P, Y = (d.y / TILE) * P, W = (d.w / TILE) * P, H = (d.h / TILE) * P;
    if (d.kind === 'runway') {
      x.fillStyle = 'rgba(60,60,58,0.55)';
      x.fillRect(X, Y + H * 0.08, W, H * 0.84);
      x.fillStyle = 'rgba(235,232,220,0.85)';
      for (let i = X + 16; i < X + W - 32; i += 48) x.fillRect(i, Y + H / 2 - 2, 24, 3);
      x.fillRect(X + 6, Y + H * 0.12, W - 12, 3);
      x.fillRect(X + 6, Y + H * 0.88 - 3, W - 12, 3);
      for (let k = 0; k < 6; k++) {
        x.fillRect(X + 12, Y + H * 0.2 + k * H * 0.1, 26, H * 0.06);
        x.fillRect(X + W - 38, Y + H * 0.2 + k * H * 0.1, 26, H * 0.06);
      }
    } else if (d.kind === 'helipad') {
      const cx = X + W / 2, cy = Y + H / 2, r = Math.min(W, H) * 0.45;
      x.fillStyle = 'rgba(70,72,70,0.9)';
      x.beginPath();
      x.arc(cx, cy, r, 0, Math.PI * 2);
      x.fill();
      x.strokeStyle = 'rgba(240,236,220,0.9)';
      x.lineWidth = 3;
      x.stroke();
      x.fillStyle = 'rgba(240,236,220,0.9)';
      x.fillRect(cx - r * 0.4, cy - r * 0.5, r * 0.16, r);
      x.fillRect(cx + r * 0.24, cy - r * 0.5, r * 0.16, r);
      x.fillRect(cx - r * 0.4, cy - r * 0.08, r * 0.8, r * 0.16);
    } else if (d.kind === 'field') {
      x.fillStyle = 'rgba(70,52,30,0.35)';
      for (let i = X; i < X + W; i += 8) x.fillRect(i, Y, 3, H);
    } else if (d.kind === 'plaza') {
      x.fillStyle = 'rgba(200,180,130,0.15)';
      x.fillRect(X, Y, W, H);
    }
  }
  // marginile drumurilor: mai închise
  x.globalCompositeOperation = 'multiply';
  x.fillStyle = 'rgba(150,130,100,0.25)';
  for (let ty = 0; ty < MAP; ty++) for (let tx = 0; tx < MAP; tx++) {
    if (w.tiles[ty * MAP + tx] !== T.ROAD) continue;
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const t = w.tiles[(ty + oy) * MAP + tx + ox];
      if (t !== T.ROAD && t !== T.BRIDGE && t !== T.CONCRETE) x.fillRect((tx + ox) * P, (ty + oy) * P, P, P);
    }
  }
  x.globalCompositeOperation = 'source-over';
  const t = toTex(c, false, true);
  t.anisotropy = 8;
  return t;
}

/** Fire de iarbă pe fundal transparent. */
export function grassTexture(tint: RGB = [110, 140, 60], tall = false): THREE.CanvasTexture {
  const [c, x] = canvas(128, 128);
  for (let i = 0; i < (tall ? 26 : 40); i++) {
    const bx = 6 + hash2(i, 1, 4) * 116;
    const h = 60 + hash2(i, 2, 4) * 66;
    const lean = (hash2(i, 3, 4) - 0.5) * 40;
    const wdt = tall ? 5 + hash2(i, 5, 4) * 4 : 3 + hash2(i, 5, 4) * 3;
    const k = 0.75 + hash2(i, 6, 4) * 0.5;
    const g = x.createLinearGradient(0, 128, 0, 128 - h);
    g.addColorStop(0, `rgb(${tint[0] * 0.45 * k},${tint[1] * 0.5 * k},${tint[2] * 0.4 * k})`);
    g.addColorStop(1, `rgb(${Math.min(255, tint[0] * 1.25 * k)},${Math.min(255, tint[1] * 1.2 * k)},${tint[2] * k})`);
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(bx - wdt, 128);
    x.quadraticCurveTo(bx + lean * 0.3, 128 - h * 0.6, bx + lean, 128 - h);
    x.quadraticCurveTo(bx + lean * 0.3 + wdt * 0.3, 128 - h * 0.55, bx + wdt, 128);
    x.fill();
  }
  return toTex(c, false, true);
}

/** Frunză de ferigă (pentru jungla deasă). */
export function fernTexture(): THREE.CanvasTexture {
  const [c, x] = canvas(128, 128);
  x.translate(64, 128);
  for (let f = 0; f < 5; f++) {
    x.save();
    x.rotate(-0.9 + f * 0.45);
    const len = 100 + hash2(f, 0, 2) * 20;
    x.strokeStyle = 'rgb(60,90,35)';
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(0, -len);
    x.stroke();
    for (let i = 6; i < len; i += 6) {
      const s = (1 - i / len) * 16 + 3;
      const k = 0.8 + hash2(f, i, 3) * 0.4;
      x.fillStyle = `rgb(${50 * k},${100 * k},${36 * k})`;
      x.beginPath();
      x.ellipse(-s * 0.6, -i, s * 0.7, 2.6, -0.5, 0, Math.PI * 2);
      x.ellipse(s * 0.6, -i, s * 0.7, 2.6, 0.5, 0, Math.PI * 2);
      x.fill();
    }
    x.restore();
  }
  return toTex(c, false, true);
}

/** Pete de lumină pentru coroane și tufișuri (gri: culoarea vine din vârfuri). */
export function leafTexture(): THREE.CanvasTexture {
  const c = paint(128, (x, y) => {
    const n = fbmTile(x / 12, y / 12, 128 / 12, 21, 3);
    const s = tileNoise(x / 4, y / 4, 32, 22);
    const k = 0.62 + n * 0.45 + (s > 0.62 ? 0.22 : 0);
    return [clamp255(255 * k), clamp255(255 * k), clamp255(235 * k)];
  });
  return toTex(c);
}

export function barkTexture(): THREE.CanvasTexture {
  const c = paint(64, (x, y) => {
    const n = tileNoise(x / 2, y / 14, 32, 31) * 0.6 + tileNoise(x / 6, y / 3, 64 / 6, 32) * 0.4;
    const k = 0.6 + n * 0.6;
    return [clamp255(96 * k), clamp255(78 * k), clamp255(58 * k)];
  });
  return toTex(c);
}

/** Materialele zidurilor. */
export function wallTexture(kind: 'concrete' | 'plaster' | 'metal' | 'wood' | 'stone'): THREE.CanvasTexture {
  const S = 128;
  const c = paint(S, (x, y) => {
    const n = fbmTile(x / 16, y / 16, S / 16, 40, 4);
    const fine = hash2(x, y, 41) - 0.5;
    switch (kind) {
      case 'concrete': {
        const stain = Math.max(0, fbmTile(x / 24, y / 40, S / 24, 43, 3) - 0.55) * 120;
        const seam = y % 64 < 2 || x % 128 < 2 ? -30 : 0;
        const v = 150 + (n - 0.5) * 50 + fine * 14 - stain + seam;
        return [clamp255(v), clamp255(v * 0.97), clamp255(v * 0.9)];
      }
      case 'plaster': {
        const v = 176 + (n - 0.5) * 60 + fine * 16;
        const dirt = Math.max(0, 1 - y / S - 0.35) * 0;
        const low = y > S * 0.78 ? -40 * (y / S - 0.78) * 4 : 0;
        return [clamp255(v + 8 + low - dirt), clamp255(v * 0.86 + low), clamp255(v * 0.66 + low)];
      }
      case 'metal': {
        const rib = Math.sin((x / S) * Math.PI * 16);
        const rust = Math.max(0, fbmTile(x / 20, y / 20, S / 20, 45, 3) - 0.5) * 160;
        const v = 120 + rib * 22 + (n - 0.5) * 30 + fine * 8;
        return [clamp255(v * 0.78 + rust * 0.8), clamp255(v * 0.86 + rust * 0.3), clamp255(v * 0.74)];
      }
      case 'wood': {
        const plank = Math.floor(y / 16);
        const g = tileNoise(x / 20, y / 2 + plank * 7, S / 20, 47);
        const edge = y % 16 < 1 ? -50 : 0;
        const v = 120 + (g - 0.5) * 50 + (hash2(plank, 0, 48) - 0.5) * 30 + edge + fine * 10;
        return [clamp255(v), clamp255(v * 0.8), clamp255(v * 0.58)];
      }
      case 'stone': {
        const row = Math.floor(y / 21);
        const bx = (x + (row % 2) * 24) % 48;
        const joint = bx < 2 || y % 21 < 2 ? -45 : 0;
        const v = 142 + (n - 0.5) * 60 + joint + fine * 12 + (hash2(row, Math.floor((x + (row % 2) * 24) / 48), 49) - 0.5) * 30;
        return [clamp255(v), clamp255(v * 0.95), clamp255(v * 0.8)];
      }
    }
  });
  return toTex(c);
}

export function roofTexture(kind: 'thatch' | 'metal' | 'concrete' | 'tile'): THREE.CanvasTexture {
  const S = 128;
  const c = paint(S, (x, y) => {
    const n = fbmTile(x / 16, y / 16, S / 16, 60, 3);
    const fine = hash2(x, y, 61) - 0.5;
    switch (kind) {
      case 'thatch': {
        const strand = tileNoise(x / 1.5, y / 18, S / 1.5, 62);
        const row = y % 16 < 3 ? -30 : 0;
        const v = 140 + (strand - 0.5) * 80 + (n - 0.5) * 30 + row;
        return [clamp255(v), clamp255(v * 0.82), clamp255(v * 0.5)];
      }
      case 'metal': {
        const rib = Math.sin((x / S) * Math.PI * 20);
        const rust = Math.max(0, fbmTile(x / 18, y / 18, S / 18, 63, 3) - 0.48) * 200;
        const v = 110 + rib * 20 + fine * 8;
        return [clamp255(v * 0.75 + rust), clamp255(v * 0.85 + rust * 0.35), clamp255(v * 0.75)];
      }
      case 'tile': {
        const row = Math.floor(y / 16);
        const tx = (x + (row % 2) * 8) % 16;
        const curve = Math.sin((tx / 16) * Math.PI);
        const v = 0.6 + curve * 0.4 - (y % 16 < 2 ? 0.25 : 0) + (n - 0.5) * 0.2;
        return [clamp255(170 * v), clamp255(80 * v), clamp255(52 * v)];
      }
      case 'concrete': {
        const v = 128 + (n - 0.5) * 40 + fine * 12;
        return [clamp255(v), clamp255(v), clamp255(v * 0.94)];
      }
    }
  });
  return toTex(c);
}

/** Plasă de sârmă cu transparență. */
export function chainTexture(): THREE.CanvasTexture {
  const [c, x] = canvas(64, 64);
  x.strokeStyle = 'rgba(170,170,160,0.95)';
  x.lineWidth = 1.4;
  for (let i = -64; i < 128; i += 10) {
    x.beginPath();
    x.moveTo(i, 0);
    x.lineTo(i + 64, 64);
    x.stroke();
    x.beginPath();
    x.moveTo(i + 64, 0);
    x.lineTo(i, 64);
    x.stroke();
  }
  return toTex(c);
}

/** Cercul moale pentru particule. */
export function softDot(): THREE.CanvasTexture {
  const [c, x] = canvas(64, 64);
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return toTex(c, false, false);
}

/** Flacăra gurii țevii. */
export function flashTexture(): THREE.CanvasTexture {
  const [c, x] = canvas(128, 128);
  x.translate(64, 64);
  for (let i = 0; i < 7; i++) {
    x.save();
    x.rotate((i / 7) * Math.PI * 2 + 0.3);
    const g = x.createLinearGradient(0, 0, 60, 0);
    g.addColorStop(0, 'rgba(255,250,220,1)');
    g.addColorStop(0.4, 'rgba(255,190,80,0.8)');
    g.addColorStop(1, 'rgba(255,120,20,0)');
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(0, -7);
    x.lineTo(40 + hash2(i, 0, 70) * 22, 0);
    x.lineTo(0, 7);
    x.fill();
    x.restore();
  }
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 26);
  g.addColorStop(0, 'rgba(255,255,240,1)');
  g.addColorStop(1, 'rgba(255,200,90,0)');
  x.fillStyle = g;
  x.beginPath();
  x.arc(0, 0, 26, 0, Math.PI * 2);
  x.fill();
  return toTex(c, false, true);
}

/** Pata de sânge de sub corpuri (stilizată). */
export function bloodTexture(): THREE.CanvasTexture {
  const [c, x] = canvas(128, 128);
  for (let i = 0; i < 14; i++) {
    const a = hash2(i, 0, 80) * Math.PI * 2, d = hash2(i, 1, 80) * 34;
    const r = 10 + hash2(i, 2, 80) * 22;
    const g = x.createRadialGradient(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 0, 64 + Math.cos(a) * d, 64 + Math.sin(a) * d, r);
    g.addColorStop(0, 'rgba(110,8,8,0.9)');
    g.addColorStop(0.75, 'rgba(90,6,6,0.75)');
    g.addColorStop(1, 'rgba(70,4,4,0)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, r, 0, Math.PI * 2);
    x.fill();
  }
  return toTex(c, false, true);
}

/** Inelul care marchează obiectele importante de pe jos. */
export function ringTexture(): THREE.CanvasTexture {
  const [c, x] = canvas(128, 128);
  const g = x.createRadialGradient(64, 64, 30, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,220,120,0)');
  g.addColorStop(0.7, 'rgba(255,220,120,0.8)');
  g.addColorStop(1, 'rgba(255,220,120,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return toTex(c, false, true);
}

/** Conul lanternei: luminos la bază, transparent la capăt. */
export function beamTexture(): THREE.CanvasTexture {
  const [c, x] = canvas(32, 128);
  const g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,245,210,0.0)');
  g.addColorStop(0.05, 'rgba(255,245,210,0.55)');
  g.addColorStop(1, 'rgba(255,245,210,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 32, 128);
  return toTex(c, false, true);
}

/** Pânza camuflaj pentru uniforme. */
export function camoTexture(base: RGB, a: RGB, b: RGB, seed: number): THREE.CanvasTexture {
  const c = paint(64, (x, y) => {
    const n1 = fbmTile(x / 10, y / 10, 6.4, seed, 2);
    const n2 = fbmTile(x / 7, y / 7, 64 / 7, seed + 5, 2);
    const col = n1 > 0.58 ? a : n2 > 0.6 ? b : base;
    const f = (hash2(x, y, seed) - 0.5) * 10;
    return [clamp255(col[0] + f), clamp255(col[1] + f), clamp255(col[2] + f)];
  });
  return toTex(c);
}

// ---------- solul: straturi detaliate pentru teren ----------

export const GROUND_LAYERS = ['grass', 'dry', 'jungle', 'sand', 'road', 'mud', 'concrete', 'rock', 'stone', 'field'] as const;
const GL = (n: (typeof GROUND_LAYERS)[number]) => GROUND_LAYERS.indexOf(n);

/** Ce strat de sol are fiecare tip de dală. */
export const TILE_LAYER: number[] = [
  GL('mud'), GL('sand'), GL('sand'), GL('grass'), GL('dry'), GL('jungle'), GL('jungle'), GL('mud'), GL('road'), GL('concrete'),
  GL('concrete'), GL('rock'), GL('concrete'), GL('dry'), GL('mud'), GL('field'), GL('stone'), GL('stone'),
];

/** Desenează o formă de mai multe ori, ca textura să se repete fără cusătură. */
function wrapDraw(S: number, x: number, y: number, r: number, fn: (x: number, y: number) => void) {
  for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
    const px = x + ox, py = y + oy;
    if (px + r < 0 || py + r < 0 || px - r > S || py - r > S) continue;
    fn(px, py);
  }
}

function groundLayer(kind: (typeof GROUND_LAYERS)[number], S: number): Uint8ClampedArray {
  const base = (fn: (x: number, y: number) => RGB) => paint(S, fn);
  let c: HTMLCanvasElement;
  const R = (i: number, k: number) => hash2(i, k, 7000 + GROUND_LAYERS.indexOf(kind) * 31);
  switch (kind) {
    case 'grass': {
      c = base((x, y) => {
        const n = fbmTile(x / 32, y / 32, S / 32, 501, 4);
        const b = tileNoise(x / 4, y / 4, S / 4, 502);
        const k = 0.75 + n * 0.45 + (b - 0.5) * 0.25;
        return [clamp255(70 * k + (n - 0.5) * 30), clamp255(108 * k), clamp255(40 * k)];
      });
      const x = c.getContext('2d')!;
      for (let i = 0; i < 1600; i++) {
        const px = R(i, 1) * S, py = R(i, 2) * S, l = 3 + R(i, 3) * 6, a = -1.2 - R(i, 4) * 0.7;
        const k = 0.6 + R(i, 5) * 0.8;
        x.strokeStyle = `rgba(${90 * k},${140 * k},${50 * k},0.55)`;
        x.lineWidth = 1;
        wrapDraw(S, px, py, l, (X, Y) => {
          x.beginPath();
          x.moveTo(X, Y);
          x.lineTo(X + Math.cos(a) * l, Y + Math.sin(a) * l);
          x.stroke();
        });
      }
      break;
    }
    case 'dry': {
      c = base((x, y) => {
        const n = fbmTile(x / 32, y / 32, S / 32, 511, 4);
        const b = tileNoise(x / 4, y / 4, S / 4, 512);
        const k = 0.75 + n * 0.4 + (b - 0.5) * 0.35;
        return [clamp255(118 * k), clamp255(118 * k), clamp255(56 * k)];
      });
      break;
    }
    case 'jungle': {
      c = base((x, y) => {
        const n = fbmTile(x / 32, y / 32, S / 32, 521, 4);
        const k = 0.6 + n * 0.5;
        return [clamp255(62 * k), clamp255(50 * k), clamp255(32 * k)];
      });
      const x = c.getContext('2d')!;
      // frunze căzute
      for (let i = 0; i < 900; i++) {
        const px = R(i, 1) * S, py = R(i, 2) * S, r = 2 + R(i, 3) * 5;
        const t = R(i, 4);
        const col = t < 0.35 ? [110, 80, 40] : t < 0.6 ? [70, 90, 36] : t < 0.85 ? [130, 100, 50] : [50, 40, 26];
        const k = 0.7 + R(i, 5) * 0.5;
        x.fillStyle = `rgba(${col[0] * k},${col[1] * k},${col[2] * k},0.85)`;
        const rot = R(i, 6) * Math.PI;
        wrapDraw(S, px, py, r * 2, (X, Y) => {
          x.beginPath();
          x.ellipse(X, Y, r, r * 0.45, rot, 0, Math.PI * 2);
          x.fill();
        });
      }
      x.strokeStyle = 'rgba(40,30,20,0.7)';
      for (let i = 0; i < 40; i++) {
        const px = R(i, 11) * S, py = R(i, 12) * S, l = 8 + R(i, 13) * 18, a = R(i, 14) * 6.28;
        x.lineWidth = 1 + R(i, 15) * 1.5;
        wrapDraw(S, px, py, l, (X, Y) => {
          x.beginPath();
          x.moveTo(X, Y);
          x.lineTo(X + Math.cos(a) * l, Y + Math.sin(a) * l);
          x.stroke();
        });
      }
      break;
    }
    case 'sand': {
      c = base((x, y) => {
        const n = fbmTile(x / 32, y / 32, S / 32, 531, 3);
        const rip = Math.sin((y / S) * Math.PI * 2 * 9 + fbmTile(x / 32, y / 32, S / 32, 532, 2) * 6) * 0.05;
        const g = (hash2(x, y, 533) - 0.5) * 0.12;
        const k = 0.86 + n * 0.2 + rip + g;
        return [clamp255(210 * k), clamp255(190 * k), clamp255(140 * k)];
      });
      break;
    }
    case 'road': {
      c = base((x, y) => {
        const n = fbmTile(x / 16, y / 16, S / 16, 541, 4);
        const g = (hash2(x, y, 542) - 0.5) * 0.16;
        const k = 0.72 + n * 0.38 + g;
        return [clamp255(150 * k), clamp255(120 * k), clamp255(84 * k)];
      });
      const x = c.getContext('2d')!;
      for (let i = 0; i < 700; i++) {
        const px = R(i, 1) * S, py = R(i, 2) * S, r = 1 + R(i, 3) * 2.5, k = 0.6 + R(i, 4) * 0.7;
        x.fillStyle = `rgb(${140 * k},${130 * k},${115 * k})`;
        wrapDraw(S, px, py, r, (X, Y) => {
          x.beginPath();
          x.arc(X, Y, r, 0, Math.PI * 2);
          x.fill();
        });
      }
      break;
    }
    case 'mud': {
      c = base((x, y) => {
        const n = fbmTile(x / 32, y / 32, S / 32, 551, 4);
        const wet = fbmTile(x / 32, y / 32, S / 32, 552, 3) > 0.55 ? 0.8 : 1;
        const k = (0.65 + n * 0.4) * wet;
        return [clamp255(96 * k), clamp255(76 * k), clamp255(52 * k)];
      });
      break;
    }
    case 'concrete': {
      c = base((x, y) => {
        const n = fbmTile(x / 32, y / 32, S / 32, 561, 4);
        const g = (hash2(x, y, 562) - 0.5) * 0.08;
        const seam = x % 128 < 2 || y % 128 < 2 ? -0.18 : 0;
        const stain = Math.max(0, fbmTile(x / 64, y / 64, S / 64, 563, 3) - 0.55) * 0.8;
        const k = 0.8 + n * 0.25 + g + seam - stain;
        return [clamp255(150 * k), clamp255(148 * k), clamp255(140 * k)];
      });
      const x = c.getContext('2d')!;
      x.strokeStyle = 'rgba(60,60,58,0.55)';
      x.lineWidth = 1;
      for (let i = 0; i < 8; i++) {
        let px = R(i, 1) * S, py = R(i, 2) * S;
        x.beginPath();
        x.moveTo(px, py);
        for (let k = 0; k < 8; k++) {
          px += (R(i, 10 + k) - 0.5) * 30;
          py += (R(i, 20 + k) - 0.5) * 30;
          x.lineTo(px, py);
        }
        x.stroke();
      }
      break;
    }
    case 'rock': {
      c = base((x, y) => {
        const n = fbmTile(x / 16, y / 16, S / 16, 571, 5);
        const cr = Math.abs(tileNoise(x / 16, y / 16, S / 16, 572) - 0.5) < 0.03 ? -0.3 : 0;
        const k = 0.6 + n * 0.55 + cr;
        return [clamp255(118 * k), clamp255(114 * k), clamp255(104 * k)];
      });
      break;
    }
    case 'stone': {
      c = base((x, y) => {
        const bx = x % 64, by = y % 64;
        const joint = bx < 3 || by < 3 ? -0.35 : 0;
        const id = Math.floor(x / 64) * 7 + Math.floor(y / 64);
        const n = fbmTile(x / 16, y / 16, S / 16, 581, 3);
        const k = 0.72 + n * 0.3 + (hash2(id, 0, 582) - 0.5) * 0.2 + joint;
        return [clamp255(150 * k), clamp255(142 * k), clamp255(118 * k)];
      });
      break;
    }
    case 'field': {
      c = base((x, y) => {
        const row = Math.sin((x / S) * Math.PI * 2 * 8);
        const n = fbmTile(x / 16, y / 16, S / 16, 591, 3);
        const k = 0.6 + n * 0.35 + row * 0.12;
        return [clamp255(104 * k), clamp255(80 * k), clamp255(50 * k)];
      });
      break;
    }
  }
  return c.getContext('2d')!.getImageData(0, 0, S, S).data;
}

/** Toate straturile de sol într-o textură-matrice (o felie pe strat). */
export function groundArray(): THREE.DataArrayTexture {
  const S = 256;
  const n = GROUND_LAYERS.length;
  const data = new Uint8Array(S * S * 4 * n);
  GROUND_LAYERS.forEach((k, i) => data.set(groundLayer(k, S), i * S * S * 4));
  const t = new THREE.DataArrayTexture(data, S, S, n);
  t.format = THREE.RGBAFormat;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Stratul de sol al fiecărei dale (citit în shader, fără filtrare). */
export function layerIdTexture(w: World): THREE.DataTexture {
  const data = new Uint8Array(MAP * MAP * 4);
  for (let i = 0; i < MAP * MAP; i++) {
    const t = w.tiles[i];
    let l = TILE_LAYER[t] ?? 0;
    if (t === T.BUSH) l = hash2(i, 1, 9) < 0.5 ? GL('jungle') : GL('grass');
    data[i * 4] = l;
    data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, MAP, MAP, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

/** Marcajele de pe sol (pistă, heliport), transparente în rest. */
export function markingsTexture(w: World): THREE.CanvasTexture {
  const P = 8;
  const [c, x] = canvas(MAP * P);
  for (const d of w.decor) {
    const X = (d.x / TILE) * P, Y = (d.y / TILE) * P, W = (d.w / TILE) * P, H = (d.h / TILE) * P;
    if (d.kind === 'runway') {
      x.fillStyle = 'rgba(40,40,38,0.55)';
      x.fillRect(X, Y + H * 0.08, W, H * 0.84);
      x.fillStyle = 'rgba(235,232,220,0.9)';
      for (let i = X + 16; i < X + W - 32; i += 48) x.fillRect(i, Y + H / 2 - 1.5, 24, 3);
      x.fillRect(X + 6, Y + H * 0.12, W - 12, 2);
      x.fillRect(X + 6, Y + H * 0.88 - 2, W - 12, 2);
      for (let k = 0; k < 6; k++) {
        x.fillRect(X + 12, Y + H * 0.2 + k * H * 0.1, 22, H * 0.06);
        x.fillRect(X + W - 34, Y + H * 0.2 + k * H * 0.1, 22, H * 0.06);
      }
    } else if (d.kind === 'helipad') {
      const cx = X + W / 2, cy = Y + H / 2, r = Math.min(W, H) * 0.45;
      x.fillStyle = 'rgba(60,62,60,0.9)';
      x.beginPath();
      x.arc(cx, cy, r, 0, Math.PI * 2);
      x.fill();
      x.strokeStyle = 'rgba(240,236,220,0.9)';
      x.lineWidth = 2;
      x.stroke();
      x.fillStyle = 'rgba(240,236,220,0.9)';
      x.fillRect(cx - r * 0.4, cy - r * 0.5, r * 0.16, r);
      x.fillRect(cx + r * 0.24, cy - r * 0.5, r * 0.16, r);
      x.fillRect(cx - r * 0.4, cy - r * 0.08, r * 0.8, r * 0.16);
    }
  }
  const t = toTex(c, false, true);
  t.anisotropy = 8;
  return t;
}

/** Umbra caldă de sub coroane și de lângă ziduri (ocluzie ambientală coaptă). */
export function aoTexture(w: World): THREE.CanvasTexture {
  const P = 4;
  const S = MAP * P;
  const [c, x] = canvas(S);
  x.fillStyle = '#fff';
  x.fillRect(0, 0, S, S);
  x.globalCompositeOperation = 'multiply';
  for (const t of w.trees) {
    const cx = (t.x / TILE) * P, cy = (t.y / TILE) * P;
    const r = (t.r / TILE) * P * (t.kind === 'palm' ? 0.8 : 1.25);
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, t.kind === 'palm' ? 'rgb(150,150,150)' : 'rgb(105,105,105)');
    g.addColorStop(1, 'rgb(255,255,255)');
    x.fillStyle = g;
    x.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  // lângă ziduri și stânci
  for (let ty = 0; ty < MAP; ty++) for (let tx = 0; tx < MAP; tx++) {
    const t = w.tiles[ty * MAP + tx];
    if (t !== T.WALL && t !== T.ROCK && t !== T.JUNGLE) continue;
    const cx = (tx + 0.5) * P, cy = (ty + 0.5) * P;
    const r = t === T.JUNGLE ? P * 1.2 : P * 1.6;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, t === T.JUNGLE ? 'rgb(205,205,205)' : 'rgb(150,150,150)');
    g.addColorStop(1, 'rgb(255,255,255)');
    x.fillStyle = g;
    x.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  x.globalCompositeOperation = 'source-over';
  const tex = toTex(c, false, false);
  return tex;
}

/** Hartă de normale din zgomot periodic (valuri). */
export function waterNormalTexture(): THREE.CanvasTexture {
  const S = 256;
  const h = (x: number, y: number) => fbmTile(x / 32, y / 32, S / 32, 801, 5);
  const c = paint(S, (x, y) => {
    const dx = (h(x + 1, y) - h(x - 1, y)) * 9;
    const dy = (h(x, y + 1) - h(x, y - 1)) * 9;
    const l = Math.hypot(dx, dy, 1);
    return [clamp255((-dx / l) * 127 + 128), clamp255((-dy / l) * 127 + 128), clamp255((1 / l) * 127 + 128)];
  });
  return toTex(c, true, false);
}

/** Grămezi de frunze late cu transparență, pentru coroanele copacilor. */
export function leafCardTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, x] = canvas(S);
  for (let i = 0; i < 70; i++) {
    const cx = 24 + hash2(i, 1, 1100) * (S - 48), cy = 24 + hash2(i, 2, 1100) * (S - 48);
    const len = 18 + hash2(i, 3, 1100) * 22, w = len * (0.34 + hash2(i, 4, 1100) * 0.12);
    const a = hash2(i, 5, 1100) * Math.PI * 2;
    const k = 0.7 + hash2(i, 6, 1100) * 0.6;
    x.save();
    x.translate(cx, cy);
    x.rotate(a);
    const g = x.createLinearGradient(-len, 0, len, 0);
    g.addColorStop(0, `rgb(${Math.round(150 * k)},${Math.round(190 * k)},${Math.round(110 * k)})`);
    g.addColorStop(1, `rgb(${Math.round(225 * k)},${Math.round(245 * k)},${Math.round(170 * k)})`);
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(-len, 0);
    x.quadraticCurveTo(0, -w, len, 0);
    x.quadraticCurveTo(0, w, -len, 0);
    x.fill();
    x.strokeStyle = 'rgba(70,90,40,0.6)';
    x.lineWidth = 1.2;
    x.beginPath();
    x.moveTo(-len, 0);
    x.lineTo(len, 0);
    x.stroke();
    x.restore();
  }
  const t = toTex(c, false, true);
  return t;
}

/** Frunza de palmier: nervura la mijloc, foliole oblice spre margini. */
export function frondTexture(): THREE.CanvasTexture {
  const W = 256, H = 64;
  const [c, x] = canvas(W, H);
  x.strokeStyle = 'rgb(120,140,70)';
  x.lineWidth = 3;
  x.beginPath();
  x.moveTo(0, H / 2);
  x.lineTo(W, H / 2);
  x.stroke();
  for (let i = 4; i < W - 4; i += 5) {
    const t = i / W;
    const l = Math.sin(Math.min(1, t * 1.15) * Math.PI) * (H / 2 - 2) + 4;
    const k = 0.75 + hash2(i, 1, 1200) * 0.5;
    x.strokeStyle = `rgb(${Math.round(170 * k)},${Math.round(215 * k)},${Math.round(110 * k)})`;
    x.lineWidth = 3.2;
    for (const s of [-1, 1]) {
      x.beginPath();
      x.moveTo(i, H / 2);
      x.quadraticCurveTo(i + l * 0.5, H / 2 + s * l * 0.5, i + l * 0.9, H / 2 + s * l);
      x.stroke();
    }
  }
  return toTex(c, false, true);
}

/** Camuflaj gri (înmulțit cu culoarea uniformei); colțul din dreapta sus e alb, pentru piele și cizme. */
export function camoGray(): THREE.CanvasTexture {
  const S = 128;
  const c = paint(S, (x, y) => {
    if (x >= S - 8 && y < 8) return [150, 150, 150];
    const n1 = fbmTile(x / 16, y / 16, S / 16, 1301, 3);
    const n2 = fbmTile(x / 8, y / 8, S / 8, 1302, 2);
    const v = n1 > 0.58 ? 150 : n2 > 0.6 ? 200 : n1 < 0.4 ? 235 : 215;
    const f = (hash2(x, y, 1303) - 0.5) * 14;
    return [clamp255(v + f), clamp255(v + f), clamp255(v + f)];
  });
  return toTex(c, true, false);
}
