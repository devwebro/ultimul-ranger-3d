import { MAP, T, TILE } from './tiles';

/** Câți pixeli logici are un metru (o dală = 2 m). */
export const M = 16;
/** Nivelul apei (mare, râu, lac), în px. */
export const SEA = 0;
/** Înălțimea punților și a debarcaderului, în px. */
export const DECK = 0.5 * M;

export interface Flat {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const isWet = (t: number) => t === T.DEEP || t === T.SHALLOW || t === T.BRIDGE;
const sstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Relieful insulei: înălțimi pe colțurile dalelor, în px. */
export class HeightField {
  /** înălțimile vârfurilor, (MAP+1)^2, în px */
  readonly v: Float32Array;
  /** înălțimea medie a fiecărei dale, în px */
  readonly tileH: Float32Array;

  constructor(
    public tiles: Uint8Array,
    raw: Float32Array,
    flats: Flat[],
    hill: { x: number; y: number },
  ) {
    const N = MAP * MAP;
    const th = new Float32Array(N);
    const idx = (x: number, y: number) => y * MAP + x;
    for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) {
      const i = idx(x, y);
      const t = tiles[i];
      if (t === T.DEEP) th[i] = -2.6;
      else if (t === T.SHALLOW) th[i] = -0.55;
      else if (t === T.BRIDGE) th[i] = -1.6;
      else {
        let h = 0.6 + Math.max(0, raw[i] - 0.03) * 15;
        const d = Math.hypot(x - hill.x, y - hill.y);
        h += 9 * sstep(25, 10, d);
        th[i] = h;
      }
    }
    // netezire pe uscat
    const tmp = new Float32Array(N);
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) {
        const i = idx(x, y);
        if (isWet(tiles[i])) {
          tmp[i] = th[i];
          continue;
        }
        let s = 0, n = 0;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          const nx = x + ox, ny = y + oy;
          if (nx < 0 || ny < 0 || nx >= MAP || ny >= MAP) continue;
          const j = idx(nx, ny);
          if (isWet(tiles[j])) continue;
          s += th[j];
          n++;
        }
        tmp[i] = n ? s / n : th[i];
      }
      th.set(tmp);
    }
    // distanța până la apă: malurile coboară lin spre apă
    const dw = new Int32Array(N).fill(-1);
    const q: number[] = [];
    for (let i = 0; i < N; i++) if (isWet(tiles[i])) {
      dw[i] = 0;
      q.push(i);
    }
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      const x = i % MAP, y = (i / MAP) | 0;
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + ox, ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= MAP || ny >= MAP) continue;
        const j = idx(nx, ny);
        if (dw[j] >= 0) continue;
        dw[j] = dw[i] + 1;
        q.push(j);
      }
    }
    for (let i = 0; i < N; i++) {
      if (isWet(tiles[i])) continue;
      const d = dw[i] < 0 ? 99 : dw[i];
      th[i] = Math.min(th[i], 0.25 + d * 0.55);
      if (tiles[i] === T.ROCK) th[i] += 0.8;
    }
    // zonele plate: clădiri, tabere, aerodrom
    const flatten = (f: Flat, margin: number) => {
      let s = 0, n = 0;
      for (let y = f.y0; y <= f.y1; y++) for (let x = f.x0; x <= f.x1; x++) {
        if (x < 0 || y < 0 || x >= MAP || y >= MAP) continue;
        const i = idx(x, y);
        if (isWet(tiles[i]) || tiles[i] === T.ROCK) continue;
        s += th[i];
        n++;
      }
      if (!n) return;
      const mean = s / n;
      for (let y = f.y0 - margin; y <= f.y1 + margin; y++) for (let x = f.x0 - margin; x <= f.x1 + margin; x++) {
        if (x < 0 || y < 0 || x >= MAP || y >= MAP) continue;
        const i = idx(x, y);
        if (isWet(tiles[i])) continue;
        const dx = Math.max(f.x0 - x, 0, x - f.x1), dy = Math.max(f.y0 - y, 0, y - f.y1);
        const d = Math.max(dx, dy);
        const w = d === 0 ? 1 : 1 - d / (margin + 1);
        th[i] += (mean - th[i]) * w;
      }
    };
    for (const f of flats) flatten(f, f.x1 - f.x0 > 12 ? 4 : 2);
    // platoul de pe deal
    {
      let s = 0, n = 0;
      for (let y = hill.y - 8; y <= hill.y + 8; y++) for (let x = hill.x - 8; x <= hill.x + 8; x++) {
        if (Math.hypot(x - hill.x, y - hill.y) > 8) continue;
        s += th[idx(x, y)];
        n++;
      }
      const top = s / n;
      for (let y = hill.y - 21; y <= hill.y + 21; y++) for (let x = hill.x - 21; x <= hill.x + 21; x++) {
        if (x < 0 || y < 0 || x >= MAP || y >= MAP) continue;
        const d = Math.hypot(x - hill.x, y - hill.y);
        const w = 1 - sstep(12.5, 20, d);
        const i = idx(x, y);
        if (!isWet(tiles[i])) th[i] += (top - th[i]) * w;
      }
    }
    this.tileH = new Float32Array(N);
    for (let i = 0; i < N; i++) this.tileH[i] = th[i] * M;
    // vârfurile: media dalelor din jur
    const V = MAP + 1;
    this.v = new Float32Array(V * V);
    for (let vy = 0; vy <= MAP; vy++) for (let vx = 0; vx <= MAP; vx++) {
      let s = 0, n = 0;
      for (let oy = -1; oy <= 0; oy++) for (let ox = -1; ox <= 0; ox++) {
        const x = vx + ox, y = vy + oy;
        if (x < 0 || y < 0 || x >= MAP || y >= MAP) {
          s += -3;
          n++;
          continue;
        }
        s += th[idx(x, y)];
        n++;
      }
      this.v[vy * V + vx] = (s / n) * M;
    }
  }

  /** Înălțimea terenului (px) în punctul (px). */
  terrain(x: number, y: number): number {
    const V = MAP + 1;
    let fx = x / TILE, fy = y / TILE;
    if (fx < 0) fx = 0;
    if (fy < 0) fy = 0;
    if (fx > MAP - 0.0001) fx = MAP - 0.0001;
    if (fy > MAP - 0.0001) fy = MAP - 0.0001;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const ux = fx - ix, uy = fy - iy;
    const a = this.v[iy * V + ix], b = this.v[iy * V + ix + 1];
    const c = this.v[(iy + 1) * V + ix], d = this.v[(iy + 1) * V + ix + 1];
    // două triunghiuri, la fel ca plasa randată
    if (ux + uy <= 1) return a + (b - a) * ux + (c - a) * uy;
    return d + (c - d) * (1 - ux) + (b - d) * (1 - uy);
  }

  tileAt(x: number, y: number): number {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= MAP || ty >= MAP) return T.DEEP;
    return this.tiles[ty * MAP + tx];
  }

  /** Suprafața pe care se merge: teren sau puntea podului. */
  ground(x: number, y: number): number {
    const h = this.terrain(x, y);
    if (this.tileAt(x, y) === T.BRIDGE) return Math.max(h, DECK);
    return h;
  }

  /** Suprafața pentru bărci și obiecte care plutesc. */
  surface(x: number, y: number): number {
    return Math.max(this.ground(x, y), SEA);
  }

  /** Relieful taie linia dintre două puncte 3D? */
  blocks(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.ceil(d / 24);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const z = z0 + (z1 - z0) * t;
      if (this.terrain(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t) > z + 2) return true;
    }
    return false;
  }
}
