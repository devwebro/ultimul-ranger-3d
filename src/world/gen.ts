import { Grid } from '../core/grid';
import type { Vec } from '../core/math';
import { fbm, hash2 } from '../core/rng';
import { HeightField, type Flat } from './terrain';
import { MAP, T, TILE, TP } from './tiles';

export type RoofKind = 'thatch' | 'metal' | 'concrete' | 'tile';

export interface Building {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  roof: RoofKind;
  name: string;
}

export interface WTree {
  x: number;
  y: number;
  r: number;
  trunk: number;
  kind: 'broad' | 'palm';
  variant: number;
  rot: number;
}

export type PropKind =
  | 'barrel'
  | 'fueltank'
  | 'crate'
  | 'generator'
  | 'antenna'
  | 'siren'
  | 'lamp'
  | 'tower'
  | 'heli'
  | 'cage'
  | 'sandbag'
  | 'tent'
  | 'campfire'
  | 'statue'
  | 'radio_table';

export interface PropSpec {
  kind: PropKind;
  x: number;
  y: number;
  tag?: string;
  base?: string;
  angle?: number;
}

export interface GuardSpot {
  x: number;
  y: number;
  a: number;
}

export interface POI {
  id: string;
  name: string;
  x: number;
  y: number;
  r: number;
  guards: GuardSpot[];
  patrols: Vec[][];
  towers: Vec[];
}

export interface RoadNode {
  id: string;
  x: number;
  y: number;
}

export interface RoadEdge {
  a: string;
  b: string;
  pts: Vec[];
}

export interface Decor {
  kind: 'runway' | 'helipad' | 'field' | 'dock' | 'plaza';
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface World {
  seed: number;
  tiles: Uint8Array;
  treeAt: Int32Array;
  trees: WTree[];
  buildings: Building[];
  buildingAt: Int16Array;
  props: PropSpec[];
  pois: Record<string, POI>;
  anchors: Record<string, Vec>;
  nodes: RoadNode[];
  edges: RoadEdge[];
  decor: Decor[];
  grid: Grid;
  /** înălțimea brută din generator, pe dale */
  height: Float32Array;
  /** zonele netezite (clădiri, tabere) */
  flats: Flat[];
  /** centrul dealului, în dale */
  hill: Vec;
  /** relieful 3D */
  hf: HeightField;
}

const N = MAP * MAP;
const px = (t: number) => t * TILE + TILE / 2;
const DIRS: Record<string, number> = { e: 0, s: Math.PI / 2, w: Math.PI, n: -Math.PI / 2 };

export function generateWorld(seed = 7331): World {
  const tiles = new Uint8Array(N);
  const reserved = new Uint8Array(N);
  const buildingAt = new Int16Array(N);
  const height = new Float32Array(N);
  const buildings: Building[] = [];
  const props: PropSpec[] = [];
  const pois: Record<string, POI> = {};
  const anchors: Record<string, Vec> = {};
  const decor: Decor[] = [];
  const flats: Flat[] = [];

  const idx = (x: number, y: number) => y * MAP + x;
  const ok = (x: number, y: number) => x >= 0 && y >= 0 && x < MAP && y < MAP;
  const get = (x: number, y: number) => (ok(x, y) ? tiles[idx(x, y)] : T.DEEP);
  const set = (x: number, y: number, t: number) => {
    if (ok(x, y)) tiles[idx(x, y)] = t;
  };
  const isWater = (t: number) => t === T.DEEP || t === T.SHALLOW;
  const fill = (x0: number, y0: number, x1: number, y1: number, t: number, onlyLand = false) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (onlyLand && isWater(get(x, y))) continue;
      set(x, y, t);
    }
  };
  const reserve = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (ok(x, y)) reserved[idx(x, y)] = 1;
  };
  const anchor = (name: string, tx: number, ty: number) => {
    anchors[name] = { x: px(tx), y: px(ty) };
  };
  const prop = (kind: PropKind, tx: number, ty: number, extra: Partial<PropSpec> = {}) => {
    props.push({ kind, x: px(tx), y: px(ty), ...extra });
  };

  // 1. insula și biomurile
  for (let y = 0; y < MAP; y++) {
    for (let x = 0; x < MAP; x++) {
      const nx = (x - 100) / 92, ny = (y - 100) / 92;
      const d = Math.pow(nx ** 4 + ny ** 4, 0.25);
      let h = 1 - d + (fbm(x * 0.045, y * 0.045, seed, 4) - 0.5) * 0.24;
      const edge = Math.min(x, y, MAP - 1 - x, MAP - 1 - y);
      if (edge < 6) h -= (6 - edge) * 0.05;
      height[idx(x, y)] = h;
      let t: number;
      if (h < -0.03) t = T.DEEP;
      else if (h < 0) t = T.SHALLOW;
      else if (h < 0.035) t = T.SAND;
      else {
        const m = fbm(x * 0.028 + 40, y * 0.028 - 20, seed + 101, 4);
        const bush = fbm(x * 0.16, y * 0.16, seed + 77, 2);
        const b = hash2(x, y, seed + 5);
        if (m > 0.52) t = b < 0.05 ? T.BUSH : T.JUNGLE;
        else if (m > 0.47) t = bush > 0.55 || b < 0.15 ? T.BUSH : b < 0.6 ? T.TALLGRASS : T.JUNGLE;
        else if (m > 0.41) t = bush > 0.6 ? T.BUSH : b < 0.55 ? T.TALLGRASS : T.GRASS;
        else t = bush > 0.64 ? T.BUSH : b < 0.12 ? T.TALLGRASS : T.GRASS;
        if (h > 0.22 && fbm(x * 0.07, y * 0.07, seed + 900, 3) > 0.73) t = T.ROCK;
      }
      tiles[idx(x, y)] = t;
    }
  }

  // 2. lacul și râul
  const lake = { x: 125, y: 62 };
  for (let y = lake.y - 12; y <= lake.y + 12; y++) {
    for (let x = lake.x - 12; x <= lake.x + 12; x++) {
      const d = Math.hypot(x - lake.x, (y - lake.y) * 1.2) + (fbm(x * 0.3, y * 0.3, seed + 3) - 0.5) * 3;
      if (d < 6) set(x, y, T.DEEP);
      else if (d < 7.5) set(x, y, T.SHALLOW);
      else if (d < 9 && !isWater(get(x, y))) set(x, y, T.MUD);
    }
  }
  const riverCtl: Vec[] = [
    { x: 125, y: 68 }, { x: 121, y: 80 }, { x: 127, y: 97 }, { x: 121, y: 117 },
    { x: 103, y: 133 }, { x: 89, y: 149 }, { x: 82, y: 167 }, { x: 80, y: 185 }, { x: 79, y: 199 },
  ];
  const river: Vec[] = [];
  for (let i = 0; i < riverCtl.length - 1; i++) {
    const a = riverCtl[i], b = riverCtl[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    const steps = Math.ceil(len * 2);
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const off = Math.sin(t * Math.PI) * (fbm(i * 3.1 + t * 2, 5, seed + 11) - 0.5) * 9;
      river.push({ x: a.x + (b.x - a.x) * t + nx * off, y: a.y + (b.y - a.y) * t + ny * off });
    }
  }
  river.forEach((p, i) => {
    const w = 1.5 + (i / river.length) * 1.4;
    for (let y = Math.floor(p.y - w - 3); y <= p.y + w + 3; y++) {
      for (let x = Math.floor(p.x - w - 3); x <= p.x + w + 3; x++) {
        const d = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y);
        if (d <= w) set(x, y, T.DEEP);
        else if (d <= w + 1.2 && get(x, y) !== T.DEEP) set(x, y, T.SHALLOW);
        else if (d <= w + 2.6 && !isWater(get(x, y)) && hash2(x, y, seed + 21) < 0.55) set(x, y, T.MUD);
      }
    }
  });
  // vaduri (apă mică peste râu)
  const ford = (cx: number, cy: number, r: number) => {
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r * 2; x <= cx + r * 2; x++) {
      if (get(x, y) === T.DEEP && Math.hypot((x - cx) / 2, y - cy) <= r) set(x, y, T.SHALLOW);
    }
  };
  ford(124, 88, 2);
  ford(106, 130, 2);
  ford(122, 72, 1);

  // 3. locurile importante
  const clearing = (x0: number, y0: number, x1: number, y1: number, t: number = T.GRASS) => {
    flats.push({ x0: x0 + 2, y0: y0 + 2, x1: x1 - 2, y1: y1 - 2 });
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!ok(x, y)) continue;
      const cur = get(x, y);
      if (cur === T.DEEP) continue;
      // margini neregulate: lângă contur păstrăm uneori vegetația
      const e = Math.min(x - x0, x1 - x, y - y0, y1 - y);
      if (e < 3 && fbm(x * 0.35, y * 0.35, seed + 13, 2) * 4 - 0.6 > e) {
        if (cur === T.JUNGLE || cur === T.BUSH || cur === T.TALLGRASS) continue;
      }
      set(x, y, t);
      reserved[idx(x, y)] = e < 2 ? 0 : 1;
    }
  };

  // plaja de debarcare și marea de la sud (golf cu margini naturale)
  for (let y = 166; y < MAP; y++) for (let x = 74; x <= 126; x++) {
    const d = ((x - 100) / 24) ** 2;
    if (d > 1.15) continue;
    const n = (fbm(x * 0.15, y * 0.05, seed + 61, 2) - 0.5) * 4;
    const coastY = 188 + d * 7 + n;
    const sandTop = 179 + d * 4 + n * 0.7;
    const cur = get(x, y);
    if (y >= coastY + 2.5) set(x, y, T.DEEP);
    else if (y >= coastY) set(x, y, cur === T.DEEP && d > 0.8 ? T.DEEP : T.SHALLOW);
    else if (y >= sandTop) set(x, y, d > 0.85 && hash2(x, y, 3) < 0.4 ? T.TALLGRASS : T.SAND);
  }
  for (let y = 190; y < MAP; y++) for (let x = 90; x <= 110; x++) set(x, y, y >= 192 ? T.DEEP : T.SHALLOW);
  reserve(86, 178, 114, 199);
  anchor('sea_start', 100, 196);
  anchor('beach', 100, 183);
  pois.beach = { id: 'beach', name: 'Plaja Sudică', x: px(100), y: px(183), r: 400, guards: [], patrols: [], towers: [] };

  // golful de vest (extracție)
  for (let y = 120; y <= 136; y++) for (let x = 0; x <= 26; x++) {
    const d = Math.hypot((x - 10) * 0.8, y - 128);
    if (x < 12 || d < 5) set(x, y, x < 8 ? T.DEEP : T.SHALLOW);
    else if (x < 17) set(x, y, T.SAND);
    else if (isWater(get(x, y))) set(x, y, T.SAND);
  }
  reserve(10, 122, 22, 134);
  anchor('cove', 16, 128);
  anchor('cove_heli', 19, 128);

  // 4. drumurile
  const nodes: RoadNode[] = [];
  const node = (id: string, tx: number, ty: number) => nodes.push({ id, x: px(tx), y: px(ty) });
  node('air_s', 59, 57);
  node('air_in', 59, 47);
  node('air_e', 101, 41);
  node('crossN', 114, 44);
  node('hill', 157, 46);
  node('crossC', 72, 112);
  node('camp', 47, 100);
  node('village', 60, 158);
  node('crossE', 146, 106);
  node('depot', 160, 128);
  node('plant', 136, 152);
  node('beach', 100, 176);
  const edgeDefs: [string, string, [number, number][]][] = [
    ['air_in', 'air_s', []],
    ['air_in', 'air_e', [[84, 41]]],
    ['air_e', 'crossN', []],
    ['crossN', 'hill', [[132, 42]]],
    ['air_s', 'crossC', [[62, 78], [70, 96]]],
    ['crossC', 'camp', [[58, 104]]],
    ['crossC', 'village', [[68, 132]]],
    ['crossN', 'crossE', [[134, 50], [142, 76]]],
    ['crossC', 'crossE', [[100, 115], [124, 109]]],
    ['crossE', 'depot', [[148, 122]]],
    ['depot', 'plant', [[146, 138]]],
    ['plant', 'beach', [[118, 166]]],
    ['beach', 'village', [[84, 170], [70, 162]]],
  ];
  const edges: RoadEdge[] = [];
  const nodeById = (id: string) => nodes.find((n) => n.id === id)!;
  for (const [a, b, mids] of edgeDefs) {
    const na = nodeById(a), nb = nodeById(b);
    const ctl: Vec[] = [{ x: na.x / TILE - 0.5, y: na.y / TILE - 0.5 }, ...mids.map(([x, y]) => ({ x, y })), { x: nb.x / TILE - 0.5, y: nb.y / TILE - 0.5 }];
    const pts: Vec[] = [];
    for (let i = 0; i < ctl.length - 1; i++) {
      const p0 = ctl[i], p1 = ctl[i + 1];
      const len = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const nx = -(p1.y - p0.y) / (len || 1), ny = (p1.x - p0.x) / (len || 1);
      const steps = Math.max(2, Math.ceil(len));
      const amp = Math.min(3, len / 10);
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const off = Math.sin(t * Math.PI) * (fbm(edges.length * 7.3 + i + t * 1.5, 2, seed + 44, 2) - 0.5) * 2 * amp;
        pts.push({ x: p0.x + (p1.x - p0.x) * t + nx * off, y: p0.y + (p1.y - p0.y) * t + ny * off });
      }
    }
    pts.push(ctl[ctl.length - 1]);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      const len = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const steps = Math.max(1, Math.ceil(len * 3));
      for (let s = 0; s <= steps; s++) {
        const cx = p0.x + ((p1.x - p0.x) * s) / steps, cy = p0.y + ((p1.y - p0.y) * s) / steps;
        for (let y = Math.floor(cy - 2); y <= cy + 2; y++) for (let x = Math.floor(cx - 2); x <= cx + 2; x++) {
          const d = Math.hypot(x + 0.5 - (cx + 0.5), y + 0.5 - (cy + 0.5));
          if (d > 1.45) continue;
          const cur = get(x, y);
          if (cur === T.DEEP || cur === T.SHALLOW || cur === T.BRIDGE) set(x, y, T.BRIDGE);
          else set(x, y, T.ROAD);
          if (ok(x, y)) reserved[idx(x, y)] = 2;
        }
      }
    }
    edges.push({ a, b, pts: pts.map((p) => ({ x: (p.x + 0.5) * TILE, y: (p.y + 0.5) * TILE })) });
  }

  // clădiri
  const building = (x: number, y: number, w: number, h: number, roof: RoofKind, name: string, doors: [number, number][], inner?: (b: Building) => void) => {
    const b: Building = { id: buildings.length, x, y, w, h, roof, name };
    flats.push({ x0: x - 1, y0: y - 1, x1: x + w, y1: y + h });
    for (let ty = y; ty < y + h; ty++) for (let tx = x; tx < x + w; tx++) {
      const edge = tx === x || ty === y || tx === x + w - 1 || ty === y + h - 1;
      set(tx, ty, edge ? T.WALL : T.FLOOR);
      if (ok(tx, ty)) buildingAt[idx(tx, ty)] = b.id + 1;
    }
    for (const [dx, dy] of doors) set(dx, dy, T.FLOOR);
    reserve(x - 1, y - 1, x + w, y + h);
    buildings.push(b);
    inner?.(b);
    return b;
  };
  const fence = (x0: number, y0: number, x1: number, y1: number) => {
    for (let x = x0; x <= x1; x++) for (const y of [y0, y1]) if (get(x, y) !== T.ROAD && get(x, y) !== T.WALL) set(x, y, T.FENCE);
    for (let y = y0; y <= y1; y++) for (const x of [x0, x1]) if (get(x, y) !== T.ROAD && get(x, y) !== T.WALL) set(x, y, T.FENCE);
  };
  const g = (x: number, y: number, dir: string | number): GuardSpot => ({ x: px(x), y: px(y), a: typeof dir === 'number' ? dir : DIRS[dir] });
  const loop = (...p: [number, number][]) => p.map(([x, y]) => ({ x: px(x), y: px(y) }));

  // --- AERODROMUL ---
  clearing(30, 23, 99, 55, T.GRASS);
  fill(32, 27, 97, 32, T.CONCRETE);
  fill(40, 34, 88, 51, T.CONCRETE);
  decor.push({ kind: 'runway', x: 32 * TILE, y: 27 * TILE, w: 66 * TILE, h: 6 * TILE });
  // drumul intern (refacem după poienire)
  fill(58, 51, 60, 57, T.ROAD);
  fill(84, 40, 101, 42, T.ROAD);
  building(42, 36, 12, 9, 'metal', 'Hangar', [[46, 44], [47, 44], [48, 44], [49, 44]]);
  building(60, 37, 15, 10, 'concrete', 'Cartierul general', [[67, 46], [74, 41]], (b) => {
    for (let ty = b.y + 1; ty < b.y + b.h - 1; ty++) if (ty !== b.y + 4) set(66, ty, T.WALL);
  });
  building(78, 36, 8, 5, 'metal', 'Barăci', [[81, 40]]);
  building(78, 45, 8, 5, 'metal', 'Barăci', [[81, 45]]);
  building(33, 35, 5, 5, 'concrete', 'Turnul de control', [[35, 39]]);
  fence(30, 23, 99, 55);
  decor.push({ kind: 'helipad', x: 89 * TILE, y: 50 * TILE, w: 6 * TILE, h: 4 * TILE });
  anchor('helipad', 92, 52);
  anchor('hq_inside', 63, 41);
  anchor('hq_door', 67, 48);
  anchor('air_jeep', 52, 49);
  anchor('air_truck', 88, 46);
  anchor('air_south', 59, 62);
  prop('heli', 92, 52, { tag: 'heli_air' });
  prop('siren', 57, 48, { base: 'air' });
  prop('siren', 76, 43, { base: 'air' });
  for (const [x, y] of [[31, 24], [98, 24], [31, 54], [98, 54]]) prop('tower', x, y);
  for (const [x, y] of [[44, 47], [56, 47], [70, 50], [86, 39], [40, 34], [76, 34], [90, 47]]) prop('lamp', x, y);
  for (const [x, y] of [[54, 37], [54, 38], [55, 37], [87, 36]]) prop('barrel', x, y);
  for (const [x, y] of [[41, 45], [52, 46], [77, 42], [88, 43]]) prop('crate', x, y);
  for (const [x, y] of [[57, 54], [61, 54], [99, 39], [99, 43]]) prop('sandbag', x, y, { angle: 0 });
  pois.air = {
    id: 'air', name: 'Aerodromul', x: px(64), y: px(40), r: 1100,
    guards: [g(57, 56, 's'), g(61, 56, 's'), g(100, 39, 'e'), g(100, 43, 'e'), g(67, 48, 's'), g(76, 41, 'e'), g(47, 46, 's'), g(35, 41, 's'), g(84, 47, 'n'), g(90, 49, 'e')],
    patrols: [loop([42, 50], [86, 50], [86, 34], [56, 34]), loop([34, 33], [95, 33]), loop([62, 49], [62, 52], [76, 52], [76, 48])],
    towers: [{ x: px(31), y: px(24) }, { x: px(98), y: px(24) }, { x: px(31), y: px(54) }, { x: px(98), y: px(54) }],
  };

  // --- BAZA DE PE DEAL ---
  const hc = { x: 160, y: 46 };
  for (let y = hc.y - 18; y <= hc.y + 18; y++) for (let x = hc.x - 18; x <= hc.x + 18; x++) {
    const d = Math.hypot(x - hc.x, y - hc.y) + (hash2(x, y, 41) - 0.5) * 0.8;
    const ang = Math.atan2(y - hc.y, x - hc.x);
    const gap = Math.abs(Math.abs(ang) - Math.PI) < 0.22;
    if (d < 12.5) {
      set(x, y, d < 7.5 ? T.CONCRETE : T.GRASS);
      if (ok(x, y)) reserved[idx(x, y)] = 1;
    } else if (d < 15.5) {
      if (!gap) set(x, y, T.ROCK);
      else set(x, y, T.ROAD);
      if (ok(x, y)) reserved[idx(x, y)] = 1;
    } else if (d < 17 && !gap && hash2(x, y, 42) < 0.4) {
      set(x, y, T.ROCK);
    }
  }
  fill(144, 45, 152, 47, T.ROAD);
  building(162, 49, 7, 4, 'metal', 'Barăci', [[165, 49]]);
  building(154, 37, 5, 4, 'concrete', 'Buncăr', [[156, 40]]);
  building(150, 52, 4, 3, 'metal', 'Șopron', [[152, 52]]);
  prop('antenna', 161, 43, { tag: 'antenna' });
  prop('generator', 154, 50, { tag: 'generator' });
  prop('siren', 158, 49, { base: 'hill' });
  for (const [x, y] of [[149, 39], [170, 53]]) prop('tower', x, y);
  for (const [x, y] of [[152, 46], [166, 42], [158, 52], [163, 38]]) prop('lamp', x, y);
  for (const [x, y] of [[166, 46], [167, 46], [157, 42]]) prop('barrel', x, y);
  for (const [x, y] of [[148, 44], [148, 48]]) prop('sandbag', x, y, { angle: Math.PI / 2 });
  for (const [x, y] of [[169, 45], [155, 44]]) prop('crate', x, y);
  anchor('hill_gate', 141, 46);
  anchor('generator', 154, 50);
  anchor('antenna', 161, 43);
  anchor('hill_west', 128, 50);
  pois.hill = {
    id: 'hill', name: 'Baza de pe deal', x: px(160), y: px(46), r: 600,
    guards: [g(147, 44, 'w'), g(147, 48, 'w'), g(161, 46, 's'), g(155, 48, 'w'), g(165, 48, 's'), g(158, 41, 'n')],
    patrols: [loop([152, 41], [168, 41], [170, 47], [156, 55]), loop([156, 46], [166, 46])],
    towers: [{ x: px(149), y: px(39) }, { x: px(170), y: px(53) }],
  };

  // --- TABĂRA DE PRIZONIERI ---
  clearing(23, 87, 53, 113, T.GRASS);
  for (let y = 88; y <= 112; y++) for (let x = 24; x <= 52; x++) if (hash2(x, y, 61) < 0.18) set(x, y, T.MUD);
  fill(47, 99, 53, 101, T.ROAD);
  building(41, 91, 7, 5, 'metal', 'Barăci', [[44, 95]]);
  building(29, 102, 6, 5, 'thatch', 'Coliba ofițerului', [[32, 102]]);
  building(40, 105, 7, 4, 'metal', 'Depozit', [[43, 105]]);
  fence(26, 89, 50, 110);
  for (const [i, x] of [30, 34, 38].entries()) {
    prop('cage', x, 93, { tag: 'cage' });
    anchor('cage' + i, x, 93);
  }
  prop('campfire', 36, 99);
  prop('tent', 31, 97);
  prop('siren', 46, 98, { base: 'camp' });
  for (const [x, y] of [[27, 90], [49, 109]]) prop('tower', x, y);
  for (const [x, y] of [[36, 96], [47, 103], [30, 108], [40, 100]]) prop('lamp', x, y);
  for (const [x, y] of [[48, 92], [48, 93], [34, 108]]) prop('barrel', x, y);
  for (const [x, y] of [[38, 108], [27, 100]]) prop('crate', x, y);
  anchor('camp_gate', 53, 100);
  anchor('camp_center', 37, 100);
  pois.camp = {
    id: 'camp', name: 'Tabăra de prizonieri', x: px(37), y: px(100), r: 600,
    guards: [g(51, 98, 'e'), g(51, 102, 'e'), g(34, 95, 'n'), g(36, 101, 's'), g(46, 104, 'w'), g(32, 101, 'n'), g(29, 99, 'e')],
    patrols: [loop([28, 92], [48, 92], [48, 108], [28, 108]), loop([22, 88], [54, 88], [54, 112], [22, 112])],
    towers: [{ x: px(27), y: px(90) }, { x: px(49), y: px(109) }],
  };

  // --- RUINELE TEMPLULUI ---
  const rc = { x: 102, y: 92 };
  clearing(rc.x - 9, rc.y - 9, rc.x + 9, rc.y + 9, T.GRASS);
  for (let y = rc.y - 9; y <= rc.y + 9; y++) for (let x = rc.x - 9; x <= rc.x + 9; x++) {
    const dx = Math.abs(x - rc.x), dy = Math.abs(y - rc.y);
    const m = Math.max(dx, dy);
    if (m <= 4) set(x, y, T.STONE);
    else if (m === 7 && hash2(x, y, 71) < 0.62 && !(dx <= 1 || dy <= 1)) set(x, y, T.RUIN);
    else if (m < 9 && hash2(x, y, 72) < 0.25) set(x, y, T.BUSH);
  }
  for (const [x, y] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) set(rc.x + x, rc.y + y, T.RUIN);
  prop('statue', rc.x, rc.y - 1);
  anchor('ruins', rc.x, rc.y + 2);
  pois.ruins = { id: 'ruins', name: 'Ruinele templului', x: px(rc.x), y: px(rc.y), r: 300, guards: [], patrols: [], towers: [] };

  // --- DEPOZITUL DE COMBUSTIBIL ---
  clearing(147, 115, 179, 141, T.GRASS);
  fill(151, 119, 175, 137, T.CONCRETE);
  fill(147, 127, 151, 129, T.ROAD);
  building(155, 130, 6, 4, 'metal', 'Pompe', [[157, 130]]);
  building(164, 132, 7, 4, 'metal', 'Barăci', [[167, 132]]);
  building(171, 125, 4, 4, 'concrete', 'Birou', [[171, 127]]);
  fence(150, 118, 176, 138);
  for (const [x, y] of [[156, 122], [162, 122], [168, 122]]) prop('fueltank', x, y, { tag: 'tank' });
  prop('fueltank', 172, 121);
  prop('siren', 161, 127, { base: 'depot' });
  for (const [x, y] of [[151, 119], [175, 137]]) prop('tower', x, y);
  for (const [x, y] of [[154, 127], [166, 127], [160, 135], [172, 131]]) prop('lamp', x, y);
  for (const [x, y] of [[159, 126], [160, 126], [159, 125], [170, 129], [153, 134], [154, 134]]) prop('barrel', x, y);
  for (const [x, y] of [[162, 130], [152, 122]]) prop('crate', x, y);
  for (const [x, y] of [[149, 126], [149, 130]]) prop('sandbag', x, y, { angle: Math.PI / 2 });
  anchor('depot_center', 162, 127);
  anchor('depot_gate', 146, 128);
  pois.depot = {
    id: 'depot', name: 'Depozitul de combustibil', x: px(162), y: px(127), r: 600,
    guards: [g(148, 125, 'w'), g(148, 131, 'w'), g(162, 125, 'n'), g(158, 128, 's'), g(167, 136, 's'), g(174, 130, 'e')],
    patrols: [loop([153, 120], [174, 120], [174, 136], [153, 136]), loop([146, 116], [178, 116], [178, 140], [146, 140])],
    towers: [{ x: px(151), y: px(119) }, { x: px(175), y: px(137) }],
  };

  // --- PLANTAȚIA ---
  clearing(124, 146, 152, 174, T.GRASS);
  fill(126, 156, 150, 172, T.FIELD);
  decor.push({ kind: 'field', x: 126 * TILE, y: 156 * TILE, w: 25 * TILE, h: 17 * TILE });
  fill(134, 150, 138, 155, T.ROAD);
  building(126, 148, 7, 5, 'tile', 'Ferma', [[129, 152]]);
  building(140, 147, 6, 5, 'metal', 'Hambar', [[142, 151]]);
  prop('lamp', 134, 152);
  for (const [x, y] of [[146, 150], [146, 151]]) prop('crate', x, y);
  prop('barrel', 139, 153);
  anchor('plantation', 136, 160);
  anchor('farm', 130, 154);
  pois.plant = {
    id: 'plant', name: 'Plantația', x: px(136), y: px(158), r: 500,
    guards: [g(135, 154, 's'), g(144, 152, 'e'), g(128, 154, 's')],
    patrols: [loop([125, 155], [151, 155], [151, 173], [125, 173])],
    towers: [],
  };

  // --- SATUL DE PESCARI ---
  clearing(46, 149, 75, 174, T.GRASS);
  fill(52, 156, 66, 166, T.SAND, true);
  decor.push({ kind: 'plaza', x: 52 * TILE, y: 156 * TILE, w: 15 * TILE, h: 11 * TILE });
  const huts: [number, number, number, number, [number, number][]][] = [
    [48, 150, 5, 4, [[50, 153]]], [55, 150, 5, 4, [[57, 153]]], [62, 150, 6, 5, [[64, 154]]],
    [47, 158, 5, 4, [[51, 159]]], [68, 157, 5, 4, [[68, 159]]], [48, 167, 5, 4, [[50, 167]]],
    [56, 168, 6, 4, [[58, 168]]], [65, 167, 5, 4, [[67, 167]]],
  ];
  for (const [x, y, w, h, d] of huts) building(x, y, w, h, 'thatch', 'Colibă', d);
  // debarcaderul spre râu
  for (let x = 73; x <= 86; x++) for (let y = 160; y <= 161; y++) {
    if (isWater(get(x, y))) set(x, y, T.BRIDGE);
  }
  decor.push({ kind: 'dock', x: 73 * TILE, y: 160 * TILE, w: 14 * TILE, h: 2 * TILE });
  prop('campfire', 59, 161);
  prop('radio_table', 65, 152, { tag: 'radio_spot' });
  for (const [x, y] of [[54, 162], [63, 164], [71, 163]]) prop('lamp', x, y);
  for (const [x, y] of [[53, 155], [70, 165], [61, 157]]) prop('crate', x, y);
  prop('barrel', 72, 162);
  anchor('radio', 65, 153);
  anchor('village_center', 59, 161);
  anchor('village_boat', 84, 158);
  pois.village = {
    id: 'village', name: 'Satul de pescari', x: px(59), y: px(161), r: 500,
    guards: [g(60, 156, 'n'), g(64, 155, 'w'), g(55, 165, 's'), g(70, 163, 'e'), g(66, 148, 'n')],
    patrols: [loop([52, 156], [67, 156], [67, 166], [52, 166]), loop([46, 148], [74, 148], [74, 174], [46, 174])],
    towers: [],
  };

  // ascunzătoarea echipei, lângă plajă
  clearing(106, 170, 114, 176, T.GRASS);
  building(108, 171, 4, 3, 'thatch', 'Ascunzătoare', [[109, 173]]);
  anchor('cache', 109, 172);

  // mici tabere și puncte de control pe drumuri
  const checkpoint = (id: string, name: string, tx: number, ty: number, a: string) => {
    prop('sandbag', tx - 1, ty - 2, { angle: 0 });
    prop('sandbag', tx + 1, ty + 2, { angle: 0 });
    prop('lamp', tx + 2, ty - 2);
    pois[id] = { id, name, x: px(tx), y: px(ty), r: 300, guards: [g(tx - 1, ty - 1, a), g(tx + 1, ty + 1, a)], patrols: [], towers: [] };
  };
  checkpoint('cp_north', 'Punct de control nord', 114, 47, 'w');
  checkpoint('cp_center', 'Punct de control central', 100, 117, 'e');
  checkpoint('cp_east', 'Punct de control est', 143, 76, 'n');

  // punctele de start și de extracție pentru misiuni
  anchor('m2_start', 102, 96);
  anchor('m3_start', 128, 178);
  anchor('m3_extract', 118, 166);
  anchor('m4_start', 136, 86);
  anchor('m5_start', 128, 48);
  anchor('m5_extract', 112, 60);
  anchor('m6_start', 50, 74);
  anchor('lake_shore', 116, 60);

  // 5. copacii
  const trees: WTree[] = [];
  const treeAt = new Int32Array(N);
  const nearRoad = (x: number, y: number) => {
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const t = get(x + ox, y + oy);
      if (t === T.ROAD || t === T.BRIDGE || t === T.WALL || t === T.FENCE || t === T.FLOOR) return true;
    }
    return false;
  };
  for (let y = 2; y < MAP - 2; y++) {
    for (let x = 2; x < MAP - 2; x++) {
      const i = idx(x, y);
      if (reserved[i]) continue;
      const t = tiles[i];
      const hh = hash2(x, y, seed + 300);
      let kind: 'broad' | 'palm' | null = null;
      if (t === T.JUNGLE && hh < 0.3) kind = 'broad';
      else if ((t === T.GRASS || t === T.TALLGRASS) && hh < 0.035) kind = height[i] < 0.12 ? 'palm' : 'broad';
      else if (t === T.SAND && hh < 0.05 && height[i] > 0.012) kind = 'palm';
      else if (t === T.BUSH && hh < 0.06) kind = 'broad';
      else if (t === T.MUD && hh < 0.05) kind = 'palm';
      if (!kind || nearRoad(x, y)) continue;
      const jx = (hash2(x, y, seed + 301) - 0.5) * 12, jy = (hash2(x, y, seed + 302) - 0.5) * 12;
      const r = kind === 'palm' ? 38 + hash2(x, y, 303) * 18 : 40 + hash2(x, y, 304) * 40;
      trees.push({ x: px(x) + jx, y: px(y) + jy, r, trunk: kind === 'palm' ? 7 : 10, kind, variant: Math.floor(hash2(x, y, 305) * 6), rot: hash2(x, y, 306) * Math.PI * 2 });
      treeAt[i] = trees.length;
    }
  }

  const hill = { x: hc.x, y: hc.y };
  const world: World = {
    seed, tiles, treeAt, trees, buildings, buildingAt, props, pois, anchors, nodes, edges, decor,
    grid: new Grid(tiles, treeAt, trees),
    height, flats, hill,
    hf: new HeightField(tiles, height, flats, hill),
  };
  return world;
}

/** Drum între două noduri pe graful de drumuri (lista de puncte în pixeli). */
export function roadRoute(w: World, from: string, to: string): Vec[] | null {
  const dist: Record<string, number> = {};
  const prev: Record<string, { node: string; edge: RoadEdge; rev: boolean } | undefined> = {};
  const todo = new Set(w.nodes.map((n) => n.id));
  for (const n of w.nodes) dist[n.id] = Infinity;
  dist[from] = 0;
  while (todo.size) {
    let best: string | null = null;
    for (const id of todo) if (best === null || dist[id] < dist[best]) best = id;
    if (best === null || dist[best] === Infinity) break;
    todo.delete(best);
    if (best === to) break;
    for (const e of w.edges) {
      let other: string | null = null, rev = false;
      if (e.a === best) other = e.b;
      else if (e.b === best) {
        other = e.a;
        rev = true;
      }
      if (!other || !todo.has(other)) continue;
      let len = 0;
      for (let i = 1; i < e.pts.length; i++) len += Math.hypot(e.pts[i].x - e.pts[i - 1].x, e.pts[i].y - e.pts[i - 1].y);
      if (dist[best] + len < dist[other]) {
        dist[other] = dist[best] + len;
        prev[other] = { node: best, edge: e, rev };
      }
    }
  }
  if (dist[to] === Infinity) return null;
  const segs: Vec[][] = [];
  let cur = to;
  while (cur !== from) {
    const p = prev[cur];
    if (!p) return null;
    const pts = p.rev ? [...p.edge.pts].reverse() : p.edge.pts;
    segs.unshift(pts);
    cur = p.node;
  }
  const out: Vec[] = [];
  for (const s of segs) for (const p of s) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 40) out.push({ x: p.x, y: p.y });
  }
  return out;
}

export function nearestNode(w: World, x: number, y: number, exclude?: string): RoadNode {
  let best = w.nodes[0], bd = Infinity;
  for (const n of w.nodes) {
    if (n.id === exclude) continue;
    const d = Math.hypot(n.x - x, n.y - y);
    if (d < bd) {
      bd = d;
      best = n;
    }
  }
  return best;
}

export const isWalkableAt = (w: World, x: number, y: number): boolean => TP[w.grid.tileAt(x, y)].walk;
