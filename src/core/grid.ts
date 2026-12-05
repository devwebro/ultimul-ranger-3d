import { MAP, T, TILE, TP } from '../world/tiles';
import { clamp, segCircle, type Vec } from './math';

export type Passable = (t: number) => boolean;

export const passWalk: Passable = (t) => TP[t].walk;
export const passDrive: Passable = (t) => TP[t].drive;
export const passBoat: Passable = (t) => TP[t].boat;

export interface TreeLike {
  x: number;
  y: number;
  trunk: number;
}

const N = MAP * MAP;

/** Grila hărții: linie de vedere, coliziuni și căutare de drum. */
export class Grid {
  private g = new Float32Array(N);
  private came = new Int32Array(N);
  private stamp = new Uint32Array(N);
  private closed = new Uint32Array(N);
  private cur = 1;
  private heap: number[] = [];
  /** dale ocupate de recuzită solidă (pentru căutarea de drum) */
  propBlock = new Uint8Array(N);
  private hf: number[] = [];

  constructor(
    public tiles: Uint8Array,
    public treeAt: Int32Array,
    public trees: TreeLike[],
  ) {}

  tile(tx: number, ty: number): number {
    if (tx < 0 || ty < 0 || tx >= MAP || ty >= MAP) return T.DEEP;
    return this.tiles[ty * MAP + tx];
  }

  tileAt(x: number, y: number): number {
    return this.tile(Math.floor(x / TILE), Math.floor(y / TILE));
  }

  treeIn(tx: number, ty: number): TreeLike | null {
    if (tx < 0 || ty < 0 || tx >= MAP || ty >= MAP) return null;
    const i = this.treeAt[ty * MAP + tx];
    return i > 0 ? this.trees[i - 1] : null;
  }

  /** Suma opacităților dintre două puncte (fără dalele capetelor). 1 = blocat. */
  losOpacity(x0: number, y0: number, x1: number, y1: number): number {
    let tx = Math.floor(x0 / TILE), ty = Math.floor(y0 / TILE);
    const sx = tx, sy = ty;
    const ex = Math.floor(x1 / TILE), ey = Math.floor(y1 / TILE);
    const dx = x1 - x0, dy = y1 - y0;
    const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(TILE / dx) : Infinity;
    const tdy = dy !== 0 ? Math.abs(TILE / dy) : Infinity;
    let tmx = dx > 0 ? ((tx + 1) * TILE - x0) / dx : dx < 0 ? (tx * TILE - x0) / dx : Infinity;
    let tmy = dy > 0 ? ((ty + 1) * TILE - y0) / dy : dy < 0 ? (ty * TILE - y0) / dy : Infinity;
    let op = 0;
    for (let n = 0; n < 800; n++) {
      if (!(tx === sx && ty === sy) && !(tx === ex && ty === ey)) {
        op += TP[this.tile(tx, ty)].opacity;
        if (op >= 1) return 1;
      }
      if (tx === ex && ty === ey) break;
      if (tmx < tmy) {
        tmx += tdx;
        tx += stepX;
      } else {
        tmy += tdy;
        ty += stepY;
      }
    }
    return op;
  }

  /** Prima lovitură a unui glonț în zid, stâncă sau trunchi: fracțiunea t din segment, sau -1. */
  segmentSolid(x0: number, y0: number, x1: number, y1: number): number {
    let tx = Math.floor(x0 / TILE), ty = Math.floor(y0 / TILE);
    const ex = Math.floor(x1 / TILE), ey = Math.floor(y1 / TILE);
    const dx = x1 - x0, dy = y1 - y0;
    const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(TILE / dx) : Infinity;
    const tdy = dy !== 0 ? Math.abs(TILE / dy) : Infinity;
    let tmx = dx > 0 ? ((tx + 1) * TILE - x0) / dx : dx < 0 ? (tx * TILE - x0) / dx : Infinity;
    let tmy = dy > 0 ? ((ty + 1) * TILE - y0) / dy : dy < 0 ? (ty * TILE - y0) / dy : Infinity;
    let tEnter = 0;
    for (let n = 0; n < 400; n++) {
      if (TP[this.tile(tx, ty)].solid) return tEnter;
      const tr = this.treeIn(tx, ty);
      if (tr) {
        const t = segCircle(x0, y0, x1, y1, tr.x, tr.y, tr.trunk);
        if (t >= 0) return t;
      }
      if (tx === ex && ty === ey) break;
      if (tmx < tmy) {
        tEnter = tmx;
        tmx += tdx;
        tx += stepX;
      } else {
        tEnter = tmy;
        tmy += tdy;
        ty += stepY;
      }
      if (tEnter > 1) break;
    }
    return -1;
  }

  /** Mută un cerc cu alunecare pe obstacole. Întoarce true dacă a lovit ceva. */
  moveCircle(p: Vec, r: number, dx: number, dy: number, pass: Passable, trees = true): boolean {
    let hit = false;
    p.x += dx;
    if (this.resolve(p, r, pass, trees)) hit = true;
    p.y += dy;
    if (this.resolve(p, r, pass, trees)) hit = true;
    return hit;
  }

  resolve(p: Vec, r: number, pass: Passable, trees = true): boolean {
    let hit = false;
    const x0 = Math.floor((p.x - r) / TILE), x1 = Math.floor((p.x + r) / TILE);
    const y0 = Math.floor((p.y - r) / TILE), y1 = Math.floor((p.y + r) / TILE);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (!pass(this.tile(tx, ty))) {
          const nx = clamp(p.x, tx * TILE, tx * TILE + TILE);
          const ny = clamp(p.y, ty * TILE, ty * TILE + TILE);
          const ddx = p.x - nx, ddy = p.y - ny;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 < r * r) {
            hit = true;
            if (d2 > 0.0001) {
              const d = Math.sqrt(d2);
              p.x += (ddx / d) * (r - d);
              p.y += (ddy / d) * (r - d);
            } else {
              // centrul e în dală: ieșim pe axa cea mai scurtă
              const cx = tx * TILE + TILE / 2, cy = ty * TILE + TILE / 2;
              const ox = p.x - cx, oy = p.y - cy;
              if (Math.abs(ox) > Math.abs(oy)) p.x = cx + Math.sign(ox || 1) * (TILE / 2 + r);
              else p.y = cy + Math.sign(oy || 1) * (TILE / 2 + r);
            }
          }
        }
        if (trees) {
          const tr = this.treeIn(tx, ty);
          if (tr) {
            const ddx = p.x - tr.x, ddy = p.y - tr.y;
            const rr = r + tr.trunk;
            const d2 = ddx * ddx + ddy * ddy;
            if (d2 < rr * rr) {
              hit = true;
              const d = Math.sqrt(d2) || 0.01;
              p.x = tr.x + (ddx / d) * rr;
              p.y = tr.y + (ddy / d) * rr;
            }
          }
        }
      }
    }
    return hit;
  }

  /** Linie dreaptă liberă pentru mers (eșantionare, cu trunchiuri). */
  clearLine(x0: number, y0: number, x1: number, y1: number, pass: Passable, r = 10): boolean {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.ceil(d / 8));
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n;
      for (const [ox, oy] of [[r, 0], [-r, 0], [0, r], [0, -r], [0, 0]]) {
        const tx = Math.floor((x + ox) / TILE), ty = Math.floor((y + oy) / TILE);
        if (!pass(this.tile(tx, ty))) return false;
        if (tx >= 0 && ty >= 0 && tx < MAP && ty < MAP && this.propBlock[ty * MAP + tx]) return false;
      }
      const cx = Math.floor(x / TILE), cy = Math.floor(y / TILE);
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const tr = this.treeIn(cx + ox, cy + oy);
        if (tr && Math.hypot(x - tr.x, y - tr.y) < tr.trunk + r + 1) return false;
      }
    }
    return true;
  }

  private push(n: number, f: number) {
    const h = this.heap, hf = this.hf;
    h.push(n);
    hf.push(f);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hf[p] <= hf[i]) break;
      [h[p], h[i]] = [h[i], h[p]];
      [hf[p], hf[i]] = [hf[i], hf[p]];
      i = p;
    }
  }

  private pop(): number {
    const h = this.heap, hf = this.hf;
    const top = h[0];
    const ln = h.pop()!, lf = hf.pop()!;
    if (h.length > 0) {
      h[0] = ln;
      hf[0] = lf;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < h.length && hf[l] < hf[m]) m = l;
        if (r < h.length && hf[r] < hf[m]) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i], h[m]];
        [hf[m], hf[i]] = [hf[i], hf[m]];
        i = m;
      }
    }
    return top;
  }

  /** A* pe dale cu 8 direcții. Întoarce puncte în pixeli (simplificate) sau null. */
  findPath(sx: number, sy: number, gx: number, gy: number, pass: Passable, maxNodes = 9000): Vec[] | null {
    let stx = Math.floor(sx / TILE), sty = Math.floor(sy / TILE);
    let gtx = Math.floor(gx / TILE), gty = Math.floor(gy / TILE);
    if (!pass(this.tile(gtx, gty)) || this.propBlock[gty * MAP + gtx]) {
      const alt = this.nearestPassable(gtx, gty, pass, 4);
      if (!alt) return null;
      [gtx, gty] = alt;
    }
    if (!pass(this.tile(stx, sty)) || this.propBlock[sty * MAP + stx]) {
      const alt = this.nearestPassable(stx, sty, pass, 3);
      if (!alt) return null;
      [stx, sty] = alt;
    }
    const start = sty * MAP + stx, goal = gty * MAP + gtx;
    this.cur++;
    if (this.cur > 4e9) {
      this.cur = 1;
      this.stamp.fill(0);
      this.closed.fill(0);
    }
    const cur = this.cur;
    this.heap.length = 0;
    this.hf.length = 0;
    this.g[start] = 0;
    this.stamp[start] = cur;
    this.came[start] = -1;
    const hfn = (i: number) => {
      const x = i % MAP, y = (i / MAP) | 0;
      const ddx = Math.abs(x - gtx), ddy = Math.abs(y - gty);
      return (ddx + ddy + (1.414 - 2) * Math.min(ddx, ddy)) * 0.95;
    };
    this.push(start, hfn(start));
    let expanded = 0;
    let found = false;
    while (this.heap.length > 0) {
      const n = this.pop();
      if (this.closed[n] === cur) continue;
      this.closed[n] = cur;
      if (n === goal) {
        found = true;
        break;
      }
      if (++expanded > maxNodes) break;
      const x = n % MAP, y = (n / MAP) | 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (ox === 0 && oy === 0) continue;
          const nx = x + ox, ny = y + oy;
          if (nx < 0 || ny < 0 || nx >= MAP || ny >= MAP) continue;
          const t = this.tiles[ny * MAP + nx];
          if (!pass(t) || this.propBlock[ny * MAP + nx]) continue;
          if (ox !== 0 && oy !== 0) {
            if (!pass(this.tiles[y * MAP + nx]) || !pass(this.tiles[ny * MAP + x])) continue;
            if (this.propBlock[y * MAP + nx] || this.propBlock[ny * MAP + x]) continue;
          }
          const ni = ny * MAP + nx;
          if (this.closed[ni] === cur) continue;
          const sp = Math.max(0.3, TP[t].speed);
          const tree = this.treeAt[ni] > 0 ? 2.5 : 0;
          const cost = ((ox !== 0 && oy !== 0) ? 1.414 : 1) / sp + tree;
          const ng = this.g[n] + cost;
          if (this.stamp[ni] !== cur || ng < this.g[ni]) {
            this.stamp[ni] = cur;
            this.g[ni] = ng;
            this.came[ni] = n;
            this.push(ni, ng + hfn(ni));
          }
        }
      }
    }
    if (!found) return null;
    const raw: Vec[] = [];
    for (let n = goal; n !== -1; n = this.came[n]) {
      raw.push({ x: (n % MAP) * TILE + TILE / 2, y: ((n / MAP) | 0) * TILE + TILE / 2 });
      if (raw.length > 5000) break;
    }
    raw.reverse();
    if (raw.length > 0) raw[raw.length - 1] = { x: gx, y: gy };
    return this.smooth(raw, pass);
  }

  private smooth(pts: Vec[], pass: Passable): Vec[] {
    if (pts.length <= 2) return pts;
    const out: Vec[] = [pts[0]];
    let i = 0;
    while (i < pts.length - 1) {
      let j = Math.min(pts.length - 1, i + 12);
      while (j > i + 1 && !this.clearLine(pts[i].x, pts[i].y, pts[j].x, pts[j].y, pass, 9)) j--;
      out.push(pts[j]);
      i = j;
    }
    return out;
  }

  /** Marchează sau eliberează dalele acoperite de un obiect rotund. */
  markBlock(x: number, y: number, r: number, on: boolean) {
    const x0 = Math.floor((x - r) / TILE), x1 = Math.floor((x + r) / TILE);
    const y0 = Math.floor((y - r) / TILE), y1 = Math.floor((y + r) / TILE);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (tx < 0 || ty < 0 || tx >= MAP || ty >= MAP) continue;
      const cx = tx * TILE + TILE / 2, cy = ty * TILE + TILE / 2;
      if (Math.hypot(cx - x, cy - y) < r + 6 || (tx === Math.floor(x / TILE) && ty === Math.floor(y / TILE))) {
        const i = ty * MAP + tx;
        this.propBlock[i] = on ? Math.min(255, this.propBlock[i] + 1) : Math.max(0, this.propBlock[i] - 1);
      }
    }
  }

  nearestPassable(tx: number, ty: number, pass: Passable, rad: number): [number, number] | null {
    if (pass(this.tile(tx, ty)) && !this.propBlock[ty * MAP + tx]) return [tx, ty];
    for (let r = 1; r <= rad; r++) {
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue;
          const nx = tx + ox, ny = ty + oy;
          if (pass(this.tile(nx, ny)) && !(nx >= 0 && ny >= 0 && nx < MAP && ny < MAP && this.propBlock[ny * MAP + nx])) return [nx, ny];
        }
      }
    }
    return null;
  }
}
